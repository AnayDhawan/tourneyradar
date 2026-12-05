// The embeddable tournament finder: an <iframe> any site can put on a page (/embed), set up from its query string.
// Pure helpers only; app/embed/EmbedWidget.tsx renders it and app/widget/page.tsx documents it.

export const SITE_ORIGIN = 'https://www.tourneyradar.com';
export const EMBED_DEFAULT_LIMIT = 8;
export const EMBED_MAX_LIMIT = 30;

export type EmbedCategory = 'Classical' | 'Rapid' | 'Blitz';
export type EmbedTheme = 'light' | 'dark' | 'auto';

export interface EmbedOptions {
  /** ISO 3166-1 alpha-2, upper case. */
  country: string | null;
  category: EmbedCategory | null;
  fideOnly: boolean;
  limit: number;
  theme: EmbedTheme;
}

const CATEGORIES: Record<string, EmbedCategory> = { classical: 'Classical', rapid: 'Rapid', blitz: 'Blitz' };

/** The widget's options from its query string. Anything malformed falls back to the default instead of failing. */
export function parseEmbedOptions(params: URLSearchParams): EmbedOptions {
  const country = (params.get('country') ?? '').trim().toUpperCase();
  const category = CATEGORIES[(params.get('category') ?? '').trim().toLowerCase()] ?? null;
  const fide = (params.get('fide') ?? '').trim().toLowerCase();
  const rawLimit = Number.parseInt(params.get('limit') ?? '', 10);
  const theme = (params.get('theme') ?? '').trim().toLowerCase();
  return {
    country: /^[A-Z]{2}$/.test(country) ? country : null,
    category,
    fideOnly: fide === '1' || fide === 'true' || fide === 'yes',
    limit: Number.isFinite(rawLimit) ? Math.min(EMBED_MAX_LIMIT, Math.max(1, rawLimit)) : EMBED_DEFAULT_LIMIT,
    theme: theme === 'dark' || theme === 'auto' ? theme : 'light',
  };
}

export const EMBED_COLUMNS = 'id,name,date,end_date,city,country,country_code,category,fide_rated';

/**
 * The PostgREST query for the widget's list: published, starting today or later, soonest first, filtered by the
 * options. Every value is validated by parseEmbedOptions first, so nothing from the page's URL reaches the query raw.
 */
export function embedQuery(options: EmbedOptions, today: string): string {
  const q = new URLSearchParams();
  q.set('select', EMBED_COLUMNS);
  q.set('status', 'eq.published');
  q.set('date', `gte.${today}`);
  if (options.country) q.set('country_code', `eq.${options.country}`);
  if (options.category) q.set('category', `eq.${options.category}`);
  if (options.fideOnly) q.set('fide_rated', 'is.true');
  q.set('order', 'date.asc,id.asc');
  q.set('limit', String(options.limit));
  return q.toString();
}

/** The query string for /embed that reproduces these options, omitting defaults. */
export function embedSearch(options: Partial<EmbedOptions>): string {
  const q = new URLSearchParams();
  if (options.country) q.set('country', options.country);
  if (options.category) q.set('category', options.category.toLowerCase());
  if (options.fideOnly) q.set('fide', '1');
  if (options.limit && options.limit !== EMBED_DEFAULT_LIMIT) q.set('limit', String(options.limit));
  if (options.theme && options.theme !== 'light') q.set('theme', options.theme);
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** The copy-paste snippet for a site that wants the widget. */
export function embedSnippet(options: Partial<EmbedOptions>, height = 520): string {
  return `<iframe src="${SITE_ORIGIN}/embed${embedSearch(options)}" title="Upcoming chess tournaments from TourneyRadar" width="100%" height="${height}" style="border:0;border-radius:12px;max-width:640px" loading="lazy"></iframe>`;
}

/** "5 Dec 2026" or "5 - 7 Dec 2026" or "28 Dec 2026 - 5 Jan 2027", in UTC so it matches the stored date. */
export function embedDateRange(start: string, end: string | null): string {
  const fmt = (d: string, opts: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...opts });
  if (!end || end === start) return fmt(start, { day: 'numeric', month: 'short', year: 'numeric' });
  const [sy, sm] = start.split('-');
  const [ey, em] = end.split('-');
  if (sy === ey && sm === em) return `${fmt(start, { day: 'numeric' })} - ${fmt(end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  if (sy === ey) return `${fmt(start, { day: 'numeric', month: 'short' })} - ${fmt(end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  return `${fmt(start, { day: 'numeric', month: 'short', year: 'numeric' })} - ${fmt(end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}
