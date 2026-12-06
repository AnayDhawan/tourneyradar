import { describe, expect, it } from 'vitest';
import {
  DUPLICATE_SCORE_THRESHOLD,
  dedupeTournaments,
  findDuplicates,
  levenshtein,
  nameSimilarity,
  pairScore,
  sectionSignature,
  type DedupCandidate,
} from './dedup';

function tournament(overrides: Partial<DedupCandidate> & { id: string }): DedupCandidate {
  return {
    name: 'Kolkata Open 2026',
    start_date: '2026-11-10',
    end_date: '2026-11-15',
    city: 'Kolkata',
    country: 'India',
    country_code: 'IN',
    ...overrides,
  };
}

describe('levenshtein and nameSimilarity', () => {
  it('counts single-character edits', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('same', 'same')).toBe(0);
    expect(levenshtein('', 'abc')).toBe(3);
  });

  it('ignores case, punctuation and accents', () => {
    expect(nameSimilarity('Café Open, 2026!', 'cafe open 2026')).toBe(1);
  });

  it('is low for unrelated names', () => {
    expect(nameSimilarity('Kolkata Open', 'Mumbai Blitz Cup')).toBeLessThan(0.5);
  });
});

describe('sectionSignature', () => {
  it('reads age groups however they are written', () => {
    expect(sectionSignature('UNDER-08 GIRLS Open')).toBe('f,u8');
    expect(sectionSignature('Cup U11')).toBe('u11');
    expect(sectionSignature('Cup (Under 11)')).toBe('u11');
    expect(sectionSignature('Cup Under-15s')).toBe('u15');
  });

  it('reads gender and section tokens', () => {
    expect(sectionSignature('Women Chess')).toBe('f');
    expect(sectionSignature('Boys Cup')).toBe('m');
    expect(sectionSignature('KMK Open Mens District')).toBe('m');
    expect(sectionSignature('Brno Open Group B')).toBe('gopen,sb');
    expect(sectionSignature('Brno Masters Group B')).toBe('sb');
    expect(sectionSignature('JAPNHS (Open group)')).toBe('gopen');
    expect(sectionSignature('JAPNHS (Age group)')).toBe('gage');
  });

  it('reads age bands, grade bands and time controls', () => {
    expect(sectionSignature('KMK Above 40 Mens')).toBe('m,o40');
    expect(sectionSignature('Jabalpur 9th to 12th')).toBe('r9-12');
    expect(sectionSignature('Jabalpur 3rd to 5th')).toBe('r3-5');
    expect(sectionSignature('Trophy # CLASSICAL')).toBe('classical');
    expect(sectionSignature('Pune Rapid Rating Tournament')).toBe('rapid');
    expect(sectionSignature('SRCA Rapid Play & Blitz Battle')).toBe('blitz,rapid');
  });

  it('does not mistake rating limits, years or whole words for sections', () => {
    expect(sectionSignature('Under 1600 Rating Open 2026')).toBe('');
    expect(sectionSignature('Kolkata Open 2026')).toBe('');
    expect(sectionSignature('Group of Eight Tournament')).toBe('');
    expect(sectionSignature('Over 2026 entries Chess Classic')).toBe('');
    expect(sectionSignature('Menace Female Chess')).toBe('f');
  });
});

describe('findDuplicates: pairs that should merge', () => {
  it('merges the same event listed by two sources, keeping the one with more data', () => {
    const federation = tournament({ id: 'cr_1', lat: 22.57, lng: 88.36, organizer: 'WBCA', external_link: 'https://x' });
    const regional = tournament({ id: 'cr_2' });
    const [group] = findDuplicates([regional, federation]);
    expect(group.keep.id).toBe('cr_1');
    expect(group.drop.map((t) => t.id)).toEqual(['cr_2']);
    expect(group.score).toBeGreaterThanOrEqual(DUPLICATE_SCORE_THRESHOLD);
  });

  it('merges near-identical names that differ only in punctuation or case', () => {
    const a = tournament({ id: 'a', name: 'Kolkata Open 2026' });
    const b = tournament({ id: 'b', name: 'KOLKATA OPEN - 2026' });
    expect(findDuplicates([a, b])).toHaveLength(1);
  });

  it('merges when the start dates differ by one day', () => {
    const a = tournament({ id: 'a' });
    const b = tournament({ id: 'b', start_date: '2026-11-11' });
    expect(pairScore(a, b)).toBeGreaterThanOrEqual(DUPLICATE_SCORE_THRESHOLD);
    expect(findDuplicates([a, b])).toHaveLength(1);
  });

  it('merges when only the city is formatted differently ("Kolkata" vs "Kolkata, WB")', () => {
    const a = tournament({ id: 'a', city: 'Kolkata' });
    const b = tournament({ id: 'b', city: 'Kolkata, WB' });
    expect(findDuplicates([a, b])).toHaveLength(1);
  });

  it('still merges two listings of the same age-group section', () => {
    const a = tournament({ id: 'a', name: 'Pune District Chess Championship UNDER 11', city: 'Pune' });
    const b = tournament({ id: 'b', name: 'Pune District Chess Championship (U-11)', city: 'Pune' });
    expect(sectionSignature(a.name)).toBe(sectionSignature(b.name));
    expect(findDuplicates([a, b])).toHaveLength(1);
  });

  it('merges copies whose time control is only worded differently', () => {
    const a = tournament({ id: 'a', time_control: 'Time control (Rapid) 20 minutes + 10 seconds increment from move 1' });
    const b = tournament({ id: 'b', time_control: 'Time control (Rapid) 20 Mins+10 sec. increment' });
    expect(findDuplicates([a, b])).toHaveLength(1);
  });

  it('does not let a missing time control, round count or rating limit keep copies apart', () => {
    const full = tournament({ id: 'a', time_control: '15+10', rounds: 7, min_rating: 1200, max_rating: 1800 });
    const bare = tournament({ id: 'b', time_control: '', rounds: null, min_rating: null, max_rating: null });
    expect(findDuplicates([full, bare])).toHaveLength(1);
  });

  it('groups three listings of one event into a single group', () => {
    const groups = findDuplicates([tournament({ id: 'a' }), tournament({ id: 'b' }), tournament({ id: 'c' })]);
    expect(groups).toHaveLength(1);
    expect(groups[0].drop).toHaveLength(2);
  });
});

describe('findDuplicates: pairs that must NOT merge', () => {
  it('keeps the same name on different dates apart', () => {
    const a = tournament({ id: 'a', start_date: '2026-11-10' });
    const b = tournament({ id: 'b', start_date: '2026-12-10' });
    expect(findDuplicates([a, b])).toEqual([]);
  });

  it('keeps similar names in the same city and week apart', () => {
    const a = tournament({ id: 'a', name: 'Kolkata Open 2026' });
    const b = tournament({ id: 'b', name: 'Kolkata Rapid Championship' });
    expect(findDuplicates([a, b])).toEqual([]);
  });

  it('never compares across countries, even with an identical name and date', () => {
    const a = tournament({ id: 'a', country_code: 'IN' });
    const b = tournament({ id: 'b', country_code: 'GB', country: 'England', city: 'London' });
    expect(pairScore(a, b)).toBeLessThan(DUPLICATE_SCORE_THRESHOLD);
    expect(findDuplicates([a, b])).toEqual([]);
  });

  it('keeps events with the same name but a different, unrelated city apart when the name is only similar', () => {
    const a = tournament({ id: 'a', name: 'City Open', city: 'Pune' });
    const b = tournament({ id: 'b', name: 'City Classic', city: 'Delhi' });
    expect(findDuplicates([a, b])).toEqual([]);
  });

  it('keeps age-group sections of one event apart', () => {
    const a = tournament({ id: 'a', name: '4th Sivagangai District Level Chess Tournament UNDER 11', city: 'Sivagangai' });
    const b = tournament({ id: 'b', name: '4th Sivagangai District Level Chess Tournament UNDER 9', city: 'Sivagangai' });
    expect(findDuplicates([a, b])).toEqual([]);
  });

  it('keeps boys and girls sections of one age group apart', () => {
    const a = tournament({ id: 'a', name: 'Hyderabad District Chess Championship UNDER-08 GIRLS', city: 'Hyderabad' });
    const b = tournament({ id: 'b', name: 'Hyderabad District Chess Championship UNDER-08 BOYS', city: 'Hyderabad' });
    expect(findDuplicates([a, b])).toEqual([]);
  });

  it('keeps the open section apart from a girls section of the same age group', () => {
    const a = tournament({ id: 'a', name: '1st Farrukhabad Chess Championship 2026 (Under-15)', city: 'Farrukhabad' });
    const b = tournament({ id: 'b', name: '1st Farrukhabad Chess Championship 2026 (Under-15 Girls)', city: 'Farrukhabad' });
    expect(findDuplicates([a, b])).toEqual([]);
  });

  it('keeps lettered sections apart', () => {
    const a = tournament({ id: 'a', name: 'Brno Open Group A' });
    const b = tournament({ id: 'b', name: 'Brno Open Group B' });
    expect(findDuplicates([a, b])).toEqual([]);
  });

  it.each([
    ['grade bands', 'Jabalpur All in One 9th to 12th', 'Jabalpur All in One 3rd to 5th'],
    ['open and age groups', '2nd JAPNHS All Bengal Rapid Tournament (Open group)', '2nd JAPNHS All Bengal Rapid Tournament (Age group)'],
    ['an over-40 and an open section', 'KMK Above 40 Mens Kachchh District 2026', 'KMK Open Mens Kachchh District 2026'],
    ['a rapid and a blitz section', 'Pune International Speed Chess Festival Rapid Rating Tournament', 'Pune International Speed Chess Festival BLITZ Rating Tournament'],
  ])('keeps %s of one event apart by name', (_label, nameA, nameB) => {
    const a = tournament({ id: 'a', name: nameA });
    const b = tournament({ id: 'b', name: nameB });
    expect(findDuplicates([a, b])).toEqual([]);
  });

  it('keeps listings with the same name but a different time control apart', () => {
    const a = tournament({ id: 'a', time_control: 'Time control (Rapid) 15 minutes + 5 sec increment' });
    const b = tournament({ id: 'b', time_control: 'Time control (Blitz) 3 minutes + 2 sec increment' });
    expect(pairScore(a, b)).toBe(0);
    expect(findDuplicates([a, b])).toEqual([]);
  });

  it('keeps listings with the same name but a different round count apart', () => {
    const a = tournament({ id: 'a', rounds: 6 });
    const b = tournament({ id: 'b', rounds: 9 });
    expect(findDuplicates([a, b])).toEqual([]);
  });

  it('keeps listings with the same name but different rating limits apart', () => {
    const a = tournament({ id: 'a', max_rating: 1400 });
    const b = tournament({ id: 'b', max_rating: 1600 });
    expect(findDuplicates([a, b])).toEqual([]);
  });

  it('does not merge when a start date cannot be read', () => {
    const a = tournament({ id: 'a' });
    const b = tournament({ id: 'b', start_date: 'not-a-date' });
    expect(findDuplicates([a, b])).toEqual([]);
  });
});

describe('which duplicate survives', () => {
  it('prefers coordinates, then organizer, link and rating data', () => {
    const bare = tournament({ id: 'bare' });
    const geocoded = tournament({ id: 'geo', lat: 1, lng: 2 });
    expect(findDuplicates([bare, geocoded])[0].keep.id).toBe('geo');
  });

  it('falls back to the longer name, then the id, so re-running is stable', () => {
    const short = tournament({ id: 'z', name: 'Kolkata Open 2026' });
    const long = tournament({ id: 'a', name: 'Kolkata Open 2026 ' + 'x' });
    expect(pairScore(short, long)).toBeGreaterThanOrEqual(DUPLICATE_SCORE_THRESHOLD);
    expect(findDuplicates([short, long])[0].keep.id).toBe('a');
    const first = findDuplicates([tournament({ id: 'a' }), tournament({ id: 'b' })])[0].keep.id;
    const second = findDuplicates([tournament({ id: 'b' }), tournament({ id: 'a' })])[0].keep.id;
    expect(first).toBe('a');
    expect(second).toBe('a');
  });
});

describe('dedupeTournaments', () => {
  it('drops the duplicates and reports how many were merged', () => {
    const input = [
      tournament({ id: 'a' }),
      tournament({ id: 'b' }),
      tournament({ id: 'other', name: 'Mumbai Blitz Cup', city: 'Mumbai' }),
    ];
    const result = dedupeTournaments(input);
    expect(result.mergedCount).toBe(1);
    expect(result.deduped.map((t) => t.id).sort()).toEqual(['a', 'other']);
  });

  it('returns the same list when nothing is a duplicate', () => {
    const input = [tournament({ id: 'a' }), tournament({ id: 'b', name: 'Mumbai Blitz Cup', city: 'Mumbai' })];
    const result = dedupeTournaments(input);
    expect(result.mergedCount).toBe(0);
    expect(result.deduped).toBe(input);
    expect(result.groups).toEqual([]);
  });

  it('handles an empty list', () => {
    expect(dedupeTournaments([])).toEqual({ deduped: [], mergedCount: 0, groups: [] });
  });
});
