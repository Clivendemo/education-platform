'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusNotice } from '@/components/ui/status-notice';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type ContinueExploringMetaDto,
  type RecommendationCardDto,
} from '@/lib/api/types';
import { isAbortError } from '@/lib/commerce/checkout-verification';
import {
  getContinueExploringCopy,
  sanitizeRecommendationErrorMessage,
} from '@/lib/learner/feedback-recommendations';
import { RecommendationResourceCard } from './recommendation-resource-card';

export interface ContinueExploringSectionProps {
  country?: string;
  limit?: number;
  userScopeKey?: string | null;
  apiClient?: Partial<Pick<BrowserApiClient, 'getContinueExploringRecommendations'>>;
}

type ExploreState =
  | { status: 'loading'; items: []; meta: null; error: null }
  | {
      status: 'ready';
      items: RecommendationCardDto[];
      meta: ContinueExploringMetaDto;
      error: null;
    }
  | { status: 'error'; items: []; meta: null; error: string };

export function ContinueExploringSection({
  country = 'ke',
  limit = 6,
  userScopeKey = null,
  apiClient = browserApiClient,
}: ContinueExploringSectionProps) {
  const headingId = useId();
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [state, setState] = useState<ExploreState>({
    status: 'loading',
    items: [],
    meta: null,
    error: null,
  });

  const attemptIdRef = useRef<number>(0);
  const activeScopeRef = useRef<string | null>(userScopeKey);
  const fetchExplore = apiClient?.getContinueExploringRecommendations;
  const normalizedCountry = country.trim().toLowerCase() || 'ke';

  useEffect(() => {
    activeScopeRef.current = userScopeKey;
    attemptIdRef.current += 1;
    const currentAttempt = attemptIdRef.current;

    if (typeof fetchExplore !== 'function') {
      setState({
        status: 'error',
        items: [],
        meta: null,
        error: 'Recommendations are temporarily unavailable right now.',
      });
      return;
    }

    const controller = new AbortController();
    setState({ status: 'loading', items: [], meta: null, error: null });

    const isStale = () =>
      controller.signal.aborted ||
      attemptIdRef.current !== currentAttempt ||
      activeScopeRef.current !== userScopeKey;

    async function loadContinueExploring() {
      try {
        const response = await fetchExplore!.call(
          apiClient,
          { country: normalizedCountry, limit },
          controller.signal,
        );

        if (isStale()) {
          return;
        }

        const items = Array.isArray(response?.data) ? response.data : [];
        const meta: ContinueExploringMetaDto = response?.meta ?? {
          surface: 'continue-exploring',
          countryId: normalizedCountry,
          limit,
          count: items.length,
          mode: 'cold_start',
        };

        setState({
          status: 'ready',
          items,
          meta,
          error: null,
        });
      } catch (err) {
        if (isAbortError(err) || isStale()) {
          return;
        }

        const msg =
          err instanceof ApiClientError
            ? sanitizeRecommendationErrorMessage({
                status: err.status,
                code: err.code,
                fallback: 'Unable to load curriculum recommendations right now.',
              })
            : 'Unable to load curriculum recommendations right now.';

        setState({
          status: 'error',
          items: [],
          meta: null,
          error: msg,
        });
      }
    }

    void loadContinueExploring();

    return () => {
      attemptIdRef.current += 1;
      controller.abort();
    };
  }, [apiClient, fetchExplore, limit, normalizedCountry, reloadNonce, userScopeKey]);

  const handleRetry = useCallback(() => {
    setReloadNonce((prev) => prev + 1);
  }, []);

  const copy = getContinueExploringCopy(
    state.status === 'ready' ? state.meta.mode : 'cold_start',
  );

  return (
    <section
      aria-labelledby={headingId}
      data-testid="continue-exploring-section"
      data-mode={state.status === 'ready' ? state.meta.mode : undefined}
      className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            {state.status === 'ready' && state.meta.mode === 'contextual'
              ? 'Personalized Discovery'
              : 'Curriculum Highlights'}
          </p>
          <h2
            id={headingId}
            className="text-lg font-bold text-[var(--text-primary)]"
          >
            {copy.heading}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {copy.description}
          </p>
        </div>

        <Link
          href={`/${normalizedCountry}/resources`}
          className="inline-flex min-h-11 items-center text-xs font-semibold whitespace-nowrap text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          Browse Full Catalogue →
        </Link>
      </div>

      {state.status === 'loading' ? (
        <div
          data-testid="continue-exploring-loading"
          aria-busy="true"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          <Skeleton className="h-44 w-full" label="Loading recommended resources" />
          <Skeleton className="h-44 w-full" label="Loading recommended resources" />
          <Skeleton className="h-44 w-full" label="Loading recommended resources" />
        </div>
      ) : state.status === 'error' ? (
        <div data-testid="continue-exploring-error" className="space-y-3">
          <StatusNotice tone="info" title="Recommendations currently unavailable">
            <p>{state.error}</p>
          </StatusNotice>
          <div>
            <Button type="button" variant="secondary" onClick={handleRetry}>
              Retry
            </Button>
          </div>
        </div>
      ) : state.items.length === 0 ? (
        <div data-testid="continue-exploring-empty">
          <EmptyState
            title="No curriculum recommendations yet"
            description="Save or browse Kenyan CBC resources to build personalized suggestions, or explore the full catalogue."
            action={
              <Link
                href={`/${normalizedCountry}/resources`}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                Explore Resources
              </Link>
            }
          />
        </div>
      ) : (
        <div
          data-testid="continue-exploring-grid"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {state.items.map((item) => (
            <RecommendationResourceCard key={item.id} resource={item} />
          ))}
        </div>
      )}
    </section>
  );
}
