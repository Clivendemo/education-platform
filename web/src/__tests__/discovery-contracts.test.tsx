import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

// Mock server-only before any component imports
vi.mock('server-only', () => ({}));

const mockPush = vi.fn();
const mockNotFound = vi.fn();
const mockPermanentRedirect = vi.fn();
let mockSearchParamsValue = new URLSearchParams('');

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
  useSearchParams: () => mockSearchParamsValue,
  notFound: () => mockNotFound(),
  permanentRedirect: (url: string) => mockPermanentRedirect(url),
}));

// Mock server env for page execution
vi.mock('@/config/server-env', () => ({
  getServerEnv: () => ({
    FASTIFY_INTERNAL_URL: 'http://127.0.0.1:3001',
    PROXY_SECRET: 'test-secret',
    NODE_ENV: 'test',
  }),
}));

import { DiscoveryResourceCard } from '@/components/discovery/discovery-resource-card';
import { DiscoverySearchBar } from '@/components/discovery/discovery-search-bar';
import { DiscoveryActiveChips } from '@/components/discovery/discovery-active-chips';
import { DiscoveryFilters } from '@/components/discovery/discovery-filters';
import { DiscoveryPagination } from '@/components/discovery/discovery-pagination';
import { DiscoveryShell } from '@/components/discovery/discovery-shell';
import CountryResourcesPage from '@/app/[country]/resources/page';
import ResourcesAliasPage from '@/app/resources/page';
import type { CatalogueResourceItemDto, DiscoveryResponse } from '@/lib/api/types';

describe('Phase 3 Frontend: Public Resource Discovery & CBC Navigation Contract Tests', () => {
  const sampleResource: CatalogueResourceItemDto = {
    id: 'res-001',
    title: 'Grade 10 Mathematics Term 1 Examination',
    slug: 'grade-10-mathematics-term-1-examination',
    description: 'Comprehensive KCSE/CBC Grade 10 exam paper with marking scheme.',
    qualityLabel: 'VERIFIED',
    quality: {
      label: 'VERIFIED',
      displayMark: 'Verified',
      isVerified: true,
      verifiedAt: '2026-02-10T10:00:00.000Z',
    },
    resourceType: {
      id: 'rt-1',
      code: 'PAST_PAPER',
      name: 'Past Papers',
      slug: 'past-papers',
      pillar: 'PAST_PAPERS',
    },
    country: {
      id: 'c-ke',
      name: 'Kenya',
      isoCode: 'KE',
      urlPrefix: 'ke',
    },
    curriculum: {
      id: 'cur-cbc',
      code: 'CBC',
      name: 'Competency-Based Curriculum',
    },
    curriculumVersion: {
      id: 'cv-1',
      versionName: 'CBC 2024',
      versionCode: 'CBC-2024',
      slug: 'cbc-2024',
    },
    educationLevel: {
      id: 'el-1',
      code: 'SENIOR_SCHOOL',
      name: 'Senior School',
    },
    grade: {
      id: 'g-10',
      code: 'GRADE_10',
      name: 'Grade 10',
    },
    pathway: {
      id: 'p-stem',
      code: 'STEM',
      name: 'STEM',
    },
    subject: {
      id: 'sub-math',
      code: 'MATH',
      name: 'Mathematics',
    },
    topic: {
      id: 'top-alg',
      code: 'ALG',
      name: 'Algebra',
    },
    school: {
      id: 'sch-1',
      name: 'Kenya High School',
      code: 'KHS',
    },
    academicYear: 2026,
    term: 1,
    publishedVersion: {
      id: 'pv-1',
      versionNumber: 1,
      versionLabel: 'v1.0',
      title: 'Grade 10 Mathematics Term 1 Examination',
      publishedAt: '2026-02-15T08:00:00.000Z',
    },
    fileCount: 1,
    primaryFile: {
      id: 'pf-1',
      originalFilename: 'math_exam.pdf',
      fileExtension: 'pdf',
      fileType: 'MAIN_DOCUMENT',
      mimeType: 'application/pdf',
      fileSizeBytes: 1048576,
    },
  };

  const sampleDiscoveryData: DiscoveryResponse = {
    data: [sampleResource],
    meta: {
      page: 1,
      pageSize: 20,
      total: 1,
      hasMore: false,
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParamsValue = new URLSearchParams('');
    // Mock global fetch for taxonomy / server fetches
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/v1/curricula?')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: [
                { id: 'cur-cbc', name: 'Competency-Based Curriculum', code: 'CBC', slug: 'cbc' },
              ],
            }),
        });
      }
      if (url.includes('/versions')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: [{ id: 'ver-1', versionName: 'CBC 2024', status: 'CURRENT' }],
            }),
        });
      }
      if (url.includes('/levels')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: [{ id: 'lvl-1', name: 'Senior School', slug: 'senior-school', code: 'SS' }],
            }),
        });
      }
      if (url.includes('/grades')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: [{ id: 'grd-10', name: 'Grade 10', slug: 'grade-10', code: 'G10' }],
            }),
        });
      }
      if (url.includes('/subjects')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: [{ id: 'sub-math', name: 'Mathematics', slug: 'mathematics', code: 'MATH' }],
            }),
        });
      }
      if (url.includes('/topics')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: [
                { id: 'top-1', name: 'Numbers', slug: 'numbers', parentId: null },
                { id: 'top-2', name: 'Fractions', slug: 'fractions', parentId: 'top-1' },
              ],
            }),
        });
      }
      // Default catalogue / search response
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(sampleDiscoveryData),
      });
    }) as any;
  });

  // Specification 1: Canonical route behaviour
  it('1. should validate country parameter and invoke notFound for non-ke countries', async () => {
    // Non-ke country
    await CountryResourcesPage({
      params: Promise.resolve({ country: 'tz' }),
      searchParams: Promise.resolve({}),
    });
    expect(mockNotFound).toHaveBeenCalled();

    // Valid KE country
    const kePage = await CountryResourcesPage({
      params: Promise.resolve({ country: 'ke' }),
      searchParams: Promise.resolve({}),
    });
    expect(kePage).toBeDefined();
  });

  // Specification 2: Root alias redirect behaviour
  it('2. should issue permanentRedirect (HTTP 308) to /ke/resources preserving all query parameters', async () => {
    await ResourcesAliasPage({
      searchParams: Promise.resolve({
        q: 'calculus',
        pillar: 'notes_revision',
        grade: 'grade-10',
      }),
    });

    expect(mockPermanentRedirect).toHaveBeenCalledWith(
      '/ke/resources?q=calculus&pillar=notes_revision&grade=grade-10',
    );
  });

  // Specification 3: Search query submission and URL encoding
  it('3. should update router destination with encoded search query and reset pagination', () => {
    render(<DiscoverySearchBar country="ke" initialQuery="" />);

    const input = screen.getByTestId('discovery-search-input');
    const submitBtn = screen.getByTestId('discovery-search-submit');

    fireEvent.change(input, { target: { value: 'biology & physics 2026' } });
    fireEvent.click(submitBtn);

    expect(mockPush).toHaveBeenCalledWith(
      '/ke/resources?q=biology+%26+physics+2026',
    );
  });

  // Specification 4: Pillar filtering
  it('4. should list canonical pillars and update router destination when a pillar is clicked', () => {
    render(<DiscoveryFilters country="ke" />);

    const pastPaperBtn = screen.getByTestId('filter-pillar-past_papers');
    expect(pastPaperBtn).toBeDefined();

    fireEvent.click(pastPaperBtn);
    expect(mockPush).toHaveBeenCalledWith(
      expect.stringContaining('pillar=past_papers'),
    );
  });

  // Specification 5: CBC navigation contracts
  it('5. should render accessible CBC taxonomy hierarchy controls', async () => {
    render(<DiscoveryFilters country="ke" />);

    expect(screen.getByText('Kenyan Curriculum (CBC)')).toBeDefined();
    expect(screen.getByText('Resource Pillars')).toBeDefined();
    expect(screen.getByText('Quality Level')).toBeDefined();
  });

  // Specification 6: Resource card metadata rendering
  it('6. should render complete resource metadata without pills or fake clickable links', () => {
    render(<DiscoveryResourceCard resource={sampleResource} />);

    expect(screen.getByText('Grade 10 Mathematics Term 1 Examination')).toBeDefined();
    expect(screen.getByText('Past Papers')).toBeDefined();
    expect(screen.getByText('v1.0')).toBeDefined();
    expect(screen.getByText(/PDF \(1\.0 MB\)/)).toBeDefined();
    expect(screen.getByText(/Competency-Based Curriculum · Grade 10/)).toBeDefined();
    expect(screen.getByText(/STEM · Mathematics · Algebra/)).toBeDefined();
    expect(screen.getByText(/Published.*15 Feb 2026/)).toBeDefined();

    // Verify canonical resource detail link in Phase 4
    const card = screen.getByTestId('discovery-resource-card');
    expect(card.tagName).toBe('ARTICLE');
    const titleLink = card.querySelector('a');
    expect(titleLink).not.toBeNull();
    expect(titleLink?.getAttribute('href')).toBe('/ke/resources/grade-10-mathematics-term-1-examination');
  });

  // Specification 7: Quality badge distinction
  it('7. should render distinct badges for VERIFIED, PREMIUM and STANDARD', () => {
    // Verified
    const { rerender } = render(<DiscoveryResourceCard resource={sampleResource} />);
    expect(screen.getByTestId('badge-verified')).toBeDefined();
    expect(screen.getByText('Verified')).toBeDefined();

    // Premium
    const premiumResource: CatalogueResourceItemDto = {
      ...sampleResource,
      qualityLabel: 'PREMIUM',
      quality: {
        label: 'PREMIUM',
        displayMark: 'Premium Mark',
        isVerified: false,
        verifiedAt: null,
      },
    };
    rerender(<DiscoveryResourceCard resource={premiumResource} />);
    expect(screen.getByTestId('badge-premium')).toBeDefined();
    expect(screen.getByText('Premium Mark')).toBeDefined();

    // Standard
    const standardResource: CatalogueResourceItemDto = {
      ...sampleResource,
      qualityLabel: 'STANDARD',
      quality: undefined,
    };
    rerender(<DiscoveryResourceCard resource={standardResource} />);
    expect(screen.getByTestId('badge-standard')).toBeDefined();
    expect(screen.getByText('Standard')).toBeDefined();
  });

  // Specification 8: Empty and loading states
  it('8. should render clear empty state with reset filters button when data is empty', () => {
    const emptyDiscovery: DiscoveryResponse = {
      data: [],
      meta: { page: 1, pageSize: 20, total: 0, hasMore: false },
    };

    render(
      <DiscoveryShell
        country="ke"
        initialData={emptyDiscovery}
        searchQuery="non-existent-keyword"
      />,
    );

    expect(screen.getByTestId('discovery-empty-state')).toBeDefined();
    expect(screen.getByText('No matching educational resources')).toBeDefined();
    expect(screen.getByText('Reset All Filters')).toBeDefined();
  });

  // Specification 9: Pagination and query parameter preservation
  it('9. should render pagination links preserving active query filters', () => {
    mockSearchParamsValue = new URLSearchParams('q=physics&pillar=past_papers&page=2');

    render(
      <DiscoveryPagination
        currentPage={2}
        pageSize={20}
        total={60}
        hasMore={true}
        country="ke"
      />,
    );

    expect(screen.getByTestId('discovery-pagination')).toBeDefined();
    expect(screen.getByText('Previous')).toBeDefined();
    expect(screen.getByText('Next')).toBeDefined();

    const previousLink = screen.getByRole('link', { name: 'Previous page' });
    expect(previousLink.getAttribute('href')).toBe('/ke/resources?q=physics&pillar=past_papers');

    const nextLink = screen.getByRole('link', { name: 'Next page' });
    expect(nextLink.getAttribute('href')).toBe('/ke/resources?q=physics&pillar=past_papers&page=3');
  });
});
