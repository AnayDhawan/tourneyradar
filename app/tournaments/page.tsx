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

const LIST_URL = 'https://www.tourneyradar.com/tournaments';

// Search and rating views are unlimited in number and duplicate the plain list, so they
// stay out of the index with their canonical URL on /tournaments.
//
// Later pages of the plain list (?page=2 and on) are each canonical to themselves (#274).
// Pointing them at page 1 tells search engines that page 2 is a copy of page 1, which it
// is not, and they then drop it and the links on it. Tournament pages are in the sitemap
// as well, so this only decides whether the list pages themselves can be indexed. Page 1
// and any malformed page value use the plain /tournaments URL.
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const sp = await searchParams;
  const filtered = isFilteredList({
    q: sp.q || '',
    ratingPresent: parseRatingParam(sp.rating).present,
  });
  if (filtered) return { ...baseMetadata, robots: { index: false, follow: true } };

  const page = parseListPage(sp.page);
  if (page === 1) return baseMetadata;

  const url = `${LIST_URL}?page=${page}`;
  const title = `Browse Chess Tournaments, Page ${page}`;
  return {
    ...baseMetadata,
    title,
    alternates: { canonical: url },
    openGraph: { ...baseMetadata.openGraph, title: `${title} | TourneyRadar`, url },
    twitter: { ...baseMetadata.twitter, title: `${title} | TourneyRadar` },
  };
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
