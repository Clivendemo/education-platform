import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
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
import { ContinueExploringSection } from '@/components/recommendations/continue-exploring-section';
import {
  RecommendationResourceCard,
  resolveRecommendationPublishedVersionId,
} from '@/components/recommendations/recommendation-resource-card';
import { ResourceRecommendationsSection } from '@/components/recommendations/resource-recommendations-section';
import type { BrowserApiClient } from '@/lib/api/browser-client';
import type {
  AuthenticatedUserProfile,
  CatalogueResourceItemDto,
  ListSavedResourcesResponseDto,
  RecommendationCardDto,
} from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';
import {
  extractLibraryFilterOptions,
  filterLibraryPageItems,
  hasActiveLibraryFilters,
  INITIAL_LIBRARY_FILTER_STATE,
  reconcileLibraryFiltersWithOptions,
} from '@/lib/library/library-filters';

const SRC_ROOT = path.resolve(__dirname, '..');

function makeUser(savedResourceVersionIds: string[] = []): AuthenticatedUserProfile {
  return {
    id: 'u-teacher-wp63',
    email: 'amina.njoroge@elimupin.ke',
    displayName: 'Amina Njoroge',
    phone: '+254712000111',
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

function makeRecommendationCard(
  overrides: Partial<RecommendationCardDto> = {},
): RecommendationCardDto {
  return {
    id: overrides.id ?? 'res-rec-1',
    title: overrides.title ?? 'Grade 10 Biology Cell Structure Notes',
    slug: overrides.slug ?? 'grade-10-biology-cell-notes',
    description:
      overrides.description ?? 'Illustrated CBC Senior School biology revision guide.',
    qualityLabel: overrides.qualityLabel ?? 'VERIFIED',
    quality: overrides.quality ?? {
      effectiveTier: 'VERIFIED',
      label: 'VERIFIED',
      displayMark: '✓',
      isVerified: true,
      isPremium: false,
      verifiedAt: '2026-02-01T10:00:00.000Z',
    },
    resourceType: overrides.resourceType ?? {
      id: 'rt-notes',
      code: 'NOTES_REVISION',
      name: 'Revision Notes',
      slug: 'notes-revision',
      pillar: 'NOTES_REVISION',
    },
    country: overrides.country ?? {
      id: 'c-ke',
      name: 'Kenya',
      isoCode: 'KE',
      urlPrefix: 'ke',
    },
    curriculum:
      overrides.curriculum === undefined
        ? { id: 'cur-cbc', code: 'CBC', name: 'CBC' }
        : overrides.curriculum,
    grade:
      overrides.grade === undefined
        ? { id: 'g-10', code: 'GRADE_10', name: 'Grade 10' }
        : overrides.grade,
    subject:
      overrides.subject === undefined
        ? { id: 'sub-bio', code: 'BIO', name: 'Biology' }
        : overrides.subject,
    topic:
      overrides.topic === undefined
        ? { id: 'top-cell', code: 'CELL', name: 'Cell Biology' }
        : overrides.topic,
    publishedVersion: overrides.publishedVersion ?? {
      id: 'pv-bio-v1',
      versionNumber: 1,
      versionLabel: 'v1.0',
      publishedAt: '2026-02-10T08:00:00.000Z',
    },
  };
}

function makeLibraryItem(params: {
  id: string;
  versionId: string;
  title: string;
  pillar?: string;
  pillarName?: string;
  subjectName?: string | null;
  gradeName?: string | null;
  topicName?: string | null;
  description?: string | null;
}): CatalogueResourceItemDto {
  const pillar = params.pillar ?? 'PAST_PAPERS';
  const pillarName = params.pillarName ?? 'Past Papers';
  return {
    id: params.id,
    title: params.title,
    slug: `${params.id}-slug`,
    description: params.description ?? `${params.title} marking scheme and teacher guide.`,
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
    grade:
      params.gradeName === null
        ? null
        : {
            id: `g-${(params.gradeName ?? 'Grade 10').toLowerCase().replace(/\s+/g, '-')}`,
            code: (params.gradeName ?? 'Grade 10').toUpperCase().replace(/\s+/g, '_'),
            name: params.gradeName ?? 'Grade 10',
          },
    pathway: null,
    subject:
      params.subjectName === null
        ? null
        : {
            id: `sub-${(params.subjectName ?? 'Mathematics').toLowerCase().replace(/\s+/g, '-')}`,
            code: (params.subjectName ?? 'MATH').toUpperCase().slice(0, 4),
            name: params.subjectName ?? 'Mathematics',
          },
    topic: params.topicName
      ? {
          id: `top-${params.topicName.toLowerCase().replace(/\s+/g, '-')}`,
          code: params.topicName.toUpperCase().replace(/\s+/g, '_'),
          name: params.topicName,
        }
      : null,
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
      fileSizeBytes: 262144,
    },
  };
}

describe('Phase 6 WP6-3: Recommendation Bookmarks & Teacher Library Filtering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParamsValue = new URLSearchParams('');
  });

  describe('WP6-3A: Bookmark Integration on Recommendation Cards', () => {
    it('passes the authoritative publishedVersion.id (never resource.id) to BookmarkButton and toggles saved state', async () => {
      const requestMock = vi.fn().mockImplementation(async (apiPath: string, opts?: any) => {
        if (apiPath === '/library/resources/pv-auth-version-99' && opts?.method === 'POST') {
          return { saved: true, resourceVersionId: 'pv-auth-version-99' };
        }
        if (apiPath === '/library/resources/pv-auth-version-99' && opts?.method === 'DELETE') {
          return { removed: true, resourceVersionId: 'pv-auth-version-99' };
        }
        return {};
      });

      const mockApiClient = { request: requestMock } as unknown as BrowserApiClient;
      const card = makeRecommendationCard({
        id: 'res-id-should-not-be-used',
        title: 'Grade 10 Physics Optics Guide',
        slug: 'grade-10-physics-optics-guide',
        publishedVersion: {
          id: 'pv-auth-version-99',
          versionNumber: 2,
          versionLabel: 'v2.0',
          publishedAt: '2026-03-01T08:00:00.000Z',
        },
      });

      render(
        <AuthProvider
          apiClient={mockApiClient}
          initialUser={makeUser([])}
          skipInitialFetch
        >
          <RecommendationResourceCard resource={card} />
        </AuthProvider>,
      );

      const bookmarkBtn = screen.getByTestId('bookmark-button-card');
      expect(bookmarkBtn).toHaveAttribute('data-version-id', 'pv-auth-version-99');
      expect(bookmarkBtn).toHaveAttribute('aria-pressed', 'false');
      expect(bookmarkBtn).toHaveTextContent('Save');

      // Preserves recommendation link and metadata
      const links = screen.getAllByRole('link');
      expect(links.some((el) => el.getAttribute('href') === '/ke/resources/grade-10-physics-optics-guide')).toBe(true);

      // Save uses publishedVersion.id, not resource.id
      await userEvent.click(bookmarkBtn);
      await waitFor(() => {
        expect(requestMock).toHaveBeenCalledWith('/library/resources/pv-auth-version-99', {
          method: 'POST',
        });
        expect(screen.getByTestId('bookmark-button-card')).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByTestId('bookmark-button-card')).toHaveTextContent('Saved');
      });
      expect(requestMock).not.toHaveBeenCalledWith(
        '/library/resources/res-id-should-not-be-used',
        expect.anything(),
      );

      // Remove toggles back cleanly
      await userEvent.click(screen.getByTestId('bookmark-button-card'));
      await waitFor(() => {
        expect(requestMock).toHaveBeenCalledWith('/library/resources/pv-auth-version-99', {
          method: 'DELETE',
        });
        expect(screen.getByTestId('bookmark-button-card')).toHaveAttribute('aria-pressed', 'false');
      });
    });

    it('renders no bookmark control when publishedVersion or publishedVersion.id is missing or blank (no fallback to resource.id)', () => {
      const missingVersionCard = {
        ...makeRecommendationCard({ id: 'res-no-version', title: 'Resource Without Version' }),
        publishedVersion: undefined,
      } as unknown as RecommendationCardDto;

      const blankVersionCard = makeRecommendationCard({
        id: 'res-blank-version',
        title: 'Resource With Blank Version',
        publishedVersion: {
          id: '   ',
          versionNumber: 1,
          versionLabel: 'v1.0',
          publishedAt: '2026-02-10T08:00:00.000Z',
        },
      });

      expect(resolveRecommendationPublishedVersionId(missingVersionCard)).toBeNull();
      expect(resolveRecommendationPublishedVersionId(blankVersionCard)).toBeNull();

      render(
        <div>
          <RecommendationResourceCard resource={missingVersionCard} />
          <RecommendationResourceCard resource={blankVersionCard} />
        </div>,
      );

      expect(screen.queryByTestId('bookmark-button-card')).not.toBeInTheDocument();
      expect(screen.getByText('Resource Without Version')).toBeInTheDocument();
      expect(screen.getByText('Resource With Blank Version')).toBeInTheDocument();
    });

    it('redirects guests to /login when clicking BookmarkButton on a recommendation card', async () => {
      const assignSpy = vi.fn();
      const originalLocation = window.location;
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: {
          ...originalLocation,
          pathname: '/ke/resources/source-resource',
          search: '',
          assign: assignSpy,
        },
      });

      try {
        const card = makeRecommendationCard({
          id: 'res-guest-1',
          slug: 'cbc-chemistry-notes',
          publishedVersion: {
            id: 'pv-guest-1',
            versionNumber: 1,
            versionLabel: 'v1.0',
            publishedAt: '2026-02-10T08:00:00.000Z',
          },
        });

        render(
          <AuthProvider
            apiClient={{ request: vi.fn() } as unknown as BrowserApiClient}
            initialUser={null}
            skipInitialFetch
          >
            <RecommendationResourceCard resource={card} />
          </AuthProvider>,
        );

        await userEvent.click(screen.getByTestId('bookmark-button-card'));
        expect(assignSpy).toHaveBeenCalledWith(
          '/login?next=%2Fke%2Fresources%2Fsource-resource',
        );
      } finally {
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: originalLocation,
        });
      }
    });

    it('supports bookmarking across ResourceRecommendationsSection, ContinueExploringSection, and LearnerDashboardShell', async () => {
      const recCard = makeRecommendationCard({
        id: 'res-shared-1',
        title: 'Shared Recommendation Chemistry Pack',
        slug: 'shared-recommendation-chemistry-pack',
        publishedVersion: {
          id: 'pv-shared-1',
          versionNumber: 1,
          versionLabel: 'v1.0',
          publishedAt: '2026-02-20T08:00:00.000Z',
        },
      });

      const requestMock = vi.fn().mockImplementation(async (apiPath: string, opts?: any) => {
        if (apiPath === '/library/resources/pv-shared-1' && opts?.method === 'POST') {
          return { saved: true, resourceVersionId: 'pv-shared-1' };
        }
        return {};
      });

      const mockApiClient = {
        request: requestMock,
        requestEnvelope: vi.fn().mockResolvedValue({
          data: [],
          pagination: { page: 1, pageSize: 4, total: 0, hasMore: false },
        }),
        getUserOrders: vi.fn().mockResolvedValue([]),
        getUserEntitlements: vi.fn().mockResolvedValue([]),
        getResourceRecommendations: vi.fn().mockResolvedValue({
          data: [recCard],
          meta: {
            surface: 'related-resources',
            sourceResourceId: 'src-res-1',
            limit: 6,
            count: 1,
          },
        }),
        getContinueExploringRecommendations: vi.fn().mockResolvedValue({
          data: [recCard],
          meta: {
            surface: 'continue-exploring',
            countryId: 'c-ke',
            limit: 6,
            count: 1,
            mode: 'contextual',
          },
        }),
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider apiClient={mockApiClient} initialUser={makeUser([])} skipInitialFetch>
          <ResourceRecommendationsSection
            resourceId="src-res-1"
            apiClient={mockApiClient}
          />
          <ContinueExploringSection
            country="ke"
            limit={6}
            userScopeKey="u-teacher-wp63"
            apiClient={mockApiClient}
          />
        </AuthProvider>,
      );

      const buttons = await screen.findAllByTestId('bookmark-button-card');
      expect(buttons).toHaveLength(2);
      expect(buttons[0]).toHaveAttribute('data-version-id', 'pv-shared-1');
      expect(buttons[1]).toHaveAttribute('data-version-id', 'pv-shared-1');

      // Clicking bookmark on ResourceRecommendationsSection updates both surfaces via AuthContext
      await userEvent.click(buttons[0]);
      await waitFor(() => {
        const updatedButtons = screen.getAllByTestId('bookmark-button-card');
        expect(updatedButtons[0]).toHaveAttribute('aria-pressed', 'true');
        expect(updatedButtons[1]).toHaveAttribute('aria-pressed', 'true');
      });

      // Also verify LearnerDashboardShell renders ContinueExploringSection with BookmarkButton intact
      render(
        <AuthProvider apiClient={mockApiClient} initialUser={makeUser(['pv-shared-1'])} skipInitialFetch>
          <LearnerDashboardShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        const dashboardExplore = screen.getAllByTestId('continue-exploring-grid').at(-1);
        expect(dashboardExplore).toBeDefined();
        const dashBtn = within(dashboardExplore!).getByTestId('bookmark-button-card');
        expect(dashBtn).toHaveAttribute('data-version-id', 'pv-shared-1');
        expect(dashBtn).toHaveAttribute('aria-pressed', 'true');
      });
    });
  });

  describe('WP6-3B: Library Filtering Helpers & TeacherLibraryShell Filtering', () => {
    const samplePageItems: CatalogueResourceItemDto[] = [
      makeLibraryItem({
        id: 'lib-1',
        versionId: 'pv-lib-1',
        title: 'KCSE Mathematics Paper 1',
        pillar: 'PAST_PAPERS',
        pillarName: 'Past Papers',
        subjectName: 'Mathematics',
        gradeName: 'Grade 12',
        topicName: 'Calculus',
      }),
      makeLibraryItem({
        id: 'lib-2',
        versionId: 'pv-lib-2',
        title: 'CBC Grade 8 Biology Lesson Plan',
        pillar: 'LESSON_PLANS',
        pillarName: 'Lesson Plans',
        subjectName: 'Biology',
        gradeName: 'Grade 8',
        topicName: 'Photosynthesis',
      }),
      makeLibraryItem({
        id: 'lib-3',
        versionId: 'pv-lib-3',
        title: 'Grade 8 Mathematics Algebraic Notes',
        pillar: 'NOTES_REVISION',
        pillarName: 'Notes & Revision',
        subjectName: 'Mathematics',
        gradeName: 'Grade 8',
        topicName: 'Algebra',
      }),
      makeLibraryItem({
        id: 'lib-4',
        versionId: 'pv-lib-4',
        title: 'Term 2 Chemistry Scheme of Work',
        pillar: 'SCHEMES_OF_WORK',
        pillarName: 'Schemes of Work',
        subjectName: 'Chemistry',
        gradeName: 'Grade 10',
        topicName: 'Moles',
      }),
    ];

    it('extractLibraryFilterOptions and filterLibraryPageItems work purely from loaded items', () => {
      const options = extractLibraryFilterOptions(samplePageItems);
      expect(options.pillars.map((o) => o.value)).toEqual([
        'LESSON_PLANS',
        'NOTES_REVISION',
        'PAST_PAPERS',
        'SCHEMES_OF_WORK',
      ]);
      expect(options.subjects.map((o) => o.value)).toEqual([
        'Biology',
        'Chemistry',
        'Mathematics',
      ]);
      expect(options.grades.map((o) => o.value)).toEqual([
        'Grade 8',
        'Grade 10',
        'Grade 12',
      ]);

      expect(hasActiveLibraryFilters(INITIAL_LIBRARY_FILTER_STATE)).toBe(false);
      expect(filterLibraryPageItems(samplePageItems, INITIAL_LIBRARY_FILTER_STATE)).toHaveLength(4);

      const combined = filterLibraryPageItems(samplePageItems, {
        searchQuery: 'algebra',
        pillar: 'NOTES_REVISION',
        subject: 'Mathematics',
        grade: 'Grade 8',
      });
      expect(combined.map((i) => i.id)).toEqual(['lib-3']);

      const reconciled = reconcileLibraryFiltersWithOptions(
        {
          searchQuery: 'keep-search',
          pillar: 'LESSON_PLANS',
          subject: 'Physics', // not in options
          grade: 'Grade 8',
        },
        options,
      );
      expect(reconciled).toEqual({
        searchQuery: 'keep-search',
        pillar: 'LESSON_PLANS',
        subject: '',
        grade: 'Grade 8',
      });
    });

    it('populates canonical options from server library results, filters via backend search and dropdowns, and resets cleanly', async () => {
      const filterServerItems = (apiPath: string): ListSavedResourcesResponseDto => {
        const qs = new URLSearchParams(apiPath.split('?')[1] || '');
        const q = (qs.get('q') || '').trim().toLowerCase();
        const pillar = (qs.get('pillar') || '').trim();
        const subject = (qs.get('subject') || '').trim();
        const grade = (qs.get('grade') || '').trim();

        const filtered = samplePageItems.filter((item) => {
          if (pillar && item.resourceType?.pillar !== pillar) return false;
          if (subject && item.subject?.id !== subject) return false;
          if (grade && item.grade?.id !== grade) return false;
          if (q) {
            const haystack = [
              item.title,
              item.description,
              item.subject?.name,
              item.grade?.name,
              item.topic?.name,
              item.resourceType?.name,
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            if (!haystack.includes(q)) return false;
          }
          return true;
        });

        return {
          data: filtered,
          pagination: {
            page: 1,
            pageSize: LIBRARY_PAGE_SIZE,
            total: filtered.length,
            hasMore: false,
          },
          facets: {
            totalSaved: 4,
            pillars: [
              { value: 'LESSON_PLANS', label: 'Lesson Plans' },
              { value: 'NOTES_REVISION', label: 'Notes & Revision' },
              { value: 'PAST_PAPERS', label: 'Past Papers' },
              { value: 'SCHEMES_OF_WORK', label: 'Schemes of Work' },
            ],
            subjects: [
              { value: 'sub-biology', label: 'Biology' },
              { value: 'sub-chemistry', label: 'Chemistry' },
              { value: 'sub-mathematics', label: 'Mathematics' },
            ],
            grades: [
              { value: 'g-grade-8', label: 'Grade 8' },
              { value: 'g-grade-10', label: 'Grade 10' },
              { value: 'g-grade-12', label: 'Grade 12' },
            ],
          },
        };
      };

      const requestEnvelopeMock = vi.fn().mockImplementation(async (apiPath: string) =>
        filterServerItems(apiPath),
      );

      const mockApiClient = {
        request: vi.fn(),
        requestEnvelope: requestEnvelopeMock,
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider
          apiClient={mockApiClient}
          initialUser={makeUser(['pv-lib-1', 'pv-lib-2', 'pv-lib-3', 'pv-lib-4'])}
          skipInitialFetch
        >
          <TeacherLibraryShell apiClient={mockApiClient} searchDebounceMs={50} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('library-filter-toolbar')).toBeInTheDocument();
        expect(screen.getByTestId('library-filter-match-count')).toHaveTextContent(
          '4 saved resources',
        );
      });

      expect(screen.getByTestId('library-filter-scope-note')).toHaveTextContent(
        /Searches across all 4 saved resources in your library\./i,
      );

      const subjectSelect = screen.getByTestId('library-subject-filter') as HTMLSelectElement;
      const gradeSelect = screen.getByTestId('library-grade-filter') as HTMLSelectElement;
      const pillarSelect = screen.getByTestId('library-pillar-filter') as HTMLSelectElement;

      expect(Array.from(subjectSelect.options).map((o) => o.value)).toEqual([
        '',
        'sub-biology',
        'sub-chemistry',
        'sub-mathematics',
      ]);
      expect(Array.from(gradeSelect.options).map((o) => o.value)).toEqual([
        '',
        'g-grade-8',
        'g-grade-10',
        'g-grade-12',
      ]);
      expect(Array.from(pillarSelect.options).map((o) => o.value)).toEqual([
        '',
        'LESSON_PLANS',
        'NOTES_REVISION',
        'PAST_PAPERS',
        'SCHEMES_OF_WORK',
      ]);

      // Keyword search matches topic/title/subject via backend query
      const searchInput = screen.getByTestId('library-search-input');
      await userEvent.type(searchInput, 'Mathematics');
      await waitFor(() => {
        expect(requestEnvelopeMock).toHaveBeenCalledWith(
          '/library/resources?page=1&pageSize=20&q=Mathematics',
          expect.any(Object),
        );
        expect(screen.getByTestId('library-filter-match-count')).toHaveTextContent(
          '2 matching resources',
        );
      });
      expect(screen.getByText('KCSE Mathematics Paper 1')).toBeInTheDocument();
      expect(screen.getByText('Grade 8 Mathematics Algebraic Notes')).toBeInTheDocument();
      expect(screen.queryByText('CBC Grade 8 Biology Lesson Plan')).not.toBeInTheDocument();

      // Combined Grade filter narrows further
      await userEvent.selectOptions(gradeSelect, 'g-grade-8');
      await waitFor(() => {
        expect(screen.getByTestId('library-filter-match-count')).toHaveTextContent(
          '1 matching resource',
        );
      });
      expect(screen.getByText('Grade 8 Mathematics Algebraic Notes')).toBeInTheDocument();
      expect(screen.queryByText('KCSE Mathematics Paper 1')).not.toBeInTheDocument();

      // Pillar filter matching no remaining Grade 8 Math triggers distinct filtered-empty state
      await userEvent.selectOptions(pillarSelect, 'PAST_PAPERS');
      await waitFor(() => {
        expect(screen.getByTestId('library-filter-empty-state')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('library-empty-state')).not.toBeInTheDocument();
      expect(screen.queryByTestId('library-resource-list')).not.toBeInTheDocument();
      expect(screen.getByTestId('library-pagination')).toBeInTheDocument();

      // Clicking Reset inside filtered-empty state restores all 4 items
      await userEvent.click(screen.getByTestId('library-empty-reset-filters'));
      await waitFor(() => {
        expect(screen.queryByTestId('library-filter-empty-state')).not.toBeInTheDocument();
        expect(screen.getByTestId('library-filter-match-count')).toHaveTextContent(
          '4 saved resources',
        );
      });
      expect((searchInput as HTMLInputElement).value).toBe('');
      expect(subjectSelect.value).toBe('');
      expect(gradeSelect.value).toBe('');
      expect(pillarSelect.value).toBe('');
      expect(screen.getByText('Term 2 Chemistry Scheme of Work')).toBeInTheDocument();

      // Filter by Subject alone + toolbar Reset button
      await userEvent.selectOptions(subjectSelect, 'sub-biology');
      await waitFor(() => {
        expect(screen.getByTestId('library-filter-match-count')).toHaveTextContent(
          '1 matching resource',
        );
      });
      await userEvent.click(screen.getByTestId('library-reset-filters'));
      await waitFor(() => {
        expect(screen.getByTestId('library-filter-match-count')).toHaveTextContent(
          '4 saved resources',
        );
      });
    });

    it('preserves active backend filters when navigating between paginated results', async () => {
      const page1FilteredItems = [
        makeLibraryItem({
          id: 'p1-item-1',
          versionId: 'pv-p1-1',
          title: 'Page 1 Biology Revision Notes',
          pillar: 'NOTES_REVISION',
          pillarName: 'Notes & Revision',
          subjectName: 'Biology',
          gradeName: 'Grade 9',
        }),
      ];
      const page2FilteredItems = [
        makeLibraryItem({
          id: 'p2-item-1',
          versionId: 'pv-p2-1',
          title: 'Page 2 Biology Lesson Plan',
          pillar: 'LESSON_PLANS',
          pillarName: 'Lesson Plans',
          subjectName: 'Biology',
          gradeName: 'Grade 11',
        }),
      ];

      const requestEnvelopeMock = vi.fn().mockImplementation(async (apiPath: string) => {
        const qs = new URLSearchParams(apiPath.split('?')[1] || '');
        const page = Number(qs.get('page') || '1');
        const subject = qs.get('subject') || '';
        const facets = {
          totalSaved: 25,
          pillars: [
            { value: 'LESSON_PLANS', label: 'Lesson Plans' },
            { value: 'NOTES_REVISION', label: 'Notes & Revision' },
          ],
          subjects: [{ value: 'sub-biology', label: 'Biology' }],
          grades: [
            { value: 'g-grade-9', label: 'Grade 9' },
            { value: 'g-grade-11', label: 'Grade 11' },
          ],
        };

        if (subject === 'sub-biology' && page === 2) {
          return {
            data: page2FilteredItems,
            pagination: { page: 2, pageSize: 20, total: 21, hasMore: false },
            facets,
          };
        }

        return {
          data: page1FilteredItems,
          pagination: { page: 1, pageSize: 20, total: 21, hasMore: true },
          facets,
        };
      });

      const mockApiClient = {
        request: vi.fn(),
        requestEnvelope: requestEnvelopeMock,
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider
          apiClient={mockApiClient}
          initialUser={makeUser(['pv-p1-1', 'pv-p2-1'])}
          skipInitialFetch
        >
          <TeacherLibraryShell apiClient={mockApiClient} searchDebounceMs={10} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('Page 1 Biology Revision Notes')).toBeInTheDocument();
      });

      await userEvent.selectOptions(screen.getByTestId('library-subject-filter'), 'sub-biology');
      await waitFor(() => {
        expect(requestEnvelopeMock).toHaveBeenCalledWith(
          '/library/resources?page=1&pageSize=20&subject=sub-biology',
          expect.any(Object),
        );
      });

      await userEvent.click(screen.getByTestId('library-next-page'));

      await waitFor(() => {
        expect(requestEnvelopeMock).toHaveBeenCalledWith(
          '/library/resources?page=2&pageSize=20&subject=sub-biology',
          expect.any(Object),
        );
        expect(screen.getByText('Page 2 Biology Lesson Plan')).toBeInTheDocument();
      });

      expect((screen.getByTestId('library-subject-filter') as HTMLSelectElement).value).toBe(
        'sub-biology',
      );
      expect(screen.getByTestId('library-filter-scope-note')).toHaveTextContent(
        /Searches across all 25 saved resources in your library\./i,
      );
      expect(screen.getByTestId('library-page-indicator')).toHaveTextContent('Page 2 of 2');
    });

    it('updates filtered list and total count cleanly when removing a bookmark while filters are active', async () => {
      let serverItems = [
        makeLibraryItem({
          id: 'rem-1',
          versionId: 'pv-rem-1',
          title: 'Biology Genetics Paper 1',
          subjectName: 'Biology',
          gradeName: 'Grade 11',
        }),
        makeLibraryItem({
          id: 'rem-2',
          versionId: 'pv-rem-2',
          title: 'Biology Ecology Paper 2',
          subjectName: 'Biology',
          gradeName: 'Grade 11',
        }),
        makeLibraryItem({
          id: 'rem-3',
          versionId: 'pv-rem-3',
          title: 'Chemistry Titration Guide',
          subjectName: 'Chemistry',
          gradeName: 'Grade 11',
        }),
      ];

      const requestEnvelopeMock = vi.fn().mockImplementation(async (apiPath: string) => {
        const qs = new URLSearchParams(apiPath.split('?')[1] || '');
        const subject = qs.get('subject') || '';
        const filtered = subject
          ? serverItems.filter((item) => item.subject?.id === subject)
          : serverItems;

        const subjectFacets = Array.from(
          new Map(
            serverItems
              .filter((i) => i.subject)
              .map((i) => [i.subject!.id, { value: i.subject!.id, label: i.subject!.name }]),
          ).values(),
        ).sort((a, b) => a.label.localeCompare(b.label));

        return {
          data: filtered,
          pagination: { page: 1, pageSize: 20, total: filtered.length, hasMore: false },
          facets: {
            totalSaved: serverItems.length,
            pillars: [{ value: 'PAST_PAPERS', label: 'Past Papers' }],
            subjects: subjectFacets,
            grades: [{ value: 'g-grade-11', label: 'Grade 11' }],
          },
        };
      });

      const requestMock = vi.fn().mockImplementation(async (apiPath: string, opts?: any) => {
        if (opts?.method === 'DELETE') {
          const versionId = apiPath.split('/').pop()!;
          serverItems = serverItems.filter((item) => item.publishedVersion?.id !== versionId);
          return { removed: true, resourceVersionId: versionId };
        }
        return {};
      });

      const mockApiClient = {
        request: requestMock,
        requestEnvelope: requestEnvelopeMock,
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider
          apiClient={mockApiClient}
          initialUser={makeUser(['pv-rem-1', 'pv-rem-2', 'pv-rem-3'])}
          skipInitialFetch
        >
          <TeacherLibraryShell apiClient={mockApiClient} searchDebounceMs={10} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('library-filter-toolbar')).toBeInTheDocument();
      });

      // Filter by Biology -> 2 cards visible
      const subjectSelect = screen.getByTestId('library-subject-filter') as HTMLSelectElement;
      await userEvent.selectOptions(subjectSelect, 'sub-biology');
      await waitFor(() => {
        expect(screen.getByTestId('library-filter-match-count')).toHaveTextContent(
          '2 matching resources',
        );
      });

      // Remove first Biology card
      const removeButtons = screen.getAllByTestId('remove-from-library-button');
      await userEvent.click(removeButtons[0]);

      await waitFor(() => {
        expect(screen.getByTestId('library-total-count')).toHaveTextContent('2');
        expect(screen.queryByText('Biology Genetics Paper 1')).not.toBeInTheDocument();
        expect(screen.getByText('Biology Ecology Paper 2')).toBeInTheDocument();
        expect(screen.getByTestId('library-filter-match-count')).toHaveTextContent(
          '1 matching resource',
        );
      });

      // Remove final Biology card -> subject filter reconciles cleanly to remaining Chemistry item
      await userEvent.click(screen.getByTestId('remove-from-library-button'));

      await waitFor(() => {
        expect(screen.getByTestId('library-total-count')).toHaveTextContent('1');
        expect(screen.queryByText('Biology Ecology Paper 2')).not.toBeInTheDocument();
        expect(screen.getByText('Chemistry Titration Guide')).toBeInTheDocument();
        expect(subjectSelect.value).toBe('');
      });
    });

    it('keeps filter toolbar hidden when library is genuinely empty and enforces min-h-11 + Design Constitution rules', async () => {
      const requestEnvelopeMock = vi.fn().mockResolvedValue({
        data: [],
        pagination: { page: 1, pageSize: 20, total: 0, hasMore: false },
      });

      const mockApiClient = {
        request: vi.fn(),
        requestEnvelope: requestEnvelopeMock,
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider apiClient={mockApiClient} initialUser={makeUser([])} skipInitialFetch>
          <TeacherLibraryShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('library-empty-state')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('library-filter-toolbar')).not.toBeInTheDocument();
      expect(screen.queryByTestId('library-filter-empty-state')).not.toBeInTheDocument();

      // Static Design Constitution checks on modified/created WP6-3 files
      const wp63Files = [
        path.join(SRC_ROOT, 'components/recommendations/recommendation-resource-card.tsx'),
        path.join(SRC_ROOT, 'components/library/teacher-library-shell.tsx'),
        path.join(SRC_ROOT, 'lib/library/library-filters.ts'),
      ];

      for (const filePath of wp63Files) {
        const content = fs.readFileSync(filePath, 'utf8');
        expect(content).not.toMatch(/\brounded-full\b/);
        expect(content).not.toMatch(/\bborder-l-[248]\b/);
        expect(content).not.toMatch(/\.(?:png|jpe?g|webp|avif|gif|bmp|ico)\b/i);
        expect(content).not.toMatch(/--primary(?:-foreground|-hover)?\b/);
      }

      const shellContent = fs.readFileSync(
        path.join(SRC_ROOT, 'components/library/teacher-library-shell.tsx'),
        'utf8',
      );
      expect(shellContent).toContain('min-h-11');
    });
  });
});
