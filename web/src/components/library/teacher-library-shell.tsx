'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LibraryResourceCard } from '@/components/library/library-resource-card';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type CatalogueResourceItemDto,
  type LibraryFacetsDto,
  type ListSavedResourcesResponseDto,
} from '@/lib/api/types';
import { useAuth } from '@/lib/auth/auth-context';
import {
  buildLibraryApiRequestPath,
  buildLibraryDashboardHref,
  hasActiveLibraryFilters,
  INITIAL_LIBRARY_FILTER_STATE,
  parseLibraryFiltersFromSearchParams,
  reconcileLibraryFiltersWithOptions,
  resolveLibraryFilterOptions,
  type LibraryFilterState,
} from '@/lib/library/library-filters';

export const LIBRARY_PAGE_SIZE = 20;
export const LIBRARY_SEARCH_DEBOUNCE_MS = 250;

export interface TeacherLibraryShellProps {
  apiClient?: BrowserApiClient;
  searchDebounceMs?: number;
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

export function buildLibraryUrl(
  page: number,
  filters: LibraryFilterState = INITIAL_LIBRARY_FILTER_STATE,
): string {
  return buildLibraryDashboardHref(page, filters);
}

export function TeacherLibraryShell({
  apiClient = browserApiClient,
  searchDebounceMs = LIBRARY_SEARCH_DEBOUNCE_MS,
}: TeacherLibraryShellProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, removeResourceVersion, pendingBookmarkIds } = useAuth();

  const rawPageParam = searchParams.get('page');
  const rawSearchString = searchParams.toString();
  const normalizedUrlPage = normalizeLibraryPageParam(rawPageParam);
  const urlFilters = useMemo(
    () => parseLibraryFiltersFromSearchParams(searchParams),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rawSearchString],
  );

  const [activePage, setActivePage] = useState<number>(normalizedUrlPage);
  const [committedFilters, setCommittedFilters] = useState<LibraryFilterState>(urlFilters);
  const [searchInput, setSearchInput] = useState<string>(urlFilters.searchQuery);

  const [items, setItems] = useState<CatalogueResourceItemDto[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [serverFacets, setServerFacets] = useState<LibraryFacetsDto | null>(null);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [removeErrors, setRemoveErrors] = useState<Record<string, string>>({});
  const [removingIds, setRemovingIds] = useState<Set<string>>(() => new Set());
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const canonicalizedRawSearchRef = useRef<string | null>(null);
  const lastSyncedSearchStringRef = useRef<string>(rawSearchString);
  const fetchSeqRef = useRef<number>(0);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRemovalReconcileRef = useRef<boolean>(false);
  const committedFiltersRef = useRef<LibraryFilterState>(committedFilters);
  committedFiltersRef.current = committedFilters;

  const removingRef = useRef<Set<string>>(new Set());
  const routerRef = useRef(router);
  routerRef.current = router;

  const clearPendingSearchDebounce = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearPendingSearchDebounce();
    };
  }, [clearPendingSearchDebounce]);

  // Sync URL query changes (including browser Back/Forward) into local state
  useEffect(() => {
    if (lastSyncedSearchStringRef.current === rawSearchString) {
      return;
    }
    lastSyncedSearchStringRef.current = rawSearchString;
    clearPendingSearchDebounce();
    setActivePage(normalizedUrlPage);
    setCommittedFilters(urlFilters);
    setSearchInput(urlFilters.searchQuery);
  }, [clearPendingSearchDebounce, normalizedUrlPage, rawSearchString, urlFilters]);

  // Canonicalize invalid or redundant URL query params without triggering invalid API fetches
  useEffect(() => {
    if (!rawSearchString) {
      canonicalizedRawSearchRef.current = null;
      return;
    }

    const canonicalHref = buildLibraryDashboardHref(normalizedUrlPage, urlFilters);
    const currentHref = `/dashboard/library?${rawSearchString}`;
    const needsCanonicalization =
      currentHref !== canonicalHref ||
      (rawPageParam !== null &&
        (normalizedUrlPage === 1 || rawPageParam !== String(normalizedUrlPage)));

    if (needsCanonicalization && canonicalizedRawSearchRef.current !== rawSearchString) {
      canonicalizedRawSearchRef.current = rawSearchString;
      routerRef.current.replace(canonicalHref);
    }
  }, [normalizedUrlPage, rawPageParam, rawSearchString, urlFilters]);

  const applyCommittedFilters = useCallback(
    (nextFilters: LibraryFilterState) => {
      clearPendingSearchDebounce();
      const normalizedNext: LibraryFilterState = {
        searchQuery: nextFilters.searchQuery.trim(),
        pillar: nextFilters.pillar.trim(),
        subject: nextFilters.subject.trim(),
        grade: nextFilters.grade.trim(),
      };
      const nextHref = buildLibraryDashboardHref(1, normalizedNext);
      const nextSearchPart = nextHref.includes('?') ? nextHref.split('?')[1] || '' : '';
      lastSyncedSearchStringRef.current = nextSearchPart;
      routerRef.current.replace(nextHref);
      setActivePage(1);
      setCommittedFilters(normalizedNext);
    },
    [clearPendingSearchDebounce],
  );

  // Fetch authoritative server-filtered and paginated library listing
  useEffect(() => {
    const seq = ++fetchSeqRef.current;
    const controller = new AbortController();
    let cancelled = false;

    const isStale = () =>
      cancelled || controller.signal.aborted || fetchSeqRef.current !== seq;

    async function loadLibraryPage() {
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const requestParams = {
          page: activePage,
          pageSize: LIBRARY_PAGE_SIZE,
          q: committedFilters.searchQuery || undefined,
          pillar: committedFilters.pillar || undefined,
          subject: committedFilters.subject || undefined,
          grade: committedFilters.grade || undefined,
        };

        const response =
          typeof apiClient.listSavedResources === 'function'
            ? await apiClient.listSavedResources(requestParams, controller.signal)
            : await apiClient.requestEnvelope<ListSavedResourcesResponseDto>(
                buildLibraryApiRequestPath(activePage, LIBRARY_PAGE_SIZE, committedFilters),
                {
                  method: 'GET',
                  signal: controller.signal,
                },
              );

        if (isStale()) {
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
        const nextFacets = response?.facets ?? null;

        if (nextFacets) {
          setServerFacets(nextFacets);
        }

        const totalPages = Math.max(1, Math.ceil(nextTotal / nextPageSize));
        if (activePage > totalPages) {
          const clampedHref = buildLibraryDashboardHref(totalPages, committedFilters);
          const clampedSearch = clampedHref.includes('?') ? clampedHref.split('?')[1] || '' : '';
          lastSyncedSearchStringRef.current = clampedSearch;
          routerRef.current.replace(clampedHref);
          setActivePage(totalPages);
          return;
        }

        if (pendingRemovalReconcileRef.current) {
          pendingRemovalReconcileRef.current = false;
          const totalLibraryCount = nextFacets?.totalSaved ?? nextTotal;
          if (totalLibraryCount > 0) {
            const nextOptions = resolveLibraryFilterOptions(nextFacets, nextItems);
            const reconciled = reconcileLibraryFiltersWithOptions(
              committedFilters,
              nextOptions,
            );
            if (reconciled !== committedFilters) {
              applyCommittedFilters(reconciled);
              return;
            }
          }
        }

        setItems(nextItems);
        setTotal(nextTotal);
        setHasMore(nextHasMore);
        setHasLoadedOnce(true);
        setIsLoading(false);
      } catch (err) {
        if (
          isStale() ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return;
        }

        pendingRemovalReconcileRef.current = false;
        if (err instanceof ApiClientError) {
          setErrorMessage(
            err.message || 'Unable to load your saved library right now.',
          );
        } else {
          setErrorMessage(
            'Unable to load your saved library right now. Please try again.',
          );
        }
        setHasLoadedOnce(true);
        setIsLoading(false);
      }
    }

    void loadLibraryPage();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    activePage,
    apiClient,
    applyCommittedFilters,
    committedFilters,
    reloadNonce,
  ]);

  const filterOptions = useMemo(
    () => resolveLibraryFilterOptions(serverFacets, items),
    [items, serverFacets],
  );

  const filtersActive = hasActiveLibraryFilters(committedFilters);
  const headerSavedTotal = useMemo(() => {
    if (serverFacets) {
      return serverFacets.totalSaved;
    }
    if (!filtersActive) {
      return total;
    }
    if (Array.isArray(user?.savedResourceVersionIds)) {
      return user.savedResourceVersionIds.length;
    }
    return total;
  }, [filtersActive, serverFacets, total, user?.savedResourceVersionIds]);

  const handleSearchInputChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value;
      setSearchInput(nextValue);
      clearPendingSearchDebounce();

      const trimmed = nextValue.trim();
      if (trimmed === committedFiltersRef.current.searchQuery) {
        return;
      }

      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        applyCommittedFilters({
          ...committedFiltersRef.current,
          searchQuery: trimmed,
        });
      }, searchDebounceMs);
    },
    [applyCommittedFilters, clearPendingSearchDebounce, searchDebounceMs],
  );

  const handleSearchSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const trimmed = searchInput.trim();
      clearPendingSearchDebounce();
      if (trimmed !== committedFiltersRef.current.searchQuery) {
        applyCommittedFilters({
          ...committedFiltersRef.current,
          searchQuery: trimmed,
        });
      }
    },
    [applyCommittedFilters, clearPendingSearchDebounce, searchInput],
  );

  const handleDropdownFilterChange = useCallback(
    (field: 'pillar' | 'subject' | 'grade', value: string) => {
      applyCommittedFilters({
        ...committedFiltersRef.current,
        searchQuery: searchInput.trim(),
        [field]: value,
      });
    },
    [applyCommittedFilters, searchInput],
  );

  const handleResetFilters = useCallback(() => {
    setSearchInput('');
    applyCommittedFilters(INITIAL_LIBRARY_FILTER_STATE);
  }, [applyCommittedFilters]);

  const handleRetry = useCallback(() => {
    setReloadNonce((prev) => prev + 1);
  }, []);

  const goToPage = useCallback(
    (targetPage: number) => {
      const clampedTarget = Math.max(1, targetPage);
      if (clampedTarget === activePage) {
        return;
      }
      const nextHref = buildLibraryDashboardHref(clampedTarget, committedFilters);
      const nextSearchPart = nextHref.includes('?') ? nextHref.split('?')[1] || '' : '';
      lastSyncedSearchStringRef.current = nextSearchPart;
      routerRef.current.push(nextHref);
      setActivePage(clampedTarget);
    },
    [activePage, committedFilters],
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
        // Mandatory WP6-6 refinement: always refetch the current page with active filters
        // so later results shift naturally and clamping occurs only when exceeding new totalPages.
        pendingRemovalReconcileRef.current = true;
        setReloadNonce((prev) => prev + 1);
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
    [pendingBookmarkIds, removeResourceVersion],
  );

  const totalPages = Math.max(1, Math.ceil(total / LIBRARY_PAGE_SIZE));
  const rangeStart = total === 0 ? 0 : (activePage - 1) * LIBRARY_PAGE_SIZE + 1;
  const rangeEnd = total === 0 ? 0 : Math.min(total, rangeStart + Math.max(0, items.length - 1));
  const canGoPrevious = activePage > 1 && !isLoading;
  const canGoNext = activePage < totalPages && hasMore && !isLoading;

  const isTrulyEmptyLibrary =
    hasLoadedOnce &&
    !isLoading &&
    !errorMessage &&
    items.length === 0 &&
    headerSavedTotal === 0 &&
    !filtersActive;
  const shouldKeepToolbarMounted =
    !errorMessage && !isTrulyEmptyLibrary && (hasLoadedOnce || filtersActive);
  const hasAnyResettableInput = filtersActive || searchInput.trim().length > 0;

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
                {!hasLoadedOnce && isLoading ? '…' : headerSavedTotal}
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

      {/* Initial Loading State (when no toolbar is active yet) */}
      {isLoading && !shouldKeepToolbarMounted ? (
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
      ) : isTrulyEmptyLibrary ? (
        /* Genuinely Empty Library State */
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
        /* Populated or Server-Filtered Library View */
        <div className="space-y-6">
          {/* Persistent Search & Metadata Filter Toolbar (never unmounts during fetch so input focus stays intact) */}
          <section
            data-testid="library-filter-toolbar"
            aria-label="Search and filter your saved library"
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-xs space-y-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Search &amp; filter your saved library
                </h2>
                <p
                  data-testid="library-filter-scope-note"
                  className="text-xs text-[var(--text-secondary)]"
                >
                  Searches across all {headerSavedTotal} saved{' '}
                  {headerSavedTotal === 1 ? 'resource' : 'resources'} in your library.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <span
                  data-testid="library-filter-match-count"
                  className="font-mono-tabular text-xs font-medium text-[var(--text-secondary)]"
                >
                  {isLoading
                    ? 'Updating results…'
                    : filtersActive
                      ? `${total} matching ${total === 1 ? 'resource' : 'resources'}`
                      : `${total} saved ${total === 1 ? 'resource' : 'resources'}`}
                </span>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  disabled={!hasAnyResettableInput}
                  data-testid="library-reset-filters"
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Reset filters
                </button>
              </div>
            </div>

            <form
              onSubmit={handleSearchSubmit}
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <div className="space-y-1.5">
                <label
                  htmlFor="library-search-input"
                  className="block text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Keyword search
                </label>
                <input
                  id="library-search-input"
                  data-testid="library-search-input"
                  type="search"
                  value={searchInput}
                  onChange={handleSearchInputChange}
                  placeholder="Title, topic, subject..."
                  className="w-full min-h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="library-pillar-filter"
                  className="block text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Pillar
                </label>
                <select
                  id="library-pillar-filter"
                  data-testid="library-pillar-filter"
                  value={committedFilters.pillar}
                  disabled={filterOptions.pillars.length === 0}
                  onChange={(event) =>
                    handleDropdownFilterChange('pillar', event.target.value)
                  }
                  className="w-full min-h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <option value="">All pillars</option>
                  {filterOptions.pillars.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="library-subject-filter"
                  className="block text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Subject
                </label>
                <select
                  id="library-subject-filter"
                  data-testid="library-subject-filter"
                  value={committedFilters.subject}
                  disabled={filterOptions.subjects.length === 0}
                  onChange={(event) =>
                    handleDropdownFilterChange('subject', event.target.value)
                  }
                  className="w-full min-h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <option value="">All subjects</option>
                  {filterOptions.subjects.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="library-grade-filter"
                  className="block text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Grade
                </label>
                <select
                  id="library-grade-filter"
                  data-testid="library-grade-filter"
                  value={committedFilters.grade}
                  disabled={filterOptions.grades.length === 0}
                  onChange={(event) =>
                    handleDropdownFilterChange('grade', event.target.value)
                  }
                  className="w-full min-h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <option value="">All grades</option>
                  {filterOptions.grades.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </form>
          </section>

          {isLoading ? (
            <div
              data-testid="library-loading-skeleton"
              aria-busy="true"
              aria-label="Updating saved resources"
              className="grid grid-cols-1 gap-4 md:grid-cols-2"
            >
              {Array.from({ length: 4 }).map((_, index) => (
                <div
                  key={index}
                  className="h-52 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5"
                />
              ))}
            </div>
          ) : items.length === 0 ? (
            /* Distinct Filtered-Empty State (Saved Library Still Has Items or Filter Was Applied) */
            <div
              data-testid="library-filter-empty-state"
              className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center space-y-4"
            >
              <div className="mx-auto max-w-md space-y-2">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  No saved resources match your filters
                </h2>
                <p className="text-sm text-[var(--text-secondary)]">
                  {headerSavedTotal > 0
                    ? `Your saved library has ${headerSavedTotal} ${headerSavedTotal === 1 ? 'resource' : 'resources'}. Clear your current search or filter selections to see all saved items.`
                    : 'Clear your current search or filter selections to return to your saved library.'}
                </p>
              </div>
              <div>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  data-testid="library-empty-reset-filters"
                  className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-5 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] cursor-pointer"
                >
                  Reset filters
                </button>
              </div>
            </div>
          ) : (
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
          )}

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
