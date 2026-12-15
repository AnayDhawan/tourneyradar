// English Chess Federation calendar ingestion (#293). The second source after Chess-Results.
//
//   npm run scrape:ecf -- --dry-run   list every event and what would be written, write nothing
//   npm run scrape:ecf                write new and changed rows
//
// One run is about five requests to the ECF's public Events Calendar API, two seconds apart, with a user agent that
// names the site. Online events are skipped. An event that is already listed from Chess-Results (same scoring as
// lib/dedup.ts, plus the cross-source match in lib/ecf.ts) is skipped so it is not shown twice. A row whose content has not changed is not written again, so a
// second run in a row changes nothing. Rows carry source = 'ecf' and link back to the ECF event page.
import * as fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { DUPLICATE_SCORE_THRESHOLD, pairScore, type DedupCandidate } from '../lib/dedup';
import { fetchDuplicateIds, fetchPublishedUpcoming, rowToCandidate } from '../lib/dedup-stored';
import { ECF_ID_PREFIX, ECF_SOURCE, dedupeEcfBatch, ecfEventToRow, ecfPageUrl, matchesStoredEvent, plainText, type EcfEvent, type EcfRow, type EcfSkipReason } from '../lib/ecf';
import { geocodeWithFallback } from '../lib/geocoding';
import { planFromRows } from '../lib/revalidation';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('Missing Supabase environment variables. Run with: npm run scrape:ecf');
  process.exit(1);
}
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

const DRY_RUN = process.argv.includes('--dry-run');
// Where to write the pages this run changed, for POST /api/revalidate (see lib/revalidation.ts).
const CHANGED_OUT = (() => {
  const i = process.argv.indexOf('--changed-out');
  return i !== -1 ? (process.argv[i + 1] ?? null) : null;
})();
const USER_AGENT = 'TourneyRadar/3.0 (+https://tourneyradar.vercel.app; weekly chess tournament directory sync)';
const PAGE_PAUSE_MS = 2000;
const MAX_PAGES = 20;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function log(status: 'success' | 'failed', message: string): Promise<void> {
  if (DRY_RUN) return;
  try {
    const now = new Date().toISOString();
    await supabase.from('scraper_logs').insert({ started_at: now, completed_at: now, status, message });
  } catch {
    // Logging must never stop the run.
  }
}

type EcfPage = { events: (EcfEvent & { description?: string })[]; total_pages?: number; total?: number };

async function fetchAllEvents(today: string): Promise<(EcfEvent & { description?: string })[]> {
  const events: (EcfEvent & { description?: string })[] = [];
  let pages = 1;
  for (let page = 1; page <= pages && page <= MAX_PAGES; page++) {
    if (page > 1) await sleep(PAGE_PAUSE_MS);
    const res = await fetch(ecfPageUrl(today, page), { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
    if (!res.ok) throw new Error(`page ${page}: HTTP ${res.status}`);
    const body = (await res.json()) as EcfPage;
    events.push(...(body.events ?? []));
    pages = body.total_pages ?? 1;
    console.log(`  page ${page}/${pages}: ${body.events?.length ?? 0} events`);
  }
  return events;
}

/** The columns written for one row. Same shape the Chess-Results scraper writes. */
function toDbRow(r: EcfRow, description: string) {
  return {
    id: r.id,
    name: r.name,
    date: r.start_date,
    end_date: r.end_date,
    location: r.city,
    city: r.city,
    state: r.country,
    country: r.country,
    country_code: r.country_code,
    time_control: r.time_control,
    rounds: r.rounds,
    organizer_name: r.organizer,
    source: ECF_SOURCE,
    source_url: r.source_url,
    external_link: r.external_link,
    lat: r.lat,
    lng: r.lng,
    status: 'published',
    category: r.category,
    format: /\bswiss\b/i.test(`${r.name} ${description}`) ? 'Swiss' : null,
    fide_rated: r.fide_rated,
    min_rating: null,
    max_rating: null,
  };
}
type DbRow = ReturnType<typeof toDbRow>;

const COMPARED: (keyof DbRow)[] = ['name', 'date', 'end_date', 'city', 'country', 'country_code', 'time_control', 'rounds', 'organizer_name', 'source_url', 'external_link', 'category', 'format', 'fide_rated', 'status'];

async function fetchStoredEcfRows(): Promise<Map<string, Record<string, unknown>>> {
  const out = new Map<string, Record<string, unknown>>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('tournaments')
      .select(['id', 'lat', 'lng', ...COMPARED].join(', '))
      .like('id', `${ECF_ID_PREFIX}%`)
      .order('id')
      .range(from, from + 999);
    if (error) throw new Error(`reading stored ecf rows: ${error.message}`);
    for (const row of (data ?? []) as unknown as Record<string, unknown>[]) out.set(row.id as string, row);
    if (!data || data.length < 1000) break;
  }
  return out;
}

function sameContent(next: DbRow, stored: Record<string, unknown>): boolean {
  const changed = COMPARED.filter((k) => (next[k] ?? null) !== (stored[k] ?? null));
  // Coordinates the feed does not have were geocoded on an earlier run; keep them rather than call it a change.
  if (next.lat !== null && (next.lat !== stored.lat || next.lng !== stored.lng)) changed.push('lat');
  return changed.length === 0;
}

async function main() {
  const today = new Date().toISOString().slice(0, 10);
  console.log(`\nECF calendar sync${DRY_RUN ? ' (dry run, nothing is written)' : ''}, events from ${today}\n`);

  let events: (EcfEvent & { description?: string })[];
  try {
    events = await fetchAllEvents(today);
  } catch (err) {
    console.error(`  Fetching the ECF calendar failed: ${errorMessage(err)}`);
    await log('failed', `[ecf] fetch: ${errorMessage(err)}`);
    process.exit(1);
  }

  const skipped: Record<EcfSkipReason, number> = { online: 0, hidden: 0, 'not-published': 0, 'no-date': 0, 'not-a-tournament': 0 };
  const rows: EcfRow[] = [];
  const descriptions = new Map<string, string>();
  for (const ev of events) {
    const r = ecfEventToRow(ev);
    if ('skip' in r) {
      skipped[r.skip]++;
      continue;
    }
    rows.push(r.row);
    descriptions.set(r.row.id, plainText(ev.description));
  }

  // The same event listed twice on the ECF calendar.
  const inBatch = dedupeEcfBatch(rows);
  // An event Chess-Results already gives us: keep that row, skip this one. Either the shared dedup score or the
  // cross-source match (a congress Chess-Results lists per section) is enough.
  const stored = (await fetchPublishedUpcoming(supabase)).filter((r) => !r.id.startsWith(ECF_ID_PREFIX)).map(rowToCandidate);
  const alreadyListed: { row: EcfRow; match: DedupCandidate; score: number }[] = [];
  const fresh: EcfRow[] = [];
  for (const row of inBatch.rows) {
    let found: { match: DedupCandidate; score: number } | null = null;
    for (const s of stored) {
      if (s.country_code !== row.country_code) continue;
      const score = pairScore(row, s);
      if (score >= DUPLICATE_SCORE_THRESHOLD || matchesStoredEvent(row, s)) {
        found = { match: s, score };
        break;
      }
    }
    if (found) alreadyListed.push({ row, ...found });
    else fresh.push(row);
  }

  const storedEcf = await fetchStoredEcfRows();
  let flagged = new Set<string>();
  try {
    flagged = await fetchDuplicateIds(supabase, fresh.map((r) => r.id));
  } catch (err) {
    console.error(`  Could not check for rows flagged as duplicates: ${errorMessage(err)}`);
  }

  const toWrite: DbRow[] = [];
  let unchanged = 0;
  let geocoded = 0;
  for (const row of fresh) {
    if (flagged.has(row.id)) continue;
    const next = toDbRow(row, descriptions.get(row.id) ?? '');
    const prev = storedEcf.get(row.id);
    if (prev && sameContent(next, prev)) {
      unchanged++;
      continue;
    }
    if (next.lat === null) {
      if (prev && prev.lat != null && prev.lng != null) {
        next.lat = prev.lat as number;
        next.lng = prev.lng as number;
      } else if (!DRY_RUN && row.city) {
        // No venue city: leave it off the map rather than drop a pin on the middle of the country.
        const hit = await geocodeWithFallback(row.city, row.country, row.country_code);
        if (hit) {
          next.lat = hit.lat;
          next.lng = hit.lng;
          geocoded++;
          // Nominatim asks for at most one request a second.
          if (hit.tier === 'nominatim' || hit.tier === 'google') await sleep(1100);
        }
      }
    }
    toWrite.push(next);
  }

  console.log(`\n  ${events.length} events fetched`);
  console.log(`  skipped: ${skipped.online} online, ${skipped['not-a-tournament']} not tournaments (camps, clubs, training), ${skipped.hidden} hidden, ${skipped['not-published']} not published, ${skipped['no-date']} without a date`);
  console.log(`  ${inBatch.merged} listed twice on the ECF calendar, merged`);
  console.log(`  ${alreadyListed.length} already listed from Chess-Results, skipped`);
  for (const d of alreadyListed) console.log(`    ${d.row.id} "${d.row.name}" = ${d.match.id} "${d.match.name}" (${d.score.toFixed(2)})`);
  console.log(`  ${unchanged} unchanged since the last run`);
  console.log(`  ${toWrite.length} to write (${toWrite.filter((r) => !storedEcf.has(r.id)).length} new)\n`);

  if (DRY_RUN) {
    for (const r of toWrite) {
      console.log(`    ${storedEcf.has(r.id) ? 'update' : 'new   '} ${r.id.padEnd(12)} ${r.date} ${String(r.category ?? '-').padEnd(9)} ${r.fide_rated ? 'FIDE ' : '     '}${(r.city || '(no city)').padEnd(22).slice(0, 22)} ${r.name}`);
    }
    console.log('\n  Dry run: nothing written.\n');
    return;
  }

  let saved = 0;
  const savedRows: DbRow[] = [];
  for (const r of toWrite) {
    const { error } = await supabase.from('tournaments').upsert({ ...r, scraped_at: new Date().toISOString() }, { onConflict: 'id' });
    if (error) await log('failed', `[ecf] upsert ${r.id}: ${error.message}`);
    else {
      saved++;
      savedRows.push(r);
    }
  }
  console.log(`  Saved ${saved}/${toWrite.length} (${geocoded} geocoded)\n`);
  if (CHANGED_OUT) {
    // Only the rows written above are new or changed; the rest were skipped as unchanged.
    const plan = planFromRows(savedRows.map((next) => ({ next })));
    fs.writeFileSync(CHANGED_OUT, JSON.stringify(plan));
    console.log(`  ${plan.ids.length} tournament page(s) changed, written to ${CHANGED_OUT}\n`);
  }
  // Same shape as the Chess-Results regions, so the status page lists ECF beside them.
  if (saved === toWrite.length) await log('success', `[region:ecf] success: ${saved} tournaments (${unchanged} unchanged, ${alreadyListed.length} already on Chess-Results, ${skipped.online} online skipped)`);
  else await log('failed', `[ecf] only ${saved} of ${toWrite.length} rows written`);
  if (saved < toWrite.length) process.exit(1);
}

main().catch(async (err) => {
  console.error(err);
  await log('failed', `[ecf] ${errorMessage(err)}`);
  process.exit(1);
});
