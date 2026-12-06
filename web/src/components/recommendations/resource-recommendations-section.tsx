'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusNotice } from '@/components/ui/status-notice';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type RecommendationCardDto,
  type ResourceRecommendationsMetaDto,
  type ResourceRecommendationSurface,
} from '@/lib/api/types';
import { isAbortError } from '@/lib/commerce/checkout-verification';
import {
  getRecommendationSurfaceMeta,
  RESOURCE_RECOMMENDATION_SURFACES,
  sanitizeRecommendationErrorMessage,
} from '@/lib/learner/feedback-recommendations';
import { RecommendationResourceCard } from './recommendation-resource-card';

export interface ResourceRecommendationsSectionProps {
  resourceId: string;
  countryPrefix?: string;
  initialSurface?: ResourceRecommendationSurface;
  apiClient?: Pick<BrowserApiClient, 'getResourceRecommendations'>;
}

type LoadState =
  | { status: 'loading'; items: RecommendationCardDto[]; meta: null; error: null }
  | {
      status: 'ready';
      items: RecommendationCardDto[];
      meta: ResourceRecommendationsMetaDto;
      error: null;
    }
  | { status: 'error'; items: []; meta: null; error: string };

export function ResourceRecommendationsSection({
  resourceId,
  countryPrefix = 'ke',
  initialSurface = 'related-resources',
  apiClient = browserApiClient,
}: ResourceRecommendationsSectionProps) {
  const headingId = useId();
  const [activeSurface, setActiveSurface] =
    useState<ResourceRecommendationSurface>(initialSurface);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [state, setState] = useState<LoadState>({
    status: 'loading',
    items: [],
    meta: null,
    error: null,
  });

  const attemptIdRef = useRef<number>(0);
  const normalizedResourceId = resourceId.trim();
  const normalizedCountry = countryPrefix.trim().toLowerCase() || 'ke';
  const surfaceMeta = getRecommendationSurfaceMeta(activeSurface);

  useEffect(() => {
    attemptIdRef.current += 1;
    const currentAttempt = attemptIdRef.current;
    const controller = new AbortController();

    setState({ status: 'loading', items: [], meta: null, error: null });

    async function loadRecommendations() {
      try {
        const response = await apiClient.getResourceRecommendations(
          normalizedResourceId,
          {
            surface: activeSurface,
            country: normalizedCountry,
            limit: surfaceMeta.defaultLimit,
          },
          controller.signal,
        );

        if (controller.signal.aborted || attemptIdRef.current !== currentAttempt) {
          return;
        }

        const items = Array.isArray(response?.data) ? response.data : [];
        const meta: ResourceRecommendationsMetaDto = response?.meta ?? {
          surface: activeSurface,
          sourceResourceId: normalizedResourceId,
          limit: surfaceMeta.defaultLimit,
          count: items.length,
        };

        setState({
          status: 'ready',
          items,
          meta,
          error: null,
        });
      } catch (err) {
        if (
          controller.signal.aborted ||
          isAbortError(err) ||
          attemptIdRef.current !== currentAttempt
        ) {
          return;
        }

        const msg =
          err instanceof ApiClientError
            ? sanitizeRecommendationErrorMessage({
                status: err.status,
                code: err.code,
                fallback: 'Unable to load recommended resources right now.',
              })
            : 'Unable to load recommended resources right now.';

        setState({
          status: 'error',
          items: [],
          meta: null,
          error: msg,
        });
      }
    }

    void loadRecommendations();

    return () => {
      attemptIdRef.current += 1;
      controller.abort();
    };
  }, [
    activeSurface,
    apiClient,
    normalizedCountry,
    normalizedResourceId,
    reloadNonce,
    surfaceMeta.defaultLimit,
  ]);

  const handleRetry = useCallback(() => {
    setReloadNonce((prev) => prev + 1);
  }, []);

  return (
    <section
      aria-labelledby={headingId}
      data-testid="resource-recommendations-section"
      className="space-y-5 border-t border-[var(--border-hairline)] pt-8"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id={headingId}
              className="text-xl font-bold tracking-tight text-[var(--text-primary)]"
            >
              {surfaceMeta.label}
            </h2>
            {state.status === 'ready' ? (
              <span
                data-testid="recommendations-meta-count"
                className="font-mono-tabular rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-semibold text-[var(--text-secondary)]"
              >
                {state.meta.count}
              </span>
            ) : null}
          </div>
          <p className="text-sm text-[var(--text-secondary)]">
            {surfaceMeta.description}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Recommendation categories"
          className="flex flex-wrap items-center gap-2"
        >
          {RESOURCE_RECOMMENDATION_SURFACES.map((item) => {
            const isActive = item.surface === activeSurface;
            return (
              <button
                key={item.surface}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`recommendation-surface-tab-${item.surface}`}
                onClick={() => setActiveSurface(item.surface)}
                className={`inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3.5 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                  isActive
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {state.status === 'loading' ? (
        <div
          data-testid="recommendations-loading"
          aria-busy="true"
          className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3"
        >
          <Skeleton className="h-48 w-full" label="Loading recommended resources" />
          <Skeleton className="h-48 w-full" label="Loading recommended resources" />
          <Skeleton className="h-48 w-full" label="Loading recommended resources" />
        </div>
      ) : state.status === 'error' ? (
        <div data-testid="recommendations-error" className="space-y-3">
          <StatusNotice tone="warn" title="Recommendations unavailable">
            <p>{state.error}</p>
          </StatusNotice>
          <div>
            <Button type="button" variant="secondary" onClick={handleRetry}>
              Retry Recommendations
            </Button>
          </div>
        </div>
      ) : state.items.length === 0 ? (
        <div data-testid="recommendations-empty">
          <EmptyState
            title={`No ${surfaceMeta.label.toLowerCase()} available`}
            description="No published resources currently match this recommendation view for the selected resource."
          />
        </div>
      ) : (
        <div
          data-testid="recommendations-grid"
          data-surface={state.meta.surface}
          className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {state.items.map((item) => (
            <RecommendationResourceCard key={item.id} resource={item} />
          ))}
        </div>
      )}
    </section>
  );
}
