// Chess-Results prints a tournament's place as one "Location" line, usually the venue
// followed by street, city and PIN: "Hall A , Erumanur salai, Virudhachalam 606001". The
// scraper shows the first segment as the venue, but a venue name alone is not enough for a
// geocoder, so the whole line is kept as the address to look up.

const MAX_ADDRESS_LENGTH = 200;

export interface SplitLocation {
  /** First comma segment, shown as the place name. Falls back to the country. */
  city: string;
  /** The whole line, or '' when it has nothing beyond the place name. */
  address: string;
}

export interface PlaceColumns {
  location: string;
  city: string;
  state: string;
}

/**
 * The place columns for a stored row. `location` stays the venue the page named; `city` and
 * `state` take the geocoder's locality and Indian state when it resolved them, so a search
 * for "Mumbai" or the State filter finds the row. Unresolved rows keep the venue and the
 * country, as before. The scraper's own `city` is left alone: dedup scores on it.
 */
export function placeColumns(t: {
  city: string;
  country: string;
  locality?: string;
  state?: string;
}): PlaceColumns {
  return {
    location: t.city,
    city: t.locality ?? t.city,
    state: t.state ?? t.country,
  };
}

export function splitLocation(raw: string | undefined, fallbackCity: string): SplitLocation {
  const line = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!line) return { city: fallbackCity, address: '' };

  const [first, ...rest] = line.split(',');
  const city = first.trim() || fallbackCity;
  if (rest.length === 0) return { city, address: '' };

  return { city, address: line.slice(0, MAX_ADDRESS_LENGTH) };
}
