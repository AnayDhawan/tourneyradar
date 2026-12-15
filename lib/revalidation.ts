import type { SupabaseClient } from '@supabase/supabase-js';

// Which cached pages a scrape run has to expire.
//
// Tournament pages are cached for a week and every rewrite is a metered ISR write (Vercel Hobby
// includes 200K a month). Expiring every tournament page after each scrape means one write per
// crawled page per scrape, 20,000+ pages deep. A scrape changes a few hundred rows, so the scraper
// writes the ids it changed and /api/revalidate expires only those pages.

type Row = Record<string, unknown>;

export interface RevalidationPlan {
  ids: string[];
  countries: string[];
}

export interface ChangedEntry {
  next: Row;
  stored?: Row;
}

// Above this many changed pages, expire the whole set instead of listing paths one by one. A run
// that touches this many rows (a new region, a geocoder fix) has nothing left worth sparing.
export const MAX_TARGETED_IDS = 3000;

// Columns that move on every upsert without changing what a visitor sees.
const IGNORED_KEYS = new Set(['scraped_at', 'updated_at', 'created_at']);

const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const COUNTRY_PATTERN = /^[A-Za-z]{2,3}$/;

export function sameValue(a: unknown, b: unknown): boolean {
  const x = a ?? null;
  const y = b ?? null;
  if (x === y) return true;
  if (x === null || y === null) return false;
  if (typeof x === 'number' || typeof y === 'number') {
    const nx = Number(x);
    const ny = Number(y);
    // A coordinate column may round (to 5 or 6 decimals), so a shift of about a metre is the
    // database rounding, not a change. A real geocoding fix moves a pin by far more. Counts and
    // ratings are whole numbers, so this never merges two different ones.
    if (Number.isFinite(nx) && Number.isFinite(ny)) return Math.abs(nx - ny) < 1e-5;
  }
  if (typeof x === 'object' || typeof y === 'object') return JSON.stringify(x) === JSON.stringify(y);
  return String(x) === String(y);
}

// A row with no stored copy is new. Otherwise it changed when any column the scraper writes differs.
export function rowChanged(next: Row, stored: Row | undefined): boolean {
  if (!stored) return true;
  for (const key of Object.keys(next)) {
    if (IGNORED_KEYS.has(key)) continue;
    if (!sameValue(next[key], stored[key])) return true;
  }
  return false;
}

function codeOf(row: Row | undefined): string | null {
  const code = row?.country_code;
  return typeof code === 'string' && COUNTRY_PATTERN.test(code) ? code.toLowerCase() : null;
}

export function planFromRows(entries: ChangedEntry[]): RevalidationPlan {
  const ids = new Set<string>();
  const countries = new Set<string>();
  for (const { next, stored } of entries) {
    if (!rowChanged(next, stored)) continue;
    const id = next.id;
    if (typeof id === 'string' && ID_PATTERN.test(id)) ids.add(id);
    // A row that moved country changes both country pages.
    for (const code of [codeOf(next), codeOf(stored)]) if (code) countries.add(code);
  }
  return { ids: [...ids].sort(), countries: [...countries].sort() };
}

export function mergePlans(...plans: RevalidationPlan[]): RevalidationPlan {
  const ids = new Set<string>();
  const countries = new Set<string>();
  for (const plan of plans) {
    plan.ids.forEach((id) => ids.add(id));
    plan.countries.forEach((c) => countries.add(c));
  }
  return { ids: [...ids].sort(), countries: [...countries].sort() };
}

// The request body of POST /api/revalidate. Anything that is not a well-formed plan gives null, and
// the route then expires every page, which is the safe direction.
export function parsePlan(value: unknown): RevalidationPlan | null {
  if (!value || typeof value !== 'object') return null;
  const { ids, countries } = value as { ids?: unknown; countries?: unknown };
  if (!Array.isArray(ids) || !Array.isArray(countries)) return null;
  if (!ids.every((id) => typeof id === 'string' && ID_PATTERN.test(id))) return null;
  if (!countries.every((c) => typeof c === 'string' && COUNTRY_PATTERN.test(c))) return null;
  return {
    ids: [...new Set(ids as string[])],
    countries: [...new Set((countries as string[]).map((c) => c.toLowerCase()))],
  };
}

export function pathsForPlan(plan: RevalidationPlan): string[] {
  return [...plan.ids.map((id) => `/tournaments/${id}`), ...plan.countries.map((c) => `/country/${c}`)];
}

export async function fetchStoredRows(client: SupabaseClient, ids: string[], columns: string[]): Promise<Map<string, Row>> {
  const out = new Map<string, Row>();
  const select = [...new Set(['id', 'country_code', ...columns])].join(',');
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await client.from('tournaments').select(select).in('id', ids.slice(i, i + 200));
    if (error) throw new Error(`reading stored rows: ${error.message}`);
    for (const row of (data ?? []) as unknown as Row[]) out.set(String(row.id), row);
  }
  return out;
}
