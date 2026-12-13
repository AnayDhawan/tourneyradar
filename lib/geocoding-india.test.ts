import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COUNTRY_COORDINATES, geocodeWithFallback } from './geocoding';

// Google answers a venue-only query it cannot place with the whole country, flagged
// partial_match. These are the shapes the live API returned on 2026-12-13.
const INDIA_CENTROID = { lat: 20.5937, lng: 78.9629 };

function okJson(body: unknown) {
  return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
}

function googleResult(overrides: Record<string, unknown>) {
  return {
    status: 'OK',
    results: [
      {
        types: ['premise', 'street_address'],
        partial_match: false,
        geometry: { location: { lat: 19.0058, lng: 72.8303 }, location_type: 'ROOFTOP' },
        address_components: [],
        ...overrides,
      },
    ],
  };
}

const countryLevel = googleResult({
  types: ['country', 'political'],
  partial_match: true,
  geometry: { location: INDIA_CENTROID, location_type: 'APPROXIMATE' },
  address_components: [{ long_name: 'India', types: ['country', 'political'] }],
});

async function resolve<T>(promise: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync();
  return promise;
}

describe('geocoding India venues', () => {
  const fetchMock = vi.fn();
  const originalKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchMock);
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = 'test-key';
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    if (originalKey === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    else process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = originalKey;
  });

  it('does not accept a country-level Google answer as a venue hit', async () => {
    fetchMock
      .mockReturnValueOnce(okJson(countryLevel))
      .mockReturnValueOnce(okJson([{ lat: '16.70', lon: '74.24' }]));

    const result = await resolve(geocodeWithFallback('Swami Samarth Hall', 'India', 'IN'));

    expect(result).toEqual({ lat: 16.7, lng: 74.24, tier: 'nominatim' });
  });

  it('reports the centroid tier when only a country-level answer exists', async () => {
    fetchMock.mockReturnValueOnce(okJson(countryLevel)).mockReturnValueOnce(okJson([]));

    const result = await resolve(geocodeWithFallback('Swami Samarth Hall', 'India', 'IN'));

    expect(result).toEqual({ ...COUNTRY_COORDINATES.IN, tier: 'country_centroid' });
  });

  it('does not accept a state-level Google answer as a venue hit', async () => {
    const stateLevel = googleResult({
      types: ['administrative_area_level_1', 'political'],
      geometry: { location: { lat: 19.75, lng: 75.71 }, location_type: 'APPROXIMATE' },
    });
    fetchMock.mockReturnValueOnce(okJson(stateLevel)).mockReturnValueOnce(okJson([]));

    const result = await resolve(geocodeWithFallback('Some Hall', 'India', 'IN'));

    expect(result?.tier).toBe('country_centroid');
  });

  it('keeps a locality-level answer and reports its state and locality', async () => {
    fetchMock.mockReturnValueOnce(
      okJson(
        googleResult({
          types: ['premise', 'street_address'],
          address_components: [
            { long_name: 'Lower Parel', types: ['sublocality_level_1', 'sublocality', 'political'] },
            { long_name: 'Mumbai', types: ['locality', 'political'] },
            { long_name: 'Maharashtra', types: ['administrative_area_level_1', 'political'] },
            { long_name: 'India', types: ['country', 'political'] },
          ],
        })
      )
    );

    const result = await resolve(geocodeWithFallback('Yashwant Bhavan', 'India', 'IN'));

    expect(result).toEqual({
      lat: 19.0058,
      lng: 72.8303,
      tier: 'google',
      state: 'Maharashtra',
      locality: 'Mumbai',
    });
  });

  it('ignores a state name that is not an Indian state', async () => {
    fetchMock.mockReturnValueOnce(
      okJson(
        googleResult({
          address_components: [
            { long_name: 'Narnia Province', types: ['administrative_area_level_1', 'political'] },
          ],
        })
      )
    );

    const result = await resolve(geocodeWithFallback('Some Hall', 'India', 'IN'));

    expect(result?.tier).toBe('google');
    expect(result?.state).toBeUndefined();
  });

  it('does not report a state outside India', async () => {
    fetchMock.mockReturnValueOnce(
      okJson(
        googleResult({
          address_components: [
            { long_name: 'Bavaria', types: ['administrative_area_level_1', 'political'] },
          ],
        })
      )
    );

    const result = await resolve(geocodeWithFallback('Some Halle', 'Germany', 'DE'));

    expect(result?.tier).toBe('google');
    expect(result?.state).toBeUndefined();
  });

  it('queries Google with the full address and a region bias, not just the venue', async () => {
    fetchMock.mockReturnValueOnce(okJson(googleResult({})));

    await resolve(
      geocodeWithFallback(
        'Swami Samarth Hall',
        'India',
        'IN',
        'Swami Samarth Hall, Bhandup West, Mumbai 400078'
      )
    );

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.searchParams.get('address')).toBe(
      'Swami Samarth Hall, Bhandup West, Mumbai 400078, India'
    );
    expect(url.searchParams.get('region')).toBe('in');
  });

  it('falls back to the venue when no address is given', async () => {
    fetchMock.mockReturnValueOnce(okJson(googleResult({})));

    await resolve(geocodeWithFallback('Swami Samarth Hall', 'India', 'IN'));

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.searchParams.get('address')).toBe('Swami Samarth Hall, India');
  });

  it('gives the Indian cities in the hardcoded table their state', async () => {
    const result = await geocodeWithFallback('Mumbai', 'India', 'IN');

    expect(result).toMatchObject({ tier: 'city_table', state: 'Maharashtra', locality: 'Mumbai' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
