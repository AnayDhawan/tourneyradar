import { describe, expect, it, vi } from 'vitest';
import {
  MAX_TARGETED_IDS,
  fetchStoredRows,
  mergePlans,
  parsePlan,
  pathsForPlan,
  planFromRows,
  rowChanged,
  sameValue,
} from './revalidation';

const row = {
  id: 'cr_1',
  name: 'Mumbai Open',
  date: '2026-12-20',
  country_code: 'IN',
  lat: 19.076,
  lng: 72.8777,
  rounds: 7,
  scraped_at: '2026-12-15T10:00:00.000Z',
};

describe('sameValue', () => {
  it('treats null and undefined as the same', () => {
    expect(sameValue(null, undefined)).toBe(true);
    expect(sameValue(undefined, undefined)).toBe(true);
  });

  it('tells null from a value', () => {
    expect(sameValue(null, 0)).toBe(false);
    expect(sameValue('', null)).toBe(false);
  });

  it('compares numbers and numeric strings by value', () => {
    expect(sameValue(7, '7')).toBe(true);
    expect(sameValue(19.076, '19.0760')).toBe(true);
    expect(sameValue(7, 8)).toBe(false);
  });

  it('ignores float noise and column rounding, not a real move', () => {
    expect(sameValue(72.8777, 72.87770000001)).toBe(true);
    // A column that keeps 6 decimals stores 19.075984 for 19.0759837.
    expect(sameValue(19.0759837, 19.075984)).toBe(true);
    expect(sameValue(72.8777, 72.8778)).toBe(false);
    // The centroid to a venue is a move of kilometres.
    expect(sameValue(20.5937, 19.076)).toBe(false);
  });

  it('never merges two different whole numbers', () => {
    expect(sameValue(7, 8)).toBe(false);
    expect(sameValue(1450, 1451)).toBe(false);
  });

  it('compares strings exactly', () => {
    expect(sameValue('Mumbai Open', 'Mumbai Open')).toBe(true);
    expect(sameValue('Mumbai Open', 'Mumbai open')).toBe(false);
  });
});

describe('rowChanged', () => {
  it('is true for a row with no stored copy', () => {
    expect(rowChanged(row, undefined)).toBe(true);
  });

  it('is false when only scraped_at moved', () => {
    expect(rowChanged(row, { ...row, scraped_at: '2026-12-08T10:00:00.000Z' })).toBe(false);
  });

  it('is false when the stored copy has extra columns the scraper does not write', () => {
    expect(rowChanged(row, { ...row, description: 'added by the organiser' })).toBe(false);
  });

  it('is true when a written column differs', () => {
    expect(rowChanged(row, { ...row, name: 'Mumbai Open 2026' })).toBe(true);
    expect(rowChanged(row, { ...row, date: '2026-12-21' })).toBe(true);
    expect(rowChanged(row, { ...row, rounds: 9 })).toBe(true);
  });

  it('is true when the stored copy lacks a column the scraper now writes', () => {
    const { rounds: _rounds, ...withoutRounds } = row;
    expect(rowChanged(row, withoutRounds)).toBe(true);
  });
});

describe('planFromRows', () => {
  it('lists changed ids and their countries, sorted and de-duplicated', () => {
    const plan = planFromRows([
      { next: { ...row, id: 'cr_2', country_code: 'FR' } },
      { next: row, stored: { ...row, name: 'old name' } },
      { next: { ...row, id: 'cr_3' } },
    ]);
    expect(plan).toEqual({ ids: ['cr_1', 'cr_2', 'cr_3'], countries: ['fr', 'in'] });
  });

  it('skips a row that did not change', () => {
    const plan = planFromRows([{ next: row, stored: { ...row, scraped_at: 'earlier' } }]);
    expect(plan).toEqual({ ids: [], countries: [] });
  });

  it('names both country pages when a row moves country', () => {
    const plan = planFromRows([{ next: { ...row, country_code: 'IN' }, stored: { ...row, country_code: 'NP' } }]);
    expect(plan.countries).toEqual(['in', 'np']);
  });

  it('drops ids that are not safe to put in a path', () => {
    const plan = planFromRows([{ next: { ...row, id: '../admin' } }, { next: { ...row, id: 'cr 9' } }]);
    expect(plan.ids).toEqual([]);
  });

  it('ignores a missing or malformed country code', () => {
    const plan = planFromRows([{ next: { ...row, country_code: null } }, { next: { ...row, id: 'cr_5', country_code: 'INDIA' } }]);
    expect(plan.countries).toEqual([]);
  });
});

describe('mergePlans', () => {
  it('unions ids and countries', () => {
    expect(mergePlans({ ids: ['b', 'a'], countries: ['in'] }, { ids: ['a', 'c'], countries: ['fr'] })).toEqual({
      ids: ['a', 'b', 'c'],
      countries: ['fr', 'in'],
    });
  });

  it('is an empty plan with nothing to merge', () => {
    expect(mergePlans()).toEqual({ ids: [], countries: [] });
  });
});

describe('parsePlan', () => {
  it('accepts a well-formed plan and lower-cases countries', () => {
    expect(parsePlan({ ids: ['cr_1', 'ecf_9', 'cr_1'], countries: ['IN', 'fr'] })).toEqual({
      ids: ['cr_1', 'ecf_9'],
      countries: ['in', 'fr'],
    });
  });

  it('accepts an empty plan', () => {
    expect(parsePlan({ ids: [], countries: [] })).toEqual({ ids: [], countries: [] });
  });

  it.each([
    ['no body', undefined],
    ['a string', 'cr_1'],
    ['an array', ['cr_1']],
    ['ids missing', { countries: [] }],
    ['countries missing', { ids: [] }],
    ['ids not an array', { ids: 'cr_1', countries: [] }],
    ['a non-string id', { ids: [1], countries: [] }],
    ['a path-like id', { ids: ['../x'], countries: [] }],
    ['an id with a slash', { ids: ['a/b'], countries: [] }],
    ['a bad country', { ids: [], countries: ['india'] }],
  ])('rejects %s, so the route expires every page', (_label, body) => {
    expect(parsePlan(body)).toBeNull();
  });
});

describe('pathsForPlan', () => {
  it('maps ids and countries to the cached paths', () => {
    expect(pathsForPlan({ ids: ['cr_1'], countries: ['in'] })).toEqual(['/tournaments/cr_1', '/country/in']);
  });
});

describe('MAX_TARGETED_IDS', () => {
  it('is a sane positive cap', () => {
    expect(MAX_TARGETED_IDS).toBeGreaterThan(0);
  });
});

describe('fetchStoredRows', () => {
  function client(handler: (ids: string[]) => { data: unknown; error: { message: string } | null }) {
    const calls: { select: string; ids: string[] }[] = [];
    const from = vi.fn(() => ({
      select: (select: string) => ({
        in: (_col: string, ids: string[]) => {
          calls.push({ select, ids });
          return Promise.resolve(handler(ids));
        },
      }),
    }));
    return { c: { from } as never, calls };
  }

  it('reads in chunks of 200 and keys the rows by id', async () => {
    const ids = Array.from({ length: 450 }, (_, i) => `cr_${i}`);
    const { c, calls } = client((chunk) => ({ data: chunk.map((id) => ({ id, name: 'x' })), error: null }));
    const out = await fetchStoredRows(c, ids, ['name']);
    expect(calls.map((x) => x.ids.length)).toEqual([200, 200, 50]);
    expect(out.size).toBe(450);
    expect(out.get('cr_449')).toEqual({ id: 'cr_449', name: 'x' });
  });

  it('always selects id and country_code once', async () => {
    const { c, calls } = client(() => ({ data: [], error: null }));
    await fetchStoredRows(c, ['cr_1'], ['name', 'country_code']);
    expect(calls[0].select).toBe('id,country_code,name');
  });

  it('throws when the read fails, so the caller can treat every row as changed', async () => {
    const { c } = client(() => ({ data: null, error: { message: 'boom' } }));
    await expect(fetchStoredRows(c, ['cr_1'], [])).rejects.toThrow('reading stored rows: boom');
  });
});
