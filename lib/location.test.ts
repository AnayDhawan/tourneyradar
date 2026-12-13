import { describe, expect, it } from 'vitest';
import { placeColumns, splitLocation } from './location';

describe('placeColumns', () => {
  const venue = { city: 'Yashwant Bhavan', country: 'India' };

  it('keeps the venue in location and uses the resolved locality and state', () => {
    expect(placeColumns({ ...venue, locality: 'Mumbai', state: 'Maharashtra' })).toEqual({
      location: 'Yashwant Bhavan',
      city: 'Mumbai',
      state: 'Maharashtra',
    });
  });

  it('falls back to the venue and the country when nothing was resolved', () => {
    expect(placeColumns(venue)).toEqual({
      location: 'Yashwant Bhavan',
      city: 'Yashwant Bhavan',
      state: 'India',
    });
  });

  it('can resolve a state without a locality', () => {
    expect(placeColumns({ ...venue, state: 'Goa' })).toEqual({
      location: 'Yashwant Bhavan',
      city: 'Yashwant Bhavan',
      state: 'Goa',
    });
  });
});

describe('splitLocation', () => {
  it('keeps the venue as the city and the whole line as the address', () => {
    const raw = 'Virudhai Vidhyalaya CBSE School , Erumanur salai, Virudhachalam 606001';

    expect(splitLocation(raw, 'India')).toEqual({
      city: 'Virudhai Vidhyalaya CBSE School',
      address: 'Virudhai Vidhyalaya CBSE School , Erumanur salai, Virudhachalam 606001',
    });
  });

  it('has no address when the line is a single segment', () => {
    expect(splitLocation('Lower Parel', 'India')).toEqual({ city: 'Lower Parel', address: '' });
  });

  it('falls back to the country when the page has no location', () => {
    expect(splitLocation(undefined, 'India')).toEqual({ city: 'India', address: '' });
    expect(splitLocation('   ', 'India')).toEqual({ city: 'India', address: '' });
  });

  it('collapses line breaks and repeated spaces', () => {
    expect(splitLocation('Hall A,\n  Andheri   East,\tMumbai', 'India')).toEqual({
      city: 'Hall A',
      address: 'Hall A, Andheri East, Mumbai',
    });
  });

  it('caps a runaway location blob', () => {
    const long = `Hall, ${'x'.repeat(500)}`;
    expect(splitLocation(long, 'India').address.length).toBeLessThanOrEqual(200);
  });
});
