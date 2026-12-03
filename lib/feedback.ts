// Rows for public.feedback. Two kinds share the table (#270): a star rating from the
// feedback form, and a "wrong info" report about one tournament, which has no rating.

export type FeedbackKind = 'rating' | 'data_problem';

export const MAX_COMMENT_LENGTH = 4000; // feedback_comment_length
export const MAX_PAGE_URL_LENGTH = 2048; // feedback_page_url_length
const TOURNAMENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface FeedbackDraft {
  kind: FeedbackKind;
  playerId: string | null;
  rating?: number;
  comment: string;
  pageUrl: string;
  tournamentId?: string | null;
}

export type FeedbackRow = {
  player_id: string | null;
  rating: number | null;
  comment: string | null;
  page_url: string;
  kind?: FeedbackKind;
  tournament_id?: string;
};

/** A tournament id from a URL, or null when it is not one. Ids are short and plain. */
export function parseTournamentId(raw: string | null | undefined): string | null {
  return raw && TOURNAMENT_ID.test(raw) ? raw : null;
}

/**
 * The row to insert, or why there is none. A rating row keeps its old shape (no kind
 * column), so the star form works whether or not the data-report migration has run.
 */
export function buildFeedbackRow(draft: FeedbackDraft): { row: FeedbackRow } | { error: string } {
  const comment = draft.comment.trim().slice(0, MAX_COMMENT_LENGTH);
  const pageUrl = draft.pageUrl.slice(0, MAX_PAGE_URL_LENGTH);

  if (draft.kind === 'data_problem') {
    const tournamentId = parseTournamentId(draft.tournamentId);
    if (!tournamentId) return { error: 'No tournament to report on.' };
    if (!comment) return { error: 'Say what is wrong.' };
    return {
      row: {
        player_id: draft.playerId,
        kind: 'data_problem',
        tournament_id: tournamentId,
        rating: null,
        comment,
        page_url: pageUrl,
      },
    };
  }

  const rating = draft.rating ?? 0;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: 'Pick a rating.' };
  return { row: { player_id: draft.playerId, rating, comment: comment || null, page_url: pageUrl } };
}

/** A GitHub issue link carrying the report, for when it cannot be saved. */
export function reportIssueUrl(tournamentId: string, comment: string, pageUrl: string): string {
  const title = `Wrong info on tournament ${tournamentId}`;
  const body = `Page: https://www.tourneyradar.com${pageUrl}\n\nWhat is wrong:\n${comment.trim()}`;
  return `https://github.com/AnayDhawan/tourneyradar/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}
