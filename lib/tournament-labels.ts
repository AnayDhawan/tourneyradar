// Display text for fields a tournament row can be missing.

/**
 * Shown when a row has no category. The scraper reads the format (Classical, Rapid, Blitz)
 * from Chess-Results' time-control marker, and about one row in eleven has none, so the
 * category is null rather than guessed (#285). Every surface says so in the same words
 * instead of showing a blank badge or hiding the row.
 */
export const FORMAT_NOT_LISTED = 'Format not listed';

export function categoryLabel(category: string | null | undefined): string {
  const trimmed = category?.trim();
  return trimmed ? trimmed : FORMAT_NOT_LISTED;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * When this row was last read from its source (#269). The site-wide "last scraped" time can be
 * much newer than a single row, since an event is only re-read on a refresh pass. Formatted by
 * hand in UTC so the server and the browser render the same text.
 */
export function detailsCheckedLabel(scrapedAt: string | null | undefined): string | null {
  if (!scrapedAt) return null;
  const t = Date.parse(scrapedAt);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  return `Details checked ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
