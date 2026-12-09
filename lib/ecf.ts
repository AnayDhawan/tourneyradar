// English Chess Federation calendar: the second source (#293, findings in docs/second-source-research.md).
//
// The ECF site runs The Events Calendar and publishes its REST API at /wp-json/tribe/events/v1/events. This module is
// the pure half of the ingestion: it turns one API event into a TourneyRadar row, or says why the event is skipped.
// scripts/scrape-ecf.ts does the fetching, dedup against stored rows and the writes.
import { countryNameToCode } from './countryMap';
import { haversineKm } from './distance';

export const ECF_API = 'https://www.englishchess.org.uk/wp-json/tribe/events/v1/events';
export const ECF_SOURCE = 'ecf';
export const ECF_ID_PREFIX = 'ecf_';

/** The fields of an Events Calendar event this module reads. */
export interface EcfEvent {
  id: number;
  title: string;
  url: string;
  website?: string | null;
  description?: string | null;
  start_date: string;
  end_date?: string | null;
  status?: string;
  is_virtual?: boolean;
  hide_from_listings?: boolean;
  categories?: { slug: string }[];
  organizer?: { organizer?: string }[] | null;
  // The API sends an empty array, not null, when an event has no venue.
  venue?: EcfVenue | unknown[] | null;
}

export interface EcfVenue {
  venue?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  geo_lat?: number | string | null;
  geo_lng?: number | string | null;
}

export interface EcfRow {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  city: string;
  country: string;
  country_code: string;
  organizer: string | null;
  source_url: string;
  external_link: string | null;
  lat: number | null;
  lng: number | null;
  fide_rated: boolean;
  category: 'Classical' | 'Rapid' | 'Blitz' | null;
  rounds: number | null;
  time_control: string | null;
}

export type EcfSkipReason = 'online' | 'hidden' | 'not-published' | 'no-date' | 'not-a-tournament';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', pound: '£' };

/** Titles and descriptions come HTML-escaped (&#8211;, &amp;). Dashes become hyphens, smart quotes straight ones. */
export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"');
}

/** Plain text of an HTML description, whitespace collapsed. */
export function plainText(html: string | null | undefined): string {
  return decodeEntities((html ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function venueOf(ev: EcfEvent): EcfVenue | null {
  const v = ev.venue;
  if (!v || Array.isArray(v)) return null;
  return v as EcfVenue;
}

function num(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

const UK_NATIONS = new Set(['england', 'scotland', 'wales', 'northern ireland']);

/**
 * The ECF is England's federation and its venues mostly leave country empty or say "United Kingdom", so a row is
 * England unless the venue names another UK nation or a country outside the UK.
 */
export function countryOf(venue: EcfVenue | null): { country: string; country_code: string } {
  const raw = (venue?.country ?? '').trim();
  const lower = raw.toLowerCase();
  if (!raw || lower === 'united kingdom' || lower === 'uk' || lower === 'great britain') return { country: 'England', country_code: 'GB' };
  if (UK_NATIONS.has(lower)) return { country: raw.replace(/\b\w/g, (c) => c.toUpperCase()), country_code: 'GB' };
  const code = countryNameToCode(raw);
  return code ? { country: raw, country_code: code } : { country: 'England', country_code: 'GB' };
}

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15 };

/** "9-round", "six round", "7 rounds": the first round count in the text, or null. */
export function parseRounds(text: string): number | null {
  const m = text.toLowerCase().match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen)[\s-]+rounds?\b/);
  if (!m) return null;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1]];
  return n > 0 && n <= 20 ? n : null;
}

type Category = 'Classical' | 'Rapid' | 'Blitz';

/** FIDE's split on the time for 60 moves (base minutes plus the increment in seconds): blitz up to 10, classical from 60. */
function categoryOfMinutes(base: number, incrementSeconds: number): Category {
  const total = base + incrementSeconds;
  if (total <= 10) return 'Blitz';
  if (total >= 60) return 'Classical';
  return 'Rapid';
}

/**
 * Time controls written in the text: "3+2", "45 + 15", "90 minutes plus 30 seconds", "60 mins + 30 secs". Returns each
 * as it appears plus its category. Numbers that are plainly not a time control (a date, "2+1 sections") are not
 * matched because both numbers have to be in range and, for the bare form, written with a plus sign.
 */
export function parseTimeControls(text: string): { label: string; category: Category }[] {
  const out: { label: string; category: Category }[] = [];
  const bare = /\b(\d{1,3})\s*\+\s*(\d{1,2})\b/g;
  const words = /\b(\d{1,3})\s*(?:minutes?|mins?)\b(?:\s*(?:each|per player))?\s*(?:plus|\+|and|with)\s*(?:an?\s+)?(\d{1,2})\s*(?:seconds?|secs?)\b/gi;
  for (const re of [words, bare]) {
    for (const m of text.matchAll(re)) {
      const base = Number(m[1]);
      const inc = Number(m[2]);
      if (base < 1 || base > 180 || inc > 60) continue;
      const label = `${base}+${inc}`;
      if (!out.some((t) => t.label === label)) out.push({ label, category: categoryOfMinutes(base, inc) });
    }
  }
  return out;
}

/**
 * The category, only when the text settles it: explicit time controls that all fall in one category, or, with none
 * written, a title that says Blitz or Rapid(play). Mixed controls (a congress with a rapid and a standard section) and
 * anything else stay null, as the issue asks: there is no structured time-control field to trust.
 */
export function parseCategory(title: string, description: string): { category: Category | null; timeControl: string | null } {
  const controls = parseTimeControls(`${title} ${description}`);
  if (controls.length > 0) {
    const cats = new Set(controls.map((c) => c.category));
    return { category: cats.size === 1 ? controls[0].category : null, timeControl: controls.map((c) => c.label).join(', ') };
  }
  const t = title.toLowerCase();
  const blitz = /\bblitz\b/.test(t);
  const rapid = /\brapid(?:play)?\b/.test(t);
  if (blitz && !rapid) return { category: 'Blitz', timeControl: null };
  if (rapid && !blitz) return { category: 'Rapid', timeControl: null };
  return { category: null, timeControl: null };
}

/** One API event as a row, or the reason it is left out. */
export function ecfEventToRow(ev: EcfEvent): { row: EcfRow } | { skip: EcfSkipReason } {
  const slugs = (ev.categories ?? []).map((c) => c.slug);
  if (ev.is_virtual || slugs.includes('online')) return { skip: 'online' };
  if (isNotATournament(decodeEntities(ev.title), slugs)) return { skip: 'not-a-tournament' };
  if (ev.hide_from_listings) return { skip: 'hidden' };
  if (ev.status && ev.status !== 'publish') return { skip: 'not-published' };
  const start = (ev.start_date ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return { skip: 'no-date' };
  const endRaw = (ev.end_date ?? '').slice(0, 10);
  const end = /^\d{4}-\d{2}-\d{2}$/.test(endRaw) && endRaw >= start ? endRaw : start;

  const venue = venueOf(ev);
  const { country, country_code } = countryOf(venue);
  const name = decodeEntities(ev.title).replace(/\s+/g, ' ').trim();
  const description = plainText(ev.description);
  const { category, timeControl } = parseCategory(name, description);
  const lat = num(venue?.geo_lat);
  const lng = num(venue?.geo_lng);
  const organizer = (ev.organizer ?? []).map((o) => decodeEntities(o.organizer ?? '').trim()).find(Boolean) ?? null;
  const website = (ev.website ?? '').trim();

  return {
    row: {
      id: `${ECF_ID_PREFIX}${ev.id}`,
      name,
      start_date: start,
      end_date: end,
      city: decodeEntities(venue?.city ?? '').trim(),
      country,
      country_code,
      organizer,
      source_url: ev.url,
      external_link: /^https?:\/\//.test(website) ? website : null,
      lat: lat !== null && lng !== null ? lat : null,
      lng: lat !== null && lng !== null ? lng : null,
      fide_rated: slugs.includes('fide-rated'),
      category,
      rounds: parseRounds(`${name} ${description}`),
      time_control: timeControl,
    },
  };
}

/** The API URL for one page of upcoming events. */
export function ecfPageUrl(startDate: string, page: number, perPage = 50): string {
  return `${ECF_API}?start_date=${startDate}&per_page=${perPage}&page=${page}`;
}

/**
 * The calendar also carries club nights, camps, training days, meetings and simuls. TourneyRadar lists tournaments, so
 * those are left out: a meeting or a simul by its category, and an unrated event whose title says camp, club, training,
 * coaching or lessons. An unrated event that is a tournament (a schools championship) stays.
 */
export function isNotATournament(title: string, slugs: string[]): boolean {
  if (slugs.includes('meeting') || slugs.includes('simultaneous-display')) return true;
  const rated = slugs.includes('ecf-rated') || slugs.includes('fide-rated');
  return !rated && /\b(camps?|club|training|coaching|lessons?|workshop)\b/i.test(title);
}

const normalName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The same event listed twice on the ECF calendar: identical name and start date. Looser matching is wrong here, since
 * the calendar lists a club's standard and rapid nights, or a rapid and a blitz on one day, as separate events with
 * near-identical names.
 */
export function dedupeEcfBatch<T extends { name: string; start_date: string }>(rows: T[]): { rows: T[]; merged: number } {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of rows) {
    const key = `${r.start_date}|${normalName(r.name)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return { rows: out, merged: rows.length - out.length };
}

// Words that say what kind of event it is, not which one, so sharing them proves nothing.
const GENERIC = new Set(
  ('chess club congress open rapid rapidplay blitz fide ecf rated classical standard standardplay tournament tournaments ' +
    'championship championships junior juniors the and for christmas festival grand prix memorial annual weekend season ' +
    'league event round robin edition section sections play allegro winter summer spring autumn new year day cup ' +
    'international online finals final open u21 u18 u16 u14 u12 u10 u8 jan january feb february march april may june july ' +
    'august september october november december league')
    .split(' '),
);

/** The words in a name that identify an event: four letters or more, not generic, not a number or a rating band. */
export function distinctiveWords(name: string): Set<string> {
  return new Set(
    normalName(name)
      .split(' ')
      .filter((w) => w.length >= 4 && !GENERIC.has(w) && !/^\d+$/.test(w) && !/^u\d+$/.test(w)),
  );
}

function kinds(name: string): Set<string> {
  const n = normalName(name);
  const k = new Set<string>();
  if (/\bblitz\b/.test(n)) k.add('blitz');
  if (/\brapid(play)?\b/.test(n)) k.add('rapid');
  if (/\b(standard(play)?|classical)\b/.test(n)) k.add('standard');
  return k;
}

export interface StoredEvent {
  id: string;
  name: string;
  start_date: string;
  lat?: number | null;
  lng?: number | null;
}

/**
 * True when an ECF event is already listed from another source (Chess-Results). lib/dedup.ts's score is tuned for two
 * Chess-Results pages of one event; across sources it misses most matches, because Chess-Results lists a congress as one
 * row per section ("Southall Congress 261212 U1900") where the ECF lists the congress once ("Southall FIDE Congress").
 * So: the same start date, a shared identifying word, no clash of event kind (a blitz is not the rapid on the same day),
 * and, when both have coordinates, within 25 km.
 */
export function matchesStoredEvent(row: StoredEvent, stored: StoredEvent): boolean {
  if (row.start_date !== stored.start_date) return false;
  const a = distinctiveWords(row.name);
  const b = distinctiveWords(stored.name);
  if (![...a].some((w) => b.has(w))) return false;
  const ka = kinds(row.name);
  const kb = kinds(stored.name);
  if (ka.size > 0 && kb.size > 0 && ![...ka].some((k) => kb.has(k))) return false;
  if (row.lat != null && row.lng != null && stored.lat != null && stored.lng != null) {
    if (haversineKm({ lat: row.lat, lng: row.lng }, { lat: stored.lat, lng: stored.lng }) > 25) return false;
  }
  return true;
}
