import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

import { latestPlausibleStartDate } from './dates';
import { COUNTRY_COORDINATES, type TieredCoordinates } from './geocoding';
import {
  INVALID_DATE_STATUS,
  cleanupModeFromArgs,
  fetchCentroidRows,
  fetchImplausibleRows,
  regeocodeCentroidRows,
  unpublishImplausibleRows,
  type CentroidRow,
  type CleanupDeps,
} from './stored-cleanup';

type Step = { method: string; args: unknown[] };

// A stand-in for the Supabase query builder. Selects answer with the next fixture page;
// updates are recorded with their filters and change nothing, so a test can assert that a
// dry run never reaches them.
function fakeClient(pages: object[][]) {
  const selects: Step[][] = [];
  const updates: { table: string; payload: unknown; filters: Step[] }[] = [];
  let page = 0;

  function chain(onAwait: (steps: Step[]) => unknown) {
    const steps: Step[] = [];
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'gt', 'gte', 'in', 'order', 'limit', 'range']) {
      b[m] = (...args: unknown[]) => {
        steps.push({ method: m, args });
        return b;
      };
    }
    b.then = (resolve: (v: unknown) => void) => resolve(onAwait(steps));
    return b;
  }

  const client = {
    from: (table: string) => ({
      select: (...args: unknown[]) =>
        (chain(steps => {
          selects.push([{ method: 'from', args: [table] }, ...steps]);
          return { data: pages[page++] ?? [], error: null };
        }) as { select: (...a: unknown[]) => unknown }).select(...args),
      update: (payload: unknown) =>
        chain(steps => {
          updates.push({ table, payload, filters: steps });
          return { data: null, error: null };
        }),
    }),
  };
  return { client: client as unknown as SupabaseClient, selects, updates };
}

function deps(client: SupabaseClient) {
  const lines: string[] = [];
  const d: CleanupDeps = {
    client,
    log: line => lines.push(line),
    logError: line => lines.push(`ERR ${line}`),
    logCleanup: vi.fn(async () => {}),
    logFailure: vi.fn(async () => {}),
  };
  return { d, lines };
}

const DE = COUNTRY_COORDINATES.DE;
const centroidRow = (over: Partial<CentroidRow>): CentroidRow => ({
  id: 'cr_1',
  name: 'Open',
  city: 'Hamburg',
  country: 'Germany',
  country_code: 'DE',
  lat: DE.lat,
  lng: DE.lng,
  ...over,
});
const TODAY = '2026-12-03';

describe('fetchImplausibleRows', () => {
  it('selects published rows dated past the plausibility limit, oldest first', async () => {
    const rows = [{ id: 'a', name: 'Typo Open', date: '2926-10-03', country_code: 'IN' }];
    const { client, selects } = fakeClient([rows]);
    expect(await fetchImplausibleRows(client, TODAY)).toEqual(rows);
    expect(selects[0]).toEqual(
      expect.arrayContaining([
        { method: 'from', args: ['tournaments'] },
        { method: 'eq', args: ['status', 'published'] },
        { method: 'gt', args: ['date', latestPlausibleStartDate(TODAY)] },
        { method: 'order', args: ['date', { ascending: true }] },
      ]),
    );
  });
});

describe('fetchCentroidRows', () => {
  it('keeps only rows on their country centroid and pages through every result', async () => {
    const fullPage = Array.from({ length: 1000 }, (_, i) =>
      i % 250 === 0 ? centroidRow({ id: `c${i}` }) : centroidRow({ id: `r${i}`, lat: 53.55, lng: 9.99 }),
    );
    const lastPage = [centroidRow({ id: 'tail' }), centroidRow({ id: 'no-coords', lat: null, lng: null })];
    const { client, selects } = fakeClient([fullPage, lastPage]);

    const rows = await fetchCentroidRows(client, TODAY);

    expect(rows.map(r => r.id)).toEqual(['c0', 'c250', 'c500', 'c750', 'tail']);
    expect(selects).toHaveLength(2);
    expect(selects[0]).toContainEqual({ method: 'gte', args: ['date', TODAY] });
    expect(selects[0]).toContainEqual({ method: 'range', args: [0, 999] });
    expect(selects[1]).toContainEqual({ method: 'range', args: [1000, 1999] });
  });
});

describe('unpublishImplausibleRows', () => {
  const bad = [
    { id: 'a', name: 'A', date: '2926-10-03', country_code: 'IN' },
    { id: 'b', name: 'B', date: '2083-04-29', country_code: 'NP' },
  ];

  it('writes nothing in a dry run', async () => {
    const { client, updates } = fakeClient([bad]);
    const { d, lines } = deps(client);
    const result = await unpublishImplausibleRows(d, { dryRun: true, today: TODAY, maxUnpublish: 100 });
    expect(result).toEqual({ found: 2, unpublished: 0, refused: false });
    expect(updates).toEqual([]);
    expect(d.logCleanup).not.toHaveBeenCalled();
    expect(lines).toContain('  Dry run: nothing was changed');
  });

  it('hides the rows with the invalid-date status on a real run', async () => {
    const { client, updates } = fakeClient([bad]);
    const { d } = deps(client);
    const result = await unpublishImplausibleRows(d, { dryRun: false, today: TODAY, maxUnpublish: 100 });
    expect(result.unpublished).toBe(2);
    expect(updates).toHaveLength(1);
    expect(updates[0].payload).toEqual({ status: INVALID_DATE_STATUS });
    expect(updates[0].filters).toContainEqual({ method: 'in', args: ['id', ['a', 'b']] });
    expect(updates[0].filters).toContainEqual({ method: 'eq', args: ['status', 'published'] });
  });

  it('refuses a batch over the limit and changes nothing', async () => {
    const { client, updates } = fakeClient([bad]);
    const { d } = deps(client);
    const result = await unpublishImplausibleRows(d, { dryRun: false, today: TODAY, maxUnpublish: 1 });
    expect(result.refused).toBe(true);
    expect(updates).toEqual([]);
    expect(d.logFailure).toHaveBeenCalledWith('implausible-dates', expect.stringContaining('refusing'));
  });
});

describe('regeocodeCentroidRows', () => {
  const rows = [
    centroidRow({ id: 'h1', city: 'Hamburg' }),
    centroidRow({ id: 'h2', city: 'hamburg ' }),
    centroidRow({ id: 't1', city: 'TBD' }),
    centroidRow({ id: 'x1', city: 'Nowhere' }),
  ];
  const answers: Record<string, TieredCoordinates | null> = {
    Hamburg: { lat: 53.5511, lng: 9.9937, tier: 'google' },
    TBD: { lat: DE.lat + 0.001, lng: DE.lng, tier: 'google' },
    Nowhere: null,
  };
  const geocode = vi.fn(async (city: string) => answers[city] ?? null);

  it('looks each place up once and writes nothing in a dry run', async () => {
    geocode.mockClear();
    const { client, updates } = fakeClient([rows]);
    const { d } = deps(client);
    const result = await regeocodeCentroidRows({ ...d, geocode }, { dryRun: true, today: TODAY });
    expect(geocode).toHaveBeenCalledTimes(3);
    expect(result).toMatchObject({ rows: 4, places: 3, fixedRows: 2, fixedPlaces: 1 });
    expect(updates).toEqual([]);
    expect(d.logCleanup).not.toHaveBeenCalled();
  });

  it('counts and logs a place with no answer instead of asserting coordinates exist', async () => {
    const { client } = fakeClient([rows]);
    const { d, lines } = deps(client);
    const result = await regeocodeCentroidRows({ ...d, geocode }, { dryRun: true, today: TODAY });
    expect(result.tiers).toEqual({ google: 1, unresolved: 2 });
    expect(lines).toContain('      Nowhere, DE: no coordinates returned, left as is (1 row(s))');
  });

  it('updates only the rows of a resolved place on a real run', async () => {
    const { client, updates } = fakeClient([rows]);
    const { d } = deps(client);
    await regeocodeCentroidRows({ ...d, geocode }, { dryRun: false, today: TODAY });
    expect(updates).toHaveLength(1);
    expect(updates[0].payload).toEqual({ lat: 53.5511, lng: 9.9937 });
    expect(updates[0].filters).toContainEqual({ method: 'in', args: ['id', ['h1', 'h2']] });
  });
});

describe('cleanupModeFromArgs', () => {
  it('returns the one maintenance mode asked for, or none', () => {
    expect(cleanupModeFromArgs(['node', 'scrape.ts', '--regeocode-centroids', '--dry-run'])).toEqual({
      mode: '--regeocode-centroids',
    });
    expect(cleanupModeFromArgs(['node', 'scrape.ts', '--region', 'india'])).toEqual({ mode: null });
  });

  it('is an error, naming both, when two modes are passed together', () => {
    const result = cleanupModeFromArgs(['--unpublish-implausible', '--regeocode-centroids']);
    expect(result.mode).toBeNull();
    expect(result.error).toContain('--unpublish-implausible and --regeocode-centroids');
  });
});
