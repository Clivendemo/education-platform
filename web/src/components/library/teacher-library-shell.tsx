'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LibraryResourceCard } from '@/components/library/library-resource-card';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type CatalogueResourceItemDto,
  type ListSavedResourcesResponseDto,
} from '@/lib/api/types';
import { useAuth } from '@/lib/auth/auth-context';

export const LIBRARY_PAGE_SIZE = 20;

export interface TeacherLibraryShellProps {
  apiClient?: BrowserApiClient;
}

export function normalizeLibraryPageParam(rawPage: string | null | undefined): number {
  const trimmed = (rawPage ?? '').trim();
  if (!/^\d+$/.test(trimmed)) {
    return 1;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return 1;
  }
  return parsed;
}

export function buildLibraryUrl(page: number): string {
  return page <= 1 ? '/dashboard/library' : `/dashboard/library?page=${page}`;
}

export function TeacherLibraryShell({
  apiClient = browserApiClient,
}: TeacherLibraryShellProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, removeResourceVersion, pendingBookmarkIds } = useAuth();

  const rawPageParam = searchParams.get('page');
  const normalizedUrlPage = normalizeLibraryPageParam(rawPageParam);

  const [activePage, setActivePage] = useState<number>(normalizedUrlPage);
  const [items, setItems] = useState<CatalogueResourceItemDto[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [removeErrors, setRemoveErrors] = useState<Record<string, string>>({});
  const [removingIds, setRemovingIds] = useState<Set<string>>(() => new Set());
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const canonicalizedRawRef = useRef<string | null>(null);
  const removingRef = useRef<Set<string>>(new Set());
  const routerRef = useRef(router);
  routerRef.current = router;

  // Sync URL page changes (including browser Back/Forward) into activePage
  useEffect(() => {
    setActivePage(normalizedUrlPage);
  }, [normalizedUrlPage]);

  // Canonicalize invalid or ?page=1 URLs without triggering invalid API fetches
  useEffect(() => {
    if (rawPageParam === null) {
      canonicalizedRawRef.current = null;
      return;
    }

    const needsCanonicalization =
      normalizedUrlPage === 1 || rawPageParam !== String(normalizedUrlPage);

    if (needsCanonicalization && canonicalizedRawRef.current !== rawPageParam) {
      canonicalizedRawRef.current = rawPageParam;
      routerRef.current.replace(buildLibraryUrl(normalizedUrlPage));
    }
  }, [normalizedUrlPage, rawPageParam]);

  // Fetch authoritative paginated library listing from backend
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    async function loadLibraryPage() {
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const response =
          await apiClient.requestEnvelope<ListSavedResourcesResponseDto>(
            `/library/resources?page=${activePage}&pageSize=${LIBRARY_PAGE_SIZE}`,
            {
              method: 'GET',
              signal: controller.signal,
            },
          );

        if (cancelled) {
          return;
        }

        const nextItems = Array.isArray(response?.data) ? response.data : [];
        const nextTotal =
          typeof response?.pagination?.total === 'number' &&
          response.pagination.total >= 0
            ? response.pagination.total
            : nextItems.length;
        const nextPageSize =
          typeof response?.pagination?.pageSize === 'number' &&
          response.pagination.pageSize > 0
            ? response.pagination.pageSize
            : LIBRARY_PAGE_SIZE;
        const nextHasMore = Boolean(response?.pagination?.hasMore);

        const totalPages = Math.max(1, Math.ceil(nextTotal / nextPageSize));
        if (activePage > totalPages) {
          routerRef.current.replace(buildLibraryUrl(totalPages));
          setActivePage(totalPages);
          return;
        }

        setItems(nextItems);
        setTotal(nextTotal);
        setHasMore(nextHasMore);
        setIsLoading(false);
      } catch (err) {
        if (
          cancelled ||
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return;
        }

        if (err instanceof ApiClientError) {
          setErrorMessage(
            err.message || 'Unable to load your saved library right now.',
          );
        } else {
          setErrorMessage(
            'Unable to load your saved library right now. Please try again.',
          );
        }
        setIsLoading(false);
      }
    }

    void loadLibraryPage();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activePage, apiClient, reloadNonce]);

  const handleRetry = useCallback(() => {
    setReloadNonce((prev) => prev + 1);
  }, []);

  const goToPage = useCallback(
    (targetPage: number) => {
      const clampedTarget = Math.max(1, targetPage);
      if (clampedTarget === activePage) {
        return;
      }
      routerRef.current.push(buildLibraryUrl(clampedTarget));
      setActivePage(clampedTarget);
    },
    [activePage],
  );

  const handleRemoveResource = useCallback(
    async (resourceVersionId: string) => {
      if (
        removingRef.current.has(resourceVersionId) ||
        pendingBookmarkIds.has(resourceVersionId)
      ) {
        return;
      }

      removingRef.current.add(resourceVersionId);
      setRemovingIds((prev) => {
        const next = new Set(prev);
        next.add(resourceVersionId);
        return next;
      });
      setRemoveErrors((prev) => {
        if (!(resourceVersionId in prev)) return prev;
        const next = { ...prev };
        delete next[resourceVersionId];
        return next;
      });

      try {
        await removeResourceVersion(resourceVersionId);

        const remainingItems = items.filter(
          (item) => item.publishedVersion?.id !== resourceVersionId,
        );
        const nextTotal = Math.max(0, total - 1);

        if (remainingItems.length === 0 && activePage > 1) {
          const previousPage = activePage - 1;
          routerRef.current.replace(buildLibraryUrl(previousPage));
          setActivePage(previousPage);
          return;
        }

        setItems(remainingItems);
        setTotal(nextTotal);

        if (nextTotal === 0) {
          setHasMore(false);
        } else if (hasMore) {
          setReloadNonce((prev) => prev + 1);
        }
      } catch (err) {
        const message =
          err instanceof ApiClientError
            ? err.message || 'Unable to remove resource from library.'
            : 'Unable to remove resource from library. Please try again.';
        setRemoveErrors((prev) => ({
          ...prev,
          [resourceVersionId]: message,
        }));
      } finally {
        removingRef.current.delete(resourceVersionId);
        setRemovingIds((prev) => {
          if (!prev.has(resourceVersionId)) return prev;
          const next = new Set(prev);
          next.delete(resourceVersionId);
          return next;
        });
      }
    },
    [activePage, hasMore, items, pendingBookmarkIds, removeResourceVersion, total],
  );

  const totalPages = Math.max(1, Math.ceil(total / LIBRARY_PAGE_SIZE));
  const rangeStart = total === 0 ? 0 : (activePage - 1) * LIBRARY_PAGE_SIZE + 1;
  const rangeEnd = total === 0 ? 0 : Math.min(total, rangeStart + items.length - 1);
  const canGoPrevious = activePage > 1 && !isLoading;
  const canGoNext = activePage < totalPages && hasMore && !isLoading;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      {/* Header Summary */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              Teacher Library
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Saved Educational Resources
            </h1>
            <p className="text-sm text-[var(--text-secondary)]">
              {user?.displayName?.trim() || user?.email
                ? `Curated bookmarks for ${user.displayName?.trim() || user.email}`
                : 'Your saved CBC curriculum resources and revision materials.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)]">
              Saved:{' '}
              <span
                data-testid="library-total-count"
                className="font-mono-tabular font-semibold text-[var(--text-primary)]"
              >
                {isLoading ? '…' : total}
              </span>
            </div>
            <Link
              href="/ke/resources"
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Browse Catalogue
            </Link>
          </div>
        </div>
      </div>

      {/* Loading State */}
      {isLoading ? (
        <div
          data-testid="library-loading-skeleton"
          aria-busy="true"
          aria-label="Loading saved resources"
          className="grid grid-cols-1 gap-4 md:grid-cols-2"
        >
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className="h-52 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5"
            />
          ))}
        </div>
      ) : errorMessage ? (
        /* Error State with Retry */
        <div
          role="alert"
          data-testid="library-error-state"
          className="rounded-2xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-6 text-sm text-[var(--status-error-text)] space-y-4"
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold">Unable to load your saved library</h2>
            <p>{errorMessage}</p>
          </div>
          <button
            type="button"
            onClick={handleRetry}
            data-testid="library-retry-button"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        /* Empty State */
        <div
          data-testid="library-empty-state"
          className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center space-y-4"
        >
          <div className="mx-auto max-w-md space-y-2">
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">
              Your library has no saved resources yet
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Save past papers, lesson plans, schemes of work, and CBC revision notes while browsing so you can return to them anytime.
            </p>
          </div>
          <div>
            <Link
              href="/ke/resources"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-5 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Explore Resources
            </Link>
          </div>
        </div>
      ) : (
        /* Populated Library State */
        <div className="space-y-6">
          <div
            data-testid="library-resource-list"
            className="grid grid-cols-1 gap-4 md:grid-cols-2"
          >
            {items.map((item) => {
              const versionId = item.publishedVersion?.id ?? '';
              return (
                <LibraryResourceCard
                  key={versionId || item.id}
                  resource={item}
                  onRemove={handleRemoveResource}
                  isRemoving={Boolean(versionId && removingIds.has(versionId))}
                  removeError={versionId ? (removeErrors[versionId] ?? null) : null}
                />
              );
            })}
          </div>

          {/* Accessible Pagination */}
          <nav
            data-testid="library-pagination"
            aria-label="Teacher library pagination"
            className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-hairline)] pt-5 text-sm"
          >
            <p
              data-testid="library-count-summary"
              className="text-xs text-[var(--text-muted)]"
            >
              Showing{' '}
              <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                {rangeStart}–{rangeEnd}
              </span>{' '}
              of{' '}
              <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                {total}
              </span>{' '}
              saved resources
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <span
                data-testid="library-page-indicator"
                className="font-mono-tabular text-xs font-medium text-[var(--text-secondary)]"
              >
                Page {activePage} of {totalPages}
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => goToPage(activePage - 1)}
                  disabled={!canGoPrevious}
                  aria-label="Previous page"
                  data-testid="library-prev-page"
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => goToPage(activePage + 1)}
                  disabled={!canGoNext}
                  aria-label="Next page"
                  data-testid="library-next-page"
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          </nav>
        </div>
      )}
    </div>
  );
}
