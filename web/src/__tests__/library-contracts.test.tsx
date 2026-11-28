import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockPush = vi.fn();
const mockReplace = vi.fn();
let mockSearchParamsValue = new URLSearchParams('');

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    refresh: vi.fn(),
  }),
  useSearchParams: () => mockSearchParamsValue,
}));

import { BrowserApiClient } from '@/lib/api/browser-client';
import type {
  AuthenticatedUserProfile,
  CatalogueResourceItemDto,
  ListSavedResourcesResponseDto,
} from '@/lib/api/types';
import { ApiClientError } from '@/lib/api/types';
import { AuthProvider, useAuth } from '@/lib/auth/auth-context';
import { TeacherLibraryShell, LIBRARY_PAGE_SIZE } from '@/components/library/teacher-library-shell';
import TeacherLibraryPage from '@/app/(dashboard)/dashboard/library/page';
import { UserNav } from '@/components/auth/user-nav';
import { SiteHeader } from '@/components/layout/site-header';
import { ThemeProvider } from '@/providers/theme-provider';

const SRC_ROOT = path.resolve(__dirname, '..');

function makeUser(savedResourceVersionIds: string[] = []): AuthenticatedUserProfile {
  return {
    id: 'u-teacher-1',
    email: 'wanjiku@elimupin.ke',
    displayName: 'Wanjiku Kamau',
    phone: '+254712345678',
    status: 'ACTIVE',
    roles: ['standard_user'],
    permissions: ['resources:download', 'calendar:manage'],
    savedResourceVersionIds,
    school: null,
    profileData: {
      curriculum: 'CBC',
      selfDeclaredGrades: ['Grade 10'],
      selfDeclaredSubjects: ['Mathematics'],
      tscNumber: null,
      schoolId: null,
      countyId: null,
      subCountyId: null,
      wardId: null,
      bio: null,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeSavedItem(index: number): CatalogueResourceItemDto {
  return {
    id: `res-${index}`,
    title: `Grade 10 CBC Resource ${index}`,
    slug: `grade-10-cbc-resource-${index}`,
    description: `Revision notes and marking guide ${index}.`,
    qualityLabel: index % 2 === 0 ? 'VERIFIED' : 'STANDARD',
    quality:
      index % 2 === 0
        ? {
            label: 'VERIFIED',
            displayMark: 'Verified',
            isVerified: true,
            verifiedAt: '2026-02-01T00:00:00.000Z',
          }
        : undefined,
    resourceType: {
      id: 'rt-1',
      code: 'PAST_PAPERS',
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
    curriculumVersion: null,
    educationLevel: null,
    grade: {
      id: 'g-10',
      code: 'GRADE_10',
      name: 'Grade 10',
    },
    pathway: null,
    subject: {
      id: 'sub-math',
      code: 'MATH',
      name: 'Mathematics',
    },
    topic: null,
    school: null,
    academicYear: 2026,
    term: 1,
    publishedVersion: {
      id: `pv-version-${index}`,
      versionNumber: 1,
      versionLabel: `v1.${index}`,
      title: `Grade 10 CBC Resource ${index}`,
      publishedAt: '2026-02-15T08:00:00.000Z',
    },
    fileCount: 1,
    primaryFile: {
      id: `pf-${index}`,
      originalFilename: `resource_${index}.pdf`,
      fileExtension: 'pdf',
      fileType: 'MAIN_DOCUMENT',
      mimeType: 'application/pdf',
      fileSizeBytes: 524288,
    },
  };
}

describe('Phase 6 Stage 3: Teacher Library, Navigation & API Contracts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParamsValue = new URLSearchParams('');
  });

  describe('BrowserApiClient requestEnvelope vs request', () => {
    it('requestEnvelope preserves { data, pagination } while request unwraps .data', async () => {
      const samplePayload: ListSavedResourcesResponseDto = {
        data: [makeSavedItem(1)],
        pagination: { page: 2, pageSize: 20, total: 21, hasMore: false },
      };

      const fetchMock = vi.fn().mockImplementation(async () => ({
        ok: true,
        status: 200,
        headers: new Headers(),
        text: async () => JSON.stringify(samplePayload),
      }));

      const client = new BrowserApiClient({
        basePath: '/api/v1',
        fetchImpl: fetchMock as unknown as typeof fetch,
      });

      const envelope = await client.requestEnvelope<ListSavedResourcesResponseDto>(
        '/library/resources?page=2&pageSize=20',
      );
      expect(envelope.data).toHaveLength(1);
      expect(envelope.pagination).toEqual({
        page: 2,
        pageSize: 20,
        total: 21,
        hasMore: false,
      });

      const unwrapped = await client.request<CatalogueResourceItemDto[]>(
        '/library/resources?page=2&pageSize=20',
      );
      expect(Array.isArray(unwrapped)).toBe(true);
      expect(unwrapped[0].id).toBe('res-1');
    });
  });

  describe('AuthContext Bookmark Synchronization', () => {
    it('syncs savedVersionIds with user profile and updates on save/remove', async () => {
      const requestMock = vi.fn().mockImplementation(async (path: string, opts?: any) => {
        if (path === '/library/resources/pv-version-2' && opts?.method === 'POST') {
          return {
            saved: true,
            resourceVersionId: 'pv-version-2',
            item: makeSavedItem(2),
          };
        }
        if (path === '/library/resources/pv-version-1' && opts?.method === 'DELETE') {
          return {
            removed: true,
            resourceVersionId: 'pv-version-1',
          };
        }
        return {};
      });

      const mockApiClient = { request: requestMock } as unknown as BrowserApiClient;

      function ContextProbe() {
        const {
          savedVersionIds,
          isResourceVersionSaved,
          saveResourceVersion,
          removeResourceVersion,
        } = useAuth();
        return (
          <div>
            <span data-testid="saved-count">{savedVersionIds.size}</span>
            <span data-testid="has-v1">{isResourceVersionSaved('pv-version-1') ? 'yes' : 'no'}</span>
            <span data-testid="has-v2">{isResourceVersionSaved('pv-version-2') ? 'yes' : 'no'}</span>
            <button type="button" onClick={() => void saveResourceVersion('pv-version-2')}>
              Save V2
            </button>
            <button type="button" onClick={() => void removeResourceVersion('pv-version-1')}>
              Remove V1
            </button>
          </div>
        );
      }

      render(
        <AuthProvider
          apiClient={mockApiClient}
          initialUser={makeUser(['pv-version-1'])}
          skipInitialFetch
        >
          <ContextProbe />
        </AuthProvider>,
      );

      expect(screen.getByTestId('saved-count')).toHaveTextContent('1');
      expect(screen.getByTestId('has-v1')).toHaveTextContent('yes');
      expect(screen.getByTestId('has-v2')).toHaveTextContent('no');

      await userEvent.click(screen.getByRole('button', { name: 'Save V2' }));
      await waitFor(() => {
        expect(screen.getByTestId('saved-count')).toHaveTextContent('2');
        expect(screen.getByTestId('has-v2')).toHaveTextContent('yes');
      });

      await userEvent.click(screen.getByRole('button', { name: 'Remove V1' }));
      await waitFor(() => {
        expect(screen.getByTestId('saved-count')).toHaveTextContent('1');
        expect(screen.getByTestId('has-v1')).toHaveTextContent('no');
      });
    });
  });

  describe('TeacherLibraryShell States, Pagination & Removal', () => {
    it('renders loading state, then populated state with metadata and canonical resource links', async () => {
      let resolveFetch!: (val: ListSavedResourcesResponseDto) => void;
      const pendingPromise = new Promise<ListSavedResourcesResponseDto>((resolve) => {
        resolveFetch = resolve;
      });
      const requestEnvelopeMock = vi.fn().mockReturnValue(pendingPromise);
      const mockApiClient = {
        request: vi.fn(),
        requestEnvelope: requestEnvelopeMock,
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider
          apiClient={mockApiClient}
          initialUser={makeUser(['pv-version-1', 'pv-version-2'])}
          skipInitialFetch
        >
          <TeacherLibraryShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      expect(screen.getByTestId('library-loading-skeleton')).toBeInTheDocument();

      resolveFetch({
        data: [makeSavedItem(1), makeSavedItem(2)],
        pagination: { page: 1, pageSize: LIBRARY_PAGE_SIZE, total: 2, hasMore: false },
      });

      await waitFor(() => {
        expect(screen.getByTestId('library-resource-list')).toBeInTheDocument();
      });

      expect(requestEnvelopeMock).toHaveBeenCalledWith(
        '/library/resources?page=1&pageSize=20',
        expect.objectContaining({ method: 'GET' }),
      );
      expect(screen.getByText('Grade 10 CBC Resource 1')).toBeInTheDocument();
      expect(screen.getByText('Grade 10 CBC Resource 2')).toBeInTheDocument();
      expect(screen.getByTestId('library-count-summary')).toHaveTextContent(
        'Showing 1–2 of 2 saved resources',
      );
      expect(screen.getByTestId('library-page-indicator')).toHaveTextContent('Page 1 of 1');
      expect(screen.getByTestId('library-prev-page')).toBeDisabled();
      expect(screen.getByTestId('library-next-page')).toBeDisabled();

      const canonicalLinks = screen.getAllByRole('link', { name: /View Resource/i });
      expect(canonicalLinks[0]).toHaveAttribute('href', '/ke/resources/grade-10-cbc-resource-1');
    });

    it('renders empty state when user has zero saved resources', async () => {
      const requestEnvelopeMock = vi.fn().mockResolvedValue({
        data: [],
        pagination: { page: 1, pageSize: 20, total: 0, hasMore: false },
      });
      const mockApiClient = {
        request: vi.fn(),
        requestEnvelope: requestEnvelopeMock,
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider
          apiClient={mockApiClient}
          initialUser={makeUser([])}
          skipInitialFetch
        >
          <TeacherLibraryShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('library-empty-state')).toBeInTheDocument();
      });
      expect(screen.getByRole('link', { name: 'Explore Resources' })).toHaveAttribute(
        'href',
        '/ke/resources',
      );
    });

    it('renders accessible error state and recovers on Retry', async () => {
      const requestEnvelopeMock = vi
        .fn()
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 500,
            code: 'INTERNAL_ERROR',
            message: 'Temporary library service failure',
          }),
        )
        .mockResolvedValueOnce({
          data: [makeSavedItem(1)],
          pagination: { page: 1, pageSize: 20, total: 1, hasMore: false },
        });
      const mockApiClient = {
        request: vi.fn(),
        requestEnvelope: requestEnvelopeMock,
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider
          apiClient={mockApiClient}
          initialUser={makeUser(['pv-version-1'])}
          skipInitialFetch
        >
          <TeacherLibraryShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      const errorAlert = await screen.findByTestId('library-error-state');
      expect(errorAlert).toHaveAttribute('role', 'alert');
      expect(errorAlert).toHaveTextContent('Temporary library service failure');

      await userEvent.click(screen.getByTestId('library-retry-button'));
      await waitFor(() => {
        expect(screen.getByText('Grade 10 CBC Resource 1')).toBeInTheDocument();
      });
    });

    it.each(['0', '-2', 'abc', '1.5', '1'])(
      'normalizes invalid or non-canonical ?page=%s to page 1 without requesting invalid page',
      async (rawPage) => {
        mockSearchParamsValue = new URLSearchParams(`page=${rawPage}`);
        const requestEnvelopeMock = vi.fn().mockResolvedValue({
          data: [makeSavedItem(1)],
          pagination: { page: 1, pageSize: 20, total: 1, hasMore: false },
        });
        const mockApiClient = {
          request: vi.fn(),
          requestEnvelope: requestEnvelopeMock,
        } as unknown as BrowserApiClient;

        render(
          <AuthProvider
            apiClient={mockApiClient}
            initialUser={makeUser(['pv-version-1'])}
            skipInitialFetch
          >
            <TeacherLibraryShell apiClient={mockApiClient} />
          </AuthProvider>,
        );

        await waitFor(() => {
          expect(requestEnvelopeMock).toHaveBeenCalledWith(
            '/library/resources?page=1&pageSize=20',
            expect.any(Object),
          );
        });
        expect(mockReplace).toHaveBeenCalledWith('/dashboard/library');
      },
    );

    it('normalizes out-of-range page numbers to the last valid page', async () => {
      mockSearchParamsValue = new URLSearchParams('page=5');
      const requestEnvelopeMock = vi.fn().mockImplementation(async (path: string) => {
        if (path.includes('page=5')) {
          return {
            data: [],
            pagination: { page: 5, pageSize: 20, total: 22, hasMore: false },
          };
        }
        return {
          data: [makeSavedItem(21), makeSavedItem(22)],
          pagination: { page: 2, pageSize: 20, total: 22, hasMore: false },
        };
      });

      const mockApiClient = {
        request: vi.fn(),
        requestEnvelope: requestEnvelopeMock,
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider
          apiClient={mockApiClient}
          initialUser={makeUser(['pv-version-21', 'pv-version-22'])}
          skipInitialFetch
        >
          <TeacherLibraryShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith('/dashboard/library?page=2');
        expect(screen.getByText('Grade 10 CBC Resource 21')).toBeInTheDocument();
        expect(screen.getByTestId('library-page-indicator')).toHaveTextContent('Page 2 of 2');
      });
    });

    it('navigates between pages with Next and Previous controls', async () => {
      const requestEnvelopeMock = vi.fn().mockImplementation(async (path: string) => {
        if (path.includes('page=2')) {
          return {
            data: [makeSavedItem(21)],
            pagination: { page: 2, pageSize: 20, total: 21, hasMore: false },
          };
        }
        return {
          data: Array.from({ length: 20 }, (_, i) => makeSavedItem(i + 1)),
          pagination: { page: 1, pageSize: 20, total: 21, hasMore: true },
        };
      });

      const mockApiClient = {
        request: vi.fn(),
        requestEnvelope: requestEnvelopeMock,
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider
          apiClient={mockApiClient}
          initialUser={makeUser(['pv-version-1'])}
          skipInitialFetch
        >
          <TeacherLibraryShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('library-page-indicator')).toHaveTextContent('Page 1 of 2');
        expect(screen.getByTestId('library-count-summary')).toHaveTextContent(
          'Showing 1–20 of 21 saved resources',
        );
      });

      await userEvent.click(screen.getByTestId('library-next-page'));
      await waitFor(() => {
        expect(mockPush).toHaveBeenCalledWith('/dashboard/library?page=2');
        expect(screen.getByText('Grade 10 CBC Resource 21')).toBeInTheDocument();
        expect(screen.getByTestId('library-page-indicator')).toHaveTextContent('Page 2 of 2');
      });

      await userEvent.click(screen.getByTestId('library-prev-page'));
      await waitFor(() => {
        expect(mockPush).toHaveBeenCalledWith('/dashboard/library');
        expect(screen.getByText('Grade 10 CBC Resource 1')).toBeInTheDocument();
      });
    });

    it('steps back to page N-1 when removing the final item on page N > 1', async () => {
      mockSearchParamsValue = new URLSearchParams('page=2');
      const requestEnvelopeMock = vi.fn().mockImplementation(async (path: string) => {
        if (path.includes('page=2')) {
          return {
            data: [makeSavedItem(21)],
            pagination: { page: 2, pageSize: 20, total: 21, hasMore: false },
          };
        }
        return {
          data: Array.from({ length: 20 }, (_, i) => makeSavedItem(i + 1)),
          pagination: { page: 1, pageSize: 20, total: 20, hasMore: false },
        };
      });
      const requestMock = vi.fn().mockResolvedValue({
        removed: true,
        resourceVersionId: 'pv-version-21',
      });

      const mockApiClient = {
        request: requestMock,
        requestEnvelope: requestEnvelopeMock,
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider
          apiClient={mockApiClient}
          initialUser={makeUser(['pv-version-21'])}
          skipInitialFetch
        >
          <TeacherLibraryShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Grade 10 CBC Resource 21')).toBeInTheDocument();
      });

      await userEvent.click(screen.getByTestId('remove-from-library-button'));

      await waitFor(() => {
        expect(requestMock).toHaveBeenCalledWith('/library/resources/pv-version-21', {
          method: 'DELETE',
        });
        expect(mockReplace).toHaveBeenCalledWith('/dashboard/library');
        expect(screen.getByTestId('library-page-indicator')).toHaveTextContent('Page 1 of 1');
        expect(screen.getByText('Grade 10 CBC Resource 1')).toBeInTheDocument();
      });
    });

    it('displays empty state after removing the final saved resource on page 1 and preserves item on API error', async () => {
      const requestEnvelopeMock = vi.fn().mockResolvedValue({
        data: [makeSavedItem(1)],
        pagination: { page: 1, pageSize: 20, total: 1, hasMore: false },
      });
      const requestMock = vi
        .fn()
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 500,
            code: 'REMOVE_FAILED',
            message: 'Could not remove bookmark',
          }),
        )
        .mockResolvedValueOnce({
          removed: true,
          resourceVersionId: 'pv-version-1',
        });

      const mockApiClient = {
        request: requestMock,
        requestEnvelope: requestEnvelopeMock,
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider
          apiClient={mockApiClient}
          initialUser={makeUser(['pv-version-1'])}
          skipInitialFetch
        >
          <TeacherLibraryShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Grade 10 CBC Resource 1')).toBeInTheDocument();
      });

      // Failure keeps item visible and shows alert
      await userEvent.click(screen.getByTestId('remove-from-library-button'));
      await waitFor(() => {
        expect(screen.getByTestId('library-card-error')).toHaveTextContent(
          'Could not remove bookmark',
        );
      });
      expect(screen.getByText('Grade 10 CBC Resource 1')).toBeInTheDocument();

      // Retry removal succeeds and reveals empty state
      await userEvent.click(screen.getByTestId('remove-from-library-button'));
      await waitFor(() => {
        expect(screen.getByTestId('library-empty-state')).toBeInTheDocument();
      });
    });
  });

  describe('Protected Page & Navigation Parity', () => {
    it('redirects unauthenticated users from /dashboard/library to /login?next=%2Fdashboard%2Flibrary', async () => {
      const mockApiClient = {
        request: vi.fn(),
        requestEnvelope: vi.fn(),
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider apiClient={mockApiClient} initialUser={null} skipInitialFetch>
          <TeacherLibraryPage />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith('/login?next=%2Fdashboard%2Flibrary');
      });
    });

    it('renders TeacherLibraryShell when authenticated user visits /dashboard/library', async () => {
      const requestEnvelopeMock = vi.fn().mockResolvedValue({
        data: [makeSavedItem(1)],
        pagination: { page: 1, pageSize: 20, total: 1, hasMore: false },
      });
      const mockApiClient = {
        request: vi.fn(),
        requestEnvelope: requestEnvelopeMock,
      } as unknown as BrowserApiClient;

      // Also verify via browserApiClient spy because TeacherLibraryPage mounts TeacherLibraryShell with default browserApiClient
      const envelopeSpy = vi
        .spyOn(BrowserApiClient.prototype, 'requestEnvelope')
        .mockResolvedValueOnce({
          data: [makeSavedItem(1)],
          pagination: { page: 1, pageSize: 20, total: 1, hasMore: false },
        });

      try {
        render(
          <AuthProvider
            apiClient={mockApiClient}
            initialUser={makeUser(['pv-version-1'])}
            skipInitialFetch
          >
            <TeacherLibraryPage />
          </AuthProvider>,
        );

        await waitFor(() => {
          expect(screen.getByText('Saved Educational Resources')).toBeInTheDocument();
          expect(screen.getByText('Grade 10 CBC Resource 1')).toBeInTheDocument();
        });
        expect(mockReplace).not.toHaveBeenCalledWith('/login?next=%2Fdashboard%2Flibrary');
      } finally {
        envelopeSpy.mockRestore();
      }
    });

    it('displays My Library in authenticated UserNav and mobile SiteHeader drawer, and hides it for guests', async () => {
      const mockApiClient = { request: vi.fn() } as unknown as BrowserApiClient;

      const { rerender } = render(
        <ThemeProvider>
          <AuthProvider
            key="guest"
            apiClient={mockApiClient}
            initialUser={null}
            skipInitialFetch
          >
            <SiteHeader />
          </AuthProvider>
        </ThemeProvider>,
      );

      await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));
      expect(screen.queryByRole('link', { name: 'My Library' })).not.toBeInTheDocument();

      rerender(
        <ThemeProvider>
          <AuthProvider
            key="authed"
            apiClient={mockApiClient}
            initialUser={makeUser(['pv-version-1'])}
            skipInitialFetch
          >
            <SiteHeader />
          </AuthProvider>
        </ThemeProvider>,
      );

      // Open mobile drawer in authenticated state and verify My Library link
      await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));
      const mobileLibraryLink = screen.getByRole('link', { name: 'My Library' });
      expect(mobileLibraryLink).toHaveAttribute('href', '/dashboard/library');
      expect(mobileLibraryLink.className).toContain('min-h-11');

      // Desktop UserNav dropdown My Library link
      await userEvent.click(
        screen.getByRole('button', { name: /Account menu for Wanjiku Kamau/i }),
      );
      const menuLibraryLink = screen.getByRole('menuitem', { name: 'My Library' });
      expect(menuLibraryLink).toHaveAttribute('href', '/dashboard/library');
      expect(menuLibraryLink.className).toContain('min-h-11');

      // Clicking mobile My Library closes drawer
      await userEvent.click(mobileLibraryLink);
      expect(screen.queryByLabelText('Mobile navigation')).not.toBeInTheDocument();
    });
  });

  describe('Design Constitution Compliance', () => {
    it('enforces min-h-11 touch targets and zero rounded-full, border-l-[248], or raster images in library UI files', () => {
      const stageFiles = [
        path.join(SRC_ROOT, 'components/library/bookmark-button.tsx'),
        path.join(SRC_ROOT, 'components/library/library-resource-card.tsx'),
        path.join(SRC_ROOT, 'components/library/teacher-library-shell.tsx'),
        path.join(SRC_ROOT, 'app/(dashboard)/dashboard/library/page.tsx'),
      ];

      for (const filePath of stageFiles) {
        const content = fs.readFileSync(filePath, 'utf8');
        expect(content).not.toMatch(/\brounded-full\b/);
        expect(content).not.toMatch(/\bborder-l-[248]\b/);
        expect(content).not.toMatch(/\.(?:png|jpe?g|webp|avif|gif|bmp|ico)\b/i);
      }

      const cardContent = fs.readFileSync(
        path.join(SRC_ROOT, 'components/library/library-resource-card.tsx'),
        'utf8',
      );
      const shellContent = fs.readFileSync(
        path.join(SRC_ROOT, 'components/library/teacher-library-shell.tsx'),
        'utf8',
      );
      expect(cardContent).toContain('min-h-11');
      expect(shellContent).toContain('min-h-11');
    });
  });
});
