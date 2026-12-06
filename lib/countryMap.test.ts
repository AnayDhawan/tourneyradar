import { describe, expect, it } from 'vitest';
import {
  countryCodeToName,
  countryNameToCode,
  listCountries,
} from './countryMap';

describe('countryNameToCode', () => {
  it('maps country names regardless of case or surrounding whitespace', () => {
    expect(countryNameToCode('India')).toBe('IN');
    expect(countryNameToCode('  gErMaNy  ')).toBe('DE');
    expect(countryNameToCode('UNITED STATES')).toBe('US');
    expect(countryNameToCode('usa')).toBe('US');
    expect(countryNameToCode('England')).toBe('GB');
  });

  it('returns null for unknown or empty country names', () => {
    expect(countryNameToCode('')).toBeNull();
    expect(countryNameToCode('   ')).toBeNull();
    expect(countryNameToCode('Atlantis')).toBeNull();
  });
});

describe('countryCodeToName', () => {
  it('maps ISO codes including lowercase and padded inputs', () => {
    expect(countryCodeToName('IN')).toBe('India');
    expect(countryCodeToName('in')).toBe('India');
    expect(countryCodeToName('  gb ')).toBe('United Kingdom');
  });

  it('returns null for unknown or empty codes', () => {
    expect(countryCodeToName('')).toBeNull();
    expect(countryCodeToName('ZZ')).toBeNull();
  });

  it('maps the legacy non-ISO AT_ entry to Austria', () => {
    expect(countryCodeToName('AT_')).toBe('Austria');
  });
});

describe('listCountries', () => {
  it('returns unique 2-letter codes with non-empty names sorted via localeCompare', () => {
    const countries = listCountries();
    expect(countries.length).toBeGreaterThan(100);

    const codes = countries.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const { code, name } of countries) {
      expect(code).toMatch(/^[A-Z]{2}$/);
      expect(name.trim().length).toBeGreaterThan(0);
    }

    const sortedNames = [...countries]
      .map((c) => c.name)
      .sort((a, b) => a.localeCompare(b));
    expect(countries.map((c) => c.name)).toEqual(sortedNames);
  });

  it('round-trips every entry via countryCodeToName -> countryNameToCode', () => {
    const mismatches = listCountries()
      .map(({ code }) => {
        const name = countryCodeToName(code);
        const back = name ? countryNameToCode(name) : null;
        return { code, name, back };
      })
      .filter((entry) => entry.back !== entry.code);

    expect(mismatches).toEqual([]);
  });
});
