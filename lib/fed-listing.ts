// Chess-Results federation listing: what the scraper has to know about its limits.
//
// `fed.aspx?fed=XXX` returns at most 50 tournaments, newest upload first, and ends with a
// "View more tournaments" link the scraper does not follow. A federation that uploads many
// events a day (India) therefore shows only what was touched in the last few minutes, mostly
// events that are already running. Events starting later never appear.
//
// The page has a time-window combo (`combo_tur_sel`). Picking one of the two "not started yet"
// windows returns only upcoming events, 50 at a time. India's windows still overflow, so for
// IND the `bdld1` query parameter (a region id, 1..34 in use) splits them further. Measured on
// 2026-12-06: the largest IND region cell held 32 events, so none of the cells saturates.

/** Rows Chess-Results returns per listing page. A page this full has probably been cut off. */
export const FED_LISTING_CAP = 50;

/** `combo_tur_sel` values for "starts in the next 7 days" and "starts in more than 7 days". */
export const UPCOMING_WINDOWS = ['2', '3'] as const;
export type UpcomingWindow = (typeof UPCOMING_WINDOWS)[number];

// Largest `bdld1` id to try, per federation. Only IND is verified. Ids 1..34 return events,
// 35 and up return an empty listing, so 36 leaves a little headroom for new regions. Another
// federation must be checked by hand before it is added: an unknown id may be ignored and
// return the unfiltered listing every time.
const REGION_FILTER_MAX_ID: Record<string, number> = { IND: 36 };

export function isSaturated(linkCount: number): boolean {
  return linkCount >= FED_LISTING_CAP;
}

/** Region ids to split a saturated window by, empty when the federation has no known filter. */
export function regionFilterIds(fed: string): number[] {
  const max = REGION_FILTER_MAX_ID[fed];
  return max ? Array.from({ length: max }, (_, i) => i + 1) : [];
}

export function fedListingUrl(fed: string, regionId?: number): string {
  const base = `https://chess-results.com/fed.aspx?lan=1&fed=${fed}`;
  return regionId === undefined ? base : `${base}&bdld1=${regionId}`;
}
