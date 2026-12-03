import { describe, expect, it } from 'vitest';

import { MAX_COMMENT_LENGTH, buildFeedbackRow, parseTournamentId, reportIssueUrl } from './feedback';

describe('buildFeedbackRow', () => {
  it('keeps the old row shape for a star rating', () => {
    expect(buildFeedbackRow({ kind: 'rating', playerId: null, rating: 4, comment: '  nice ', pageUrl: '/' })).toEqual({
      row: { player_id: null, rating: 4, comment: 'nice', page_url: '/' },
    });
  });

  it('needs a rating from 1 to 5', () => {
    for (const rating of [undefined, 0, 6, 2.5]) {
      expect(buildFeedbackRow({ kind: 'rating', playerId: null, rating, comment: '', pageUrl: '/' })).toHaveProperty('error');
    }
  });

  it('builds a data report with the tournament attached and no rating', () => {
    expect(
      buildFeedbackRow({ kind: 'data_problem', playerId: null, comment: 'Wrong venue', pageUrl: '/tournaments/cr_1', tournamentId: 'cr_1' }),
    ).toEqual({
      row: {
        player_id: null,
        kind: 'data_problem',
        tournament_id: 'cr_1',
        rating: null,
        comment: 'Wrong venue',
        page_url: '/tournaments/cr_1',
      },
    });
  });

  it('refuses a data report with no text or no valid tournament id', () => {
    expect(buildFeedbackRow({ kind: 'data_problem', playerId: null, comment: '   ', pageUrl: '/', tournamentId: 'cr_1' })).toHaveProperty('error');
    expect(buildFeedbackRow({ kind: 'data_problem', playerId: null, comment: 'x', pageUrl: '/', tournamentId: null })).toHaveProperty('error');
    expect(buildFeedbackRow({ kind: 'data_problem', playerId: null, comment: 'x', pageUrl: '/', tournamentId: '../admin' })).toHaveProperty('error');
  });

  it('caps the comment at the column limit', () => {
    const result = buildFeedbackRow({ kind: 'rating', playerId: null, rating: 5, comment: 'x'.repeat(5000), pageUrl: '/' });
    expect('row' in result && result.row.comment?.length).toBe(MAX_COMMENT_LENGTH);
  });
});

describe('parseTournamentId', () => {
  it('accepts plain ids and rejects anything else', () => {
    expect(parseTournamentId('cr_123-4')).toBe('cr_123-4');
    for (const raw of [null, '', 'a b', '<script>', 'x'.repeat(65)]) expect(parseTournamentId(raw)).toBeNull();
  });
});

describe('reportIssueUrl', () => {
  it('prefills a GitHub issue with the tournament and the text', () => {
    const url = new URL(reportIssueUrl('cr_1', 'Date is wrong', '/tournaments/cr_1'));
    expect(url.searchParams.get('title')).toBe('Wrong info on tournament cr_1');
    expect(url.searchParams.get('body')).toContain('https://www.tourneyradar.com/tournaments/cr_1');
    expect(url.searchParams.get('body')).toContain('Date is wrong');
  });
});
