import { describe, expect, it } from 'vitest';
import {
  FED_LISTING_CAP,
  UPCOMING_WINDOWS,
  fedListingUrl,
  isSaturated,
  regionFilterIds,
} from './fed-listing';

describe('isSaturated', () => {
  it('is true at the 50-row cap and above', () => {
    expect(isSaturated(FED_LISTING_CAP)).toBe(true);
    expect(isSaturated(51)).toBe(true);
  });

  it('is false below the cap', () => {
    expect(isSaturated(FED_LISTING_CAP - 1)).toBe(false);
    expect(isSaturated(0)).toBe(false);
  });
});

describe('regionFilterIds', () => {
  it('covers every region id in use for India', () => {
    const ids = regionFilterIds('IND');
    expect(ids[0]).toBe(1);
    expect(ids).toContain(34);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('is empty for a federation with no verified filter', () => {
    expect(regionFilterIds('GER')).toEqual([]);
    expect(regionFilterIds('')).toEqual([]);
  });
});

describe('fedListingUrl', () => {
  it('builds the plain federation url', () => {
    expect(fedListingUrl('IND')).toBe('https://chess-results.com/fed.aspx?lan=1&fed=IND');
  });

  it('appends the region filter', () => {
    expect(fedListingUrl('IND', 15)).toBe('https://chess-results.com/fed.aspx?lan=1&fed=IND&bdld1=15');
  });

  it('keeps region 0 distinct from no filter', () => {
    expect(fedListingUrl('IND', 0)).toContain('bdld1=0');
  });
});

describe('UPCOMING_WINDOWS', () => {
  it('lists the next-7-days and more-than-7-days windows', () => {
    expect([...UPCOMING_WINDOWS]).toEqual(['2', '3']);
  });
});
