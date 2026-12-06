import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { cacheCallSpy, requestScopedMemo } = vi.hoisted(() => ({
  cacheCallSpy: vi.fn(),
  requestScopedMemo: new Map<string, Map<string, unknown>>(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
  permanentRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  usePathname: () => '/ke/resources/grade-10-mathematics-term-1-examination',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/config/server-env', () => ({
  getServerEnv: () => ({
    FASTIFY_INTERNAL_URL: 'http://127.0.0.1:3001',
    NODE_ENV: 'test',
  }),
}));
vi.mock('next/font/google', () => ({
  Plus_Jakarta_Sans: () => ({ variable: '--font-sans' }),
  IBM_Plex_Mono: () => ({ variable: '--font-mono' }),
}));

// Simulate per-request React.cache memoization cleanly in jsdom vitest environment
vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  let fnCounter = 0;
  return {
    ...actual,
    cache: <T extends (...args: never[]) => unknown>(fn: T): T => {
      const fnKey = `fn_${++fnCounter}`;
      return ((...args: unknown[]) => {
        cacheCallSpy(fnKey, args);
        let store = requestScopedMemo.get(fnKey);
        if (!store) {
          store = new Map<string, unknown>();
          requestScopedMemo.set(fnKey, store);
        }
        const argKey = JSON.stringify(args);
        if (store.has(argKey)) {
          return store.get(argKey);
        }
        const result = (fn as unknown as (...a: unknown[]) => unknown)(...args);
        store.set(argKey, result);
        return result;
      }) as unknown as T;
    },
  };
});

import { publicEnv } from '@/config/public-env';
import type {
  CatalogueResourceDetailDto,
  ResourceSeoMetadataDto,
} from '@/lib/api/types';
import {
  buildLearningResourceJsonLd,
  buildResourceBreadcrumbJsonLd,
  fetchResourceSeoMetadata,
  resolveResourcePageSeo,
} from '@/lib/seo/resource-seo';
import {
  CanonicalOriginError,
  normalizeToCanonicalOriginUrl,
  resolveOptionalMetadataBaseOrigin,
  resolvePublicSiteOrigin,
  serializeSafeJsonLd,
} from '@/lib/seo/site-origin';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '../..');

const RESOURCE_ID = '11111111-1111-1111-1111-111111111111';

const baseResource: CatalogueResourceDetailDto = {
  id: RESOURCE_ID,
  title: 'Grade 10 Mathematics Exam',
  slug: 'grade-10-mathematics-term-1-examination',
  description: 'Verified term 1 exam paper.',
  qualityLabel: 'VERIFIED',
  quality: {
    label: 'VERIFIED',
    displayMark: '✓',
    isVerified: true,
    verifiedAt: '2026-02-01T10:00:00.000Z',
  },
  sourceName: 'KNEC',
  sourceReference: 'KNEC/2026',
  resourceType: {
    id: '22222222-2222-2222-2222-222222222222',
    code: 'PAST_PAPERS',
    name: 'Past Papers',
    slug: 'past-papers',
    pillar: 'PAST_PAPERS',
  },
  country: {
    id: '33333333-3333-3333-3333-333333333333',
    name: 'Kenya',
    isoCode: 'KE',
    urlPrefix: 'ke',
  },
  curriculum: {
    id: '44444444-4444-4444-4444-444444444444',
    code: 'CBC',
    name: 'Competency-Based Curriculum',
  },
  curriculumVersion: null,
  educationLevel: {
    id: '55555555-5555-5555-5555-555555555555',
    code: 'SENIOR_SCHOOL',
    name: 'Senior School',
  },
  grade: {
    id: '66666666-6666-6666-6666-666666666666',
    code: 'GRADE_10',
    name: 'Grade 10',
  },
  pathway: null,
  subject: {
    id: '77777777-7777-7777-7777-777777777777',
    code: 'MATH',
    name: 'Mathematics',
  },
  topic: {
    id: '88888888-8888-8888-8888-888888888888',
    code: 'ALGEBRA',
    name: 'Algebra',
  },
  school: null,
  academicYear: 2026,
  term: 1,
  publishedVersion: {
    id: '99999999-9999-9999-9999-999999999999',
    versionNumber: 1,
    versionLabel: 'v1.0.0',
    title: 'Grade 10 Mathematics Exam </script><script>alert(1)</script>',
    publishedAt: '2026-01-15T08:00:00.000Z',
  },
  fileCount: 1,
  primaryFile: null,
  files: [],
  commerce: {
    isPaid: false,
    isPurchasable: false,
    pricingStatus: 'FREE',
    currencyCode: 'KES',
    priceMinor: null,
    productId: null,
    offerId: null,
  },
};

const sampleBackendSeo: ResourceSeoMetadataDto = {
  id: RESOURCE_ID,
  slug: 'grade-10-mathematics-term-1-examination',
  title: 'Grade 10 Mathematics Term 1 Exam',
  description: 'SEO description for Grade 10 Mathematics exam.',
  canonicalUrl: 'https://stale-backend.example.com/ke/resources/grade-10-mathematics-term-1-examination',
  country: {
    id: '33333333-3333-3333-3333-333333333333',
    name: 'Kenya',
    isoCode: 'KE',
    urlPrefix: 'ke',
  },
  openGraph: {
    title: 'Grade 10 Mathematics Term 1 Exam',
    description: 'SEO description for Grade 10 Mathematics exam.',
    url: 'https://stale-backend.example.com/ke/resources/grade-10-mathematics-term-1-examination',
    type: 'article',
    siteName: 'ElimuPin',
    locale: 'en_KE',
  },
  twitter: {
    card: 'summary',
    title: 'Grade 10 Mathematics Term 1 Exam',
    description: 'SEO description for Grade 10 Mathematics exam.',
  },
  robots: {
    index: true,
    follow: true,
  },
};

describe('Stage 4 WP-S4-1 & WP-S4-2: Technical SEO, Robots, Metadata & Structured Data', () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    requestScopedMemo.clear();
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
  });

  describe('Canonical origin & environment security', () => {
    it('requires valid HTTPS public CANONICAL_DOMAIN in production and rejects localhost/loopback/local/http', () => {
      expect(() =>
        resolvePublicSiteOrigin({ NODE_ENV: 'production' }),
      ).toThrow(CanonicalOriginError);

      expect(() =>
        resolvePublicSiteOrigin({
          NODE_ENV: 'production',
          CANONICAL_DOMAIN: 'http://elimupin.co.ke',
        }),
      ).toThrow(/https/i);

      for (const badHost of [
        'https://localhost:3000',
        'https://127.0.0.1:3000',
        'https://[::1]:3000',
        'https://elimupin.local',
        'https://internal.localhost',
        'https://192.168.1.50',
        'https://intranet',
        'https://elimupin.co.ke/subpath',
      ]) {
        expect(() =>
          resolvePublicSiteOrigin({
            NODE_ENV: 'production',
            CANONICAL_DOMAIN: badHost,
          }),
        ).toThrow(CanonicalOriginError);
      }

      expect(
        resolvePublicSiteOrigin({
          NODE_ENV: 'production',
          CANONICAL_DOMAIN: 'https://elimupin.co.ke/',
        }),
      ).toBe('https://elimupin.co.ke');

      expect(
        resolveOptionalMetadataBaseOrigin({
          NODE_ENV: 'production',
          NEXT_PHASE: 'phase-production-build',
        }),
      ).toBeUndefined();

      expect(resolvePublicSiteOrigin({ NODE_ENV: 'test' })).toBe(
        'http://localhost:3000',
      );
      expect('CANONICAL_DOMAIN' in publicEnv).toBe(false);
    });

    it('normalizes backend canonical URLs onto validated frontend canonical origin', () => {
      const normalized = normalizeToCanonicalOriginUrl(
        'https://internal-backend.local:3001/ke/resources/grade-10-mathematics-term-1-examination',
        '/ke/resources/grade-10-mathematics-term-1-examination',
        {
          NODE_ENV: 'production',
          CANONICAL_DOMAIN: 'https://elimupin.co.ke',
        },
      );
      expect(normalized).toBe(
        'https://elimupin.co.ke/ke/resources/grade-10-mathematics-term-1-examination',
      );
    });
  });

  describe('Root layout metadataBase, homepage canonical, robots.txt & noindex policies', () => {
    it('configures metadataBase, title template, OpenGraph & Twitter without overriding child canonicals', async () => {
      process.env.CANONICAL_DOMAIN = 'https://elimupin.co.ke';
      const layoutMod = await import('@/app/layout');
      const rootMeta = await layoutMod.generateMetadata();

      expect(rootMeta.metadataBase?.toString()).toBe('https://elimupin.co.ke/');
      expect(rootMeta.title).toEqual(
        expect.objectContaining({ template: '%s | ElimuPin' }),
      );
      expect(rootMeta.alternates?.canonical).toBeUndefined();
      expect(rootMeta.openGraph).toEqual(
        expect.objectContaining({ siteName: 'ElimuPin', locale: 'en_KE' }),
      );
      expect(rootMeta.twitter).toEqual(
        expect.objectContaining({ card: 'summary' }),
      );
    });

    it('resolves / and /ke both canonically to /ke and removes hidden table from app/page.tsx', async () => {
      process.env.CANONICAL_DOMAIN = 'https://elimupin.co.ke';
      const homeMod = await import('@/app/page');
      const countryMod = await import('@/app/[country]/page');

      const homeMeta = await homeMod.generateMetadata();
      const keMeta = await countryMod.generateMetadata({
        params: Promise.resolve({ country: 'ke' }),
      });
      const ugMeta = await countryMod.generateMetadata({
        params: Promise.resolve({ country: 'ug' }),
      });

      expect(homeMeta.alternates?.canonical).toBe('https://elimupin.co.ke/ke');
      expect(keMeta.alternates?.canonical).toBe('https://elimupin.co.ke/ke');
      expect(ugMeta.robots).toEqual({ index: false, follow: false });

      const homeSource = fs.readFileSync(
        path.join(WEB_ROOT, 'src/app/page.tsx'),
        'utf8',
      );
      expect(homeSource).not.toContain('<table');
      expect(homeSource).not.toContain('<tbody');
    });

    it('allows HTML metadata crawling for private routes while applying noindex,nofollow and referencing validated sitemap', async () => {
      process.env.CANONICAL_DOMAIN = 'https://elimupin.co.ke';
      const robotsMod = await import('@/app/robots');
      const authLayoutMod = await import('@/app/(auth)/layout');
      const dashboardLayoutMod = await import('@/app/(dashboard)/layout');
      const checkoutMod = await import('@/app/checkout/page');

      const robotsConfig = robotsMod.default();
      expect(robotsConfig.sitemap).toBe('https://elimupin.co.ke/sitemap.xml');
      expect(robotsConfig.rules).toEqual({
        userAgent: '*',
        allow: '/',
        disallow: ['/api/'],
      });

      expect(authLayoutMod.metadata.robots).toEqual({ index: false, follow: false });
      expect(dashboardLayoutMod.metadata.robots).toEqual({
        index: false,
        follow: false,
      });
      expect(checkoutMod.metadata.robots).toEqual({ index: false, follow: false });
    });

    it('applies noindex,follow and clean hub canonicals on query-bearing /ke/resources and /ke/updates', async () => {
      process.env.CANONICAL_DOMAIN = 'https://elimupin.co.ke';
      const resourcesMod = await import('@/app/[country]/resources/page');
      const updatesMod = await import('@/app/[country]/updates/page');

      const cleanResMeta = await resourcesMod.generateMetadata({
        params: Promise.resolve({ country: 'ke' }),
        searchParams: Promise.resolve({}),
      });
      expect(cleanResMeta.alternates?.canonical).toBe(
        'https://elimupin.co.ke/ke/resources',
      );
      expect(cleanResMeta.robots).toEqual({ index: true, follow: true });

      const searchResMeta = await resourcesMod.generateMetadata({
        params: Promise.resolve({ country: 'ke' }),
        searchParams: Promise.resolve({ q: 'mathematics' }),
      });
      expect(searchResMeta.alternates?.canonical).toBe(
        'https://elimupin.co.ke/ke/resources',
      );
      expect(searchResMeta.robots).toEqual({ index: false, follow: true });

      const searchUpdMeta = await updatesMod.generateMetadata({
        params: Promise.resolve({ country: 'ke' }),
        searchParams: Promise.resolve({ category: 'circulars' }),
      });
      expect(searchUpdMeta.alternates?.canonical).toBe(
        'https://elimupin.co.ke/ke/updates',
      );
      expect(searchUpdMeta.robots).toEqual({ index: false, follow: true });

      const nonKeResMeta = await resourcesMod.generateMetadata({
        params: Promise.resolve({ country: 'tz' }),
        searchParams: Promise.resolve({}),
      });
      expect(nonKeResMeta.robots).toEqual({ index: false, follow: false });
    });
  });

  describe('WP-S4-2 Resource SEO, React.cache deduplication & truthful JSON-LD', () => {
    it('calls /api/v1/seo/resources/:id strictly with UUID and deduplicates across generateMetadata and page render', async () => {
      process.env.CANONICAL_DOMAIN = 'https://elimupin.co.ke';

      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes(`/api/v1/catalogue/resources/${baseResource.slug}`)) {
          return new Response(JSON.stringify({ data: baseResource }), { status: 200 });
        }
        if (url.endsWith(`/api/v1/seo/resources/${RESOURCE_ID}`)) {
          return new Response(JSON.stringify({ data: sampleBackendSeo }), {
            status: 200,
          });
        }
        return new Response(null, { status: 404 });
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const detailPageMod = await import('@/app/[country]/resources/[slug]/page');

      const meta = await detailPageMod.generateMetadata({
        params: Promise.resolve({ country: 'ke', slug: baseResource.slug }),
      });
      expect(meta.alternates?.canonical).toBe(
        `https://elimupin.co.ke/ke/resources/${baseResource.slug}`,
      );

      const pageEl = await detailPageMod.default({
        params: Promise.resolve({ country: 'ke', slug: baseResource.slug }),
        searchParams: Promise.resolve({}),
      });

      // Exactly 1 catalogue detail fetch + 1 SEO UUID fetch across BOTH metadata & page render
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const seoCalls = fetchMock.mock.calls.filter(([u]) =>
        String(u).includes('/api/v1/seo/resources/'),
      );
      expect(seoCalls).toHaveLength(1);
      expect(String(seoCalls[0][0])).toContain(RESOURCE_ID);
      expect(String(seoCalls[0][0])).not.toContain(baseResource.slug);

      let container!: HTMLElement;
      await act(async () => {
        const rendered = render(pageEl as React.ReactElement);
        container = rendered.container;
      });
      const jsonLdTags = container.querySelectorAll(
        'script[type="application/ld+json"]',
      );
      expect(jsonLdTags).toHaveLength(2);
      expect(jsonLdTags[0].textContent).toContain('"@type":"LearningResource"');
      expect(jsonLdTags[1].textContent).toContain('"@type":"BreadcrumbList"');
    });

    it('falls back to catalogue metadata when SEO endpoint fails and never passes non-UUID to SEO endpoint', async () => {
      globalThis.fetch = vi.fn(async () => new Response(null, { status: 500 })) as unknown as typeof fetch;
      expect(await fetchResourceSeoMetadata('not-a-uuid')).toBeNull();
      expect(globalThis.fetch).not.toHaveBeenCalled();

      expect(await fetchResourceSeoMetadata(RESOURCE_ID)).toBeNull();

      const resolved = resolveResourcePageSeo({
        resource: baseResource,
        seoMetadata: null,
        countryPrefix: 'ke',
        envMap: { NODE_ENV: 'production', CANONICAL_DOMAIN: 'https://elimupin.co.ke' },
      });
      expect(resolved.canonicalUrl).toBe(
        `https://elimupin.co.ke/ke/resources/${baseResource.slug}`,
      );
      expect(resolved.title).toContain('Grade 10 Mathematics Exam');
    });

    it('emits truthful Offer for FREE & PAID_AVAILABLE KES, omits Offer for PAID_UNAVAILABLE, fabricates zero fields, and escapes XSS', () => {
      const resolved = resolveResourcePageSeo({
        resource: baseResource,
        seoMetadata: null,
        countryPrefix: 'ke',
        envMap: { NODE_ENV: 'production', CANONICAL_DOMAIN: 'https://elimupin.co.ke' },
      });

      const freeJsonLd = buildLearningResourceJsonLd({
        resource: baseResource,
        resolvedSeo: resolved,
      });
      expect(freeJsonLd.isAccessibleForFree).toBe(true);
      expect(freeJsonLd.offers).toEqual(
        expect.objectContaining({
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'KES',
        }),
      );
      expect(freeJsonLd.author).toBeUndefined();
      expect(freeJsonLd.creator).toBeUndefined();
      expect(freeJsonLd.publisher).toBeUndefined();
      expect(freeJsonLd.aggregateRating).toBeUndefined();
      expect(freeJsonLd.review).toBeUndefined();

      const paidAvailableJsonLd = buildLearningResourceJsonLd({
        resource: {
          ...baseResource,
          qualityLabel: 'PREMIUM',
          commerce: {
            isPaid: true,
            isPurchasable: true,
            pricingStatus: 'PAID_AVAILABLE',
            currencyCode: 'KES',
            priceMinor: '150000',
            productId: 'prod-1',
            offerId: 'offer-1',
          },
        },
        resolvedSeo: resolved,
      });
      expect(paidAvailableJsonLd.isAccessibleForFree).toBe(false);
      expect(paidAvailableJsonLd.offers).toEqual(
        expect.objectContaining({
          '@type': 'Offer',
          price: '1500',
          priceCurrency: 'KES',
        }),
      );

      const paidUnavailableJsonLd = buildLearningResourceJsonLd({
        resource: {
          ...baseResource,
          qualityLabel: 'PREMIUM',
          commerce: {
            isPaid: true,
            isPurchasable: false,
            pricingStatus: 'PAID_UNAVAILABLE',
            currencyCode: null,
            priceMinor: null,
            productId: null,
            offerId: null,
          },
        },
        resolvedSeo: resolved,
      });
      expect(paidUnavailableJsonLd.isAccessibleForFree).toBe(false);
      expect(paidUnavailableJsonLd.offers).toBeUndefined();

      const serialized = serializeSafeJsonLd(freeJsonLd);
      expect(serialized).not.toContain('</script>');
      expect(serialized).toContain('\\u003c/script\\u003e');

      const breadcrumbs = buildResourceBreadcrumbJsonLd({
        resource: baseResource,
        resolvedSeo: resolved,
        countryPrefix: 'ke',
        envMap: { NODE_ENV: 'production', CANONICAL_DOMAIN: 'https://elimupin.co.ke' },
      });
      expect(breadcrumbs['@type']).toBe('BreadcrumbList');
    });

    it('contains zero AdSense artifacts in Stage 4 files', () => {
      const stage4Files = [
        'src/app/layout.tsx',
        'src/app/page.tsx',
        'src/app/robots.ts',
        'src/app/sitemap.ts',
        'src/lib/seo/site-origin.ts',
        'src/lib/seo/resource-seo.ts',
        'src/lib/seo/sitemap-builder.ts',
      ];
      for (const rel of stage4Files) {
        const content = fs.readFileSync(path.join(WEB_ROOT, rel), 'utf8').toLowerCase();
        expect(content).not.toContain('adsense');
        expect(content).not.toContain('adsbygoogle');
        expect(content).not.toContain('ads.txt');
      }
      expect(fs.existsSync(path.join(WEB_ROOT, 'public/ads.txt'))).toBe(false);
    });
  });
});
