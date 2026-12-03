// One-off clean-ups over rows already stored in `tournaments`. The scraper guards stop new bad
// rows (implausible dates, #211; country-centroid geocodes, #212), but rows saved before those
// guards stay as they were until something rewrites them. These helpers find those rows; the
// scraper's --unpublish-implausible and --regeocode-centroids flags act on them.
import type { SupabaseClient } from '@supabase/supabase-js';

import { latestPlausibleStartDate } from './dates';
import { COUNTRY_COORDINATES, type TieredCoordinates } from './geocoding';

/**
 * Status for rows hidden because their start date cannot be right (a typo like 2926, or a
 * Bikram Sambat year like 2083). Like DUPLICATE_STATUS, `tournaments.status` is defined in the
 * Supabase dashboard, so confirm it allows this value before the first real run.
 */
export const INVALID_DATE_STATUS = 'invalid_date';

const PAGE_SIZE = 1000;

export interface ImplausibleRow {
  id: string;
  name: string;
  date: string;
  country_code: string | null;
}

/** Published rows whose start date is past the plausibility limit used when scraping. */
export async function fetchImplausibleRows(
  client: SupabaseClient,
  today: string,
): Promise<ImplausibleRow[]> {
  const { data, error } = await client
    .from('tournaments')
    .select('id, name, date, country_code')
    .eq('status', 'published')
    .gt('date', latestPlausibleStartDate(today))
    .order('date', { ascending: true })
    .limit(PAGE_SIZE);
  if (error) throw new Error(`fetchImplausibleRows: ${error.message}`);
  return (data ?? []) as ImplausibleRow[];
}

export interface CentroidRow {
  id: string;
  name: string;
  city: string | null;
  country: string | null;
  country_code: string | null;
  lat: number | null;
  lng: number | null;
}

/** Whether a row sits exactly on its country's fallback centroid, the sign of a failed geocode. */
export function isAtCountryCentroid(row: Pick<CentroidRow, 'country_code' | 'lat' | 'lng'>): boolean {
  if (!row.country_code || row.lat === null || row.lng === null) return false;
  const centroid = COUNTRY_COORDINATES[row.country_code];
  if (!centroid) return false;
  return Math.abs(row.lat - centroid.lat) < 1e-6 && Math.abs(row.lng - centroid.lng) < 1e-6;
}

/**
 * Whether a geocoder answer is really just the country. Google answers "TBD, Canada" or a
 * venue it cannot place with its own country centroid, which is a few metres off ours, so a
 * plain equality check would count it as fixed.
 */
export function isCountryLevelAnswer(countryCode: string | null, lat: number, lng: number): boolean {
  const centroid = countryCode ? COUNTRY_COORDINATES[countryCode] : undefined;
  if (!centroid) return false;
  return Math.abs(lat - centroid.lat) < 0.01 && Math.abs(lng - centroid.lng) < 0.01;
}

/** One lookup per distinct place: rows that share a city and country share a result. */
export function groupByLocation(rows: CentroidRow[]): Map<string, CentroidRow[]> {
  const groups = new Map<string, CentroidRow[]>();
  for (const row of rows) {
    const key = `${(row.city ?? '').trim().toLowerCase()}|${row.country_code ?? ''}`;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

/** Published upcoming rows, in a country with a centroid, that sit on that centroid. */
export async function fetchCentroidRows(
  client: SupabaseClient,
  today: string,
): Promise<CentroidRow[]> {
  const rows: CentroidRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await client
      .from('tournaments')
      .select('id, name, city, country, country_code, lat, lng')
      .eq('status', 'published')
      .gte('date', today)
      .in('country_code', Object.keys(COUNTRY_COORDINATES))
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`fetchCentroidRows: ${error.message}`);
    const page = (data ?? []) as CentroidRow[];
    rows.push(...page.filter(isAtCountryCentroid));
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------
// The clean-up runs themselves. They live here rather than in scripts/scrape.ts so that the row
// selection and the dry-run guarantee can be tested with a fake client (#277). The scraper passes
// its own Supabase client, console and scraper_logs writers in.

/** What a clean-up run needs from the outside world. */
export interface CleanupDeps {
  client: SupabaseClient;
  log: (line: string) => void;
  logError: (line: string) => void;
  /** Writes a success line to scraper_logs. */
  logCleanup: (message: string) => Promise<void>;
  /** Writes a failure line to scraper_logs. */
  logFailure: (source: string, reason: string) => Promise<void>;
}

export interface CleanupOptions {
  dryRun: boolean;
  /** YYYY-MM-DD, the day the run treats as today. */
  today: string;
  /** Most rows one run may unpublish; a bigger batch is refused for a human to check first. */
  maxUnpublish: number;
}

export interface ImplausibleResult {
  found: number;
  unpublished: number;
  refused: boolean;
}

/**
 * Unpublishes stored rows whose start date is past the plausibility limit (#211). The scrape
 * guard rejects these dates now, but rows saved before it stay listed as upcoming events. They
 * are hidden with INVALID_DATE_STATUS, never deleted. With dryRun it only prints them.
 */
export async function unpublishImplausibleRows(
  deps: CleanupDeps,
  { dryRun, today, maxUnpublish }: CleanupOptions,
): Promise<ImplausibleResult> {
  const rows = await fetchImplausibleRows(deps.client, today);
  deps.log(`  Stored rows with an implausible start date: ${rows.length}`);
  for (const r of rows) deps.log(`      ${r.id} ${r.date} ${r.country_code ?? '??'} "${r.name}"`);
  if (rows.length === 0) return { found: 0, unpublished: 0, refused: false };
  if (dryRun) {
    deps.log('  Dry run: nothing was changed');
    return { found: rows.length, unpublished: 0, refused: false };
  }
  if (rows.length > maxUnpublish) {
    const reason = `refusing to unpublish ${rows.length} rows in one run (limit ${maxUnpublish}); run with --unpublish-implausible --dry-run and check them`;
    deps.logError(`  ${reason}`);
    await deps.logFailure('implausible-dates', reason);
    return { found: rows.length, unpublished: 0, refused: true };
  }

  const ids = rows.map(r => r.id);
  const { error } = await deps.client
    .from('tournaments')
    .update({ status: INVALID_DATE_STATUS })
    .in('id', ids)
    .eq('status', 'published');
  if (error) throw new Error(`could not set status "${INVALID_DATE_STATUS}": ${error.message}`);

  await deps.logCleanup(`[implausible-dates] unpublished ${ids.length} row(s): ${rows.map(r => `${r.id} (${r.date})`).join(', ')}`);
  deps.log(`  Unpublished ${ids.length} row(s)`);
  return { found: rows.length, unpublished: ids.length, refused: false };
}

/** Looks a place up; the scraper passes geocodeWithFallback. */
export type Geocoder = (city: string, country: string, countryCode?: string) => Promise<TieredCoordinates | null>;

export interface RegeocodeResult {
  rows: number;
  places: number;
  fixedRows: number;
  fixedPlaces: number;
  tiers: Record<string, number>;
}

/**
 * Re-geocodes stored upcoming rows that sit exactly on their country centroid (#212). Those were
 * saved when the chain fell straight to the centroid; it now tries Google and Nominatim first.
 * One lookup per distinct place. A row is only updated when the new answer is better than the
 * centroid. With dryRun it looks places up but writes nothing.
 */
export async function regeocodeCentroidRows(
  deps: CleanupDeps & { geocode: Geocoder },
  { dryRun, today }: Pick<CleanupOptions, 'dryRun' | 'today'>,
): Promise<RegeocodeResult> {
  const rows = await fetchCentroidRows(deps.client, today);
  const groups = groupByLocation(rows);
  deps.log(`  Upcoming rows on a country centroid: ${rows.length}, at ${groups.size} distinct place(s)`);

  let fixedRows = 0;
  let fixedPlaces = 0;
  const tiers: Record<string, number> = {};
  const count = (tier: string) => {
    tiers[tier] = (tiers[tier] ?? 0) + 1;
  };

  for (const group of groups.values()) {
    const sample = group[0];
    const where = `${sample.city}, ${sample.country_code}`;
    let coords: TieredCoordinates | null;
    try {
      coords = await deps.geocode(sample.city ?? '', sample.country ?? '', sample.country_code ?? undefined);
    } catch (err) {
      deps.logError(`      ${where}: lookup failed (${err instanceof Error ? err.message : String(err)})`);
      continue;
    }
    // No answer at all is its own case (#278): it used to fall through to a non-null
    // assertion. It is counted and logged as unresolved, and the rows are left as they are.
    if (!coords) {
      count('unresolved');
      deps.log(`      ${where}: no coordinates returned, left as is (${group.length} row(s))`);
      continue;
    }
    if (coords.tier === 'country_centroid' || isCountryLevelAnswer(sample.country_code, coords.lat, coords.lng)) {
      count('unresolved');
      deps.log(`      ${where}: still unresolved (${group.length} row(s))`);
      continue;
    }

    count(coords.tier);
    deps.log(`      ${where}: ${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)} via ${coords.tier} (${group.length} row(s))`);
    fixedPlaces++;
    fixedRows += group.length;
    if (dryRun) continue;

    const { error } = await deps.client
      .from('tournaments')
      .update({ lat: coords.lat, lng: coords.lng })
      .in('id', group.map(r => r.id));
    if (error) throw new Error(`could not update coordinates: ${error.message}`);
  }

  const summary = `${fixedRows} row(s) at ${fixedPlaces} of ${groups.size} place(s) resolved; tiers ${JSON.stringify(tiers)}`;
  if (dryRun) {
    deps.log(`  Dry run: ${summary}. Nothing was changed`);
  } else {
    await deps.logCleanup(`[regeocode] ${summary}`);
    deps.log(`  Updated ${summary}`);
  }
  return { rows: rows.length, places: groups.size, fixedRows, fixedPlaces, tiers };
}

/** The scraper's maintenance modes. Each one replaces a scrape run. */
export const CLEANUP_FLAGS = ['--unpublish-implausible', '--regeocode-centroids', '--dedup-stored'] as const;
export type CleanupFlag = (typeof CLEANUP_FLAGS)[number];

/**
 * Which maintenance mode the arguments ask for. Before #276, passing two of them ran only the
 * first and dropped the other without a word; now that is an error naming both, so the operator
 * runs them one after another.
 */
export function cleanupModeFromArgs(argv: readonly string[]): { mode: CleanupFlag | null; error?: string } {
  const asked = CLEANUP_FLAGS.filter(flag => argv.includes(flag));
  if (asked.length > 1) {
    return {
      mode: null,
      error: `${asked.join(' and ')} cannot run together: each one is a separate run. Run them one after another.`,
    };
  }
  return { mode: asked[0] ?? null };
}
