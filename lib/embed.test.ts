import { describe, expect, it } from 'vitest';
import { EMBED_DEFAULT_LIMIT, EMBED_MAX_LIMIT, embedDateRange, embedQuery, embedSearch, embedSnippet, parseEmbedOptions } from './embed';

const opts = (qs: string) => parseEmbedOptions(new URLSearchParams(qs));

describe('parseEmbedOptions', () => {
  it('defaults to everything, light theme, eight rows', () => {
    expect(opts('')).toEqual({ country: null, category: null, fideOnly: false, limit: EMBED_DEFAULT_LIMIT, theme: 'light' });
  });

  it('reads valid values', () => {
    expect(opts('country=gb&category=Rapid&fide=1&limit=12&theme=dark')).toEqual({ country: 'GB', category: 'Rapid', fideOnly: true, limit: 12, theme: 'dark' });
  });

  it('drops malformed values instead of passing them on', () => {
    expect(opts("country=GB'); drop&category=bullet&fide=maybe&limit=abc&theme=neon")).toEqual({ country: null, category: null, fideOnly: false, limit: EMBED_DEFAULT_LIMIT, theme: 'light' });
  });

  it('clamps the row count', () => {
    expect(opts('limit=0').limit).toBe(1);
    expect(opts('limit=500').limit).toBe(EMBED_MAX_LIMIT);
  });
});

describe('embedQuery', () => {
  it('asks for published, upcoming rows, soonest first, with only the set filters', () => {
    const q = new URLSearchParams(embedQuery(opts('country=IN&fide=1'), '2026-12-05'));
    expect(q.get('status')).toBe('eq.published');
    expect(q.get('date')).toBe('gte.2026-12-05');
    expect(q.get('country_code')).toBe('eq.IN');
    expect(q.get('fide_rated')).toBe('is.true');
    expect(q.get('category')).toBeNull();
    expect(q.get('order')).toBe('date.asc,id.asc');
    expect(q.get('limit')).toBe(String(EMBED_DEFAULT_LIMIT));
  });
});

describe('embedSearch and embedSnippet', () => {
  it('round-trips options through the query string, leaving defaults out', () => {
    expect(embedSearch({})).toBe('');
    const search = embedSearch({ country: 'GB', category: 'Blitz', fideOnly: true, limit: 5, theme: 'dark' });
    expect(opts(search.slice(1))).toEqual({ country: 'GB', category: 'Blitz', fideOnly: true, limit: 5, theme: 'dark' });
  });

  it('builds an iframe pointing at the canonical site', () => {
    const s = embedSnippet({ country: 'GB' });
    expect(s).toContain('src="https://www.tourneyradar.com/embed?country=GB"');
    expect(s).toContain('title="Upcoming chess tournaments from TourneyRadar"');
    expect(s).toContain('loading="lazy"');
  });
});

describe('embedDateRange', () => {
  it('shortens ranges in one month and spells out ranges across years', () => {
    expect(embedDateRange('2026-12-05', null)).toBe('5 Dec 2026');
    expect(embedDateRange('2026-12-05', '2026-12-07')).toBe('5 - 7 Dec 2026');
    expect(embedDateRange('2026-11-29', '2026-12-02')).toBe('29 Nov - 2 Dec 2026');
    expect(embedDateRange('2026-12-28', '2027-01-05')).toBe('28 Dec 2026 - 5 Jan 2027');
  });
});
