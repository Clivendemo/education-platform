'use client';

import React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

export interface DiscoveryPaginationProps {
  currentPage: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
  country?: string;
}

export function DiscoveryPagination({
  currentPage,
  pageSize,
  total,
  hasMore,
  country = 'ke',
}: DiscoveryPaginationProps) {
  const searchParams = useSearchParams();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  if (totalPages <= 1) {
    return null;
  }

  const buildPageUrl = (pageNumber: number) => {
    const params = new URLSearchParams(searchParams.toString());
    if (pageNumber > 1) {
      params.set('page', String(pageNumber));
    } else {
      params.delete('page');
    }
    const qs = params.toString();
    return `/${country}/resources${qs ? `?${qs}` : ''}`;
  };

  // Generate window of page numbers
  const pages: (number | 'ellipsis')[] = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) {
      pages.push(i);
    }
  } else {
    pages.push(1);
    if (currentPage > 3) {
      pages.push('ellipsis');
    }
    const start = Math.max(2, currentPage - 1);
    const end = Math.min(totalPages - 1, currentPage + 1);
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    if (currentPage < totalPages - 2) {
      pages.push('ellipsis');
    }
    pages.push(totalPages);
  }

  const hasPrevious = currentPage > 1;
  const hasNext = currentPage < totalPages && hasMore !== false;

  return (
    <nav
      data-testid="discovery-pagination"
      aria-label="Catalogue pagination"
      className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-hairline)] pt-6 text-sm"
    >
      <div className="text-xs text-[var(--text-muted)]">
        Showing{' '}
        <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
          {Math.min(total, (currentPage - 1) * pageSize + 1)}–{Math.min(total, currentPage * pageSize)}
        </span>{' '}
        of{' '}
        <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
          {total}
        </span>{' '}
        resources
      </div>

      <div className="flex items-center gap-1">
        {hasPrevious ? (
          <Link
            href={buildPageUrl(currentPage - 1)}
            aria-label="Previous page"
            className="inline-flex min-h-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
          >
            Previous
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="inline-flex min-h-9 cursor-not-allowed items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-muted)] opacity-50"
          >
            Previous
          </span>
        )}

        <div className="hidden sm:flex items-center gap-1">
          {pages.map((p, idx) => {
            if (p === 'ellipsis') {
              return (
                <span
                  key={`ellipsis-${idx}`}
                  className="px-2 text-xs text-[var(--text-muted)]"
                >
                  …
                </span>
              );
            }

            const isCurrent = p === currentPage;
            return isCurrent ? (
              <span
                key={p}
                aria-current="page"
                className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg bg-[var(--accent-primary)] text-xs font-bold font-mono-tabular text-[var(--text-on-accent)]"
              >
                {p}
              </span>
            ) : (
              <Link
                key={p}
                href={buildPageUrl(p)}
                aria-label={`Page ${p}`}
                className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-medium font-mono-tabular text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
              >
                {p}
              </Link>
            );
          })}
        </div>

        {hasNext ? (
          <Link
            href={buildPageUrl(currentPage + 1)}
            aria-label="Next page"
            className="inline-flex min-h-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
          >
            Next
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="inline-flex min-h-9 cursor-not-allowed items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-muted)] opacity-50"
          >
            Next
          </span>
        )}
      </div>
    </nav>
  );
}
