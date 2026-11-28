import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockRouterPush,
  mockNotFoundError,
  mockRedirectError,
  mockNotFound,
  mockPermanentRedirect,
} = vi.hoisted(() => {
  const notFoundErr = new Error('NEXT_NOT_FOUND');
  const redirectErr = new Error('NEXT_REDIRECT');
  return {
    mockRouterPush: vi.fn(),
    mockNotFoundError: notFoundErr,
    mockRedirectError: redirectErr,
    mockNotFound: vi.fn(() => {
      throw notFoundErr;
    }),
    mockPermanentRedirect: vi.fn((url: string) => {
      redirectErr.message = `NEXT_REDIRECT:${url}`;
      throw redirectErr;
    }),
  };
});

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => '/ke/updates',
  useSearchParams: () => new URLSearchParams('includeRegional=true'),
  notFound: mockNotFound,
  permanentRedirect: mockPermanentRedirect,
}));

import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { UpdateDetailView } from '@/components/updates/update-detail-view';
import {
  resolveUpdateDetailHref,
  UpdateSummaryCard,
} from '@/components/updates/update-summary-card';
import {
  buildUpdatesHubHref,
  UpdatesHubShell,
} from '@/components/updates/updates-hub-shell';
import { BrowserApiClient } from '@/lib/api/browser-client';
import type {
  CurriculumTaxonomyItem,
  EducationUpdateCategoryDto,
  PublicUpdateDetailDto,
  PublicUpdateSummaryDto,
} from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';
import { ThemeProvider } from '@/providers/theme-provider';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '../..');

const kenyaUpdateSummary: PublicUpdateSummaryDto = {
  id: 'upd-ke-001',
  title: 'Ministry Releases 2026 Senior School Transition Circular',
  slug: 'senior-school-transition-2026',
  summary: 'Official pathways and county placement schedule for Grade 9 learners.',
  publicationStatus: 'PUBLISHED',
  publishedAt: '2026-09-12T08:00:00.000Z',
  canonicalUrl: 'https://elimupin.co.ke/ke/updates/senior-school-transition-2026',
  country: {
    id: 'country-ke',
    name: 'Kenya',
    isoCode: 'KE',
    urlPrefix: 'ke',
  },
  category: {
    id: 'cat-policy',
    name: 'Policy & Circulars',
    slug: 'policy-circulars',
  },
};

const regionalUpdateSummary: PublicUpdateSummaryDto = {
  id: 'upd-reg-001',
  title: 'East Africa Curriculum Harmonization Advisory',
  slug: 'ea-curriculum-harmonization-advisory',
  summary: 'Regional guidance on cross-border academic equivalency.',
  publicationStatus: 'PUBLISHED',
  publishedAt: '2026-09-10T08:00:00.000Z',
  canonicalUrl: 'https://elimupin.co.ke/updates/ea-curriculum-harmonization-advisory',
  country: null,
  category: {
    id: 'cat-curriculum',
    name: 'Curriculum Announcements',
    slug: 'curriculum-announcements',
  },
};

const kenyaUpdateDetail: PublicUpdateDetailDto = {
  ...kenyaUpdateSummary,
  body: 'Paragraph one detailing Grade 10 STEM and Humanities tracks.\n\nParagraph two with <script>alert("xss")</script> and <img src=x onerror=alert(1)> literal safety check.\nLine two inside paragraph two.',
  seo: {
    title: 'Senior School Transition Circular 2026 | ElimuPin Kenya',
    description: 'Official circular detailing Senior School STEM and Humanities placement.',
    canonicalUrl: 'https://elimupin.co.ke/ke/updates/senior-school-transition-2026',
    openGraph: {
      title: 'Senior School Transition Circular 2026 | ElimuPin Kenya',
      description: 'Official circular detailing Senior School STEM and Humanities placement.',
      url: 'https://elimupin.co.ke/ke/updates/senior-school-transition-2026',
      type: 'article',
      siteName: 'ElimuPin',
      locale: 'en_KE',
    },
    twitter: {
      card: 'summary',
      title: 'Senior School Transition Circular 2026 | ElimuPin Kenya',
      description: 'Official circular detailing Senior School STEM and Humanities placement.',
    },
    robots: {
      index: true,
      follow: true,
    },
  },
  curricula: [
    {
      id: 'curr-cbc',
      code: 'CBC',
      name: 'Competency Based Curriculum (CBC)',
      slug: 'cbc',
      countryId: 'country-ke',
    },
  ],
  resources: [
    {
      id: 'res-1',
      title: 'Senior School Career Pathways Guide',
      slug: 'senior-school-pathways-guide',
      qualityLabel: 'VERIFIED',
      displayOrder: 1,
    },
  ],
  createdAt: '2026-09-11T08:00:00.000Z',
  updatedAt: '2026-09-12T08:00:00.000Z',
};

const sampleCategories: EducationUpdateCategoryDto[] = [
  {
    id: 'cat-policy',
    name: 'Policy & Circulars',
    slug: 'policy-circulars',
    description: null,
    status: 'ACTIVE',
  },
  {
    id: 'cat-curriculum',
    name: 'Curriculum Announcements',
    slug: 'curriculum-announcements',
    description: null,
    status: 'ACTIVE',
  },
];

const sampleCurricula: CurriculumTaxonomyItem[] = [
  {
    id: 'curr-cbc',
    name: 'Competency Based Curriculum (CBC)',
    code: 'CBC',
    slug: 'cbc',
    status: 'ACTIVE',
  },
];

describe('ElimuPin Phase 1 Education Updates Public Hub Contracts', () => {
  beforeEach(() => {
    mockRouterPush.mockReset();
    mockNotFound.mockClear();
    mockPermanentRedirect.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('resolves country-aware detail URLs strictly without fabricating countries', () => {
    expect(resolveUpdateDetailHref(kenyaUpdateSummary)).toBe(
      '/ke/updates/senior-school-transition-2026',
    );
    expect(
      resolveUpdateDetailHref({
        slug: 'my-update',
        country: { urlPrefix: 'KE' },
      }),
    ).toBe('/ke/updates/my-update');
    expect(resolveUpdateDetailHref(regionalUpdateSummary)).toBe(
      '/updates/ea-curriculum-harmonization-advisory',
    );
    expect(
      resolveUpdateDetailHref({ slug: 'missing-country', country: undefined }),
    ).toBeNull();
    expect(
      resolveUpdateDetailHref({ slug: '   ', country: null }),
    ).toBeNull();
    expect(
      resolveUpdateDetailHref({
        slug: 'bad-prefix',
        country: { urlPrefix: 'javascript:alert(1)' },
      }),
    ).toBeNull();
  });

  it('renders UpdateSummaryCard with regional/country distinction and safe link fallback', () => {
    const { container: keContainer, unmount: unmountKe } = render(
      React.createElement(UpdateSummaryCard, { item: kenyaUpdateSummary }),
    );
    expect(keContainer).toHaveTextContent('Kenya');
    expect(keContainer).toHaveTextContent('Policy & Circulars');
    const keLinks = Array.from(keContainer.querySelectorAll('a'));
    expect(keLinks).toHaveLength(2);
    for (const anchor of keLinks) {
      expect(anchor).toHaveAttribute(
        'href',
        '/ke/updates/senior-school-transition-2026',
      );
    }
    unmountKe();

    const { container: regContainer } = render(
      React.createElement(UpdateSummaryCard, { item: regionalUpdateSummary }),
    );
    expect(regContainer).toHaveTextContent('Regional Advisory');
    const regLinks = Array.from(regContainer.querySelectorAll('a'));
    expect(regLinks).toHaveLength(2);
    for (const anchor of regLinks) {
      expect(anchor).toHaveAttribute(
        'href',
        '/updates/ea-curriculum-harmonization-advisory',
      );
    }
  });

  it('syncs UpdatesHubShell search, category, curriculum, and pagination links with includeRegional=true', () => {
    render(
      React.createElement(UpdatesHubShell, {
        country: 'ke',
        initialData: {
          data: [kenyaUpdateSummary, regionalUpdateSummary],
          meta: { page: 1, pageSize: 2, total: 5, hasMore: true },
        },
        categories: sampleCategories,
        curricula: sampleCurricula,
        searchQuery: 'transition',
        selectedCategory: 'policy-circulars',
        selectedCurriculum: 'cbc',
        page: 1,
      }),
    );

    expect(screen.getByText('5 updates')).toBeDefined();
    expect(screen.getByText(/Includes Kenya & regional advisories/i)).toBeDefined();

    // Clear filters targets clean /ke/updates?includeRegional=true
    const clearLink = screen.getByRole('link', { name: 'Clear filters' });
    expect(clearLink).toHaveAttribute('href', '/ke/updates?includeRegional=true');

    // Pagination Next link preserves search, category, curriculum, includeRegional=true, and page=2
    const nextLink = screen.getByRole('link', { name: 'Next' });
    const nextHref = nextLink.getAttribute('href') || '';
    expect(nextHref).toContain('/ke/updates?');
    expect(nextHref).toContain('includeRegional=true');
    expect(nextHref).toContain('q=transition');
    expect(nextHref).toContain('category=policy-circulars');
    expect(nextHref).toContain('curriculum=cbc');
    expect(nextHref).toContain('page=2');

    // Selecting category pushes updated URL resetting page
    const catSelect = screen.getByLabelText('Filter by category');
    fireEvent.change(catSelect, { target: { value: 'curriculum-announcements' } });
    expect(mockRouterPush).toHaveBeenCalledWith(
      buildUpdatesHubHref({
        country: 'ke',
        searchQuery: 'transition',
        category: 'curriculum-announcements',
        curriculum: 'cbc',
        page: 1,
      }),
    );
  });

  it('renders UpdatesHubShell empty and error states honestly', () => {
    const { unmount } = render(
      React.createElement(UpdatesHubShell, {
        country: 'ke',
        initialData: {
          data: [],
          meta: { page: 1, pageSize: 20, total: 0, hasMore: false },
        },
        categories: sampleCategories,
        curricula: sampleCurricula,
        searchQuery: '',
        selectedCategory: '',
        selectedCurriculum: '',
        page: 1,
        hasError: true,
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Updates temporarily unavailable',
    );
    unmount();

    render(
      React.createElement(UpdatesHubShell, {
        country: 'ke',
        initialData: {
          data: [],
          meta: { page: 1, pageSize: 20, total: 0, hasMore: false },
        },
        categories: sampleCategories,
        curricula: sampleCurricula,
        searchQuery: 'nonexistent',
        selectedCategory: '',
        selectedCurriculum: '',
        page: 1,
      }),
    );
    expect(
      screen.getByText('No matching education updates found'),
    ).toBeDefined();
  });

  it('renders UpdateDetailView body as safe plain text without executing HTML tags or dangerouslySetInnerHTML', () => {
    const { container } = render(
      React.createElement(UpdateDetailView, {
        update: kenyaUpdateDetail,
        relatedUpdates: [regionalUpdateSummary],
      }),
    );

    const bodyBox = screen.getByTestId('update-body-content');
    expect(bodyBox).toHaveTextContent('<script>alert("xss")</script>');
    expect(bodyBox).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(bodyBox.querySelectorAll('script')).toHaveLength(0);
    expect(bodyBox.querySelectorAll('img')).toHaveLength(0);

    // Linked published resource
    const resourceLink = screen.getByRole('link', {
      name: 'Senior School Career Pathways Guide',
    });
    expect(resourceLink).toHaveAttribute(
      'href',
      '/ke/resources/senior-school-pathways-guide',
    );

    // Related regional update routes to /updates/<slug>
    const relatedLink = screen.getByRole('link', {
      name: regionalUpdateSummary.title,
    });
    expect(relatedLink).toHaveAttribute(
      'href',
      '/updates/ea-curriculum-harmonization-advisory',
    );
    expect(container.querySelector('h1')).toHaveTextContent(
      kenyaUpdateDetail.title,
    );

    // Verify source files contain zero dangerouslySetInnerHTML
    const filesToAudit = [
      'src/components/updates/update-summary-card.tsx',
      'src/components/updates/updates-hub-shell.tsx',
      'src/components/updates/update-detail-view.tsx',
      'src/app/[country]/updates/page.tsx',
      'src/app/[country]/updates/[slug]/page.tsx',
      'src/app/updates/[slug]/page.tsx',
    ];
    for (const relPath of filesToAudit) {
      const source = fs.readFileSync(path.join(WEB_ROOT, relPath), 'utf8');
      expect(source).not.toContain('dangerouslySetInnerHTML');
    }
  });

  it('enforces SSR /ke/updates and /[country]/updates/[slug] contracts, regional separation, metadata, and escaped JSON-LD', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/updates/categories')) {
        return new Response(JSON.stringify({ data: sampleCategories }), {
          status: 200,
        });
      }
      if (url.includes('/api/v1/curricula')) {
        return new Response(JSON.stringify({ data: sampleCurricula }), {
          status: 200,
        });
      }
      if (url.includes('/api/v1/updates/senior-school-transition-2026/related')) {
        return new Response(JSON.stringify({ data: [regionalUpdateSummary] }), {
          status: 200,
        });
      }
      if (url.includes('/api/v1/updates/senior-school-transition-2026')) {
        return new Response(
          JSON.stringify({
            data: {
              ...kenyaUpdateDetail,
              title: 'Circular </script><script>alert(1)</script>',
            },
          }),
          { status: 200 },
        );
      }
      if (
        url.includes('/api/v1/updates/ea-curriculum-harmonization-advisory/related')
      ) {
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }
      if (
        url.includes('/api/v1/updates/ea-curriculum-harmonization-advisory')
      ) {
        return new Response(
          JSON.stringify({
            data: {
              ...kenyaUpdateDetail,
              ...regionalUpdateSummary,
              country: null,
              curricula: [],
              resources: [],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/updates?')) {
        return new Response(
          JSON.stringify({
            data: [kenyaUpdateSummary, regionalUpdateSummary],
            meta: { page: 1, pageSize: 20, total: 2, hasMore: false },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ error: { code: 'NOT_FOUND' } }), {
        status: 404,
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    // 1. /[country]/updates rejects unsupported country and passes includeRegional=true for ke
    const hubModule = await import('@/app/[country]/updates/page');
    await expect(
      hubModule.default({
        params: Promise.resolve({ country: 'ug' }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');

    const hubEl = await hubModule.default({
      params: Promise.resolve({ country: 'ke' }),
      searchParams: Promise.resolve({ q: 'cbc' }),
    });
    expect(hubEl).toBeDefined();
    const updatesListCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes('/api/v1/updates?'),
    );
    expect(updatesListCall).toBeDefined();
    expect(String(updatesListCall![0])).toContain('country=ke');
    expect(String(updatesListCall![0])).toContain('includeRegional=true');
    expect(String(updatesListCall![0])).toContain('search=cbc');

    // 2. /[country]/updates/[slug] serves KE update, rejects regional update on /ke/updates, and escapes JSON-LD
    const countryDetailModule = await import('@/app/[country]/updates/[slug]/page');
    const keMeta = await countryDetailModule.generateMetadata({
      params: Promise.resolve({
        country: 'ke',
        slug: 'senior-school-transition-2026',
      }),
    });
    expect(keMeta.alternates?.canonical).toBe(
      'https://elimupin.co.ke/ke/updates/senior-school-transition-2026',
    );
    expect(keMeta.robots).toEqual({ index: true, follow: true });

    const keDetailEl = await countryDetailModule.default({
      params: Promise.resolve({
        country: 'ke',
        slug: 'senior-school-transition-2026',
      }),
    });
    const { container: keDetailDom } = render(keDetailEl as React.ReactElement);
    const jsonLdScript = keDetailDom.querySelector(
      'script[type="application/ld+json"]',
    );
    expect(jsonLdScript).not.toBeNull();
    expect(jsonLdScript!.textContent).toContain('NewsArticle');
    expect(jsonLdScript!.textContent).not.toContain('</script>');
    expect(jsonLdScript!.textContent).toContain('\\u003c/script\\u003e');

    // Regional slug under /ke/updates/:slug must 404
    await expect(
      countryDetailModule.default({
        params: Promise.resolve({
          country: 'ke',
          slug: 'ea-curriculum-harmonization-advisory',
        }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');

    // 3. /updates/[slug] serves regional update and redirects country-specific update
    const regionalDetailModule = await import('@/app/updates/[slug]/page');
    const regDetailEl = await regionalDetailModule.default({
      params: Promise.resolve({ slug: 'ea-curriculum-harmonization-advisory' }),
    });
    expect(regDetailEl).toBeDefined();

    await expect(
      regionalDetailModule.default({
        params: Promise.resolve({ slug: 'senior-school-transition-2026' }),
      }),
    ).rejects.toThrow('NEXT_REDIRECT:/ke/updates/senior-school-transition-2026');
  });

  it('keeps SiteHeader and SiteFooter Updates routes on /ke/updates and Calendar routes on /ke/calendar', () => {
    const { unmount: unmountHeader } = render(
      <ThemeProvider>
        <AuthProvider initialUser={null}>
          <SiteHeader />
        </AuthProvider>
      </ThemeProvider>,
    );
    expect(screen.getByRole('link', { name: 'Updates' })).toHaveAttribute(
      'href',
      '/ke/updates',
    );
    expect(screen.getByRole('link', { name: 'Calendar' })).toHaveAttribute(
      'href',
      '/ke/calendar',
    );
    unmountHeader();

    render(React.createElement(SiteFooter));
    expect(
      screen.getByRole('link', { name: 'Education Updates' }),
    ).toHaveAttribute('href', '/ke/updates');
    expect(
      screen.getByRole('link', { name: 'Academic Calendar' }),
    ).toHaveAttribute('href', '/ke/calendar');
  });

  it('calls public Education Updates endpoints accurately from BrowserApiClient', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const s = String(url);
      if (s.endsWith('/updates/categories')) {
        return new Response(JSON.stringify({ data: sampleCategories }), {
          status: 200,
        });
      }
      if (s.includes('/updates/senior-school-transition-2026/related')) {
        return new Response(JSON.stringify({ data: [regionalUpdateSummary] }), {
          status: 200,
        });
      }
      if (s.includes('/updates/senior-school-transition-2026')) {
        return new Response(JSON.stringify({ data: kenyaUpdateDetail }), {
          status: 200,
        });
      }
      return new Response(
        JSON.stringify({
          data: [kenyaUpdateSummary],
          meta: { page: 1, pageSize: 20, total: 1, hasMore: false },
        }),
        { status: 200 },
      );
    });

    const client = new BrowserApiClient({
      basePath: '/api/v1',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const categories = await client.getUpdateCategories();
    expect(categories).toHaveLength(2);

    const list = await client.listPublicUpdates({
      country: 'ke',
      includeRegional: true,
      curriculum: 'cbc',
      search: 'transition',
      page: 1,
    });
    expect(list.data).toHaveLength(1);
    expect(list.meta.total).toBe(1);
    const listUrl = String(fetchMock.mock.calls[1][0]);
    expect(listUrl).toContain('includeRegional=true');
    expect(listUrl).toContain('curriculum=cbc');

    const detail = await client.getPublicUpdateBySlug('senior-school-transition-2026');
    expect(detail.slug).toBe('senior-school-transition-2026');

    const related = await client.getRelatedUpdates('senior-school-transition-2026', 3);
    expect(related).toHaveLength(1);
  });
});
