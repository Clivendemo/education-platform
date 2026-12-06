'use client';

import React from 'react';
import Link from 'next/link';
import type { DiscoveryResponse } from '@/lib/api/types';
import { DiscoverySearchBar } from './discovery-search-bar';
import { DiscoveryFilters } from './discovery-filters';
import { DiscoveryActiveChips } from './discovery-active-chips';
import { DiscoveryResourceCard } from './discovery-resource-card';
import { DiscoveryPagination } from './discovery-pagination';
import { StatusNotice } from '@/components/ui/status-notice';

export interface DiscoveryShellProps {
  country?: string;
  initialData: DiscoveryResponse;
  searchQuery?: string;
  pillar?: string;
  quality?: string;
  page?: number;
  hasError?: boolean;
}

export function DiscoveryShell({
  country = 'ke',
  initialData,
  searchQuery = '',
  pillar = '',
  page = 1,
  hasError = false,
}: DiscoveryShellProps) {
  const { data: resources, meta } = initialData;
  const hasResources = resources && resources.length > 0;

  const pageTitle = searchQuery
    ? `Search Results for "${searchQuery}"`
    : pillar
      ? `Resources in ${pillar.replace(/_/g, ' ')}`
      : 'Kenyan Educational Resources';

  return (
    <div className="w-full space-y-8">
      {/* Top Banner & Search Section */}
      <div className="space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-6 sm:p-8">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            <span>ElimuPin Public Discovery</span>
            <span aria-hidden="true">·</span>
            <span>Kenya (CBC)</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            {pageTitle}
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)]">
            Explore quality-verified curriculum materials, lesson plans, revision notes,
            examinations and CBC schemes of work for teachers and learners across Kenya.
          </p>
        </div>

        {/* Search Bar */}
        <div className="max-w-3xl pt-2">
          <DiscoverySearchBar country={country} initialQuery={searchQuery} />
        </div>
      </div>

      {/* Main Two-Column Layout */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left Column: Faceted Taxonomy & Pillar Filters */}
        <div className="lg:col-span-4 xl:col-span-3">
          <div className="sticky top-20">
            <DiscoveryFilters country={country} />
          </div>
        </div>

        {/* Right Column: Active Chips, Results Count, Resource Cards & Pagination */}
        <main
          id="discovery-main-content"
          aria-label="Discovered educational resources"
          className="lg:col-span-8 xl:col-span-9 space-y-6"
        >
          {/* Active filter chips */}
          <DiscoveryActiveChips country={country} />

          {/* Result Count Status Bar */}
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3 text-xs text-[var(--text-muted)]">
            {hasError ? (
              <span data-testid="discovery-error-status">
                Unable to retrieve published resources count
              </span>
            ) : (
              <span>
                Showing{' '}
                <strong className="font-semibold text-[var(--text-primary)]">
                  {meta?.total ?? 0}
                </strong>{' '}
                published {meta?.total === 1 ? 'resource' : 'resources'}
              </span>
            )}
            {searchQuery && !hasError ? (
              <span className="italic">Ordered by search relevance</span>
            ) : null}
          </div>

          {/* Upstream / Discovery API Error Notice */}
          {hasError ? (
            <div data-testid="discovery-error-notice" className="space-y-4">
              <StatusNotice tone="error" title="Resources temporarily unavailable">
                <p>
                  We could not load educational resources right now. Please refresh shortly or try
                  again.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Link
                    href={`/${country}/resources`}
                    className="inline-flex min-h-9 items-center justify-center rounded-md border border-current px-3 text-xs font-semibold transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Retry Resources
                  </Link>
                  <Link
                    href={`/${country}/updates`}
                    className="inline-flex min-h-9 items-center justify-center rounded-md border border-current px-3 text-xs font-medium transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Browse Education Updates
                  </Link>
                </div>
              </StatusNotice>
            </div>
          ) : null}

          {/* Resources Grid or Empty State */}
          {hasResources ? (
            <div
              data-testid="discovery-resources-grid"
              className="grid grid-cols-1 gap-5 md:grid-cols-2"
            >
              {resources.map((item) => (
                <DiscoveryResourceCard key={item.id} resource={item} />
              ))}
            </div>
          ) : !hasError ? (
            <div
              data-testid="discovery-empty-state"
              className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] px-6 py-16 text-center"
            >
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                <svg
                  className="h-6 w-6 stroke-current"
                  viewBox="0 0 24 24"
                  fill="none"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  <line x1="8" y1="11" x2="14" y2="11" />
                </svg>
              </div>

              <h2 className="mt-4 text-base font-semibold text-[var(--text-primary)]">
                No matching educational resources
              </h2>
              <p className="mt-2 max-w-sm text-sm text-[var(--text-secondary)] leading-relaxed">
                We could not find any published materials matching your current filters or
                search keywords. Try broadening your criteria or resetting filters.
              </p>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href={`/${country}/resources`}
                  className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  Reset All Filters
                </Link>
                <Link
                  href="/"
                  className="inline-flex min-h-10 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  Return to Homepage
                </Link>
              </div>
            </div>
          ) : null}

          {/* Pagination */}
          {!hasError && hasResources && meta ? (
            <DiscoveryPagination
              currentPage={meta.page || page}
              pageSize={meta.pageSize || 20}
              total={meta.total || 0}
              hasMore={meta.hasMore ?? false}
              country={country}
            />
          ) : null}
        </main>
      </div>
    </div>
  );
}
