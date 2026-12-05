import { describe, expect, it } from 'vitest';
import { isVerifiedTournament } from './verified';

describe('isVerifiedTournament', () => {
  it('marks a published organizer submission', () => {
    expect(isVerifiedTournament({ source: 'organizer-submission', status: 'published' })).toBe(true);
    // Public reads select no status; the published-only policy is what lets them through.
    expect(isVerifiedTournament({ source: 'organizer-submission' })).toBe(true);
  });

  it('does not mark a submission that is still pending or was rejected', () => {
    expect(isVerifiedTournament({ source: 'organizer-submission', status: 'pending' })).toBe(false);
    expect(isVerifiedTournament({ source: 'organizer-submission', status: 'rejected' })).toBe(false);
  });

  it('does not mark scraped rows', () => {
    expect(isVerifiedTournament({ source: 'chess-results', status: 'published' })).toBe(false);
    expect(isVerifiedTournament({ source: 'ecf' })).toBe(false);
    expect(isVerifiedTournament({})).toBe(false);
  });
});
