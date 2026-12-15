import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { revalidatePath, revalidateTag } = vi.hoisted(() => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath, revalidateTag }));

import { MAX_TARGETED_IDS } from '@/lib/revalidation';
import { POST } from './route';

const SECRET = 'test-secret';

function request(body?: string, auth: string | null = `Bearer ${SECRET}`) {
  const headers: Record<string, string> = {};
  if (auth !== null) headers.authorization = auth;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return new NextRequest('http://localhost/api/revalidate', { method: 'POST', headers, body });
}

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', SECRET);
  revalidatePath.mockReset();
  revalidateTag.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/revalidate, access', () => {
  it('refuses every request when no secret is configured', async () => {
    vi.stubEnv('CRON_SECRET', '');
    const res = await POST(request('{"ids":[],"countries":[]}'));
    expect(res.status).toBe(503);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it('refuses a missing token', async () => {
    const res = await POST(request(undefined, null));
    expect(res.status).toBe(401);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('refuses a wrong token, including one of a different length', async () => {
    expect((await POST(request(undefined, 'Bearer nope'))).status).toBe(401);
    expect((await POST(request(undefined, `Bearer ${SECRET}x`))).status).toBe(401);
    expect((await POST(request(undefined, `bearer ${SECRET}`))).status).toBe(401);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe('POST /api/revalidate, targeted', () => {
  it('expires only the listed tournament and country pages', async () => {
    const res = await POST(request(JSON.stringify({ ids: ['cr_1', 'ecf_2'], countries: ['IN'] })));
    expect(await res.json()).toMatchObject({ revalidated: true, mode: 'targeted', paths: 3 });
    expect(revalidatePath.mock.calls.map((c) => c[0])).toEqual(['/tournaments/cr_1', '/tournaments/ecf_2', '/country/in']);
    expect(revalidateTag).toHaveBeenCalledWith('tournaments', 'max');
  });

  it('expires no page for an empty change list, only the data caches', async () => {
    const res = await POST(request(JSON.stringify({ ids: [], countries: [] })));
    expect(await res.json()).toMatchObject({ mode: 'targeted', paths: 0 });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(revalidateTag).toHaveBeenCalledWith('tournaments', 'max');
  });

  it('stays targeted at exactly the cap', async () => {
    const ids = Array.from({ length: MAX_TARGETED_IDS }, (_, i) => `cr_${i}`);
    const res = await POST(request(JSON.stringify({ ids, countries: [] })));
    expect(await res.json()).toMatchObject({ mode: 'targeted', paths: MAX_TARGETED_IDS });
  });
});

describe('POST /api/revalidate, expire everything', () => {
  it('does so with no body, as the workflow did before change lists', async () => {
    const res = await POST(request());
    expect(await res.json()).toMatchObject({ revalidated: true, mode: 'all' });
    expect(revalidatePath.mock.calls).toEqual([
      ['/tournaments/[id]', 'page'],
      ['/country/[code]', 'page'],
    ]);
  });

  it('does so when the body is not JSON', async () => {
    const res = await POST(request('not json'));
    expect(await res.json()).toMatchObject({ mode: 'all' });
  });

  it('does so when the body is not a well-formed plan', async () => {
    const res = await POST(request(JSON.stringify({ ids: ['../admin'], countries: [] })));
    expect(await res.json()).toMatchObject({ mode: 'all' });
    expect(revalidatePath).toHaveBeenCalledTimes(2);
  });

  it('does so when more than the cap changed', async () => {
    const ids = Array.from({ length: MAX_TARGETED_IDS + 1 }, (_, i) => `cr_${i}`);
    const res = await POST(request(JSON.stringify({ ids, countries: ['in'] })));
    expect(await res.json()).toMatchObject({ mode: 'all' });
    expect(revalidatePath).toHaveBeenCalledTimes(2);
  });
});
