import { unstable_cache } from 'next/cache';
import { preconnect } from 'react-dom';
import HomePageClient from './HomePageClient';
import { generateOrganizationJsonLd, generateWebsiteJsonLd, serializeJsonLd } from '@/app/lib/metadata';
import { getMapTournaments } from '@/lib/tournaments';

const MAP_FIELDS =
  'id, name, date, end_date, city, state, country, country_code, lat, lng, category, fide_rated, source, source_url, external_link, location';

const getCachedTournaments = unstable_cache(
  async () => getMapTournaments(MAP_FIELDS),
  ['home-tournaments'],
  // 30 minutes, the same freshness as /api/tournaments. The scrape workflow also purges
  // the `tournaments` tag through /api/revalidate as soon as new data is written.
  { revalidate: 1800, tags: ['tournaments'] }
);

// The homepage map preview loads OpenStreetMap tiles as soon as it mounts; connecting to the
// tile hosts while the page parses saves a round trip on each (#286).
const TILE_HOSTS = ['https://a.tile.openstreetmap.org', 'https://b.tile.openstreetmap.org', 'https://c.tile.openstreetmap.org'];

export default async function HomePage() {
  for (const host of TILE_HOSTS) preconnect(host);
  const tournaments = await getCachedTournaments();
  // Counted from the rows the maps draw, so the numbers and the pins cannot disagree. A separate
  // select for country codes stops at 1000 rows and undercounts the countries.
  const stats = {
    total: tournaments.length,
    countries: new Set(tournaments.map((t) => t.country_code).filter(Boolean)).size,
    mapped: tournaments.filter((t) => Number.isFinite(t.lat) && Number.isFinite(t.lng)).length,
  };

  const websiteJsonLd = generateWebsiteJsonLd();
  const organizationJsonLd = generateOrganizationJsonLd();

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(websiteJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(organizationJsonLd) }}
      />
      <HomePageClient initialTournaments={tournaments} stats={stats} />
    </>
  );
}
