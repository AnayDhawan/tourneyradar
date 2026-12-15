import puppeteer, { Browser, Page } from 'puppeteer';
import { createClient } from '@supabase/supabase-js';
import { countryNameToCode } from '../lib/countryMap';
import { dedupeTournaments, DuplicateGroup } from '../lib/dedup';
import {
  DUPLICATE_STATUS,
  MAX_UNPUBLISH_PER_RUN,
  classifyGroups,
  droppedIds,
  fetchDuplicateIds,
  fetchPublishedUpcoming,
  findStoredDuplicates,
} from '../lib/dedup-stored';
import {
  UPCOMING_WINDOWS,
  fedListingUrl,
  isSaturated,
  regionFilterIds,
  type UpcomingWindow,
} from '../lib/fed-listing';
import { geocodeWithFallback, GeocodeTier, TieredCoordinates } from '../lib/geocoding';
import { placeColumns, splitLocation } from '../lib/location';
import { fetchStoredRows, mergePlans, planFromRows, type ChangedEntry } from '../lib/revalidation';
import { isPlausibleStartDate } from '../lib/dates';
import { fetchKnownTournaments, selectLinksToScrape, REFRESH_AFTER_DAYS } from '../lib/known-ids';
import {
  cleanupModeFromArgs,
  regeocodeCentroidRows,
  unpublishImplausibleRows,
  type CleanupDeps,
} from '../lib/stored-cleanup';
import fs from 'fs';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('Missing Supabase environment variables.');
  console.error('Run with: npm run scrape');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// ========== FAILURE LOGGING ==========
// Records scraper failures to the `scraper_logs` table instead of swallowing
// them, so failures are visible without digging through console output.
async function logScraperFailure(source: string, reason: string): Promise<void> {
  try {
    await supabase.from('scraper_logs').insert({
      started_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
      status: 'failed',
      message: `[${source}] ${reason}`,
    });
  } catch {
    // Logging must never crash the scraper itself.
  }
}

// Records a completed run so the status page can show per-region freshness.
// The region and row count ride in `message` because `scraper_logs` has no
// dedicated columns for them (schema is dashboard-created, see supabase/README).
async function logScraperSuccess(region: string, rowsWritten: number): Promise<void> {
  try {
    await supabase.from('scraper_logs').insert({
      started_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
      status: 'success',
      message: `[region:${region}] success: ${rowsWritten} tournaments`,
    });
  } catch {
    // Logging must never crash the scraper itself.
  }
}

// Records a dedup pass so how many cross-federation duplicates got merged
// (and which tournaments were involved) is visible without digging through
// CI logs. Same insert shape as logScraperSuccess/logScraperFailure.
async function logDedupSummary(mergedCount: number, groups: DuplicateGroup[]): Promise<void> {
  if (mergedCount === 0) return;
  try {
    const detail = groups
      .map(g => `${g.keep.id} kept over ${g.drop.map(d => d.id).join('+')} (score ${g.score.toFixed(2)})`)
      .join('; ');
    await supabase.from('scraper_logs').insert({
      started_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
      status: 'success',
      message: `[dedup] merged ${mergedCount} duplicate tournament(s): ${detail}`,
    });
  } catch {
    // Logging must never crash the scraper itself.
  }
}

// Compares the published upcoming rows already in the table, which the in-batch dedup never
// sees (a copy from an earlier run is compared with nothing), and unpublishes the dropped
// copies instead of deleting them. With dryRun it only prints the groups and their scores.
// Each id it unpublishes is also pushed onto `flippedOut`, so the caller can expire those pages.
async function dedupStoredRows(dryRun: boolean, flippedOut?: string[]): Promise<void> {
  const rows = await fetchPublishedUpcoming(supabase);
  const { exact: groups, review } = classifyGroups(findStoredDuplicates(rows), rows);
  const ids = droppedIds(groups);

  console.log(
    `  Stored rows: ${rows.length} published upcoming, ${groups.length} exact-copy group(s) (${ids.length} surplus row(s)), ${review.length} similar group(s) left for review`,
  );
  for (const g of groups) {
    console.log(
      `      exact copy: keep ${g.keep.id} ("${g.keep.name}", ${g.keep.start_date}) over ${g.drop.map(d => d.id).join(', ')} [score ${g.score.toFixed(2)}]`,
    );
  }
  if (dryRun) {
    for (const g of review) {
      console.log(
        `      review only: ${g.keep.id} ("${g.keep.name}", ${g.keep.start_date}) similar to ${g.drop.map(d => d.id).join(', ')} [score ${g.score.toFixed(2)}]`,
      );
    }
  }
  if (ids.length === 0) return;
  if (dryRun) {
    console.log('  Dry run: nothing was changed');
    return;
  }
  if (ids.length > MAX_UNPUBLISH_PER_RUN) {
    // A match this large is more likely a scoring problem than a clean-up. Look at it first.
    const reason = `refusing to unpublish ${ids.length} stored rows in one run (limit ${MAX_UNPUBLISH_PER_RUN}); run with --dedup-stored --dry-run and check the groups`;
    console.error(`  ${reason}`);
    await logScraperFailure('dedup', reason);
    return;
  }

  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const { error } = await supabase
      .from('tournaments')
      .update({ status: DUPLICATE_STATUS })
      .in('id', chunk)
      .eq('status', 'published');
    if (error) throw new Error(`could not set status "${DUPLICATE_STATUS}": ${error.message}`);
    flippedOut?.push(...chunk);
  }

  const detail = groups
    .map(g => `${g.keep.id} kept over ${g.drop.map(d => d.id).join('+')} (score ${g.score.toFixed(2)})`)
    .join('; ');
  try {
    await supabase.from('scraper_logs').insert({
      started_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
      status: 'success',
      message: `[dedup] unpublished ${ids.length} stored duplicate tournament(s): ${detail}`,
    });
  } catch {
    // Logging must never crash the scraper itself.
  }
  console.log(`  Unpublished ${ids.length} stored duplicate(s)`);
}

async function logCleanup(message: string): Promise<void> {
  try {
    await supabase.from('scraper_logs').insert({
      started_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
      status: 'success',
      message,
    });
  } catch {
    // Logging must never crash the scraper itself.
  }
}

// The implausible-date and centroid clean-ups live in lib/stored-cleanup.ts (tested there);
// these are the scraper's own client and log writers they run with.
function cleanupDeps(): CleanupDeps {
  return {
    client: supabase,
    log: line => console.log(line),
    logError: line => console.error(line),
    logCleanup,
    logFailure: logScraperFailure,
  };
}

// Never lets a clean-up problem fail a scrape that already saved its data.
async function dedupStoredRowsSafely(flippedOut?: string[]): Promise<void> {
  try {
    await dedupStoredRows(false, flippedOut);
  } catch (err) {
    console.error(`  Stored-row dedup failed: ${errorMessage(err)}`);
    await logScraperFailure('dedup', errorMessage(err));
  }
}

// Records a successful per-federation link-collection pass so the
// observability dashboard can compute a per-federation success rate, not
// just a per-region rollup. Mirrors the existing `getLinks:${fed}` failure
// tag emitted by `logScraperFailure` in `getLinks` below.
async function logFedSuccess(fed: string, linksFound: number): Promise<void> {
  try {
    await supabase.from('scraper_logs').insert({
      started_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
      status: 'success',
      message: `[fed:${fed}] success: ${linksFound} tournaments found`,
    });
  } catch {
    // Logging must never crash the scraper itself.
  }
}

// Records how the geocoding fallback chain (lib/geocoding.ts) resolved
// addresses this run: how many hit the free hardcoded tiers vs. degraded to
// the paid Google Maps API vs. degraded further to rate-limited Nominatim.
// Logged with status 'completed' (not 'success'/'failed') so it never gets
// counted by the existing per-region/per-federation success-rate logic.
async function logGeocodeTierSummary(tiers: Record<GeocodeTier | 'unresolved', number>): Promise<void> {
  try {
    await supabase.from('scraper_logs').insert({
      started_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
      status: 'completed',
      message:
        `[geocode_tier] city_table:${tiers.city_table} country_centroid:${tiers.country_centroid} ` +
        `google:${tiers.google} nominatim:${tiers.nominatim} unresolved:${tiers.unresolved}`,
    });
  } catch {
    // Logging must never crash the scraper itself.
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

interface ScrapedTournament {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  city: string;
  /** The whole Chess-Results Location line, '' when it is only the place name. Geocoder input. */
  address: string;
  /** Indian state and locality, set by the geocoder when it resolves them. */
  state?: string;
  locality?: string;
  country: string;
  country_code: string;
  time_control: string;
  rating_calculation: string;
  rounds: number | null;
  organizer: string | null;
  source_url: string;
  external_link: string | null;
  lat: number | null;
  lng: number | null;
  min_rating: number | null;
  max_rating: number | null;
}

// ========== DATE PARSING ==========
function parseDate(str: string): { start: string; end: string } | null {
  if (!str) return null;
  const range = str.match(/(\d{4}\/\d{2}\/\d{2})\s*to\s*(\d{4}\/\d{2}\/\d{2})/);
  if (range) return { start: range[1].replace(/\//g, '-'), end: range[2].replace(/\//g, '-') };
  const single = str.match(/(\d{4}\/\d{2}\/\d{2})/);
  if (single) { const d = single[1].replace(/\//g, '-'); return { start: d, end: d }; }
  return null;
}

// ========== CATEGORY DETECTION ==========
// Derive category from chess-results' own time_control marker
// ("Time control (Standard)" / "(Rapid)" / "(Blitz)"), scraped verbatim
// off the tournament detail page. No guessing: no marker means null.
function detectCategoryFromTimeControl(tc: string): 'Classical' | 'Rapid' | 'Blitz' | null {
  const text = tc || '';
  // Two real chess-results formats, confirmed by hand against live pages
  // during the item-6 spike (2026-09-18): most tournaments carry the marker
  // in the label itself ("Time control (Standard)"), but a second template
  // puts it as a value prefix instead ("Time control Standard: 90min...",
  // no parens). Both are chess-results stating its own classification, so
  // both count; a third, genuinely unclassified case (a raw time spec with
  // neither format, e.g. "40/90min+30s Fischer Rest/30 min+30s") still
  // correctly falls through to null.
  const m =
    text.match(/Time control\s*\((Standard|Rapid|Blitz)\)/i) ||
    text.match(/\b(Standard|Rapid|Blitz)\s*:/i);
  if (!m) return null;
  const label = m[1].toLowerCase();
  if (label === 'standard') return 'Classical';
  if (label === 'blitz') return 'Blitz';
  return 'Rapid';
}

// ========== FIDE RATING DETECTION ==========
// Derive from chess-results' own "Rating calculation" field, scraped verbatim
// off the tournament detail page (e.g. "Rating national, Rating international",
// "Rating national", or "-" for unrated). No guessing from the name: FIDE-rated
// means the page itself says "international".
function detectFideRatedFromRatingCalculation(rc: string): boolean {
  return /international/i.test(rc || '');
}

// ========== RATING RESTRICTION DETECTION ==========
// Parses rating restrictions out of tournament names, e.g. "Open U1600",
// "Under 1600", "1400-1800", "Elo < 1600". Returns { min_rating, max_rating }
// when parseable, 'unparseable' when restriction-like text is present but
// unrecognised (the caller logs it so it is not silently dropped), or null
// when no restriction is stated.
function parseRatingRestriction(
  text: string
): { min_rating: number | null; max_rating: number | null } | 'unparseable' | null {
  const t = (text || '').trim();
  if (!t) return null;

  // Range: "1400-1800", "1400 – 1800", "1400 to 1800"
  const range = t.match(/(\d{3,4})\s*(?:-|–|—|to)\s*(\d{3,4})/i);
  if (range) {
    return {
      min_rating: parseInt(range[1], 10),
      max_rating: parseInt(range[2], 10),
    };
  }

  // Upper bound: "U1600", "U-1600", "Under 1600", "Below 1600", "Elo < 1600", "<1600"
  const upper = t.match(/(?:^|[^a-z])(?:u\s*-?\s*|under\s*|below\s*|(?:elo\s*)?[<]\s*)(\d{3,4})\b/i);
  if (upper) return { min_rating: null, max_rating: parseInt(upper[1], 10) };

  // Lower bound: "Over 1800", ">1800", "1800+"
  const lower = t.match(/(?:^|[^a-z])(?:over\s*|(?:elo\s*)?[>]\s*)(\d{3,4})\b|(\d{3,4})\s*\+/i);
  if (lower) return { min_rating: parseInt(lower[1] || lower[2], 10), max_rating: null };

  // Restriction-like text present but unrecognised: surface it instead of
  // silently dropping it. Keyword must sit near a 3-4 digit number so plain
  // names like "FIDE Rated 2025" are not mistaken for restrictions.
  if (/\b(?:u\s*-?\s*\d|under\b|below\b|over\b|elo\b|rating\s*limit|[<>])[^0-9]{0,12}\d{3,4}/i.test(t)) {
    return 'unparseable';
  }

  return null;
}

// ========== COUNTRY CODES ==========
const COUNTRY_CODES: Record<string, string> = {
  // Europe
  'GER': 'DE', 'FRA': 'FR', 'ESP': 'ES', 'ENG': 'GB', 'ITA': 'IT',
  'POL': 'PL', 'NED': 'NL', 'RUS': 'RU', 'UKR': 'UA', 'AUT': 'AT',
  'SUI': 'CH', 'CZE': 'CZ', 'HUN': 'HU', 'SWE': 'SE', 'NOR': 'NO',
  'DEN': 'DK', 'FIN': 'FI', 'BEL': 'BE', 'POR': 'PT', 'GRE': 'GR',
  'TUR': 'TR', 'SRB': 'RS', 'CRO': 'HR', 'SLO': 'SI', 'SVK': 'SK',
  'ROU': 'RO', 'BUL': 'BG', 'GEO': 'GE', 'ARM': 'AM', 'AZE': 'AZ',
  'LTU': 'LT', 'LAT': 'LV', 'EST': 'EE', 'BLR': 'BY', 'MDA': 'MD',
  'MKD': 'MK', 'BIH': 'BA', 'MNE': 'ME', 'ALB': 'AL', 'ISL': 'IS',
  'IRL': 'IE', 'SCO': 'GB', 'WLS': 'GB',
  
  // Americas
  'USA': 'US', 'CAN': 'CA', 'MEX': 'MX', 'ARG': 'AR', 'BRA': 'BR',
  'COL': 'CO', 'PER': 'PE', 'CHI': 'CL', 'VEN': 'VE', 'ECU': 'EC',
  'URU': 'UY', 'PAR': 'PY', 'BOL': 'BO', 'CUB': 'CU', 'PUR': 'PR',
  'CRC': 'CR', 'PAN': 'PA', 'DOM': 'DO',
  
  // Asia
  'IND': 'IN', 'CHN': 'CN', 'JPN': 'JP', 'KOR': 'KR', 'PHI': 'PH',
  'INA': 'ID', 'VIE': 'VN', 'MAS': 'MY', 'SGP': 'SG', 'THA': 'TH',
  'MYA': 'MM', 'BAN': 'BD', 'SRI': 'LK', 'PAK': 'PK', 'IRI': 'IR',
  'IRQ': 'IQ', 'UAE': 'AE', 'KSA': 'SA', 'QAT': 'QA', 'KUW': 'KW',
  'BRN': 'BH', 'JOR': 'JO', 'LBN': 'LB', 'SYR': 'SY', 'UZB': 'UZ',
  'KAZ': 'KZ', 'MGL': 'MN',
  
  // Africa
  'RSA': 'ZA', 'EGY': 'EG', 'MAR': 'MA', 'TUN': 'TN', 'ALG': 'DZ',
  'NGR': 'NG', 'KEN': 'KE', 'UGA': 'UG', 'ZIM': 'ZW', 'ZAM': 'ZM',
  'BOT': 'BW', 'NAM': 'NA', 'GHA': 'GH', 'CIV': 'CI', 'SEN': 'SN',
  'CMR': 'CM', 'ANG': 'AO', 'ETH': 'ET',
  
  // Oceania
  'AUS': 'AU', 'NZL': 'NZ', 'FIJ': 'FJ',
  
  // Middle East
  'ISR': 'IL',

  // Additional Europe
  'CYP': 'CY', 'LUX': 'LU', 'MLT': 'MT', 'AND': 'AD', 'SMR': 'SM', 'FRO': 'FO',

  // Additional Asia
  'NEP': 'NP', 'AFG': 'AF', 'TKM': 'TM', 'KGZ': 'KG', 'TJK': 'TJ',
  'MDV': 'MV', 'BRU': 'BN', 'CAM': 'KH', 'LAO': 'LA',
  'YEM': 'YE', 'OMA': 'OM', 'PLE': 'PS',

  // Additional Africa
  'LBA': 'LY', 'SUD': 'SD', 'MLI': 'ML', 'BUR': 'BF', 'TOG': 'TG',
  'BEN': 'BJ', 'RWA': 'RW', 'MOZ': 'MZ', 'MAD': 'MG', 'MRI': 'MU',
  'SEY': 'SC', 'CPV': 'CV',

  // Additional Americas
  'TRI': 'TT', 'JAM': 'JM', 'BAR': 'BB', 'GUY': 'GY', 'SUR': 'SR',
  'HAI': 'HT', 'NCA': 'NI', 'ESA': 'SV', 'HON': 'HN', 'GUA': 'GT',
};

function getCountryCode(fed: string): string {
  const m = fed.match(/\(\s*([A-Z]{2,3})\s*\)/);
  if (!m) return 'XX';
  if (COUNTRY_CODES[m[1]]) return COUNTRY_CODES[m[1]];
  // Fallback: derive from the full country name
  return countryNameToCode(getCountryName(fed)) ?? 'XX';
}

function getCountryName(fed: string): string {
  return fed.replace(/\s*\([^)]*\)/, '').trim() || 'Unknown';
}

// ========== SCRAPE ONE TOURNAMENT ==========
async function scrapeTournament(browser: Browser, url: string): Promise<ScrapedTournament | null> {
  let page = null;
  try {
    page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36');
    
    const fullUrl = url.includes('turdet=') ? url : `${url}&turdet=YES`;
    await page.goto(fullUrl, { waitUntil: 'domcontentloaded', timeout: 12000 });
    await new Promise(r => setTimeout(r, 200));

    const data = await page.evaluate(() => {
      const result: Record<string, string> = {};
      
      document.querySelectorAll('h2').forEach(h2 => {
        const t = h2.textContent?.trim();
        if (t && t.length > 3 && !t.includes('Chess-Results') && !result.name) {
          result.name = t;
        }
      });
      
      // Row-scoped: chess-results' info table is `<tr><td>label</td><td>value</td></tr>`,
      // so read the value from the SAME row rather than the next <td> in page order.
      // The old page-wide index broke on pages where a nested table (e.g. the outer
      // wrapper around this table) shifted the flat td sequence out of alignment,
      // pulling in a blob of unrelated page text instead of the single value cell.
      document.querySelectorAll('tr').forEach(tr => {
        const cells = tr.querySelectorAll(':scope > td');
        if (cells.length < 2) return;
        const labelCell = cells[0];
        const label = labelCell.textContent?.trim().toLowerCase() || '';
        const value = cells[1].textContent?.trim() || '';
        if (label === 'federation' && !result.federation) result.federation = value;
        if (label === 'date' && !result.date) result.date = value;
        if (label === 'location' && !result.location) result.location = value;
        if ((label === 'organizer(s)' || label === 'organizer') && !result.organizer) result.organizer = value;
        // Anchored to the whole label, not a substring match: some tournament
        // pages wrap the real info table inside an outer two-column layout
        // (a sidebar column), which gives that outer <tr> two direct <td>
        // children too, so :scope > td alone doesn't exclude it. Its label
        // cell's textContent recursively includes the entire nested page,
        // which contains the words "time control" somewhere inside as a
        // substring, so a substring match picks up that blob instead of the
        // real row (found during the item-6 spike, 2026-09-18: e.g.
        // tnr1444493, tnr1493012). A real "time control" label is always
        // exactly that, optionally with a parenthetical marker, never a
        // multi-field blob, so require the whole label to match.
        if (/^time control(\s*\([^)]*\))?$/.test(label) && !result.timeControl) {
          // The "(Standard/Rapid/Blitz)" marker usually lives in the label
          // cell itself ("Time control (Standard)"), not the value cell
          // ("90+30"). Keep both either way.
          result.timeControl = `${labelCell.textContent?.trim() || ''} ${value}`.trim();
        }
        if (label === 'rating calculation' && !result.ratingCalculation) result.ratingCalculation = value;
        if (label === 'number of rounds' && !result.rounds) result.rounds = value;
      });
      
      document.querySelectorAll('a').forEach(a => {
        const href = a.getAttribute('href') || '';
        const text = a.textContent?.toLowerCase() || '';
        if ((text.includes('official homepage') || text.includes('organizer')) && 
            href.startsWith('http') && !href.includes('chess-results')) {
          result.externalLink = href;
        }
      });
      
      return result;
    });

    if (!data.name || !data.federation || !data.date) return null;
    const dates = parseDate(data.date);
    if (!dates) return null;
    
    const today = new Date().toISOString().split('T')[0];
    if (dates.start < today) return null;
    if (!isPlausibleStartDate(dates.start, today)) {
      await logScraperFailure(
        `implausibleStartDate:${url}`,
        `Start date ${dates.start} is more than 2 years after ${today}`
      );
      return null;
    }

    const idMatch = url.match(/tnr(\d+)/);
    if (!idMatch) return null;

    const rating = parseRatingRestriction(data.name);
    if (rating === 'unparseable') {
      await logScraperFailure(
        `ratingRestriction:${url}`,
        `Unrecognised rating restriction in tournament name: "${data.name}"`
      );
    }
    const min_rating = rating === 'unparseable' || rating === null ? null : rating.min_rating;
    const max_rating = rating === 'unparseable' || rating === null ? null : rating.max_rating;

    const countryCode = getCountryCode(data.federation);
    const country = getCountryName(data.federation);
    const { city, address } = splitLocation(data.location, country);

    return {
      id: `cr_${idMatch[1]}`,
      name: data.name,
      start_date: dates.start,
      end_date: dates.end,
      city,
      address,
      country,
      country_code: countryCode,
      time_control: data.timeControl || '',
      rating_calculation: data.ratingCalculation || '',
      rounds: data.rounds ? parseInt(data.rounds) : null,
      organizer: data.organizer || null,
      source_url: url.split('&turdet')[0],
      external_link: data.externalLink || null,
      lat: null,
      lng: null,
      min_rating,
      max_rating
    };
  } catch (err) {
    await logScraperFailure(`scrapeTournament:${url}`, errorMessage(err));
    return null;
  } finally {
    if (page) try { await page.close(); } catch {}
  }
}

// ========== GET LINKS ==========
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function readTnrLinks(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    document.querySelectorAll('a[href*="tnr"]').forEach(a => {
      let href = a.getAttribute('href') || '';
      if (!href.startsWith('http')) href = `https://chess-results.com/${href.replace(/^\//, '')}`;
      if (!href.includes('lan=')) href += href.includes('?') ? '&lan=1' : '?lan=1';
      found.push(href);
    });
    return [...new Set(found)];
  });
}

// Switches the listing to one of the time windows (combo_tur_sel) by firing the same
// ASP.NET postback the page's own onchange handler does, then waits for the reload.
async function selectWindow(page: Page, value: UpcomingWindow): Promise<void> {
  await page.select('#combo_tur_sel', value);
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 20000 }),
    // The postback navigates away mid-evaluate, so the evaluate itself rejects. That is expected.
    page
      .evaluate(() => (window as unknown as { __doPostBack: (target: string, arg: string) => void }).__doPostBack('combo_sel', ''))
      .catch(() => {}),
  ]);
  const selected = await page.$eval('#combo_tur_sel', el => (el as HTMLSelectElement).value);
  if (selected !== value) throw new Error(`time window ${value} did not stick (page shows ${selected})`);
}

// One listing page, optionally narrowed to a region and a time window.
async function readListing(page: Page, fed: string, windowId: UpcomingWindow, regionId?: number): Promise<string[]> {
  await page.goto(fedListingUrl(fed, regionId), { waitUntil: 'domcontentloaded', timeout: 15000 });
  await selectWindow(page, windowId);
  return readTnrLinks(page);
}

// The default listing is capped at 50 rows, newest upload first (see lib/fed-listing.ts), so a
// busy federation shows only events that are already running. When it comes back full, also
// read the two "not started yet" windows, and split those by region where the federation has a
// verified region filter.
async function getLinks(browser: Browser, fed: string): Promise<string[]> {
  let page: Page | null = null;
  try {
    page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0');
    await page.goto(fedListingUrl(fed), { waitUntil: 'domcontentloaded', timeout: 15000 });

    const found = new Set(await readTnrLinks(page));
    const defaultCount = found.size;

    if (isSaturated(defaultCount)) {
      const regionIds = regionFilterIds(fed);
      for (const windowId of UPCOMING_WINDOWS) {
        try {
          await sleep(SCRAPER_CONFIG.delayBetweenRequests);
          const windowLinks = await readListing(page, fed, windowId);
          windowLinks.forEach(l => found.add(l));
          if (!isSaturated(windowLinks.length)) continue;

          if (regionIds.length === 0) {
            console.warn(`\n    ${fed}: window ${windowId} is full (${windowLinks.length}) and has no region filter, later events are missed`);
            continue;
          }
          for (const regionId of regionIds) {
            await sleep(SCRAPER_CONFIG.delayBetweenRequests);
            const cell = await readListing(page, fed, windowId, regionId);
            cell.forEach(l => found.add(l));
            if (isSaturated(cell.length)) {
              console.warn(`\n    ${fed}: window ${windowId}, region ${regionId} is full (${cell.length}), later events are missed`);
            }
          }
        } catch (err) {
          // Keep what the other windows found; one bad page must not drop the whole federation.
          await logScraperFailure(`getLinks:${fed}:window${windowId}`, errorMessage(err));
        }
      }
    }

    const links = [...found];
    await logFedSuccess(fed, links.length);
    if (links.length > defaultCount) {
      process.stdout.write(`[default ${defaultCount}, +${links.length - defaultCount} from upcoming windows] `);
    }
    return links;
  } catch (err) {
    await logScraperFailure(`getLinks:${fed}`, errorMessage(err));
    return [];
  } finally {
    if (page) try { await page.close(); } catch {}
  }
}

// ========== SCRAPER CONFIGURATION ==========
const SCRAPER_CONFIG = {
  // Top 10 chess countries - prioritize these
  top10: ['IND', 'RUS', 'USA', 'GER', 'CHN', 'FRA', 'ESP', 'NED', 'ENG', 'POL'],
  
  // Target tournament counts
  targets: {
    top10: 100,    // 100 tournaments per top 10 country
    tier2: 50,     // 50 tournaments per tier 2 country
    others: 25,    // 25 tournaments per other country
  },
  
  // Tier 2 countries (strong chess nations)
  tier2: [
    'ITA', 'AUT', 'SUI', 'CZE', 'HUN', 'SWE', 'NOR', 'DEN', 'UKR',
    'ARG', 'BRA', 'AUS', 'ISR', 'TUR', 'GRE', 'SRB', 'CRO', 'ROU',
  ],
  
  // Maximum total tournaments to scrape
  maxTotal: 2000,
  
  // Pause between federation requests. The scraper is sequential on purpose:
  // Chess-Results throttles, and one page at a time with a delay is what keeps
  // a full run from being cut off partway.
  delayBetweenRequests: 150,
};

// ========== ARG PARSING ==========
function getArg(flag: string): string | null {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

// ========== REGIONAL FEDERATION MAP ==========
const REGION_MAP: Record<string, string[]> = {
  'europe-west': [
    'GER', 'FRA', 'ESP', 'ENG', 'NED', 'ITA', 'AUT', 'SUI', 'SWE', 'NOR', 'DEN',
    'FIN', 'BEL', 'POR', 'ISL', 'IRL', 'SCO', 'WLS', 'LUX', 'MLT', 'AND', 'SMR', 'FRO', 'CYP',
  ],
  'europe-east': [
    'RUS', 'POL', 'CZE', 'HUN', 'UKR', 'TUR', 'GRE', 'SRB', 'CRO', 'ROU',
    'SLO', 'SVK', 'BUL', 'GEO', 'ARM', 'AZE', 'LTU', 'LAT', 'EST', 'BLR', 'MDA',
    'MKD', 'BIH', 'MNE', 'ALB',
  ],
  americas: [
    'USA', 'ARG', 'BRA',
    'CAN', 'MEX', 'COL', 'PER', 'CHI', 'VEN', 'ECU', 'URU', 'PAR', 'BOL', 'CUB', 'PUR', 'CRC', 'PAN', 'DOM',
    'TRI', 'JAM', 'BAR', 'GUY', 'SUR', 'HAI', 'NCA', 'ESA', 'HON', 'GUA',
  ],
  india: ['IND'],
  'east-asia': ['CHN', 'JPN', 'KOR', 'MGL'],
  'southeast-asia': ['PHI', 'INA', 'VIE', 'MAS', 'SGP', 'THA', 'MYA', 'BRU', 'CAM', 'LAO'],
  'south-asia': ['BAN', 'SRI', 'PAK', 'AFG', 'NEP', 'MDV'],
  'middle-east-central-asia': [
    'IRI', 'IRQ', 'UAE', 'KSA', 'QAT', 'KUW', 'BRN', 'JOR', 'LBN', 'SYR',
    'UZB', 'KAZ', 'TKM', 'KGZ', 'TJK', 'YEM', 'OMA', 'PLE',
  ],
  oceania: ['AUS', 'NZL', 'FIJ'],
  'africa-me': [
    'ISR',
    'RSA', 'EGY', 'MAR', 'TUN', 'ALG', 'NGR', 'KEN', 'UGA', 'ZIM', 'ZAM', 'BOT', 'NAM', 'GHA', 'CIV',
    'SEN', 'CMR', 'ANG', 'ETH', 'LBA', 'SUD', 'MLI', 'BUR', 'TOG', 'BEN', 'RWA', 'MOZ', 'MAD',
    'MRI', 'SEY', 'CPV',
  ],
};

// ========== PUSH TO SUPABASE ==========
// The columns a scrape writes for one tournament (scraped_at is added at upsert time).
function tournamentRow(t: ScrapedTournament) {
  return {
    id: t.id,
    name: t.name,
    date: t.start_date,
    end_date: t.end_date,
    ...placeColumns(t),
    country: t.country,
    country_code: t.country_code,
    time_control: t.time_control,
    rounds: t.rounds,
    organizer_name: t.organizer,
    source: 'chess-results',
    source_url: t.source_url,
    external_link: t.external_link,
    lat: t.lat,
    lng: t.lng,
    status: 'published',
    category: detectCategoryFromTimeControl(t.time_control),
    format: 'Swiss',
    fide_rated: detectFideRatedFromRatingCalculation(t.rating_calculation),
    min_rating: t.min_rating,
    max_rating: t.max_rating,
  };
}

// When `changed` is given, every saved row is also compared with what was stored before the
// upsert and pushed onto it, so the caller can tell /api/revalidate which pages to expire.
async function pushTournaments(tournaments: ScrapedTournament[], changed?: ChangedEntry[]): Promise<number> {
  let saved = 0;
  // The upsert below writes status 'published'. Rows an earlier run flagged as duplicates are
  // skipped so they are not re-published on every scrape.
  let flagged = new Set<string>();
  try {
    flagged = await fetchDuplicateIds(supabase, tournaments.map(t => t.id));
  } catch (err) {
    console.error(`  Could not check for flagged duplicates, pushing everything: ${errorMessage(err)}`);
  }
  if (flagged.size > 0) console.log(`  Skipping ${flagged.size} row(s) already flagged as duplicates`);

  const rows = tournaments.filter(t => !flagged.has(t.id)).map(tournamentRow);
  // With no stored copy a row counts as changed, so a failed read only costs extra page rewrites.
  let stored = new Map<string, Record<string, unknown>>();
  if (changed && rows.length > 0) {
    try {
      stored = await fetchStoredRows(supabase, rows.map(r => r.id), Object.keys(rows[0]));
    } catch (err) {
      console.error(`  Could not read the stored rows, treating every row as changed: ${errorMessage(err)}`);
    }
  }

  for (const t of tournaments) {
    if (flagged.has(t.id)) {
      // Counted as handled: callers fail the run when saved < pushed.
      saved++;
      continue;
    }
    const row = tournamentRow(t);
    const { error } = await supabase.from('tournaments').upsert({
      ...row,
      scraped_at: new Date().toISOString()
    }, { onConflict: 'id' });
    if (!error) {
      saved++;
      changed?.push({ next: row, stored: stored.get(row.id) });
    } else {
      await logScraperFailure(`pushTournaments:${t.id}`, error.message);
    }
  }
  return saved;
}

// ========== MAIN ==========
async function main() {
  const pushFrom = getArg('--push-from');
  const regionArg = getArg('--region');
  const outputArg = getArg('--output');
  // With --push-from: where to write the pages this run changed, for POST /api/revalidate.
  const changedOut = getArg('--changed-out');

  const cleanup = cleanupModeFromArgs(process.argv);
  if (cleanup.error) {
    console.error(`  ${cleanup.error}`);
    process.exitCode = 2;
    return;
  }
  const dryRun = process.argv.includes('--dry-run');
  const today = new Date().toISOString().slice(0, 10);

  if (cleanup.mode === '--unpublish-implausible') {
    try {
      await unpublishImplausibleRows(cleanupDeps(), { dryRun, today, maxUnpublish: MAX_UNPUBLISH_PER_RUN });
    } catch (err) {
      console.error(`  Implausible-date clean-up failed: ${errorMessage(err)}`);
      await logScraperFailure('implausible-dates', errorMessage(err));
      process.exitCode = 1;
    }
    return;
  }

  if (cleanup.mode === '--regeocode-centroids') {
    try {
      await regeocodeCentroidRows({ ...cleanupDeps(), geocode: geocodeWithFallback }, { dryRun, today });
    } catch (err) {
      console.error(`  Centroid re-geocode failed: ${errorMessage(err)}`);
      await logScraperFailure('regeocode', errorMessage(err));
      process.exitCode = 1;
    }
    return;
  }

  if (cleanup.mode === '--dedup-stored') {
    try {
      await dedupStoredRows(dryRun);
    } catch (err) {
      console.error(`  Stored-row dedup failed: ${errorMessage(err)}`);
      await logScraperFailure('dedup', errorMessage(err));
      process.exitCode = 1;
    }
    return;
  }

  if (pushFrom) {
    const data: ScrapedTournament[] = JSON.parse(fs.readFileSync(pushFrom, 'utf8'));
    console.log(`\n  Loaded ${data.length} merged tournaments from ${pushFrom}`);

    console.log('  Deduping across regions (name + date + location similarity)...');
    const { deduped, mergedCount, groups } = dedupeTournaments(data);
    if (mergedCount > 0) {
      console.log(`  Merged ${mergedCount} duplicate(s) found across ${groups.length} group(s):`);
      for (const g of groups) {
        console.log(`      kept ${g.keep.id} ("${g.keep.name}") over ${g.drop.map(d => d.id).join(', ')} [score ${g.score.toFixed(2)}]`);
      }
      await logDedupSummary(mergedCount, groups);
    } else {
      console.log('  No cross-region duplicates found');
    }

    console.log(`\n  Pushing ${deduped.length} tournaments to Supabase...`);
    const changedRows: ChangedEntry[] = [];
    const saved = await pushTournaments(deduped, changedOut ? changedRows : undefined);
    console.log(`  Saved ${saved}/${deduped.length}\n`);
    if (saved < deduped.length) {
      // Do not write the success row the freshness badge reads, and fail the CI job.
      await logScraperFailure('region:merged', `only ${saved} of ${deduped.length} tournaments saved`);
      console.error(`  ${deduped.length - saved} tournament(s) failed to save`);
      process.exitCode = 1;
      return;
    }
    await logScraperSuccess('merged', saved);
    const unpublished: string[] = [];
    await dedupStoredRowsSafely(unpublished);
    if (changedOut) {
      // The workflow sends this to /api/revalidate. A run that never reaches this line leaves no
      // file, and the workflow then expires every tournament page, the safe direction.
      const plan = mergePlans(planFromRows(changedRows), { ids: unpublished, countries: [] });
      fs.writeFileSync(changedOut, JSON.stringify(plan));
      console.log(`  ${plan.ids.length} tournament page(s) in ${plan.countries.length} country page(s) changed, written to ${changedOut}`);
    }
    return;
  }

  console.log('\n' + '═'.repeat(60));
  console.log('  TourneyRadar Scraper v9 - GLOBAL COVERAGE');
  console.log('═'.repeat(60));
  console.log('\n  Configuration:');
  console.log(`    Top 10 countries: ${SCRAPER_CONFIG.top10.length} (target: ${SCRAPER_CONFIG.targets.top10} each)`);
  console.log(`    Tier 2 countries: ${SCRAPER_CONFIG.tier2.length} (target: ${SCRAPER_CONFIG.targets.tier2} each)`);
  console.log(`    Maximum total: ${SCRAPER_CONFIG.maxTotal} tournaments`);
  console.log('    Smart category detection (Rapid default)\n');

  console.log('  Loading existing tournaments from DB...');
  const knownTournaments = await fetchKnownTournaments(supabase);
  console.log(`  Found ${knownTournaments.size} existing tournaments\n`);

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  });

  const tournaments: ScrapedTournament[] = [];
  const MAX = SCRAPER_CONFIG.maxTotal;

  try {
    console.log('Phase 1: Collecting links from federations...\n');
    
    // Prioritized federation list
    const feds = [
      // ========== TOP 10 PRIORITY ==========
      ...SCRAPER_CONFIG.top10,
      
      // ========== TIER 2 ==========
      ...SCRAPER_CONFIG.tier2,
      
      // ========== EUROPE ==========
      'FIN', 'BEL', 'POR', 'SLO', 'SVK', 'BUL',
      'GEO', 'ARM', 'AZE', 'LTU', 'LAT', 'EST', 'BLR', 'MDA', 'MKD',
      'BIH', 'MNE', 'ALB', 'ISL', 'IRL', 'SCO', 'WLS',
      'CYP', 'LUX', 'MLT', 'AND', 'SMR', 'FRO',
      
      // ========== AMERICAS ==========
      'CAN', 'MEX', 'COL', 'PER', 'CHI', 'VEN',
      'ECU', 'URU', 'PAR', 'BOL', 'CUB', 'PUR', 'CRC', 'PAN', 'DOM',
      'TRI', 'JAM', 'BAR', 'GUY', 'SUR', 'HAI', 'NCA', 'ESA', 'HON', 'GUA',
      
      // ========== ASIA ==========
      'JPN', 'KOR', 'PHI', 'INA', 'VIE', 'MAS', 'SGP',
      'THA', 'MYA', 'BAN', 'SRI', 'PAK', 'IRI', 'IRQ', 'UAE', 'KSA',
      'QAT', 'KUW', 'BRN', 'JOR', 'LBN', 'SYR', 'UZB', 'KAZ', 'MGL',
      'NEP', 'AFG', 'TKM', 'KGZ', 'TJK', 'MDV', 'BRU', 'CAM', 'LAO',
      'YEM', 'OMA', 'PLE',
      
      // ========== AFRICA ==========
      'RSA', 'EGY', 'MAR', 'TUN', 'ALG', 'NGR', 'KEN', 'UGA', 'ZIM',
      'ZAM', 'BOT', 'NAM', 'GHA', 'CIV', 'SEN', 'CMR', 'ANG', 'ETH',
      'LBA', 'SUD', 'MLI', 'BUR', 'TOG', 'BEN', 'RWA', 'MOZ', 'MAD',
      'MRI', 'SEY', 'CPV',
      
      // ========== OCEANIA ==========
      'NZL', 'FIJ',
    ];
    
    // Remove duplicates
    const uniqueFeds = [...new Set(feds)];

    // Filter to region if --region flag passed
    let activeFeds = uniqueFeds;
    if (regionArg) {
      const key = regionArg.toLowerCase();
      const regionSet = new Set(REGION_MAP[key] ?? []);
      if (!regionSet.size) {
        console.error(`Unknown region: ${regionArg}. Valid: ${Object.keys(REGION_MAP).join(', ')}`);
        process.exit(1);
      }
      activeFeds = uniqueFeds.filter(f => regionSet.has(f));
      console.log(`  Region: ${regionArg} (${activeFeds.length}/${uniqueFeds.length} federations)\n`);
    }

    const allLinks: string[] = [];

    for (const fed of activeFeds) {
      process.stdout.write(`  ${fed}... `);
      const links = await getLinks(browser, fed);
      console.log(`${links.length}`);
      allLinks.push(...links);
      await new Promise(r => setTimeout(r, SCRAPER_CONFIG.delayBetweenRequests));
    }

    const selection = selectLinksToScrape(allLinks, knownTournaments);
    const unique = selection.toScrape;

    console.log(`\n  Total unique: ${selection.total}`);
    console.log(`  Already in DB (skipped): ${selection.skipped}`);
    console.log(`  Known upcoming, last scraped over ${REFRESH_AFTER_DAYS} days ago (refresh): ${selection.refresh}`);
    console.log(`  New to check: ${selection.fresh}\n`);

    console.log('Phase 2: Scraping new tournaments...\n');
    
    for (let i = 0; i < unique.length && tournaments.length < MAX; i++) {
      process.stdout.write(`\r  ${i + 1}/${unique.length} checked, ${tournaments.length} valid`);
      const t = await scrapeTournament(browser, unique[i]);
      if (t) tournaments.push(t);
      await new Promise(r => setTimeout(r, 100));
    }

    console.log(`\n\n  Found ${tournaments.length} new tournaments\n`);

    if (tournaments.length > 0) {
      console.log('Phase 3: Geocoding...\n');
      const cache = new Map<string, TieredCoordinates | null>();
      const tierCounts: Record<GeocodeTier | 'unresolved', number> = {
        city_table: 0,
        country_centroid: 0,
        google: 0,
        nominatim: 0,
        unresolved: 0,
      };
      let geocoded = 0;

      for (let i = 0; i < tournaments.length; i++) {
        const t = tournaments[i];
        const key = `${t.city}|${t.address}|${t.country}|${t.country_code}`;

        if (!cache.has(key)) {
          let coords: TieredCoordinates | null = null;
          try {
            coords = await geocodeWithFallback(t.city, t.country, t.country_code, t.address);
          } catch (err) {
            await logScraperFailure(`geocode:${key}`, errorMessage(err));
          }
          cache.set(key, coords);
          if (coords) {
            geocoded++;
            tierCounts[coords.tier]++;
            // Only the two network-backed tiers need the request spacing.
            if (coords.tier === 'google' || coords.tier === 'nominatim') {
              await new Promise(r => setTimeout(r, 50));
            }
          } else {
            tierCounts.unresolved++;
          }
        }

        const coords = cache.get(key);
        if (coords) {
          t.lat = coords.lat;
          t.lng = coords.lng;
          t.state = coords.state;
          t.locality = coords.locality;
        }

        process.stdout.write(`\r  ${i + 1}/${tournaments.length}`);
      }

      console.log(`\n\n  Geocoded ${geocoded} unique locations\n`);
      console.log(
        `  Tiers: city_table=${tierCounts.city_table} country_centroid=${tierCounts.country_centroid} ` +
        `google=${tierCounts.google} nominatim=${tierCounts.nominatim} unresolved=${tierCounts.unresolved}\n`
      );
      await logGeocodeTierSummary(tierCounts);
    } else {
      console.log('Phase 3: Skipped (no tournaments to geocode)\n');
    }

    let saved = 0;
    if (outputArg) {
      console.log(`Phase 4: Writing to ${outputArg}...\n`);
      fs.writeFileSync(outputArg, JSON.stringify(tournaments, null, 2));
      saved = tournaments.length;
      console.log(`  Wrote ${saved} tournaments\n`);
    } else {
      console.log('Phase 4: Saving to database...\n');
      const { deduped, mergedCount, groups } = dedupeTournaments(tournaments);
      if (mergedCount > 0) {
        console.log(`  Dedup: merged ${mergedCount} duplicate(s) found across ${groups.length} group(s)`);
        await logDedupSummary(mergedCount, groups);
      }
      saved = await pushTournaments(deduped);
      console.log(`  Saved ${saved}/${deduped.length}\n`);
      await dedupStoredRowsSafely();
    }

    const withCoords = tournaments.filter(t => t.lat && t.lng).length;
    console.log('═'.repeat(60));
    console.log(`  DONE: ${saved} new tournaments added`);
    console.log(`  With map coordinates: ${withCoords}`);
    console.log('═'.repeat(60) + '\n');

    await logScraperSuccess(regionArg ?? 'all', saved);

  } finally {
    await browser.close();
  }
}

main().catch(async (err) => {
  console.error(err);
  await logScraperFailure('main', errorMessage(err));
  process.exit(1);
});
