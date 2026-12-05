import { describe, expect, it } from 'vitest';
import {
  countryOf,
  decodeEntities,
  dedupeEcfBatch,
  ecfEventToRow,
  isNotATournament,
  matchesStoredEvent,
  ecfPageUrl,
  parseCategory,
  parseRounds,
  parseTimeControls,
  type EcfEvent,
} from './ecf';

// Shaped like the real API events seen on 2026-12-05 (fields trimmed to what the module reads).
function event(overrides: Partial<EcfEvent> = {}): EcfEvent {
  return {
    id: 123,
    title: 'Dartford Christmas Blitz I',
    url: 'https://www.englishchess.org.uk/event/dartford-christmas-blitz-i/',
    website: 'https://www.dartfordchess.com/dartford-blitz/',
    description: '<p>13-round Swiss, Blitz 3+2 (3 minutes plus 2 seconds per move). ECF rated.</p>',
    start_date: '2026-12-05 10:30:00',
    end_date: '2026-12-05 15:00:00',
    status: 'publish',
    is_virtual: false,
    hide_from_listings: false,
    categories: [{ slug: 'disability-friendly' }, { slug: 'ecf-rated' }],
    organizer: [{ organizer: 'Miroslav Danov' }],
    venue: { venue: 'The Mick Jagger Centre', city: 'Dartford', country: null, geo_lat: 51.4451759, geo_lng: 0.2062111 },
    ...overrides,
  };
}

function rowOf(ev: EcfEvent) {
  const r = ecfEventToRow(ev);
  if (!('row' in r)) throw new Error(`skipped: ${r.skip}`);
  return r.row;
}

describe('ecfEventToRow', () => {
  it('maps an in-person event to a row with an ecf_ id and the source link', () => {
    const row = rowOf(event());
    expect(row).toMatchObject({
      id: 'ecf_123',
      name: 'Dartford Christmas Blitz I',
      start_date: '2026-12-05',
      end_date: '2026-12-05',
      city: 'Dartford',
      country: 'England',
      country_code: 'GB',
      organizer: 'Miroslav Danov',
      source_url: 'https://www.englishchess.org.uk/event/dartford-christmas-blitz-i/',
      external_link: 'https://www.dartfordchess.com/dartford-blitz/',
      lat: 51.4451759,
      lng: 0.2062111,
      fide_rated: false,
      category: 'Blitz',
      rounds: 13,
      time_control: '3+2',
    });
  });

  it('skips online and virtual events', () => {
    expect(ecfEventToRow(event({ is_virtual: true }))).toEqual({ skip: 'online' });
    expect(ecfEventToRow(event({ categories: [{ slug: 'online' }] }))).toEqual({ skip: 'online' });
  });

  it('skips hidden and unpublished events and ones without a start date', () => {
    expect(ecfEventToRow(event({ hide_from_listings: true }))).toEqual({ skip: 'hidden' });
    expect(ecfEventToRow(event({ status: 'draft' }))).toEqual({ skip: 'not-published' });
    expect(ecfEventToRow(event({ start_date: '' }))).toEqual({ skip: 'no-date' });
  });

  it('reads fide-rated from the categories', () => {
    expect(rowOf(event({ categories: [{ slug: 'ecf-rated' }, { slug: 'fide-rated' }] })).fide_rated).toBe(true);
  });

  it('leaves coordinates null when the venue has none, or has no venue at all (an empty array)', () => {
    expect(rowOf(event({ venue: { city: 'Reading', geo_lat: null, geo_lng: null } }))).toMatchObject({ lat: null, lng: null, city: 'Reading' });
    expect(rowOf(event({ venue: [] }))).toMatchObject({ lat: null, lng: null, city: '', country: 'England' });
  });

  it('accepts coordinates sent as strings', () => {
    expect(rowOf(event({ venue: { city: 'X', geo_lat: '52.1', geo_lng: '-1.5' } }))).toMatchObject({ lat: 52.1, lng: -1.5 });
  });

  it('decodes HTML entities in the title and drops a website that is not a URL', () => {
    const row = rowOf(event({ title: 'Hastings &#8211; Rapidplay &amp; Blitz', website: 'see flyer' }));
    expect(row.name).toBe('Hastings - Rapidplay & Blitz');
    expect(row.external_link).toBeNull();
  });

  it('never ends before it starts', () => {
    expect(rowOf(event({ end_date: '2026-12-01 10:00:00' })).end_date).toBe('2026-12-05');
  });
});

describe('countryOf', () => {
  it('reads an empty country or "United Kingdom" as England', () => {
    expect(countryOf(null)).toEqual({ country: 'England', country_code: 'GB' });
    expect(countryOf({ country: 'United Kingdom' })).toEqual({ country: 'England', country_code: 'GB' });
  });

  it('keeps another UK nation by name', () => {
    expect(countryOf({ country: 'wales' })).toEqual({ country: 'Wales', country_code: 'GB' });
  });

  it('keeps a country outside the UK when it is known', () => {
    expect(countryOf({ country: 'Spain' })).toEqual({ country: 'Spain', country_code: 'ES' });
  });
});

describe('parseTimeControls and parseCategory', () => {
  it('reads bare and written-out controls with their FIDE category', () => {
    expect(parseTimeControls('Blitz 3+2')).toEqual([{ label: '3+2', category: 'Blitz' }]);
    expect(parseTimeControls('45 minutes plus 15 second increment')).toEqual([{ label: '45+15', category: 'Classical' }]);
    expect(parseTimeControls('25 mins + 10 secs')).toEqual([{ label: '25+10', category: 'Rapid' }]);
  });

  it('leaves the category null when sections differ, but keeps the controls', () => {
    expect(parseCategory('Weekend Congress', 'Rapid 15+10 on Saturday, standard 90+30 on Sunday')).toEqual({ category: null, timeControl: '15+10, 90+30' });
  });

  it('falls back to the title only when no control is written', () => {
    expect(parseCategory('3rd University of Reading Rapidplay', 'Six rounds, two sections.')).toEqual({ category: 'Rapid', timeControl: null });
    expect(parseCategory('Newcastle City Library FIDE Blitz', '')).toEqual({ category: 'Blitz', timeControl: null });
    expect(parseCategory('Rapidplay and Blitz day', '')).toEqual({ category: null, timeControl: null });
    expect(parseCategory('County Championship', 'Open to all.')).toEqual({ category: null, timeControl: null });
  });

  it('does not read an out-of-range pair as a control', () => {
    expect(parseTimeControls('Entry 500+75 places')).toEqual([]);
  });
});

describe('parseRounds', () => {
  it('reads digits and number words', () => {
    expect(parseRounds('9-round FIDE-rated Open Swiss')).toBe(9);
    expect(parseRounds('A six round ECF rated Swiss')).toBe(6);
    expect(parseRounds('5 rounds over the weekend')).toBe(5);
    expect(parseRounds('Open to all')).toBeNull();
  });
});

describe('decodeEntities and ecfPageUrl', () => {
  it('turns dashes and smart quotes into plain ones', () => {
    expect(decodeEntities('A &#8211; B &#8217;s')).toBe("A - B 's");
  });

  it('builds the page URL', () => {
    expect(ecfPageUrl('2026-12-05', 2)).toBe('https://www.englishchess.org.uk/wp-json/tribe/events/v1/events?start_date=2026-12-05&per_page=50&page=2');
  });
});

describe('isNotATournament', () => {
  it('drops meetings, simuls and unrated camps, clubs and training', () => {
    expect(isNotATournament('ECF AGM', ['meeting'])).toBe(true);
    expect(isNotATournament('Simul with a GM', ['simultaneous-display', 'ecf-rated'])).toBe(true);
    expect(isNotATournament('Wallace Chess Christmas Camp Swiss Cottage', ['juniors-only', 'unrated-event'])).toBe(true);
    expect(isNotATournament('CheckMate Kids - Monthly Chess & Go Club', ['juniors-only'])).toBe(true);
    expect(isNotATournament('Kent Junior Chess Association Training', ['juniors-only'])).toBe(true);
  });

  it('keeps rated events and unrated tournaments', () => {
    expect(isNotATournament('Beckenham FIDE Rated Club Championships 2026/27', ['ecf-rated', 'fide-rated'])).toBe(false);
    expect(isNotATournament('Primary Enrichment Chess Tournament 2027', ['juniors-only', 'unrated-event'])).toBe(false);
  });

  it('is applied by ecfEventToRow', () => {
    expect(ecfEventToRow(event({ title: 'Kent Junior Chess Association Training', categories: [{ slug: 'juniors-only' }] }))).toEqual({ skip: 'not-a-tournament' });
  });
});

describe('dedupeEcfBatch', () => {
  it('merges an exact repeat but keeps the standard and rapid nights of one club apart', () => {
    const rows = [
      { name: '7th 4NCL Easter Congress', start_date: '2027-03-26' },
      { name: '7th 4NCL Easter Congress', start_date: '2027-03-26' },
      { name: 'Muswell Hill FIDE Standard', start_date: '2027-01-12' },
      { name: 'Muswell Hill FIDE Rapid', start_date: '2027-01-12' },
    ];
    const out = dedupeEcfBatch(rows);
    expect(out.merged).toBe(1);
    expect(out.rows.map((r) => r.name)).toEqual(['7th 4NCL Easter Congress', 'Muswell Hill FIDE Standard', 'Muswell Hill FIDE Rapid']);
  });
});

describe('matchesStoredEvent', () => {
  const ecf = (name: string, start_date = '2026-12-12') => ({ id: 'ecf_1', name, start_date });
  const cr = (name: string, start_date = '2026-12-12') => ({ id: 'cr_1', name, start_date });

  it('matches a congress the other source lists as one row per section', () => {
    expect(matchesStoredEvent(ecf('Southall FIDE Congress'), cr('Southall Congress 261212 U1900'))).toBe(true);
    expect(matchesStoredEvent(ecf('London Christmas Congress', '2026-12-28'), cr('London Christmas Congress 2026 - Open / U21 / U18', '2026-12-28'))).toBe(true);
    expect(matchesStoredEvent(ecf('LJCC Finals (U18, U16, U12, U8)', '2026-12-28'), cr('LJCC Finals 2026  -  U16', '2026-12-28'))).toBe(true);
  });

  it('matches names the shared score scores just under its threshold', () => {
    expect(matchesStoredEvent(ecf('Kent Christmas Blitz @ Snodland'), cr('Kent Christmas Blitz'))).toBe(true);
    expect(matchesStoredEvent(ecf('2026 Cardiff University Open', '2026-12-06'), cr('Cardiff University Open', '2026-12-06'))).toBe(true);
    expect(matchesStoredEvent(ecf('Stroud Open Rapid Play', '2027-01-30'), cr('Stroud Rapid Play - Winter January 2007', '2027-01-30'))).toBe(true);
  });

  it('does not match a different date, only generic words, or a blitz against the same day\'s rapid', () => {
    expect(matchesStoredEvent(ecf('Southall FIDE Congress', '2026-12-13'), cr('Southall Congress 261212 U1900'))).toBe(false);
    expect(matchesStoredEvent(ecf('Christmas Blitz'), cr('Christmas Rapid Open'))).toBe(false);
    expect(matchesStoredEvent(ecf('Birmingham FIDE Blitz 5+3', '2027-03-27'), cr('Birmingham FIDE Rapid 15+5 on 27/March/2027 - U1300', '2027-03-27'))).toBe(false);
    expect(matchesStoredEvent(ecf('Beckenham FIDE Rated Club Championships 2026/27', '2026-12-16'), cr('Castlehill Online Club Championship 2026-2027', '2026-12-16'))).toBe(false);
  });

  it('does not match two places far apart that share a word', () => {
    expect(
      matchesStoredEvent({ ...ecf('Kingston Open'), lat: 51.41, lng: -0.3 }, { ...cr('Kingston Open'), lat: 53.74, lng: -0.33 }),
    ).toBe(false);
  });
});
