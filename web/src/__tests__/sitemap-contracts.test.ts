import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/config/server-env', () => ({
  getServerEnv: () => ({
    FASTIFY_INTERNAL_URL: 'http://127.0.0.1:3001',
    NODE_ENV: 'production',
  }),
}));

import {
  buildElimuPinSitemap,
  SITEMAP_MAX_URLS,
  SitemapGenerationError,
  SitemapProtocolLimitError,
} from '@/lib/seo/sitemap-builder';

function makeResourcePage(page: number, count: number, total: number, hasMore: boolean) {
  const start = (page - 1) * 100 + 1;
  return {
    data: Array.from({ length: count }, (_, idx) => {
      const n = start + idx;
      return {
        id: `res-${n}`,
        title: `Resource ${n}`,
        slug: `resource-${n}`,
        country: { id: 'ke', name: 'Kenya', isoCode: 'KE', urlPrefix: 'ke' },
        publishedVersion: {
          id: `rv-${n}`,
          versionNumber: 1,
          versionLabel: 'v1',
          publishedAt: '2026-02-01T10:00:00.000Z',
        },
      };
    }),
    meta: { page, pageSize: 100, total, hasMore },
  };
}

function makeUpdatesPage(page: number, total: number, hasMore: boolean) {
  const start = (page - 1) * 100 + 1;
  const count = page === 1 && total > 100 ? 100 : total - (page - 1) * 100;
  return {
    data: Array.from({ length: count }, (_, idx) => {
      const n = start + idx;
      const isRegional = n % 2 === 0;
      return {
        id: `upd-${n}`,
        title: `Update ${n}`,
        slug: `update-${n}`,
        publishedAt: '2026-02-05T08:00:00.000Z',
        country: isRegional
          ? null
          : { id: 'ke', name: 'Kenya', isoCode: 'KE', urlPrefix: 'ke' },
      };
    }),
    meta: { page, pageSize: 100, total, hasMore },
  };
}

describe('Stage 4 WP-S4-1F: Sitemap Completeness, Integrity & Hard Failure Contracts', () => {
  const prodEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'production',
    CANONICAL_DOMAIN: 'https://elimupin.co.ke',
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('paginates through all pages until meta.hasMore === false and excludes unsupported or cancelled content', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/v1/catalogue/resources') {
        expect(url.searchParams.get('country')).toBe('ke');
        expect(url.searchParams.get('sort')).toBe('oldest');
        expect(url.searchParams.get('pageSize')).toBe('100');
        const page = Number(url.searchParams.get('page'));
        if (page === 1) {
          return new Response(JSON.stringify(makeResourcePage(1, 100, 105, true)), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({
            ...makeResourcePage(2, 5, 105, false),
            data: [
              ...makeResourcePage(2, 4, 105, false).data,
              {
                id: 'res-unsupported-ug',
                title: 'Uganda Resource',
                slug: 'uganda-resource',
                country: { id: 'ug', name: 'Uganda', isoCode: 'UG', urlPrefix: 'ug' },
                publishedVersion: { publishedAt: '2026-02-01T10:00:00.000Z' },
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.pathname === '/api/v1/updates') {
        expect(url.searchParams.get('includeRegional')).toBe('true');
        const page = Number(url.searchParams.get('page'));
        if (page === 1) {
          return new Response(JSON.stringify(makeUpdatesPage(1, 102, true)), {
            status: 200,
          });
        }
        return new Response(JSON.stringify(makeUpdatesPage(2, 102, false)), {
          status: 200,
        });
      }

      if (url.pathname === '/api/v1/calendar/official') {
        return new Response(
          JSON.stringify({
            data: {
              events: [
                {
                  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                  status: 'ACTIVE',
                  updatedAt: '2026-02-10T00:00:00.000Z',
                },
                {
                  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                  status: 'CANCELLED',
                  updatedAt: '2026-02-10T00:00:00.000Z',
                },
              ],
            },
          }),
          { status: 200 },
        );
      }

      return new Response(null, { status: 404 });
    });

    const entries = await buildElimuPinSitemap({
      envMap: prodEnv,
      fetchImpl: fetchMock as unknown as typeof fetch,
      internalBaseUrl: 'http://127.0.0.1:3001',
    });

    const urls = entries.map((e) => e.url);
    expect(urls).toContain('https://elimupin.co.ke/ke');
    expect(urls).toContain('https://elimupin.co.ke/ke/resources');
    expect(urls).toContain('https://elimupin.co.ke/ke/updates');
    expect(urls).toContain('https://elimupin.co.ke/ke/calendar');
    // `/` canonicalizes to `/ke`, so `/` is not duplicated
    expect(urls).not.toContain('https://elimupin.co.ke/');
    expect(urls).toContain('https://elimupin.co.ke/ke/resources/resource-1');
    expect(urls).toContain('https://elimupin.co.ke/ke/resources/resource-104');
    expect(urls).not.toContain('https://elimupin.co.ke/ug/resources/uganda-resource');
    expect(urls).toContain('https://elimupin.co.ke/ke/updates/update-1');
    expect(urls).toContain('https://elimupin.co.ke/updates/update-2');
    expect(urls).toContain('https://elimupin.co.ke/ke/updates/update-101');
    expect(urls).toContain('https://elimupin.co.ke/updates/update-102');
    expect(urls).toContain(
      'https://elimupin.co.ke/ke/calendar/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    );
    expect(urls).not.toContain(
      'https://elimupin.co.ke/ke/calendar/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    );
    // 4 hubs + 104 KE resources + 102 updates + 1 active event
    expect(entries).toHaveLength(211);
  });

  it('throws and logs sanitized error when upstream fails (never returns static hub fallback)', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const s = String(input);
      if (s.includes('/api/v1/catalogue/resources')) {
        return new Response('Upstream crashed for http://secret-internal:3001', {
          status: 503,
        });
      }
      if (s.includes('/api/v1/updates')) {
        return new Response(JSON.stringify(makeUpdatesPage(1, 0, false)), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ data: { events: [] } }), { status: 200 });
    });

    await expect(
      buildElimuPinSitemap({
        envMap: prodEnv,
        fetchImpl: fetchMock as unknown as typeof fetch,
        internalBaseUrl: 'http://secret-internal:3001',
      }),
    ).rejects.toThrow(SitemapGenerationError);

    expect(errorSpy).toHaveBeenCalled();
    const logged = errorSpy.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(logged).not.toContain('secret-internal');
  });

  it('rejects duplicate IDs (stalled page), empty page with hasMore=true, and inconsistent totals', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    // Case 1: Empty page with hasMore=true
    const emptyWithMore = vi.fn(async (input: RequestInfo | URL) => {
      const s = String(input);
      if (s.includes('/api/v1/catalogue/resources')) {
        return new Response(
          JSON.stringify({ data: [], meta: { page: 1, pageSize: 100, total: 5, hasMore: true } }),
          { status: 200 },
        );
      }
      if (s.includes('/api/v1/updates')) {
        return new Response(JSON.stringify(makeUpdatesPage(1, 0, false)), { status: 200 });
      }
      return new Response(JSON.stringify({ data: { events: [] } }), { status: 200 });
    });

    await expect(
      buildElimuPinSitemap({
        envMap: prodEnv,
        fetchImpl: emptyWithMore as unknown as typeof fetch,
        internalBaseUrl: 'http://127.0.0.1:3001',
      }),
    ).rejects.toThrow(/Empty page/);

    // Case 2: Repeated IDs across pages (stalled pagination)
    const repeatedIds = vi.fn(async (input: RequestInfo | URL) => {
      const s = String(input);
      if (s.includes('/api/v1/catalogue/resources')) {
        return new Response(
          JSON.stringify({
            ...makeResourcePage(1, 100, 150, true),
            meta: {
              page: Number(new URL(s).searchParams.get('page')),
              pageSize: 100,
              total: 150,
              hasMore: Number(new URL(s).searchParams.get('page')) === 1,
            },
          }),
          { status: 200 },
        );
      }
      if (s.includes('/api/v1/updates')) {
        return new Response(JSON.stringify(makeUpdatesPage(1, 0, false)), { status: 200 });
      }
      return new Response(JSON.stringify({ data: { events: [] } }), { status: 200 });
    });

    await expect(
      buildElimuPinSitemap({
        envMap: prodEnv,
        fetchImpl: repeatedIds as unknown as typeof fetch,
        internalBaseUrl: 'http://127.0.0.1:3001',
      }),
    ).rejects.toThrow(/Duplicate item or stalled pagination/);
  });

  it('throws SitemapProtocolLimitError when total eligible URLs exceed 50,000', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const overflowFetch = vi.fn(async (input: RequestInfo | URL) => {
      const s = String(input);
      if (s.includes('/api/v1/catalogue/resources')) {
        return new Response(
          JSON.stringify(makeResourcePage(1, 100, SITEMAP_MAX_URLS + 50, true)),
          { status: 200 },
        );
      }
      if (s.includes('/api/v1/updates')) {
        return new Response(JSON.stringify(makeUpdatesPage(1, 0, false)), { status: 200 });
      }
      return new Response(JSON.stringify({ data: { events: [] } }), { status: 200 });
    });

    await expect(
      buildElimuPinSitemap({
        envMap: prodEnv,
        fetchImpl: overflowFetch as unknown as typeof fetch,
        internalBaseUrl: 'http://127.0.0.1:3001',
      }),
    ).rejects.toThrow(SitemapProtocolLimitError);
  });

  // Stage 5 WP-S5-FIX-06: Bounded concurrency + deterministic page ordering
  it('fetches multi-page collections with bounded concurrency and preserves deterministic page order', async () => {
    let inFlightResources = 0;
    let maxInFlightResources = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/v1/catalogue/resources') {
        const page = Number(url.searchParams.get('page'));
        inFlightResources += 1;
        if (inFlightResources > maxInFlightResources) {
          maxInFlightResources = inFlightResources;
        }
        // Delay lower pages slightly longer inside batch to verify deterministic ordering
        const delayMs = page === 1 ? 5 : ((5 - (page % 4)) * 4);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        inFlightResources -= 1;

        const total = 650; // 7 pages
        const count = page === 7 ? 50 : 100;
        const hasMore = page < 7;
        return new Response(JSON.stringify(makeResourcePage(page, count, total, hasMore)), {
          status: 200,
        });
      }

      if (url.pathname === '/api/v1/updates') {
        return new Response(JSON.stringify(makeUpdatesPage(1, 0, false)), { status: 200 });
      }

      return new Response(JSON.stringify({ data: { events: [] } }), { status: 200 });
    });

    const entries = await buildElimuPinSitemap({
      envMap: prodEnv,
      fetchImpl: fetchMock as unknown as typeof fetch,
      internalBaseUrl: 'http://127.0.0.1:3001',
      concurrency: 3,
    });

    // Bounded concurrency respected (>1 parallel, <=3 max in-flight)
    expect(maxInFlightResources).toBeGreaterThan(1);
    expect(maxInFlightResources).toBeLessThanOrEqual(3);

    const resourceUrls = entries
      .filter((e) => e.url.startsWith('https://elimupin.co.ke/ke/resources/'))
      .map((e) => e.url);

    expect(resourceUrls).toHaveLength(650);
    expect(resourceUrls[0]).toBe('https://elimupin.co.ke/ke/resources/resource-1');
    expect(resourceUrls[99]).toBe('https://elimupin.co.ke/ke/resources/resource-100');
    expect(resourceUrls[299]).toBe('https://elimupin.co.ke/ke/resources/resource-300');
    expect(resourceUrls[649]).toBe('https://elimupin.co.ke/ke/resources/resource-650');
  });

  // Stage 5 WP-S5-FIX-06: Mid-batch HTTP failure & inconsistent total across concurrent pages fail closed
  it('fails closed on mid-batch upstream error or inconsistent total across concurrent pages', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    // Case 1: Page 4 returns 500 during batch fetch
    const midBatchFail = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/v1/catalogue/resources') {
        const page = Number(url.searchParams.get('page'));
        if (page === 4) {
          return new Response('Internal error', { status: 500 });
        }
        return new Response(
          JSON.stringify(makeResourcePage(page, page === 5 ? 50 : 100, 450, page < 5)),
          { status: 200 },
        );
      }
      if (url.pathname === '/api/v1/updates') {
        return new Response(JSON.stringify(makeUpdatesPage(1, 0, false)), { status: 200 });
      }
      return new Response(JSON.stringify({ data: { events: [] } }), { status: 200 });
    });

    await expect(
      buildElimuPinSitemap({
        envMap: prodEnv,
        fetchImpl: midBatchFail as unknown as typeof fetch,
        internalBaseUrl: 'http://127.0.0.1:3001',
        concurrency: 3,
      }),
    ).rejects.toThrow(SitemapGenerationError);

    // Case 2: Total shifts between page 1 and concurrent page 3
    const inconsistentTotal = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/v1/catalogue/resources') {
        const page = Number(url.searchParams.get('page'));
        const total = page === 3 ? 351 : 350;
        return new Response(
          JSON.stringify(makeResourcePage(page, page === 4 ? 50 : 100, total, page < 4)),
          { status: 200 },
        );
      }
      if (url.pathname === '/api/v1/updates') {
        return new Response(JSON.stringify(makeUpdatesPage(1, 0, false)), { status: 200 });
      }
      return new Response(JSON.stringify({ data: { events: [] } }), { status: 200 });
    });

    await expect(
      buildElimuPinSitemap({
        envMap: prodEnv,
        fetchImpl: inconsistentTotal as unknown as typeof fetch,
        internalBaseUrl: 'http://127.0.0.1:3001',
        concurrency: 3,
      }),
    ).rejects.toThrow(/Inconsistent pagination totals/);
  });
});
