import type { Metadata } from 'next';
import { unstable_cache } from 'next/cache';
import TournamentsClient from './TournamentsClient';
import { queryTournaments } from '@/lib/tournaments';
import { parseRatingParam } from '@/lib/rating-filter';
import { isCacheableList, isFilteredList, parseListPage } from '@/lib/tournaments-list';
import { generateStaticPageMetadata } from '@/app/lib/metadata';

type SearchParams = Promise<{ page?: string; q?: string; rating?: string | string[] }>;

const baseMetadata = generateStaticPageMetadata(
  '/tournaments',
  'Browse Chess Tournaments',
  'Browse and filter 1,000+ upcoming chess tournaments worldwide. Filter by country, format, date, and FIDE rating status.',
);

// Search and rating views are unlimited in number and duplicate the plain list, so they
// stay out of the index. The canonical URL already points at /tournaments.
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const sp = await searchParams;
  const filtered = isFilteredList({
    q: sp.q || '',
    ratingPresent: parseRatingParam(sp.rating).present,
  });
  return filtered ? { ...baseMetadata, robots: { index: false, follow: true } } : baseMetadata;
}

export default async function TournamentsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const page = parseListPage(sp.page);
  const q = sp.q || '';
  const ratingParam = parseRatingParam(sp.rating);

  const loadTournaments = () => queryTournaments({ page, q, rating: ratingParam.rating });

  // Only the plain list is cached. A cache entry per search term or rating would let
  // crawlers create ISR writes without limit (see lib/tournaments-list.ts).
  const result = isCacheableList({ page, q, ratingPresent: ratingParam.present })
    ? await unstable_cache(loadTournaments, ['tournaments-list', String(page)], {
        revalidate: 86400,
        tags: ['tournaments'],
      })()
    : await loadTournaments();

  return (
    <TournamentsClient
      initialTournaments={result.tournaments}
      page={result.page}
      totalPages={result.totalPages}
      total={result.total}
      q={q}
      ratingParam={ratingParam}
    />
  );
}
