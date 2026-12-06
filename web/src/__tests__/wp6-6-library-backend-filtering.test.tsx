import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  usePathname: () => '/dashboard/library',
  useSearchParams: () => mockSearchParamsValue,
}));

import { LearnerDashboardShell } from '@/components/dashboard/learner-dashboard-shell';
import { TeacherLibraryShell, LIBRARY_PAGE_SIZE } from '@/components/library/teacher-library-shell';
import type { BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type CatalogueResourceItemDto,
  type LibraryFacetsDto,
  type ListSavedResourcesQueryParams,
  type ListSavedResourcesResponseDto,
} from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';
import {
  buildLibraryApiRequestPath,
  buildLibraryDashboardHref,
  extractCanonicalLibraryFilterOptions,
  parseLibraryFiltersFromSearchParams,
  resolveLibraryFilterOptions,
} from '@/lib/library/library-filters';

const SRC_ROOT = path.resolve(__dirname, '..');

function makeUser(savedIds: string[] = []): AuthenticatedUserProfile {
  return {
    id: 'u-teacher-wp66',
    email: 'wanjiku.kamau@elimupin.ke',
    displayName: 'Wanjiku Kamau',
    phone: '+254712000222',
    status: 'ACTIVE',
    roles: ['standard_user'],
    permissions: ['resources:download', 'calendar:manage'],
    savedResourceVersionIds: savedIds,
    school: null,
    profileData: {
      curriculum: 'CBC',
      selfDeclaredGrades: ['Grade 8'],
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

function makeItem(params: {
  id: string;
  versionId: string;
  title: string;
  pillar?: string;
  pillarName?: string;
  subjectId?: string;
  subjectName?: string;
  gradeId?: string;
  gradeName?: string;
}): CatalogueResourceItemDto {
  const pillar = params.pillar ?? 'PAST_PAPERS';
  const pillarName = params.pillarName ?? 'Past Papers';
  const subjectId = params.subjectId ?? '11111111-1111-4111-8111-111111111111';
  const subjectName = params.subjectName ?? 'Mathematics';
  const gradeId = params.gradeId ?? '22222222-2222-4222-8222-222222222222';
  const gradeName = params.gradeName ?? 'Grade 8';

  return {
    id: params.id,
    title: params.title,
    slug: `${params.id}-slug`,
    description: `${params.title} teacher guide and assessment notes.`,
    qualityLabel: 'VERIFIED',
    quality: {
      label: 'VERIFIED',
      displayMark: 'Verified',
      isVerified: true,
      verifiedAt: '2026-02-01T00:00:00.000Z',
    },
    resourceType: {
      id: `rt-${pillar.toLowerCase()}`,
      code: pillar,
      name: pillarName,
      slug: pillar.toLowerCase().replace(/_/g, '-'),
      pillar,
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
      name: 'CBC',
    },
    curriculumVersion: null,
    educationLevel: null,
    grade: {
      id: gradeId,
      code: gradeName.toUpperCase().replace(/\s+/g, '_'),
      name: gradeName,
    },
    pathway: null,
    subject: {
      id: subjectId,
      code: subjectName.toUpperCase().slice(0, 4),
      name: subjectName,
    },
    topic: null,
    school: null,
    academicYear: 2026,
    term: 1,
    publishedVersion: {
      id: params.versionId,
      versionNumber: 1,
      versionLabel: 'v1.0',
      title: params.title,
      publishedAt: '2026-02-15T08:00:00.000Z',
    },
    fileCount: 1,
    primaryFile: {
      id: `pf-${params.id}`,
      originalFilename: `${params.id}.pdf`,
      fileExtension: 'pdf',
      fileType: 'MAIN_DOCUMENT',
      mimeType: 'application/pdf',
      fileSizeBytes: 102400,
    },
  };
}

const SAMPLE_FACETS: LibraryFacetsDto = {
  totalSaved: 25,
  pillars: [
    { value: 'LESSON_PLANS', label: 'Lesson Plans' },
    { value: 'NOTES_REVISION', label: 'Notes & Revision' },
    { value: 'PAST_PAPERS', label: 'Past Papers' },
  ],
  subjects: [
    { value: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', label: 'Biology' },
    { value: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', label: 'Integrated Science (Grade 7)' },
    { value: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', label: 'Integrated Science (Grade 8)' },
    { value: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', label: 'Mathematics' },
  ],
  grades: [
    { value: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb7', label: 'Grade 7' },
    { value: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb8', label: 'Grade 8' },
  ],
};

describe('Phase 6 WP6-6: Library Backend Search, Facets, URL Sync & Refinements', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParamsValue = new URLSearchParams('');
  });

  describe('URL & Facet Helper Contracts', () => {
    it('parses URL search params, builds canonical dashboard/API URLs, and resolves canonical UUID facets', () => {
      const parsed = parseLibraryFiltersFromSearchParams(
        new URLSearchParams('q=%20algebra%20&pillar=PAST_PAPERS&subject=sub-uuid&grade=grade-uuid'),
      );
      expect(parsed).toEqual({
        searchQuery: 'algebra',
        pillar: 'PAST_PAPERS',
        subject: 'sub-uuid',
        grade: 'grade-uuid',
      });

      expect(buildLibraryDashboardHref(1, parsed)).toBe(
        '/dashboard/library?q=algebra&pillar=PAST_PAPERS&subject=sub-uuid&grade=grade-uuid',
      );
      expect(buildLibraryDashboardHref(2, parsed)).toBe(
        '/dashboard/library?q=algebra&pillar=PAST_PAPERS&subject=sub-uuid&grade=grade-uuid&page=2',
      );
      expect(buildLibraryApiRequestPath(2, 20, parsed)).toBe(
        '/library/resources?page=2&pageSize=20&q=algebra&pillar=PAST_PAPERS&subject=sub-uuid&grade=grade-uuid',
      );

      // Server facets always win over loaded-page fallback, preserving canonical UUID values & disambiguated labels
      expect(resolveLibraryFilterOptions(SAMPLE_FACETS, [])).toEqual({
        pillars: SAMPLE_FACETS.pillars,
        subjects: SAMPLE_FACETS.subjects,
        grades: SAMPLE_FACETS.grades,
      });

      // Fallback uses canonical subject.id & grade.id when facets absent
      const fallback = extractCanonicalLibraryFilterOptions([
        makeItem({
          id: 'r1',
          versionId: 'v1',
          title: 'Fallback Item',
          subjectId: 'sub-uuid-1',
          subjectName: 'Chemistry',
          gradeId: 'grade-uuid-10',
          gradeName: 'Grade 10',
        }),
      ]);
      expect(fallback.subjects).toEqual([{ value: 'sub-uuid-1', label: 'Chemistry' }]);
      expect(fallback.grades).toEqual([{ value: 'grade-uuid-10', label: 'Grade 10' }]);
    });
  });

  describe('URL Hydration, Canonicalization & Browser Navigation Sync', () => {
    it('hydrates initial filters and page from URL, forwards params to backend, and syncs browser Back/Forward updates', async () => {
      mockSearchParamsValue = new URLSearchParams(
        'q=linear&pillar=LESSON_PLANS&subject=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4&grade=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb8&page=2',
      );

      const listSavedResourcesMock = vi.fn().mockImplementation(
        async (params: ListSavedResourcesQueryParams): Promise<ListSavedResourcesResponseDto> => ({
          data: [
            makeItem({
              id: 'lib-math-1',
              versionId: 'pv-math-1',
              title: params.q === 'linear' ? 'Linear Equations Page 2' : 'All Library Default Item',
              pillar: 'LESSON_PLANS',
              pillarName: 'Lesson Plans',
              subjectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
              subjectName: 'Mathematics',
              gradeId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb8',
              gradeName: 'Grade 8',
            }),
          ],
          pagination: {
            page: params.page ?? 1,
            pageSize: LIBRARY_PAGE_SIZE,
            total: params.q === 'linear' ? 25 : 25,
            hasMore: params.page === 1,
          },
          facets: SAMPLE_FACETS,
        }),
      );

      const mockApiClient = {
        listSavedResources: listSavedResourcesMock,
        request: vi.fn(),
        requestEnvelope: vi.fn(),
      } as unknown as BrowserApiClient;

      const { rerender } = render(
        <AuthProvider apiClient={mockApiClient} initialUser={makeUser(['pv-math-1'])} skipInitialFetch>
          <TeacherLibraryShell apiClient={mockApiClient} searchDebounceMs={25} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Linear Equations Page 2')).toBeInTheDocument();
      });

      expect(listSavedResourcesMock).toHaveBeenCalledWith(
        {
          page: 2,
          pageSize: 20,
          q: 'linear',
          pillar: 'LESSON_PLANS',
          subject: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
          grade: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb8',
        },
        expect.any(AbortSignal),
      );
      expect((screen.getByTestId('library-search-input') as HTMLInputElement).value).toBe('linear');
      expect((screen.getByTestId('library-subject-filter') as HTMLSelectElement).value).toBe(
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
      );
      expect(screen.getByTestId('library-page-indicator')).toHaveTextContent('Page 2 of 2');

      // Simulate browser Back navigation clearing URL query
      mockSearchParamsValue = new URLSearchParams('');
      rerender(
        <AuthProvider apiClient={mockApiClient} initialUser={makeUser(['pv-math-1'])} skipInitialFetch>
          <TeacherLibraryShell apiClient={mockApiClient} searchDebounceMs={25} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('All Library Default Item')).toBeInTheDocument();
      });
      expect((screen.getByTestId('library-search-input') as HTMLInputElement).value).toBe('');
      expect((screen.getByTestId('library-subject-filter') as HTMLSelectElement).value).toBe('');
      expect(screen.getByTestId('library-page-indicator')).toHaveTextContent('Page 1 of 2');
    });

    it('canonicalizes redundant page=1 or blank query params cleanly', async () => {
      mockSearchParamsValue = new URLSearchParams('page=1&q=%20%20');
      const listSavedResourcesMock = vi.fn().mockResolvedValue({
        data: [makeItem({ id: 'c1', versionId: 'pv-c1', title: 'Canonicalized Item' })],
        pagination: { page: 1, pageSize: 20, total: 1, hasMore: false },
        facets: { ...SAMPLE_FACETS, totalSaved: 1 },
      });

      const mockApiClient = {
        listSavedResources: listSavedResourcesMock,
        request: vi.fn(),
        requestEnvelope: vi.fn(),
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider apiClient={mockApiClient} initialUser={makeUser(['pv-c1'])} skipInitialFetch>
          <TeacherLibraryShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith('/dashboard/library');
        expect(screen.getByText('Canonicalized Item')).toBeInTheDocument();
      });
    });
  });

  describe('Search Interaction, Focus Retention, Abort & Stale Response Protection', () => {
    it('keeps toolbar mounted and preserves search input focus while debouncing and reloading', async () => {
      let resolveSecondFetch!: (res: ListSavedResourcesResponseDto) => void;
      const listSavedResourcesMock = vi
        .fn()
        .mockResolvedValueOnce({
          data: [makeItem({ id: 'f1', versionId: 'pv-f1', title: 'Initial Calculus Guide' })],
          pagination: { page: 1, pageSize: 20, total: 2, hasMore: false },
          facets: { ...SAMPLE_FACETS, totalSaved: 2 },
        })
        .mockImplementationOnce(
          () =>
            new Promise<ListSavedResourcesResponseDto>((resolve) => {
              resolveSecondFetch = resolve;
            }),
        );

      const mockApiClient = {
        listSavedResources: listSavedResourcesMock,
        request: vi.fn(),
        requestEnvelope: vi.fn(),
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider apiClient={mockApiClient} initialUser={makeUser(['pv-f1'])} skipInitialFetch>
          <TeacherLibraryShell apiClient={mockApiClient} searchDebounceMs={30} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Initial Calculus Guide')).toBeInTheDocument();
      });

      const searchInput = screen.getByTestId('library-search-input') as HTMLInputElement;
      searchInput.focus();
      expect(document.activeElement).toBe(searchInput);

      await userEvent.type(searchInput, 'Optics');

      // While debounced search fetch is in-flight, toolbar stays mounted and input keeps focus
      await waitFor(() => {
        expect(listSavedResourcesMock).toHaveBeenCalledTimes(2);
        expect(screen.getByTestId('library-filter-match-count')).toHaveTextContent(
          'Updating results…',
        );
      });
      expect(document.activeElement).toBe(searchInput);
      expect(screen.getByTestId('library-filter-toolbar')).toBeInTheDocument();

      resolveSecondFetch({
        data: [makeItem({ id: 'f2', versionId: 'pv-f2', title: 'Senior School Optics Notes' })],
        pagination: { page: 1, pageSize: 20, total: 1, hasMore: false },
        facets: { ...SAMPLE_FACETS, totalSaved: 2 },
      });

      await waitFor(() => {
        expect(screen.getByText('Senior School Optics Notes')).toBeInTheDocument();
      });
      expect(document.activeElement).toBe(searchInput);
    });

    it('submits immediately on Enter without waiting for debounce and ignores superseded out-of-order responses', async () => {
      const capturedSignals: AbortSignal[] = [];
      let resolveSlowFirstFilter!: (res: ListSavedResourcesResponseDto) => void;
      let resolveFastSecondFilter!: (res: ListSavedResourcesResponseDto) => void;

      const listSavedResourcesMock = vi
        .fn()
        .mockImplementationOnce(async (_params, signal) => {
          if (signal) capturedSignals.push(signal);
          return {
            data: [makeItem({ id: 's0', versionId: 'pv-s0', title: 'Baseline Item' })],
            pagination: { page: 1, pageSize: 20, total: 3, hasMore: false },
            facets: { ...SAMPLE_FACETS, totalSaved: 3 },
          };
        })
        .mockImplementationOnce(
          (_params, signal) =>
            new Promise<ListSavedResourcesResponseDto>((resolve) => {
              if (signal) capturedSignals.push(signal);
              resolveSlowFirstFilter = resolve;
            }),
        )
        .mockImplementationOnce(
          (_params, signal) =>
            new Promise<ListSavedResourcesResponseDto>((resolve) => {
              if (signal) capturedSignals.push(signal);
              resolveFastSecondFilter = resolve;
            }),
        );

      const mockApiClient = {
        listSavedResources: listSavedResourcesMock,
        request: vi.fn(),
        requestEnvelope: vi.fn(),
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider apiClient={mockApiClient} initialUser={makeUser(['pv-s0'])} skipInitialFetch>
          <TeacherLibraryShell apiClient={mockApiClient} searchDebounceMs={5000} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Baseline Item')).toBeInTheDocument();
      });

      // Trigger first slow request via Enter submit
      const searchInput = screen.getByTestId('library-search-input');
      fireEvent.change(searchInput, { target: { value: 'Biology' } });
      fireEvent.submit(searchInput.closest('form')!);

      await waitFor(() => {
        expect(listSavedResourcesMock).toHaveBeenCalledTimes(2);
      });

      // Supersede immediately with Subject filter before slow request resolves
      await userEvent.selectOptions(
        screen.getByTestId('library-subject-filter'),
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
      );

      await waitFor(() => {
        expect(listSavedResourcesMock).toHaveBeenCalledTimes(3);
      });
      // Superseded fetch's AbortSignal must be aborted
      expect(capturedSignals[1].aborted).toBe(true);

      // Resolve newer request first
      resolveFastSecondFilter({
        data: [makeItem({ id: 's-new', versionId: 'pv-new', title: 'Fresh Mathematics Winner' })],
        pagination: { page: 1, pageSize: 20, total: 1, hasMore: false },
        facets: { ...SAMPLE_FACETS, totalSaved: 3 },
      });

      await waitFor(() => {
        expect(screen.getByText('Fresh Mathematics Winner')).toBeInTheDocument();
      });

      // Now resolve stale older response out-of-order — must be ignored!
      resolveSlowFirstFilter({
        data: [makeItem({ id: 's-old', versionId: 'pv-old', title: 'Stale Biology Overwrite' })],
        pagination: { page: 1, pageSize: 20, total: 1, hasMore: false },
        facets: { ...SAMPLE_FACETS, totalSaved: 3 },
      });

      await new Promise((r) => setTimeout(r, 20));
      expect(screen.getByText('Fresh Mathematics Winner')).toBeInTheDocument();
      expect(screen.queryByText('Stale Biology Overwrite')).not.toBeInTheDocument();
    });
  });

  describe('Server Facets, Filtered Empty States, Filtered Pagination & Clamping', () => {
    it('preserves full canonical facets on 0-match filters, renders filtered-empty state, and clamps page while keeping active filters', async () => {
      mockSearchParamsValue = new URLSearchParams('page=3&q=chemistry');

      const listSavedResourcesMock = vi.fn().mockImplementation(
        async (params: ListSavedResourcesQueryParams): Promise<ListSavedResourcesResponseDto> => {
          if (params.q === 'nonexistent') {
            return {
              data: [],
              pagination: { page: 1, pageSize: 20, total: 0, hasMore: false },
              facets: SAMPLE_FACETS,
            };
          }
          // Page 3 requested, but filtered dataset only has 22 items -> totalPages = 2
          return {
            data: [
              makeItem({
                id: `chem-${params.page}`,
                versionId: `pv-chem-${params.page}`,
                title: `Chemistry Filtered Page ${params.page}`,
              }),
            ],
            pagination: {
              page: params.page ?? 1,
              pageSize: 20,
              total: 22,
              hasMore: (params.page ?? 1) < 2,
            },
            facets: SAMPLE_FACETS,
          };
        },
      );

      const mockApiClient = {
        listSavedResources: listSavedResourcesMock,
        request: vi.fn(),
        requestEnvelope: vi.fn(),
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider apiClient={mockApiClient} initialUser={makeUser(['pv-chem-2'])} skipInitialFetch>
          <TeacherLibraryShell apiClient={mockApiClient} searchDebounceMs={25} />
        </AuthProvider>,
      );

      // Should clamp page=3 -> page=2 while preserving q=chemistry
      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith('/dashboard/library?q=chemistry&page=2');
        expect(screen.getByText('Chemistry Filtered Page 2')).toBeInTheDocument();
      });
      expect(screen.getByTestId('library-page-indicator')).toHaveTextContent('Page 2 of 2');
      expect(screen.getByTestId('library-total-count')).toHaveTextContent('25');

      // All canonical subject UUID facets with disambiguated labels remain available
      const subjectSelect = screen.getByTestId('library-subject-filter') as HTMLSelectElement;
      expect(Array.from(subjectSelect.options).map((o) => ({ value: o.value, label: o.text }))).toEqual([
        { value: '', label: 'All subjects' },
        ...SAMPLE_FACETS.subjects,
      ]);

      // Narrow to 0 results -> filtered-empty state appears while facets & toolbar remain intact
      const searchInput = screen.getByTestId('library-search-input');
      fireEvent.change(searchInput, { target: { value: 'nonexistent' } });
      fireEvent.submit(searchInput.closest('form')!);

      await waitFor(() => {
        expect(screen.getByTestId('library-filter-empty-state')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('library-empty-state')).not.toBeInTheDocument();
      expect(screen.getByTestId('library-filter-empty-state')).toHaveTextContent(
        /Your saved library has 25 resources\./i,
      );
      // Facets still populated even on 0 filtered matches
      expect(subjectSelect.options).toHaveLength(5);

      // Reset returns to unfiltered page 1
      await userEvent.click(screen.getByTestId('library-empty-reset-filters'));
      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith('/dashboard/library');
        expect(screen.getByTestId('library-page-indicator')).toHaveTextContent('Page 1 of 2');
      });
    });
  });

  describe('Mandatory Refinement 2: Bookmark Removal & Pagination Behavior', () => {
    it('refetches current page after removal so later items shift onto page 1 rather than navigating away', async () => {
      let page1Removed = false;
      const listSavedResourcesMock = vi.fn().mockImplementation(async () => ({
        data: page1Removed
          ? [makeItem({ id: 'shifted', versionId: 'pv-shifted', title: 'Shifted Item From Page 2' })]
          : [makeItem({ id: 'first', versionId: 'pv-first', title: 'First Page Item' })],
        pagination: { page: 1, pageSize: 20, total: page1Removed ? 1 : 2, hasMore: false },
        facets: { ...SAMPLE_FACETS, totalSaved: page1Removed ? 1 : 2 },
      }));

      const requestMock = vi.fn().mockImplementation(async (_path: string, opts?: any) => {
        if (opts?.method === 'DELETE') {
          page1Removed = true;
          return { removed: true, resourceVersionId: 'pv-first' };
        }
        return {};
      });

      const mockApiClient = {
        listSavedResources: listSavedResourcesMock,
        request: requestMock,
        requestEnvelope: vi.fn(),
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider
          apiClient={mockApiClient}
          initialUser={makeUser(['pv-first', 'pv-shifted'])}
          skipInitialFetch
        >
          <TeacherLibraryShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('First Page Item')).toBeInTheDocument();
      });

      await userEvent.click(screen.getByTestId('remove-from-library-button'));

      await waitFor(() => {
        expect(screen.getByText('Shifted Item From Page 2')).toBeInTheDocument();
      });
      expect(screen.queryByText('First Page Item')).not.toBeInTheDocument();
      expect(screen.getByTestId('library-total-count')).toHaveTextContent('1');
    });

    it('stays on page 2 when another item shifts into page 2, and clamps to page 1 only when page 2 exceeds new totalPages (preserving filters)', async () => {
      mockSearchParamsValue = new URLSearchParams('q=math&page=2');

      // Scenario A: page 2 originally has total=22 (2 items on page 2); remove 1 -> total=21 -> page 2 still valid with shifted item!
      let remainingTotal = 22;
      const listSavedResourcesMock = vi.fn().mockImplementation(
        async (params: ListSavedResourcesQueryParams): Promise<ListSavedResourcesResponseDto> => {
          const currentPage = params.page ?? 1;
          if (remainingTotal === 22) {
            return {
              data: [makeItem({ id: 'p2-a', versionId: 'pv-p2-a', title: 'Page 2 Item A' })],
              pagination: { page: currentPage, pageSize: 20, total: 22, hasMore: false },
              facets: { ...SAMPLE_FACETS, totalSaved: 22 },
            };
          }
          if (remainingTotal === 21) {
            return {
              data: [makeItem({ id: 'p2-b', versionId: 'pv-p2-b', title: 'Page 2 Shifted Item B' })],
              pagination: { page: currentPage, pageSize: 20, total: 21, hasMore: false },
              facets: { ...SAMPLE_FACETS, totalSaved: 21 },
            };
          }
          // After second removal, total=20 -> totalPages=1 -> page=2 exceeds valid range and clamps to page=1 preserving q=math
          return {
            data: [makeItem({ id: 'p1-final', versionId: 'pv-p1-final', title: 'Page 1 Math Final' })],
            pagination: { page: currentPage, pageSize: 20, total: 20, hasMore: false },
            facets: { ...SAMPLE_FACETS, totalSaved: 20 },
          };
        },
      );

      const requestMock = vi.fn().mockImplementation(async (apiPath: string, opts?: any) => {
        if (opts?.method === 'DELETE') {
          remainingTotal -= 1;
          return { removed: true, resourceVersionId: apiPath.split('/').pop() };
        }
        return {};
      });

      const mockApiClient = {
        listSavedResources: listSavedResourcesMock,
        request: requestMock,
        requestEnvelope: vi.fn(),
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider
          apiClient={mockApiClient}
          initialUser={makeUser(['pv-p2-a', 'pv-p2-b'])}
          skipInitialFetch
        >
          <TeacherLibraryShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Page 2 Item A')).toBeInTheDocument();
      });

      // Remove first item on page 2 -> total drops 22 -> 21 -> stays on page 2!
      await userEvent.click(screen.getByTestId('remove-from-library-button'));
      await waitFor(() => {
        expect(screen.getByText('Page 2 Shifted Item B')).toBeInTheDocument();
      });
      expect(screen.getByTestId('library-page-indicator')).toHaveTextContent('Page 2 of 2');
      expect(mockReplace).not.toHaveBeenCalledWith('/dashboard/library?q=math');

      // Remove final item on page 2 -> total drops 21 -> 20 -> clamps to page 1 preserving q=math!
      await userEvent.click(screen.getByTestId('remove-from-library-button'));
      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith('/dashboard/library?q=math');
        expect(screen.getByText('Page 1 Math Final')).toBeInTheDocument();
      });
      expect(screen.getByTestId('library-page-indicator')).toHaveTextContent('Page 1 of 1');
    });

    it('renders library-empty-state when the final saved resource in the entire library is removed', async () => {
      let hasItem = true;
      const listSavedResourcesMock = vi.fn().mockImplementation(async () => ({
        data: hasItem
          ? [makeItem({ id: 'only', versionId: 'pv-only', title: 'Only Saved Resource' })]
          : [],
        pagination: { page: 1, pageSize: 20, total: hasItem ? 1 : 0, hasMore: false },
        facets: { ...SAMPLE_FACETS, totalSaved: hasItem ? 1 : 0 },
      }));
      const requestMock = vi.fn().mockImplementation(async (_p: string, opts?: any) => {
        if (opts?.method === 'DELETE') {
          hasItem = false;
          return { removed: true, resourceVersionId: 'pv-only' };
        }
        return {};
      });

      const mockApiClient = {
        listSavedResources: listSavedResourcesMock,
        request: requestMock,
        requestEnvelope: vi.fn(),
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider apiClient={mockApiClient} initialUser={makeUser(['pv-only'])} skipInitialFetch>
          <TeacherLibraryShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Only Saved Resource')).toBeInTheDocument();
      });

      await userEvent.click(screen.getByTestId('remove-from-library-button'));
      await waitFor(() => {
        expect(screen.getByTestId('library-empty-state')).toBeInTheDocument();
      });
    });
  });

  describe('Error & Retry Preservation + Regression & Design Constitution Checks', () => {
    it('retries failed filtered fetch while preserving active query parameters', async () => {
      mockSearchParamsValue = new URLSearchParams('q=physics&pillar=NOTES_REVISION');

      const listSavedResourcesMock = vi
        .fn()
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            message: 'Temporary library search outage',
          }),
        )
        .mockResolvedValueOnce({
          data: [
            makeItem({
              id: 'phy-1',
              versionId: 'pv-phy-1',
              title: 'Physics Wave Optics Notes',
              pillar: 'NOTES_REVISION',
              pillarName: 'Notes & Revision',
            }),
          ],
          pagination: { page: 1, pageSize: 20, total: 1, hasMore: false },
          facets: { ...SAMPLE_FACETS, totalSaved: 5 },
        });

      const mockApiClient = {
        listSavedResources: listSavedResourcesMock,
        request: vi.fn(),
        requestEnvelope: vi.fn(),
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider apiClient={mockApiClient} initialUser={makeUser(['pv-phy-1'])} skipInitialFetch>
          <TeacherLibraryShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('library-error-state')).toHaveTextContent(
          'Temporary library search outage',
        );
      });

      await userEvent.click(screen.getByTestId('library-retry-button'));

      await waitFor(() => {
        expect(screen.getByText('Physics Wave Optics Notes')).toBeInTheDocument();
      });
      expect(listSavedResourcesMock).toHaveBeenLastCalledWith(
        {
          page: 1,
          pageSize: 20,
          q: 'physics',
          pillar: 'NOTES_REVISION',
          subject: undefined,
          grade: undefined,
        },
        expect.any(AbortSignal),
      );
    });

    it('preserves WP6-1 LearnerDashboardShell overview compatibility and passes Design Constitution static rules', async () => {
      const mockApiClient = {
        request: vi.fn().mockResolvedValue({ items: [], unreadCount: 0 }),
        requestEnvelope: vi.fn().mockResolvedValue({
          data: [],
          pagination: { page: 1, pageSize: 4, total: 0, hasMore: false },
        }),
        getUserOrders: vi.fn().mockResolvedValue([]),
        getUserEntitlements: vi.fn().mockResolvedValue([]),
        getContinueExploringRecommendations: vi.fn().mockResolvedValue({
          data: [],
          meta: { surface: 'continue-exploring', countryId: 'c-ke', limit: 6, count: 0, mode: 'popular' },
        }),
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider apiClient={mockApiClient} initialUser={makeUser([])} skipInitialFetch>
          <LearnerDashboardShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('dashboard-saved-section')).toBeInTheDocument();
        expect(mockApiClient.requestEnvelope).toHaveBeenCalledWith(
          '/library/resources?page=1&pageSize=4',
          expect.objectContaining({ method: 'GET' }),
        );
      });

      const wp66Files = [
        path.join(SRC_ROOT, 'components/library/teacher-library-shell.tsx'),
        path.join(SRC_ROOT, 'lib/library/library-filters.ts'),
        path.join(SRC_ROOT, 'lib/api/browser-client.ts'),
        path.join(SRC_ROOT, 'lib/api/types.ts'),
      ];

      for (const filePath of wp66Files) {
        const content = fs.readFileSync(filePath, 'utf8');
        expect(content).not.toMatch(/\brounded-full\b/);
        expect(content).not.toMatch(/\bborder-l-[248]\b/);
        expect(content).not.toMatch(/\.(?:png|jpe?g|webp|avif|gif|bmp|ico)\b/i);
        expect(content).not.toMatch(/--primary(?:-foreground|-hover)?\b/);
      }

      const shellSource = fs.readFileSync(
        path.join(SRC_ROOT, 'components/library/teacher-library-shell.tsx'),
        'utf8',
      );
      expect(shellSource).toContain('min-h-11');
    });
  });
});
