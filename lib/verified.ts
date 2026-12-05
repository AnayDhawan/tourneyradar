// "Verified" tournaments: listings the organizer sent through /submit that a moderator then approved. That is the only
// path from pending to published for a submission (lib/moderation.ts), so a published row with the submission source
// has, by construction, been checked by a person. Scraped rows are not marked: nobody has checked them one by one.
import { SUBMISSION_SOURCE } from './moderation';

export const VERIFIED_TITLE = 'Sent in by the organizer and approved by a TourneyRadar moderator';

export function isVerifiedTournament(t: { source?: string | null; status?: string | null }): boolean {
  if (t.source !== SUBMISSION_SOURCE) return false;
  // Public reads only ever see published rows; the admin views pass status and must not mark a pending one.
  return t.status === undefined || t.status === null || t.status === 'published';
}
