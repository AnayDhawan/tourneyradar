import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { MAX_TARGETED_IDS, parsePlan, pathsForPlan } from '@/lib/revalidation';

export const dynamic = 'force-dynamic';

// Constant-time, so the secret cannot be guessed from how long a wrong token takes to refuse.
function bearerMatches(header: string | null, secret: string): boolean {
  const given = Buffer.from(header ?? '');
  const wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

// Called by the scrape workflow once the merged data is written, so cached
// pages (home, dataset, API caches that carry the `tournaments` tag) refresh
// right away instead of waiting out their TTL. Locked to the same bearer
// secret as the cron route. With no secret configured it refuses every
// request, so it can never be an open cache-purge endpoint.
//
// The body is optional: `{ "ids": ["cr_1"], "countries": ["in"] }`, the tournaments the scrape
// changed and their countries (see lib/revalidation.ts). With it, only those pages are expired.
// Tournament pages cache for a week and every rewrite is a metered ISR write, so expiring all
// 20,000+ of them after each scrape is what ran the Hobby plan over its limit. Without a usable
// body, or with more than MAX_TARGETED_IDS ids, every tournament and country page is expired, as
// before.
export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'Revalidation is not configured' }, { status: 503 });
  }
  if (!bearerMatches(request.headers.get('authorization'), secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // "max" serves the stale page while the fresh one is built in the background.
  revalidateTag('tournaments', 'max');

  const body = await request.json().catch(() => null);
  const plan = parsePlan(body);
  const at = new Date().toISOString();

  if (plan && plan.ids.length <= MAX_TARGETED_IDS) {
    // Tournament and country pages carry no tag, so expire them by path. Each page rebuilds on
    // its next visit; a page nobody asks for again costs nothing.
    const paths = pathsForPlan(plan);
    for (const path of paths) revalidatePath(path);
    return NextResponse.json({ revalidated: true, tag: 'tournaments', mode: 'targeted', paths: paths.length, at });
  }

  revalidatePath('/tournaments/[id]', 'page');
  revalidatePath('/country/[code]', 'page');
  return NextResponse.json({ revalidated: true, tag: 'tournaments', mode: 'all', at });
}
