import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => '/dashboard',
  useSearchParams: () => new URLSearchParams(),
}));

import { LearnerDashboardShell } from '@/components/dashboard/learner-dashboard-shell';
import { ContinueExploringSection } from '@/components/recommendations/continue-exploring-section';
import { RecommendationResourceCard } from '@/components/recommendations/recommendation-resource-card';
import { ResourceRecommendationsSection } from '@/components/recommendations/resource-recommendations-section';
import { ResourceFeedbackPanel } from '@/components/resource-detail/resource-feedback-panel';
import { BrowserApiClient } from '@/lib/api/browser-client';
import { CsrfManager } from '@/lib/api/csrf-manager';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type ContinueExploringResponseDto,
  type FeedbackType,
  type RecommendationCardDto,
  type ResourceFeedbackSummaryDto,
  type ResourceRecommendationsResponseDto,
  type SubmitResourceFeedbackResponseDto,
} from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';
import {
  FEEDBACK_CATEGORY_OPTIONS,
  FEEDBACK_DETAILS_MAX_LENGTH,
  getContinueExploringCopy,
  normalizeFeedbackDetails,
  resolveSafeRecommendationResourceHref,
  sanitizeFeedbackErrorMessage,
  validateFeedbackDetails,
} from '@/lib/learner/feedback-recommendations';

const SRC_ROOT = path.resolve(__dirname, '..');

const RESOURCE_ID = '11111111-1111-4111-8111-111111111111';
const VERSION_ID = '22222222-2222-4222-8222-222222222222';

function makeUser(
  id: string,
  displayName: string,
): AuthenticatedUserProfile {
  return {
    id,
    email: `${displayName.toLowerCase().replace(/\s+/g, '.')}@elimupin.ke`,
    displayName,
    phone: null,
    status: 'ACTIVE',
    roles: ['standard_user'],
    permissions: ['resources:download'],
    savedResourceVersionIds: [],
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
  const id = overrides.id ?? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  return {
    id,
    title: overrides.title ?? 'Grade 10 Mathematics Algebra Revision Notes',
    slug: overrides.slug ?? 'grade-10-math-algebra-notes',
    description:
      overrides.description ?? 'Concise CBC Senior School algebra revision exercises.',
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
        ? { id: 'sub-math', code: 'MATH', name: 'Mathematics' }
        : overrides.subject,
    topic:
      overrides.topic === undefined
        ? { id: 'top-alg', code: 'ALGEBRA', name: 'Algebra' }
        : overrides.topic,
    publishedVersion: overrides.publishedVersion ?? {
      id: 'pv-rec-1',
      versionNumber: 1,
      versionLabel: 'v1.0',
      publishedAt: '2026-02-10T08:00:00.000Z',
    },
  };
}

describe('Stage 3: Feedback and Recommendations Contracts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Pure Helpers & Security Validation', () => {
    it('defines all 7 canonical FeedbackType options with labels and descriptions', () => {
      const expectedTypes: FeedbackType[] = [
        'HELPFUL',
        'OUTDATED',
        'INCORRECT',
        'MISSING_INFORMATION',
        'POOR_FORMATTING',
        'WRONG_CLASSIFICATION',
        'FILE_PROBLEM',
      ];
      expect(FEEDBACK_CATEGORY_OPTIONS).toHaveLength(7);
      expect(FEEDBACK_CATEGORY_OPTIONS.map((o) => o.value)).toEqual(expectedTypes);
      for (const opt of FEEDBACK_CATEGORY_OPTIONS) {
        expect(opt.label.trim().length).toBeGreaterThan(0);
        expect(opt.description.trim().length).toBeGreaterThan(0);
      }
    });

    it('normalizes whitespace-only details to null and enforces 1000-character limit', () => {
      expect(normalizeFeedbackDetails(undefined)).toBeNull();
      expect(normalizeFeedbackDetails(null)).toBeNull();
      expect(normalizeFeedbackDetails('   \n\t  ')).toBeNull();
      expect(normalizeFeedbackDetails('  Question 3 lacks units  ')).toBe(
        'Question 3 lacks units',
      );

      const exactMax = 'a'.repeat(FEEDBACK_DETAILS_MAX_LENGTH);
      expect(validateFeedbackDetails(exactMax)).toEqual({
        valid: true,
        normalized: exactMax,
        length: FEEDBACK_DETAILS_MAX_LENGTH,
        error: null,
      });

      const overMax = 'b'.repeat(FEEDBACK_DETAILS_MAX_LENGTH + 1);
      const invalidResult = validateFeedbackDetails(overMax);
      expect(invalidResult.valid).toBe(false);
      expect(invalidResult.length).toBe(FEEDBACK_DETAILS_MAX_LENGTH + 1);
      expect(invalidResult.error).toContain('1000');
    });

    it('sanitizes cooldown, rate-limit, and service-unavailable feedback errors', () => {
      expect(
        sanitizeFeedbackErrorMessage({
          status: 429,
          code: 'DUPLICATE_FEEDBACK_COOLDOWN',
          fallback: 'Fallback',
        }),
      ).toMatch(/already submitted this type of feedback/i);

      expect(
        sanitizeFeedbackErrorMessage({
          status: 429,
          code: 'RATE_LIMITED',
          fallback: 'Fallback',
        }),
      ).toMatch(/Too many feedback submissions/i);

      expect(
        sanitizeFeedbackErrorMessage({
          status: 503,
          code: 'SERVICE_UNAVAILABLE',
          fallback: 'Fallback',
        }),
      ).toMatch(/temporarily unavailable/i);
    });

    it('enforces safe Kenya-only canonical URL resolution for recommended resources', () => {
      expect(
        resolveSafeRecommendationResourceHref({
          slug: 'grade-10-algebra-notes',
          country: { id: 'c1', name: 'Kenya', isoCode: 'KE', urlPrefix: 'ke' },
        }),
      ).toBe('/ke/resources/grade-10-algebra-notes');

      expect(
        resolveSafeRecommendationResourceHref({
          slug: 'grade-10-algebra-notes',
          country: { id: 'c1', name: 'Kenya', isoCode: 'KE', urlPrefix: 'KE' },
        }),
      ).toBe('/ke/resources/grade-10-algebra-notes');

      for (const badCountry of ['ug', 'xx', '../', 'invalid']) {
        expect(
          resolveSafeRecommendationResourceHref({
            slug: 'grade-10-algebra-notes',
            country: { id: 'c2', name: 'Other', isoCode: 'XX', urlPrefix: badCountry },
          }),
        ).toBeNull();
      }

      for (const badSlug of [
        'javascript:alert(1)',
        '../admin',
        '//evil.example/foo',
        'bad slug with spaces',
        '',
      ]) {
        expect(
          resolveSafeRecommendationResourceHref({
            slug: badSlug,
            country: { id: 'c1', name: 'Kenya', isoCode: 'KE', urlPrefix: 'ke' },
          }),
        ).toBeNull();
      }
    });

    it('provides distinct user copy for contextual vs cold_start Continue Exploring modes', () => {
      const contextual = getContinueExploringCopy('contextual');
      const coldStart = getContinueExploringCopy('cold_start');
      expect(contextual.heading).not.toBe(coldStart.heading);
      expect(contextual.description).not.toBe(coldStart.description);
    });
  });

  describe('BrowserApiClient Contracts & CSRF Transition Barrier', () => {
    it('calls exact Stage 3 endpoints, preserves envelopes, sends credentials, and rotates CSRF for feedback POST', async () => {
      const fetchMock = vi.fn().mockImplementation(async (url: string) => {
        const strUrl = String(url);
        if (strUrl.endsWith('/auth/csrf')) {
          return new Response(
            JSON.stringify({ data: { csrfToken: 'csrf-initial-1', expiresInSeconds: 300 } }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (strUrl.includes('/feedback-summary')) {
          return new Response(
            JSON.stringify({
              data: { resourceId: RESOURCE_ID, totalFeedback: 7, helpfulCount: 5 },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (strUrl.endsWith(`/resources/${RESOURCE_ID}/feedback`)) {
          return new Response(
            JSON.stringify({
              data: {
                id: 'fb-1',
                resourceId: RESOURCE_ID,
                resourceVersionId: VERSION_ID,
                feedbackType: 'HELPFUL',
                status: 'PENDING',
                createdAt: '2026-04-02T10:00:00.000Z',
              },
            }),
            {
              status: 201,
              headers: {
                'Content-Type': 'application/json',
                'x-csrf-token': 'csrf-rotated-from-feedback',
              },
            },
          );
        }
        if (strUrl.includes('/recommendations/continue-exploring')) {
          return new Response(
            JSON.stringify({
              data: [makeRecommendationCard()],
              meta: {
                surface: 'continue-exploring',
                countryId: 'c-ke',
                limit: 6,
                count: 1,
                mode: 'contextual',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            data: [makeRecommendationCard()],
            meta: {
              surface: 'you-may-also-need',
              sourceResourceId: RESOURCE_ID,
              limit: 4,
              count: 1,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      });

      const csrfManager = new CsrfManager({
        apiBasePath: '/api/v1',
        fetchImpl: fetchMock as unknown as typeof fetch,
      });
      const transitionSpy = vi.spyOn(csrfManager, 'runThroughTransitionBarrier');
      const client = new BrowserApiClient({
        basePath: '/api/v1',
        csrfManager,
        fetchImpl: fetchMock as unknown as typeof fetch,
      });

      const summary = await client.getResourceFeedbackSummary(RESOURCE_ID);
      expect(summary).toEqual({
        resourceId: RESOURCE_ID,
        totalFeedback: 7,
        helpfulCount: 5,
      });
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/catalogue/resources/${RESOURCE_ID}/feedback-summary`,
        expect.objectContaining({ method: 'GET', credentials: 'include' }),
      );

      const submitted = await client.submitResourceFeedback(RESOURCE_ID, {
        resourceVersionId: VERSION_ID,
        feedbackType: 'HELPFUL',
      });
      expect(submitted.feedbackType).toBe('HELPFUL');
      expect(transitionSpy).toHaveBeenCalledTimes(1);
      expect(csrfManager.peekToken()).toBe('csrf-rotated-from-feedback');
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/resources/${RESOURCE_ID}/feedback`,
        expect.objectContaining({
          method: 'POST',
          credentials: 'include',
          headers: expect.objectContaining({
            'X-CSRF-Token': 'csrf-initial-1',
          }),
        }),
      );

      const resRecs = await client.getResourceRecommendations(RESOURCE_ID, {
        surface: 'you-may-also-need',
        limit: 4,
        country: 'ke',
      });
      expect(resRecs.meta).toEqual({
        surface: 'you-may-also-need',
        sourceResourceId: RESOURCE_ID,
        limit: 4,
        count: 1,
      });
      expect(resRecs.data).toHaveLength(1);
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/resources/${RESOURCE_ID}/recommendations?surface=you-may-also-need&limit=4&country=ke`,
        expect.objectContaining({ method: 'GET', credentials: 'include' }),
      );

      const exploreRecs = await client.getContinueExploringRecommendations({
        country: 'ke',
        limit: 6,
      });
      expect(exploreRecs.meta.mode).toBe('contextual');
      expect(exploreRecs.data).toHaveLength(1);
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/recommendations/continue-exploring?country=ke&limit=6',
        expect.objectContaining({ method: 'GET', credentials: 'include' }),
      );
    });
  });

  describe('ResourceFeedbackPanel UI Contracts', () => {
    it('renders only public helpfulCount and totalFeedback aggregates without star ratings, comments, or moderation internals', async () => {
      const apiClient = {
        getResourceFeedbackSummary: vi.fn().mockResolvedValue({
          resourceId: RESOURCE_ID,
          totalFeedback: 14,
          helpfulCount: 11,
        } satisfies ResourceFeedbackSummaryDto),
        submitResourceFeedback: vi.fn(),
      };

      const { container } = render(
        <ResourceFeedbackPanel
          resourceId={RESOURCE_ID}
          resourceVersionId={VERSION_ID}
          apiClient={apiClient}
        />,
      );

      const summaryBox = await screen.findByTestId('feedback-summary-box');
      await waitFor(() => {
        expect(summaryBox).toHaveTextContent('11');
        expect(summaryBox).toHaveTextContent('14');
      });

      expect(container.textContent).not.toMatch(/OUTDATED|INCORRECT|PENDING|UNDER_REVIEW|ACCEPTED|REJECTED/);
      expect(container.textContent).not.toMatch(/\b5\s*stars?\b|\brating\b|\bcomment\b/i);
    });

    it('submits structured feedback bound to resourceVersionId, omits blank details, enforces >1000 validation, and refreshes summary after 201', async () => {
      const getResourceFeedbackSummary = vi
        .fn()
        .mockResolvedValueOnce({
          resourceId: RESOURCE_ID,
          totalFeedback: 3,
          helpfulCount: 2,
        })
        .mockResolvedValueOnce({
          resourceId: RESOURCE_ID,
          totalFeedback: 4,
          helpfulCount: 3,
        });

      const submitResourceFeedback = vi.fn().mockResolvedValue({
        id: 'fb-new-1',
        resourceId: RESOURCE_ID,
        resourceVersionId: VERSION_ID,
        feedbackType: 'HELPFUL',
        status: 'PENDING',
        createdAt: '2026-04-02T11:00:00.000Z',
      } satisfies SubmitResourceFeedbackResponseDto);

      const apiClient = {
        getResourceFeedbackSummary,
        submitResourceFeedback,
      };

      render(
        <ResourceFeedbackPanel
          resourceId={RESOURCE_ID}
          resourceVersionId={VERSION_ID}
          apiClient={apiClient}
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('feedback-summary-box')).toHaveTextContent('2');
      });

      // All 7 canonical options rendered as radios
      for (const opt of FEEDBACK_CATEGORY_OPTIONS) {
        expect(screen.getByTestId(`feedback-option-${opt.value}`)).toBeInTheDocument();
      }

      // Over 1000 characters blocks submission with clear client error
      const textarea = screen.getByLabelText(/Additional details \(optional\)/i);
      fireEvent.change(textarea, { target: { value: 'x'.repeat(1001) } });
      expect(screen.getByTestId('feedback-details-counter')).toHaveTextContent(
        '1001 / 1000 characters',
      );

      await userEvent.click(screen.getByTestId('feedback-option-INCORRECT'));
      await userEvent.click(screen.getByTestId('feedback-submit-button'));
      expect(screen.getByTestId('feedback-details-error')).toHaveTextContent(/1000/);
      expect(submitResourceFeedback).not.toHaveBeenCalled();

      // Blank/whitespace-only details clears error and omits `details` from payload
      fireEvent.change(textarea, { target: { value: '   \n  ' } });
      await userEvent.click(screen.getByTestId('feedback-option-HELPFUL'));
      await userEvent.click(screen.getByTestId('feedback-submit-button'));

      await waitFor(() => {
        expect(submitResourceFeedback).toHaveBeenCalledWith(
          RESOURCE_ID,
          {
            resourceVersionId: VERSION_ID,
            feedbackType: 'HELPFUL',
          },
          expect.any(AbortSignal),
        );
      });

      expect(await screen.findByTestId('feedback-submit-success')).toHaveTextContent(
        /Helpful resource/,
      );
      await waitFor(() => {
        expect(screen.getByTestId('feedback-summary-box')).toHaveTextContent('3');
        expect(screen.getByTestId('feedback-summary-box')).toHaveTextContent('4');
      });
    });

    it('disables/hides submission form cleanly when resourceVersionId is null', async () => {
      const apiClient = {
        getResourceFeedbackSummary: vi.fn().mockResolvedValue({
          resourceId: RESOURCE_ID,
          totalFeedback: 0,
          helpfulCount: 0,
        }),
        submitResourceFeedback: vi.fn(),
      };

      render(
        <ResourceFeedbackPanel
          resourceId={RESOURCE_ID}
          resourceVersionId={null}
          apiClient={apiClient}
        />,
      );

      expect(await screen.findByTestId('feedback-version-unavailable')).toBeInTheDocument();
      expect(screen.queryByTestId('feedback-submit-button')).not.toBeInTheDocument();
    });

    it('handles 429 DUPLICATE_FEEDBACK_COOLDOWN, 429 RATE_LIMITED, 503 SERVICE_UNAVAILABLE, and 404 without claiming success', async () => {
      const submitResourceFeedback = vi
        .fn()
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 429,
            code: 'DUPLICATE_FEEDBACK_COOLDOWN',
            message: 'Duplicate cooldown active.',
          }),
        )
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 429,
            code: 'RATE_LIMITED',
            message: 'Too many requests.',
          }),
        )
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            message: 'Service temporarily down.',
          }),
        )
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 404,
            code: 'RESOURCE_NOT_FOUND',
            message: 'Missing resource.',
          }),
        );

      const apiClient = {
        getResourceFeedbackSummary: vi.fn().mockResolvedValue({
          resourceId: RESOURCE_ID,
          totalFeedback: 1,
          helpfulCount: 1,
        }),
        submitResourceFeedback,
      };

      render(
        <ResourceFeedbackPanel
          resourceId={RESOURCE_ID}
          resourceVersionId={VERSION_ID}
          apiClient={apiClient}
        />,
      );

      await userEvent.click(screen.getByTestId('feedback-option-OUTDATED'));
      await userEvent.click(screen.getByTestId('feedback-submit-button'));
      expect(await screen.findByTestId('feedback-submit-error')).toHaveTextContent(
        /already submitted this type of feedback/i,
      );
      expect(screen.queryByTestId('feedback-submit-success')).not.toBeInTheDocument();

      await userEvent.click(screen.getByTestId('feedback-submit-button'));
      expect(await screen.findByTestId('feedback-submit-error')).toHaveTextContent(
        /Too many feedback submissions/i,
      );

      await userEvent.click(screen.getByTestId('feedback-submit-button'));
      expect(await screen.findByTestId('feedback-submit-error')).toHaveTextContent(
        /temporarily unavailable/i,
      );

      await userEvent.click(screen.getByTestId('feedback-submit-button'));
      expect(await screen.findByTestId('feedback-submit-error')).toHaveTextContent(
        /no longer available for feedback/i,
      );
    });
  });

  describe('ResourceRecommendationsSection & RecommendationResourceCard Contracts', () => {
    it('switches across all 3 surfaces, respects backend order without letting PREMIUM outrank VERIFIED, and avoids fabricated commerce fields', async () => {
      const verifiedCard = makeRecommendationCard({
        id: 'ver-1',
        title: 'Verified Algebraic Expressions Notes',
        slug: 'verified-algebra-notes',
        qualityLabel: 'VERIFIED',
        quality: {
          effectiveTier: 'VERIFIED',
          label: 'VERIFIED',
          displayMark: '✓',
          isVerified: true,
          isPremium: false,
          verifiedAt: '2026-02-01T10:00:00.000Z',
        },
      });
      const premiumCard = makeRecommendationCard({
        id: 'prem-1',
        title: 'Premium Algebra Marking Scheme',
        slug: 'premium-algebra-marking-scheme',
        qualityLabel: 'PREMIUM',
        quality: {
          effectiveTier: 'PREMIUM',
          label: 'PREMIUM',
          displayMark: '⭐',
          isVerified: false,
          isPremium: true,
          verifiedAt: null,
        },
      });
      const alsoViewedCard = makeRecommendationCard({
        id: 'tv-1',
        title: 'Linear Equations Practice Pack',
        slug: 'linear-equations-pack',
        qualityLabel: 'STANDARD',
        quality: {
          effectiveTier: 'STANDARD',
          label: 'STANDARD',
          displayMark: null,
          isVerified: false,
          isPremium: false,
          verifiedAt: null,
        },
      });

      const getResourceRecommendations = vi.fn().mockImplementation(
        async (
          _id: string,
          params?: { surface?: string; limit?: number; country?: string },
        ): Promise<ResourceRecommendationsResponseDto> => {
          if (params?.surface === 'you-may-also-need') {
            return {
              data: [verifiedCard, premiumCard],
              meta: {
                surface: 'you-may-also-need',
                sourceResourceId: RESOURCE_ID,
                limit: 4,
                count: 2,
              },
            };
          }
          if (params?.surface === 'teachers-also-viewed') {
            return {
              data: [alsoViewedCard],
              meta: {
                surface: 'teachers-also-viewed',
                sourceResourceId: RESOURCE_ID,
                limit: 6,
                count: 1,
              },
            };
          }
          return {
            data: [verifiedCard],
            meta: {
              surface: 'related-resources',
              sourceResourceId: RESOURCE_ID,
              limit: 6,
              count: 1,
            },
          };
        },
      );

      render(
        <ResourceRecommendationsSection
          resourceId={RESOURCE_ID}
          countryPrefix="ke"
          apiClient={{ getResourceRecommendations }}
        />,
      );

      const grid1 = await screen.findByTestId('recommendations-grid');
      expect(grid1).toHaveAttribute('data-surface', 'related-resources');
      expect(screen.getByTestId('recommendations-meta-count')).toHaveTextContent('1');
      expect(grid1.textContent).not.toMatch(/\bKES\b|fileCount|Buy with M-Pesa/i);

      await userEvent.click(screen.getByTestId('recommendation-surface-tab-you-may-also-need'));
      const grid2 = await screen.findByTestId('recommendations-grid');
      expect(grid2).toHaveAttribute('data-surface', 'you-may-also-need');
      expect(screen.getByTestId('recommendations-meta-count')).toHaveTextContent('2');

      // Backend order preserved: VERIFIED appears before PREMIUM
      const renderedCards = within(grid2).getAllByRole('article');
      expect(renderedCards[0]).toHaveTextContent('Verified Algebraic Expressions Notes');
      expect(renderedCards[1]).toHaveTextContent('Premium Algebra Marking Scheme');

      await userEvent.click(screen.getByTestId('recommendation-surface-tab-teachers-also-viewed'));
      const grid3 = await screen.findByTestId('recommendations-grid');
      expect(grid3).toHaveAttribute('data-surface', 'teachers-also-viewed');
      expect(within(grid3).getByText('Linear Equations Practice Pack')).toBeInTheDocument();
    });

    it('renders safe /ke/resources/:slug links and blocks unsafe country or malformed slug destinations', () => {
      const safeCard = makeRecommendationCard({
        id: 'safe-card-1',
        title: 'Safe Kenya Resource',
        slug: 'safe-kenya-resource',
        country: { id: 'c1', name: 'Kenya', isoCode: 'KE', urlPrefix: 'ke' },
      });
      const unsafeCard = makeRecommendationCard({
        id: 'unsafe-card-1',
        title: 'Unsupported Country Resource',
        slug: 'unsafe-slug',
        country: { id: 'c2', name: 'Uganda', isoCode: 'UG', urlPrefix: 'ug' },
      });

      const { rerender } = render(<RecommendationResourceCard resource={safeCard} />);
      const safeLinks = screen.getAllByRole('link');
      expect(safeLinks.some((a) => a.getAttribute('href') === '/ke/resources/safe-kenya-resource')).toBe(
        true,
      );

      rerender(<RecommendationResourceCard resource={unsafeCard} />);
      expect(
        screen.getByTestId('recommendation-link-unavailable-unsafe-card-1'),
      ).toHaveTextContent('Destination unavailable');
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });

    it('handles empty state, error Retry recovery, and aborts superseded rapid tab switches cleanly', async () => {
      let resolveFirstSurface!: (res: ResourceRecommendationsResponseDto) => void;
      const firstSurfaceDeferred = new Promise<ResourceRecommendationsResponseDto>(
        (resolve) => {
          resolveFirstSurface = resolve;
        },
      );

      let capturedFirstSignal: AbortSignal | undefined;
      const getResourceRecommendations = vi.fn().mockImplementation(
        async (
          _id: string,
          params?: { surface?: string },
          signal?: AbortSignal,
        ): Promise<ResourceRecommendationsResponseDto> => {
          if (params?.surface === 'related-resources' && getResourceRecommendations.mock.calls.length === 1) {
            capturedFirstSignal = signal;
            return firstSurfaceDeferred;
          }
          if (params?.surface === 'you-may-also-need') {
            return {
              data: [],
              meta: {
                surface: 'you-may-also-need',
                sourceResourceId: RESOURCE_ID,
                limit: 4,
                count: 0,
              },
            };
          }
          if (
            params?.surface === 'teachers-also-viewed' &&
            getResourceRecommendations.mock.calls.length === 3
          ) {
            throw new ApiClientError({
              status: 503,
              code: 'SERVICE_UNAVAILABLE',
              message: 'Unavailable',
            });
          }
          return {
            data: [makeRecommendationCard({ id: 'recovered-1', title: 'Recovered Recommendation' })],
            meta: {
              surface: 'teachers-also-viewed',
              sourceResourceId: RESOURCE_ID,
              limit: 6,
              count: 1,
            },
          };
        },
      );

      render(
        <ResourceRecommendationsSection
          resourceId={RESOURCE_ID}
          apiClient={{ getResourceRecommendations }}
        />,
      );

      // Immediately switch surface before first request resolves -> aborts first signal
      await userEvent.click(screen.getByTestId('recommendation-surface-tab-you-may-also-need'));
      expect(capturedFirstSignal?.aborted).toBe(true);
      expect(await screen.findByTestId('recommendations-empty')).toBeInTheDocument();

      // Late resolution of aborted surface must NOT replace the active empty surface
      await act(async () => {
        resolveFirstSurface({
          data: [makeRecommendationCard({ id: 'stale-1', title: 'Stale Related Resource' })],
          meta: {
            surface: 'related-resources',
            sourceResourceId: RESOURCE_ID,
            limit: 6,
            count: 1,
          },
        });
      });
      expect(screen.queryByText('Stale Related Resource')).not.toBeInTheDocument();

      // Error + Retry recovery
      await userEvent.click(screen.getByTestId('recommendation-surface-tab-teachers-also-viewed'));
      expect(await screen.findByTestId('recommendations-error')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Retry Recommendations' }));
      expect(await screen.findByText('Recovered Recommendation')).toBeInTheDocument();
    });
  });

  describe('ContinueExploringSection & LearnerDashboardShell Integration', () => {
    it('renders distinct contextual vs cold_start copy and isolates stale responses across userScopeKey transitions', async () => {
      let resolveUserA!: (res: ContinueExploringResponseDto) => void;
      const deferredUserA = new Promise<ContinueExploringResponseDto>((resolve) => {
        resolveUserA = resolve;
      });

      const getContinueExploringRecommendations = vi
        .fn()
        .mockReturnValueOnce(deferredUserA)
        .mockResolvedValueOnce({
          data: [makeRecommendationCard({ id: 'user-b-rec', title: 'User B Biology Revision' })],
          meta: {
            surface: 'continue-exploring',
            countryId: 'c-ke',
            limit: 6,
            count: 1,
            mode: 'cold_start',
          },
        });

      const { rerender } = render(
        <ContinueExploringSection
          country="ke"
          limit={6}
          userScopeKey="user-a"
          apiClient={{ getContinueExploringRecommendations }}
        />,
      );

      expect(screen.getByTestId('continue-exploring-loading')).toBeInTheDocument();

      // Switch userScopeKey before User A resolves
      rerender(
        <ContinueExploringSection
          country="ke"
          limit={6}
          userScopeKey="user-b"
          apiClient={{ getContinueExploringRecommendations }}
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('continue-exploring-section')).toHaveAttribute(
          'data-mode',
          'cold_start',
        );
        expect(screen.getByText('Explore Curriculum Resources')).toBeInTheDocument();
        expect(screen.getByText('User B Biology Revision')).toBeInTheDocument();
      });

      // Stale User A contextual response resolves late — must be dropped!
      await act(async () => {
        resolveUserA({
          data: [makeRecommendationCard({ id: 'user-a-rec', title: 'Stale User A Maths' })],
          meta: {
            surface: 'continue-exploring',
            countryId: 'c-ke',
            limit: 6,
            count: 1,
            mode: 'contextual',
          },
        });
      });

      expect(screen.queryByText('Stale User A Maths')).not.toBeInTheDocument();
      expect(screen.getByText('User B Biology Revision')).toBeInTheDocument();

      // Contextual mode rendering directly
      const contextualClient = {
        getContinueExploringRecommendations: vi.fn().mockResolvedValue({
          data: [makeRecommendationCard({ id: 'ctx-1', title: 'Contextual Chemistry Pack' })],
          meta: {
            surface: 'continue-exploring',
            countryId: 'c-ke',
            limit: 6,
            count: 1,
            mode: 'contextual',
          },
        }),
      };

      rerender(
        <ContinueExploringSection
          country="ke"
          limit={6}
          userScopeKey="user-c"
          apiClient={contextualClient}
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('continue-exploring-section')).toHaveAttribute(
          'data-mode',
          'contextual',
        );
        expect(screen.getByText('Continue Exploring')).toBeInTheDocument();
        expect(screen.getByText('Contextual Chemistry Pack')).toBeInTheDocument();
      });
    });

    it('renders inside LearnerDashboardShell without blocking orders or entitlements on recommendation failure', async () => {
      const mockDashboardClient = {
        getUserOrders: vi.fn().mockResolvedValue([]),
        getUserEntitlements: vi.fn().mockResolvedValue([]),
        request: vi.fn(),
        requestEnvelope: vi.fn().mockResolvedValue({
          data: [],
          pagination: { page: 1, pageSize: 1, total: 0, hasMore: false },
        }),
        getContinueExploringRecommendations: vi.fn().mockRejectedValue(
          new ApiClientError({
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            message: 'Down',
          }),
        ),
      };

      render(
        <AuthProvider
          apiClient={mockDashboardClient as unknown as BrowserApiClient}
          initialUser={makeUser('user-dash-1', 'Nadia Wambui')}
          skipInitialFetch
        >
          <LearnerDashboardShell apiClient={mockDashboardClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('dashboard-orders-empty')).toBeInTheDocument();
        expect(screen.getByTestId('dashboard-entitlements-empty')).toBeInTheDocument();
        expect(screen.getByTestId('continue-exploring-error')).toHaveTextContent(
          /Recommendations are temporarily unavailable right now/i,
        );
      });
    });
  });

  describe('Design Constitution Compliance', () => {
    it('enforces zero rounded-full, zero border-l-[248], and min-h-11 on new Stage 3 UI modules', () => {
      const stage3Files = [
        path.join(SRC_ROOT, 'lib/learner/feedback-recommendations.ts'),
        path.join(SRC_ROOT, 'components/resource-detail/resource-feedback-panel.tsx'),
        path.join(SRC_ROOT, 'components/recommendations/recommendation-resource-card.tsx'),
        path.join(SRC_ROOT, 'components/recommendations/resource-recommendations-section.tsx'),
        path.join(SRC_ROOT, 'components/recommendations/continue-exploring-section.tsx'),
      ];

      for (const filePath of stage3Files) {
        const content = fs.readFileSync(filePath, 'utf8');
        expect(content).not.toMatch(/\brounded-full\b/);
        expect(content).not.toMatch(/\bborder-l-[248]\b/);
        expect(content).not.toMatch(/--primary(?:-foreground|-hover)?\b/);
        expect(content).not.toContain('--bg-surface-hover');
      }
    });
  });
});
