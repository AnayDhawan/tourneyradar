// Cache rules for the /tournaments list page.
//
// Every unique unstable_cache key is a separate entry in Vercel's ISR cache, and
// every new entry is an ISR write. A search term (?q=) or a rating (?rating=) can
// take thousands of values, and crawlers follow those links, so caching them lets
// outside traffic mint writes without limit. Only the plain, unfiltered list is
// cached, and only for the first few pages. Everything else is queried live.

/** Deepest page of the unfiltered list that is cached. Deeper pages are queried live. */
export const MAX_CACHED_LIST_PAGE = 10;

/** The `page` search param as a positive whole number; anything else is page 1. */
export function parseListPage(raw: string | undefined): number {
  const parsed = Number.parseInt(raw ?? '1', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/** True when the list is a search or rating view rather than the plain list. */
export function isFilteredList({ q, ratingPresent }: { q: string; ratingPresent: boolean }): boolean {
  return q.trim() !== '' || ratingPresent;
}

/** True when this view of the list may use the cache. */
export function isCacheableList({
  page,
  q,
  ratingPresent,
}: {
  page: number;
  q: string;
  ratingPresent: boolean;
}): boolean {
  return !isFilteredList({ q, ratingPresent }) && page <= MAX_CACHED_LIST_PAGE;
}
