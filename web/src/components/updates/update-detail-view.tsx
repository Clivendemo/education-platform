import Link from 'next/link';
import React from 'react';
import { SurfaceCard } from '@/components/ui/surface-card';
import type { PublicUpdateDetailDto, PublicUpdateSummaryDto } from '@/lib/api/types';
import {
  formatUpdateDateDisplay,
  UpdateSummaryCard,
} from './update-summary-card';

export interface UpdateDetailViewProps {
  update: PublicUpdateDetailDto;
  relatedUpdates: PublicUpdateSummaryDto[];
}

export function splitUpdateBodyParagraphs(body: string): string[] {
  return body
    .split(/\r?\n\s*\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);
}

export function UpdateDetailView({
  update,
  relatedUpdates,
}: UpdateDetailViewProps) {
  const countryPrefix = update.country?.urlPrefix?.trim().toLowerCase() || 'ke';
  const homeHref = update.country ? `/${countryPrefix}` : '/';
  const updatesHubHref = `/${countryPrefix}/updates`;
  const scopeLabel = update.country ? update.country.name : 'Regional Advisory';
  const categoryLabel = update.category?.name || 'Education Update';
  const paragraphs = splitUpdateBodyParagraphs(update.body || '');

  const sortedResources = [...(update.resources || [])].sort(
    (a, b) => a.displayOrder - b.displayOrder,
  );

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      {/* Breadcrumb Navigation */}
      <nav aria-label="Breadcrumb" className="text-xs text-[var(--text-muted)]">
        <ol role="list" className="flex flex-wrap items-center gap-1.5">
          <li>
            <Link
              href={homeHref}
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              Home
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link
              href={updatesHubHref}
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              Education Updates
            </Link>
          </li>
          {update.category ? (
            <>
              <li aria-hidden="true">/</li>
              <li>
                <Link
                  href={`${updatesHubHref}?category=${encodeURIComponent(update.category.slug)}&includeRegional=true`}
                  className="hover:text-[var(--text-primary)] transition-colors font-medium text-[var(--text-secondary)]"
                >
                  {update.category.name}
                </Link>
              </li>
            </>
          ) : null}
          <li aria-hidden="true">/</li>
          <li
            aria-current="page"
            className="truncate max-w-[220px] sm:max-w-md font-semibold text-[var(--text-primary)]"
          >
            {update.title}
          </li>
        </ol>
      </nav>

      {/* Main Article */}
      <article className="space-y-6">
        <header>
          <SurfaceCard as="div" padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 font-semibold text-[var(--accent-secondary)]">
                {categoryLabel}
              </span>
              <span
                className={`rounded-md border px-2.5 py-1 font-semibold ${
                  update.country === null
                    ? 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-text)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                }`}
              >
                {scopeLabel}
              </span>
            </div>
            <time
              dateTime={update.publishedAt}
              className="font-mono-tabular text-xs font-medium text-[var(--text-muted)]"
            >
              Published {formatUpdateDateDisplay(update.publishedAt)}
            </time>
          </div>

          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            {update.title}
          </h1>

          {update.summary ? (
            <p className="text-base leading-relaxed text-[var(--text-secondary)]">
              {update.summary}
            </p>
          ) : null}

          {update.curricula.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] pt-4">
              <span className="text-xs font-semibold text-[var(--text-muted)]">
                Related Curricula:
              </span>
              {update.curricula.map((curriculum) => (
                <Link
                  key={curriculum.id}
                  href={`${updatesHubHref}?curriculum=${encodeURIComponent(curriculum.slug)}&includeRegional=true`}
                  className="inline-flex min-h-8 items-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--status-ok-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  {curriculum.name}
                </Link>
              ))}
            </div>
          ) : null}
          </SurfaceCard>
        </header>

        {/* Safe Plain-Text Body */}
        <SurfaceCard padding="lg" data-testid="update-body-content" className="space-y-4">
          {paragraphs.length > 0 ? (
            paragraphs.map((paragraph, paragraphIdx) => {
              const lines = paragraph.split(/\r?\n/);
              return (
                <p
                  key={paragraphIdx}
                  className="text-sm sm:text-base leading-relaxed text-[var(--text-primary)]"
                >
                  {lines.map((line, lineIdx) => (
                    <React.Fragment key={lineIdx}>
                      {lineIdx > 0 ? <br /> : null}
                      {line}
                    </React.Fragment>
                  ))}
                </p>
              );
            })
          ) : (
            <p className="text-sm text-[var(--text-muted)]">
              No additional circular details provided.
            </p>
          )}
        </SurfaceCard>
      </article>

      {/* Linked Published Resources */}
      {sortedResources.length > 0 ? (
        <section aria-labelledby="heading-linked-resources" className="space-y-4">
          <h2
            id="heading-linked-resources"
            className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
          >
            Linked Curriculum Resources
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {sortedResources.map((resource) => {
              const cleanSlug =
                typeof resource.slug === 'string' ? resource.slug.trim() : '';
              const resourceHref =
                cleanSlug.length > 0
                  ? `/${countryPrefix}/resources/${encodeURIComponent(cleanSlug)}`
                  : null;

              return (
                <SurfaceCard
                  key={resource.id}
                  padding="md"
                  className="flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {resourceHref ? (
                        <Link
                          href={resourceHref}
                          className="hover:text-[var(--status-ok-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                        >
                          {resource.title}
                        </Link>
                      ) : (
                        resource.title
                      )}
                    </p>
                    {resource.qualityLabel ? (
                      <span className="inline-block rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                        {resource.qualityLabel}
                      </span>
                    ) : null}
                  </div>
                  {resourceHref ? (
                    <Link
                      href={resourceHref}
                      className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xs text-xs font-semibold whitespace-nowrap text-[var(--status-ok-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                    >
                      <span>View Resource</span>
                      <span aria-hidden="true">&rarr;</span>
                    </Link>
                  ) : null}
                </SurfaceCard>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Related Updates */}
      {relatedUpdates.length > 0 ? (
        <section aria-labelledby="heading-related-updates" className="space-y-4">
          <h2
            id="heading-related-updates"
            className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
          >
            Related Education Updates
          </h2>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {relatedUpdates.map((related) => (
              <UpdateSummaryCard key={related.id} item={related} headingLevel="h3" />
            ))}
          </div>
        </section>
      ) : null}

      <div className="border-t border-[var(--border-hairline)] pt-4">
        <Link
          href={updatesHubHref}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xs text-sm font-semibold text-[var(--status-ok-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          <span aria-hidden="true">&larr;</span>
          <span>Back to all Education Updates</span>
        </Link>
      </div>
    </div>
  );
}
