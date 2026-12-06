import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// Mock server-only and server-env before component and page imports
vi.mock('server-only', () => ({}));
vi.mock('@/config/server-env', () => ({
  getServerEnv: () => ({
    FASTIFY_INTERNAL_URL: 'http://127.0.0.1:3001',
    PROXY_SECRET: 'test-secret',
    NODE_ENV: 'test',
  }),
}));

const mockNotFound = vi.fn();
const mockPermanentRedirect = vi.fn();

vi.mock('next/navigation', () => ({
  notFound: () => mockNotFound(),
  permanentRedirect: (url: string) => mockPermanentRedirect(url),
  usePathname: () => '/ke/resources/grade-10-mathematics-term-1-examination',
  useSearchParams: () => new URLSearchParams(),
}));

import { ResourceDetailShell } from '@/components/resource-detail/resource-detail-shell';
import { ResourceFileDownloadList } from '@/components/resource-detail/resource-file-download-list';
import { DownloadButton } from '@/components/resource-detail/download-button';
import { browserApiClient } from '@/lib/api/browser-client';
import { ApiClientError, type CatalogueResourceDetailDto } from '@/lib/api/types';
import RootResourceAliasPage from '@/app/resources/[slug]/page';
import ResourceDetailPage from '@/app/[country]/resources/[slug]/page';

const mockResourceDetail: CatalogueResourceDetailDto = {
  id: '11111111-1111-1111-1111-111111111111',
  title: 'Grade 10 Mathematics Term 1 Examination',
  slug: 'grade-10-mathematics-term-1-examination',
  description: 'Comprehensive term 1 examination past paper with answers and full marking scheme.',
  qualityLabel: 'STANDARD',
  quality: {
    label: 'STANDARD',
    displayMark: null,
    isVerified: false,
    verifiedAt: null,
  },
  sourceName: 'KNEC Examination Council',
  sourceReference: 'KNEC/KCSE/G10/2025',
  resourceType: {
    id: '22222222-2222-2222-2222-222222222222',
    code: 'PAST_PAPERS',
    name: 'Past Papers & Examinations',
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
  curriculumVersion: {
    id: '55555555-5555-5555-5555-555555555555',
    versionName: 'CBC 2024 Edition',
    versionCode: 'CBC-2024',
    slug: 'cbc-2024',
  },
  educationLevel: {
    id: '66666666-6666-6666-6666-666666666666',
    code: 'SENIOR_SCHOOL',
    name: 'Senior School',
  },
  grade: {
    id: '77777777-7777-7777-7777-777777777777',
    code: 'GRADE_10',
    name: 'Grade 10',
  },
  pathway: {
    id: '88888888-8888-8888-8888-888888888888',
    code: 'STEM',
    name: 'STEM Pathway',
  },
  subject: {
    id: '99999999-9999-9999-9999-999999999999',
    code: 'MATH',
    name: 'Mathematics',
  },
  topic: {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    code: 'ALGEBRA',
    name: 'Algebraic Expressions',
  },
  school: {
    id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    name: 'Alliance High School',
    code: 'AHS-01',
  },
  academicYear: 2025,
  term: 1,
  publishedVersion: {
    id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
    versionNumber: 1,
    versionLabel: 'v1.0.0',
    title: 'Final Published Examination',
    publishedAt: '2025-01-20T10:00:00.000Z',
  },
  fileCount: 2,
  primaryFile: {
    id: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
    originalFilename: 'grade-10-math-exam.pdf',
    fileExtension: 'pdf',
    fileType: 'MAIN_DOCUMENT',
    mimeType: 'application/pdf',
    fileSizeBytes: 1048576,
  },
  files: [
    {
      id: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
      originalFilename: 'grade-10-math-exam.pdf',
      fileExtension: 'pdf',
      fileType: 'MAIN_DOCUMENT',
      mimeType: 'application/pdf',
      fileSizeBytes: 1048576,
      isPrimary: true,
      sequenceOrder: 1,
    },
    {
      id: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      originalFilename: 'marking-scheme.pdf',
      fileExtension: 'pdf',
      fileType: 'MARKING_SCHEME',
      mimeType: 'application/pdf',
      fileSizeBytes: 524288,
      isPrimary: false,
      sequenceOrder: 2,
    },
  ],
};

describe('Phase 4 Frontend: Resource Details & Free Downloads Contracts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // 1. Canonical Detail Shell Rendering
  it('1. should render resource title, description, pillar, and full CBC taxonomy context', () => {
    render(<ResourceDetailShell resource={mockResourceDetail} />);

    expect(screen.getByRole('heading', { level: 1, name: /Grade 10 Mathematics Term 1 Examination/i })).toBeDefined();
    expect(screen.getByText(/Comprehensive term 1 examination past paper/)).toBeDefined();
    expect(screen.getAllByText('Past Papers').length).toBeGreaterThan(0);
    expect(screen.getByText('Standard Content')).toBeDefined();
    expect(screen.getByText('Competency-Based Curriculum')).toBeDefined();
    expect(screen.getByText('Senior School')).toBeDefined();
    expect(screen.getAllByText('Grade 10').length).toBeGreaterThan(0);
    expect(screen.getByText('STEM Pathway')).toBeDefined();
    expect(screen.getByText('Mathematics')).toBeDefined();
    expect(screen.getByText('Algebraic Expressions')).toBeDefined();
    expect(screen.getByText('Alliance High School')).toBeDefined();
    expect(screen.getByText('2025')).toBeDefined();
    expect(screen.getByText('Term 1')).toBeDefined();
  });

  // 2. Verified and Premium Quality Badges
  it('2. should render distinct badges for VERIFIED and PREMIUM resources', () => {
    const verifiedResource: CatalogueResourceDetailDto = {
      ...mockResourceDetail,
      qualityLabel: 'VERIFIED',
      quality: {
        label: 'VERIFIED',
        displayMark: '✓',
        isVerified: true,
        verifiedAt: '2025-02-15T08:00:00.000Z',
      },
    };

    const { rerender } = render(<ResourceDetailShell resource={verifiedResource} />);
    expect(screen.getByTestId('badge-verified')).toBeDefined();
    expect(screen.getByText(/Verified Quality Stamp/)).toBeDefined();

    const premiumResource: CatalogueResourceDetailDto = {
      ...mockResourceDetail,
      qualityLabel: 'PREMIUM',
      quality: {
        label: 'PREMIUM',
        displayMark: '⭐',
        isVerified: false,
        verifiedAt: null,
      },
    };

    rerender(<ResourceDetailShell resource={premiumResource} />);
    expect(screen.getByTestId('badge-premium')).toBeDefined();
    expect(screen.getByText(/Premium Content Tier/)).toBeDefined();
  });

  // 3. Attached Files List Rendering
  it('3. should render attached files with primary file prominence and extensions', () => {
    render(
      <ResourceFileDownloadList
        resourceId={mockResourceDetail.id}
        qualityLabel={mockResourceDetail.qualityLabel}
        files={mockResourceDetail.files}
        primaryFile={mockResourceDetail.primaryFile}
      />,
    );

    expect(screen.getByText('Resource Files (2)')).toBeDefined();
    expect(screen.getByText('grade-10-math-exam.pdf')).toBeDefined();
    expect(screen.getByText('Primary Document')).toBeDefined();
    expect(screen.getByText('marking-scheme.pdf')).toBeDefined();
    expect(screen.getAllByText('Download').length).toBeGreaterThan(0);
  });

  // 4. Free Resource Download Button Trigger
  it('4. should call download API with resource ID and trigger download for free resources', async () => {
    const mockRequest = vi.spyOn(browserApiClient, 'request').mockResolvedValueOnce({
      downloadUrl: 'https://storage.elimupin.com/signed-url?token=xyz',
      expiresAt: '2026-11-11T09:05:00.000Z',
      expiresInSeconds: 300,
      file: {
        id: mockResourceDetail.files[0].id,
        originalFilename: 'grade-10-math-exam.pdf',
        fileType: 'MAIN_DOCUMENT',
        mimeType: 'application/pdf',
        fileSizeBytes: 1048576,
        checksumSha256: 'a'.repeat(64),
      },
    });

    render(
      <DownloadButton
        resourceId={mockResourceDetail.id}
        fileId={mockResourceDetail.files[0].id}
        filename={mockResourceDetail.files[0].originalFilename}
        qualityLabel="STANDARD"
        isPrimary={true}
      />,
    );

    const button = screen.getByTestId(`download-button-${mockResourceDetail.files[0].id}`);
    expect(button).toBeDefined();
    expect(button.getAttribute('disabled')).toBeNull();

    fireEvent.click(button);

    await waitFor(() => {
      expect(mockRequest).toHaveBeenCalledWith(
        `/resources/${mockResourceDetail.id}/download`,
        expect.objectContaining({
          method: 'POST',
          body: { fileId: mockResourceDetail.files[0].id },
        }),
      );
    });
  });

  // 5. Prompt 42D: Premium Resource Download Button Remains Enabled
  it('5. should keep download button enabled for PREMIUM resources', () => {
    render(
      <DownloadButton
        resourceId={mockResourceDetail.id}
        fileId={mockResourceDetail.files[0].id}
        filename="premium-guide.pdf"
        qualityLabel="PREMIUM"
        isPrimary={false}
      />,
    );

    const button = screen.getByTestId(`download-button-${mockResourceDetail.files[0].id}`);
    expect(button).toBeDefined();
    // Prompt 42D core invariant: Must NOT be disabled solely because qualityLabel === 'PREMIUM'
    expect(button.getAttribute('disabled')).toBeNull();
  });

  // 6. Stage 2A: Premium Resource HTTP 403 PREMIUM_RESOURCE_LOCKED Displays Purchase / Access Recovery Notice
  it('6. should catch 403 PREMIUM_RESOURCE_LOCKED and display actionable purchase/entitlement recovery notice', async () => {
    vi.spyOn(browserApiClient, 'request').mockRejectedValueOnce(
      new ApiClientError({
        status: 403,
        code: 'PREMIUM_RESOURCE_LOCKED',
        message: 'This resource is premium content and requires purchase or entitlement.',
      }),
    );

    render(
      <DownloadButton
        resourceId={mockResourceDetail.id}
        fileId={mockResourceDetail.files[0].id}
        filename="premium-guide.pdf"
        qualityLabel="PREMIUM"
        isPrimary={false}
      />,
    );

    const button = screen.getByTestId(`download-button-${mockResourceDetail.files[0].id}`);
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByTestId('premium-locked-notice')).toBeDefined();
      expect(
        screen.getByText(
          /This paid resource is currently unavailable for purchase\. If you already own an active entitlement, try refreshing your session\./,
        ),
      ).toBeDefined();
    });
  });

  // 7. Prompt 42D: Premium Resource HTTP 200 Initiates Download for Entitled Users
  it('7. should initiate download when backend returns 200 OK for entitled premium user', async () => {
    const mockRequest = vi.spyOn(browserApiClient, 'request').mockResolvedValueOnce({
      downloadUrl: 'https://storage.elimupin.com/premium-signed-url?token=abc',
      expiresAt: '2026-11-11T09:05:00.000Z',
      expiresInSeconds: 300,
      file: {
        id: mockResourceDetail.files[0].id,
        originalFilename: 'premium-guide.pdf',
        fileType: 'MAIN_DOCUMENT',
        mimeType: 'application/pdf',
        fileSizeBytes: 2097152,
        checksumSha256: 'b'.repeat(64),
      },
    });

    render(
      <DownloadButton
        resourceId={mockResourceDetail.id}
        fileId={mockResourceDetail.files[0].id}
        filename="premium-guide.pdf"
        qualityLabel="PREMIUM"
        isPrimary={false}
      />,
    );

    const button = screen.getByTestId(`download-button-${mockResourceDetail.files[0].id}`);
    fireEvent.click(button);

    await waitFor(() => {
      expect(mockRequest).toHaveBeenCalledWith(
        `/resources/${mockResourceDetail.id}/download`,
        expect.objectContaining({ method: 'POST' }),
      );
      // Verify no locked notice rendered
      expect(screen.queryByTestId('premium-locked-notice')).toBeNull();
    });
  });

  // 8. Root Alias Slug Redirect (/resources/[slug] -> /ke/resources/[slug])
  it('8. should permanently redirect (HTTP 308) from root alias slug to /ke/resources/[slug]', async () => {
    await RootResourceAliasPage({
      params: Promise.resolve({ slug: 'grade-10-mathematics-term-1-examination' }),
      searchParams: Promise.resolve({ ref: 'homepage' }),
    });

    expect(mockPermanentRedirect).toHaveBeenCalledWith(
      '/ke/resources/grade-10-mathematics-term-1-examination?ref=homepage',
    );
  });

  // 9. Root Alias UUID Pre-Resolution Redirect (/resources/[uuid] -> /ke/resources/[slug])
  it('9. should pre-resolve UUID on root alias and permanently redirect (HTTP 308) to authentic country and slug', async () => {
    // Mock global fetch returning resource with country ke and canonical slug
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ data: mockResourceDetail }),
    } as Response);

    try {
      await RootResourceAliasPage({
        params: Promise.resolve({ slug: mockResourceDetail.id }),
        searchParams: Promise.resolve({}),
      });

      expect(mockPermanentRedirect).toHaveBeenCalledWith(
        '/ke/resources/grade-10-mathematics-term-1-examination',
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  // 10. Country-Safe UUID Canonicalization (/ug/resources/<ke-uuid> -> /ke/resources/<ke-slug>)
  it('10. should redirect cross-country UUID requests to the authentic country and slug', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ data: mockResourceDetail }),
    } as Response);

    try {
      await ResourceDetailPage({
        params: Promise.resolve({ country: 'ug', slug: mockResourceDetail.id }),
        searchParams: Promise.resolve({}),
      });

      // Must redirect to /ke/... because authentic country is Kenya ('ke'), never /ug/...
      expect(mockPermanentRedirect).toHaveBeenCalledWith(
        '/ke/resources/grade-10-mathematics-term-1-examination',
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  // 11. Cross-Country Slug Mismatch returns 404 Not Found
  it('11. should invoke notFound() when slug is requested under wrong country', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 404,
    } as Response);

    try {
      await ResourceDetailPage({
        params: Promise.resolve({ country: 'ug', slug: 'grade-10-mathematics-term-1-examination' }),
        searchParams: Promise.resolve({}),
      });

      expect(mockNotFound).toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  // 12. Stage 3 Integration: Resource Feedback Panel & Recommendations Section inside ResourceDetailShell
  it('12. should render ResourceFeedbackPanel and ResourceRecommendationsSection inside ResourceDetailShell without altering downloads', async () => {
    const summarySpy = vi
      .spyOn(browserApiClient, 'getResourceFeedbackSummary')
      .mockResolvedValueOnce({
        resourceId: mockResourceDetail.id,
        totalFeedback: 4,
        helpfulCount: 3,
      });

    const recsSpy = vi
      .spyOn(browserApiClient, 'getResourceRecommendations')
      .mockResolvedValueOnce({
        data: [],
        meta: {
          surface: 'related-resources',
          sourceResourceId: mockResourceDetail.id,
          limit: 6,
          count: 0,
        },
      });

    render(<ResourceDetailShell resource={mockResourceDetail} />);

    expect(screen.getByTestId('resource-feedback-panel')).toBeDefined();
    expect(screen.getByTestId('resource-recommendations-section')).toBeDefined();
    expect(screen.getByText('Resource Files (2)')).toBeDefined();

    await waitFor(() => {
      expect(summarySpy).toHaveBeenCalledWith(
        mockResourceDetail.id,
        expect.any(AbortSignal),
      );
      expect(recsSpy).toHaveBeenCalledWith(
        mockResourceDetail.id,
        {
          surface: 'related-resources',
          country: 'ke',
          limit: 6,
        },
        expect.any(AbortSignal),
      );
      expect(screen.getByTestId('feedback-summary-box').textContent).toContain('3');
      expect(screen.getByTestId('recommendations-empty')).toBeDefined();
    });
  });
});

