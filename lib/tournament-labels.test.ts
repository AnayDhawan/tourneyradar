import { describe, expect, it } from 'vitest';

import { FORMAT_NOT_LISTED, categoryLabel, detailsCheckedLabel } from './tournament-labels';

describe('categoryLabel', () => {
  it('keeps a real category', () => {
    expect(categoryLabel('Rapid')).toBe('Rapid');
  });

  it('says the format is not listed for null, undefined, empty and blank values', () => {
    for (const value of [null, undefined, '', '   ']) expect(categoryLabel(value)).toBe(FORMAT_NOT_LISTED);
  });
});

describe('detailsCheckedLabel', () => {
  it("dates the row's own scrape in UTC", () => {
    expect(detailsCheckedLabel('2026-11-29T23:30:00Z')).toBe('Details checked 29 Nov 2026');
    expect(detailsCheckedLabel('2026-12-01T00:10:00+05:30')).toBe('Details checked 30 Nov 2026');
  });

  it('is null when the row has no usable timestamp', () => {
    for (const value of [null, undefined, '', 'not a date']) expect(detailsCheckedLabel(value)).toBeNull();
  });
});
