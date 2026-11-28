import Link from 'next/link';
import React from 'react';
import { SurfaceCard } from '@/components/ui/surface-card';
import type { PublicUpdateSummaryDto } from '@/lib/api/types';

export interface UpdateRouteTarget {
  slug?: string | null;
  country?: {
    urlPrefix?: string | null;
  } | null;
}

const SAFE_URL_PREFIX_REGEX = /^[a-z0-9-]+$/;

export function resolveUpdateDetailHref(item: UpdateRouteTarget): string | null {
  const normalizedSlug = typeof item.slug === 'string' ? item.slug.trim() : '';
  if (normalizedSlug.length === 0) {
    return null;
  }

  if (item.country === undefined) {
    return null;
  }

  const encodedSlug = encodeURIComponent(normalizedSlug);

  if (item.country === null) {
    return `/updates/${encodedSlug}`;
  }

  const rawPrefix =
    typeof item.country.urlPrefix === 'string'
      ? item.country.urlPrefix.trim().toLowerCase()
      : '';

  if (!rawPrefix || !SAFE_URL_PREFIX_REGEX.test(rawPrefix)) {
    return null;
  }

  return `/${rawPrefix}/updates/${encodedSlug}`;
}

export function formatUpdateDateDisplay(rawDate: string): string {
  try {
    const parsed = new Date(rawDate);
    if (Number.isNaN(parsed.getTime())) {
      return rawDate;
    }
    return parsed.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return rawDate;
  }
}

export interface UpdateSummaryCardProps {
  item: PublicUpdateSummaryDto;
  headingLevel?: 'h2' | 'h3';
}

export function UpdateSummaryCard({
  item,
  headingLevel = 'h2',
}: UpdateSummaryCardProps) {
  const categoryLabel = item.category?.name || 'Education Update';
  const scopeLabel = item.country === null ? 'Regional Advisory' : item.country.name;
  const updateHref = resolveUpdateDetailHref(item);
  const HeadingTag = headingLevel;

  return (
    <SurfaceCard
      as="article"
      padding="md"
      data-testid={`update-summary-card-${item.id}`}
      className="flex flex-col justify-between gap-4"
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--accent-secondary)]">
              {categoryLabel}
            </span>
            <span
              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                item.country === null
                  ? 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-text)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
              }`}
            >
              {scopeLabel}
            </span>
          </div>
          <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
            {formatUpdateDateDisplay(item.publishedAt)}
          </span>
        </div>

        <HeadingTag className="text-base font-semibold text-[var(--text-primary)] line-clamp-2">
          {updateHref ? (
            <Link
              href={updateHref}
              className="rounded-xs hover:text-[var(--status-ok-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              {item.title}
            </Link>
          ) : (
            item.title
          )}
        </HeadingTag>

        {item.summary ? (
          <p className="text-xs text-[var(--text-secondary)] line-clamp-3 leading-relaxed">
            {item.summary}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2 text-xs text-[var(--text-muted)]">
        <span className="font-mono-tabular">
          Published {formatUpdateDateDisplay(item.publishedAt)}
        </span>
        {updateHref ? (
          <Link
            href={updateHref}
            className="inline-flex min-h-11 items-center gap-1 rounded-xs text-xs font-semibold whitespace-nowrap text-[var(--status-ok-text)] transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <span>Read Update</span>
            <span aria-hidden="true">&rarr;</span>
          </Link>
        ) : (
          <span className="text-[11px] text-[var(--text-muted)]">
            Details unavailable
          </span>
        )}
      </div>
    </SurfaceCard>
  );
}
