'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { InputField } from '@/components/ui/input-field';
import { StatusNotice } from '@/components/ui/status-notice';
import type {
  CurriculumTaxonomyItem,
  EducationUpdateCategoryDto,
  PaginatedUpdatesResponseDto,
} from '@/lib/api/types';
import { UpdateSummaryCard } from './update-summary-card';

export interface UpdatesHubShellProps {
  country?: string;
  initialData: PaginatedUpdatesResponseDto;
  categories: EducationUpdateCategoryDto[];
  curricula: CurriculumTaxonomyItem[];
  searchQuery: string;
  selectedCategory: string;
  selectedCurriculum: string;
  page: number;
  hasError?: boolean;
}

export function buildUpdatesHubHref(options: {
  country?: string;
  searchQuery?: string;
  category?: string;
  curriculum?: string;
  page?: number;
}): string {
  const countryPrefix = (options.country || 'ke').trim().toLowerCase() || 'ke';
  const params = new URLSearchParams();
  params.set('includeRegional', 'true');

  if (options.searchQuery && options.searchQuery.trim().length > 0) {
    params.set('q', options.searchQuery.trim());
  }
  if (options.category && options.category.trim().length > 0) {
    params.set('category', options.category.trim());
  }
  if (options.curriculum && options.curriculum.trim().length > 0) {
    params.set('curriculum', options.curriculum.trim());
  }
  if (options.page && options.page > 1) {
    params.set('page', String(options.page));
  }

  const qs = params.toString();
  return `/${countryPrefix}/updates${qs ? `?${qs}` : ''}`;
}

export function UpdatesHubShell({
  country = 'ke',
  initialData,
  categories,
  curricula,
  searchQuery,
  selectedCategory,
  selectedCurriculum,
  page,
  hasError = false,
}: UpdatesHubShellProps) {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState(searchQuery);

  useEffect(() => {
    setSearchInput(searchQuery);
  }, [searchQuery]);

  const { data: items, meta } = initialData;
  const totalPages = Math.max(1, Math.ceil(meta.total / Math.max(1, meta.pageSize)));
  const hasPrevious = page > 1;
  const hasNext = page < totalPages && meta.hasMore;

  const activeCategoryObj = categories.find(
    (cat) => cat.slug === selectedCategory || cat.id === selectedCategory,
  );
  const activeCurriculumObj = curricula.find(
    (curr) => curr.slug === selectedCurriculum || curr.id === selectedCurriculum,
  );

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    Boolean(selectedCategory.trim()) ||
    Boolean(selectedCurriculum.trim());

  const applyFilters = (next: {
    searchQuery?: string;
    category?: string;
    curriculum?: string;
  }) => {
    const href = buildUpdatesHubHref({
      country,
      searchQuery: next.searchQuery ?? searchInput,
      category: next.category ?? selectedCategory,
      curriculum: next.curriculum ?? selectedCurriculum,
      page: 1,
    });
    router.push(href);
  };

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    applyFilters({ searchQuery: searchInput });
  };

  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <header className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2 max-w-3xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-secondary)]">
              ElimuPin Kenya &middot; Official Circulars &amp; Policy Notices
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
              Education Updates
            </h1>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              Published ministry circulars, curriculum announcements, assessment directives, and
              applicable regional advisories for Kenyan educators and institutions.
            </p>
          </div>
          <Link
            href={`/${country}/resources`}
            className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-4 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-canvas)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            Explore Resources
          </Link>
        </div>

        {/* Search and Filter Controls */}
        <form
          role="search"
          aria-label="Search education updates"
          onSubmit={handleSearchSubmit}
          className="grid grid-cols-1 gap-4 border-t border-[var(--border-hairline)] pt-5 md:grid-cols-12 md:items-end"
        >
          <div className="md:col-span-5">
            <InputField
              label="Search notices"
              name="q"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search titles, summaries, or circular body..."
            />
          </div>

          <div className="flex flex-col gap-1.5 md:col-span-3">
            <label
              htmlFor="updates-category-filter"
              className="text-sm font-medium text-[var(--text-primary)]"
            >
              Category
            </label>
            <select
              id="updates-category-filter"
              aria-label="Filter by category"
              value={selectedCategory}
              onChange={(event) =>
                applyFilters({
                  category: event.target.value,
                })
              }
              className="min-h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All categories</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.slug}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5 md:col-span-2">
            <label
              htmlFor="updates-curriculum-filter"
              className="text-sm font-medium text-[var(--text-primary)]"
            >
              Curriculum
            </label>
            <select
              id="updates-curriculum-filter"
              aria-label="Filter by curriculum"
              value={selectedCurriculum}
              onChange={(event) =>
                applyFilters({
                  curriculum: event.target.value,
                })
              }
              className="min-h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All curricula</option>
              {curricula.map((curr) => (
                <option key={curr.id} value={curr.slug}>
                  {curr.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 md:col-span-2">
            <Button type="submit" variant="primary" className="w-full">
              Search
            </Button>
          </div>
        </form>

        {/* Active Filters & Scope Summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-[var(--text-secondary)]">
            <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
              {meta.total} {meta.total === 1 ? 'update' : 'updates'}
            </span>
            <span aria-hidden="true">&middot;</span>
            <span>Includes Kenya &amp; regional advisories</span>
            {searchQuery.trim() ? (
              <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-medium text-[var(--text-primary)]">
                Keyword: &ldquo;{searchQuery.trim()}&rdquo;
              </span>
            ) : null}
            {selectedCategory.trim() ? (
              <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-medium text-[var(--text-primary)]">
                Category: {activeCategoryObj?.name || selectedCategory}
              </span>
            ) : null}
            {selectedCurriculum.trim() ? (
              <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-medium text-[var(--text-primary)]">
                Curriculum: {activeCurriculumObj?.name || selectedCurriculum}
              </span>
            ) : null}
          </div>

          {hasActiveFilters ? (
            <Link
              href={buildUpdatesHubHref({ country })}
              className="inline-flex min-h-11 items-center rounded-md px-2 font-semibold text-[var(--status-ok-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Clear filters
            </Link>
          ) : null}
        </div>
      </header>

      {/* Error State */}
      {hasError ? (
        <StatusNotice tone="error" title="Updates temporarily unavailable">
          Unable to load published education updates right now. Please refresh shortly or browse
          available curriculum resources.
        </StatusNotice>
      ) : null}

      {/* Results or Empty State */}
      {!hasError && items.length === 0 ? (
        <EmptyState
          title="No matching education updates found"
          description={
            hasActiveFilters
              ? 'No published circulars or advisories match your current search or filter selection.'
              : 'There are currently no published education updates available for display.'
          }
          action={
            hasActiveFilters ? (
              <Link
                href={buildUpdatesHubHref({ country })}
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Clear filters
              </Link>
            ) : undefined
          }
        />
      ) : null}

      {items.length > 0 ? (
        <div
          data-testid="updates-results-grid"
          className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
        >
          {items.map((update) => (
            <UpdateSummaryCard key={update.id} item={update} headingLevel="h2" />
          ))}
        </div>
      ) : null}

      {/* Pagination */}
      {totalPages > 1 ? (
        <nav
          data-testid="updates-pagination"
          aria-label="Updates pagination"
          className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-hairline)] pt-6 text-sm"
        >
          <div className="text-xs text-[var(--text-muted)]">
            Showing{' '}
            <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
              {Math.min(meta.total, (page - 1) * meta.pageSize + 1)}&ndash;
              {Math.min(meta.total, page * meta.pageSize)}
            </span>{' '}
            of{' '}
            <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
              {meta.total}
            </span>{' '}
            updates
          </div>

          <div className="flex items-center gap-2">
            {hasPrevious ? (
              <Link
                href={buildUpdatesHubHref({
                  country,
                  searchQuery,
                  category: selectedCategory,
                  curriculum: selectedCurriculum,
                  page: page - 1,
                })}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Previous
              </Link>
            ) : (
              <span
                aria-disabled="true"
                className="inline-flex min-h-11 cursor-not-allowed items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-muted)] opacity-50"
              >
                Previous
              </span>
            )}

            <span className="font-mono-tabular text-xs font-semibold text-[var(--text-primary)] px-2">
              Page {page} of {totalPages}
            </span>

            {hasNext ? (
              <Link
                href={buildUpdatesHubHref({
                  country,
                  searchQuery,
                  category: selectedCategory,
                  curriculum: selectedCurriculum,
                  page: page + 1,
                })}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Next
              </Link>
            ) : (
              <span
                aria-disabled="true"
                className="inline-flex min-h-11 cursor-not-allowed items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-muted)] opacity-50"
              >
                Next
              </span>
            )}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
