import React from 'react';
import Link from 'next/link';
import type { CatalogueResourceItemDto } from '@/lib/api/types';
import { resolveResourcePricingDisplay } from '@/lib/api/commerce-format';
import { BookmarkButton } from '@/components/library/bookmark-button';

export interface DiscoveryResourceCardProps {
  resource: CatalogueResourceItemDto;
}

const PILLAR_DISPLAY_NAMES: Record<string, string> = {
  PAST_PAPERS: 'Past Papers',
  LESSON_PLANS: 'Lesson Plans',
  SCHEMES_OF_WORK: 'Schemes of Work',
  NOTES_REVISION: 'Notes & Revision',
  SCHOOL_DOCUMENTS: 'School Documents',
  ACADEMIC_CALENDAR: 'Academic Calendar',
  EDUCATION_UPDATES: 'Education Updates',
  TEACHER_RESOURCES: 'Teacher Resources',
};

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

function formatDate(isoString?: string | null): string {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    return d.toLocaleDateString('en-KE', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export function DiscoveryResourceCard({ resource }: DiscoveryResourceCardProps) {
  const pillarLabel =
    PILLAR_DISPLAY_NAMES[resource.resourceType?.pillar] ||
    resource.resourceType?.pillar ||
    'Educational Resource';

  const publishedAtFormatted = formatDate(
    resource.publishedVersion?.publishedAt || null,
  );

  const versionLabel = resource.publishedVersion?.versionLabel || null;

  // Quality badge evaluation
  const isVerified =
    resource.qualityLabel === 'VERIFIED' || Boolean(resource.quality?.isVerified);
  const isPremium = resource.qualityLabel === 'PREMIUM';
  const displayMark = resource.quality?.displayMark;

  const curriculumGrade = [
    resource.curriculum?.name,
    resource.grade?.name,
  ]
    .filter(Boolean)
    .join(' · ');

  const pathwaySubject = [
    resource.pathway?.name,
    resource.subject?.name,
    resource.topic?.name,
  ]
    .filter(Boolean)
    .join(' · ');

  const fileInfo = resource.primaryFile
    ? `${resource.primaryFile.fileExtension.toUpperCase()}${
        resource.primaryFile.fileSizeBytes
          ? ` (${formatBytes(resource.primaryFile.fileSizeBytes)})`
          : ''
      }`
    : resource.fileCount > 0
      ? `${resource.fileCount} file${resource.fileCount > 1 ? 's' : ''}`
      : null;

  const countryPrefix = resource.country?.urlPrefix || 'ke';
  const resourceHref = `/${countryPrefix}/resources/${resource.slug}`;
  const pricing = resolveResourcePricingDisplay({
    resourceId: resource.id,
    resourceSlug: resource.slug,
    countryCode: countryPrefix,
    commerce: resource.commerce,
    qualityLabel: resource.qualityLabel,
  });

  return (
    <article
      data-testid="discovery-resource-card"
      aria-label={resource.title}
      className="flex flex-col justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-xs transition-shadow hover:shadow-sm"
    >
      <div className="space-y-3">
        {/* Top metadata row: Pillar, Quality, Version */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[var(--text-muted)]">
            <span className="font-medium text-[var(--text-secondary)]">
              {pillarLabel}
            </span>
            {resource.resourceType?.name && resource.resourceType.name !== pillarLabel ? (
              <>
                <span aria-hidden="true">/</span>
                <span>{resource.resourceType.name}</span>
              </>
            ) : null}
            {versionLabel ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular text-[var(--text-muted)]">
                  {versionLabel}
                </span>
              </>
            ) : null}
          </div>

          {/* Quality Indicator */}
          {isVerified ? (
            <span
              data-testid="badge-verified"
              className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
            >
              <svg
                className="h-3.5 w-3.5 fill-current"
                viewBox="0 0 20 20"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.857-9.809a.75.75 0 00-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 10-1.06 1.061l2.5 2.5a.75.75 0 001.137-.089l4-5.5z"
                  clipRule="evenodd"
                />
              </svg>
              <span>{displayMark || 'Verified'}</span>
            </span>
          ) : isPremium ? (
            <span
              data-testid="badge-premium"
              className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
            >
              <svg
                className="h-3.5 w-3.5 fill-current"
                viewBox="0 0 20 20"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M10.868 2.884c-.321-.772-1.415-.772-1.736 0l-1.83 4.401-4.753.381c-.833.067-1.171 1.107-.536 1.651l3.62 3.102-1.106 4.637c-.194.813.691 1.456 1.405 1.02L10 15.591l4.069 2.485c.713.436 1.598-.207 1.404-1.02l-1.106-4.637 3.62-3.102c.635-.544.297-1.584-.536-1.65l-4.752-.382-1.831-4.401z"
                  clipRule="evenodd"
                />
              </svg>
              <span>{displayMark || 'Premium'}</span>
            </span>
          ) : (
            <span
              data-testid="badge-standard"
              className="inline-flex items-center text-xs text-[var(--text-muted)]"
            >
              Standard
            </span>
          )}
        </div>

        {/* Title linked to canonical resource detail */}
        <h3 className="text-base font-semibold leading-snug">
          <Link
            href={resourceHref}
            className="text-[var(--text-primary)] hover:text-[var(--status-ok-text)] hover:underline focus:outline-hidden focus:ring-2 focus:ring-[var(--focus-ring)] focus:ring-offset-2 rounded-xs"
          >
            {resource.title}
          </Link>
        </h3>

        {/* Description */}
        {resource.description ? (
          <p className="line-clamp-2 text-sm text-[var(--text-secondary)] leading-relaxed">
            {resource.description}
          </p>
        ) : null}

        {/* Curriculum, Grade, Subject Context */}
        <div className="space-y-1 text-xs text-[var(--text-secondary)]">
          {curriculumGrade ? (
            <p className="font-medium text-[var(--text-primary)]">
              {curriculumGrade}
            </p>
          ) : null}
          {pathwaySubject ? (
            <p className="text-[var(--text-muted)]">{pathwaySubject}</p>
          ) : null}
        </div>
      </div>

      {/* Card Footer: File info, publication date, pricing, and action link */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3 text-xs text-[var(--text-muted)]">
        <div className="flex flex-wrap items-center gap-2">
          {pricing.kind === 'PAID_AVAILABLE' && pricing.formattedPrice ? (
            <span
              data-testid="resource-pricing-label"
              className="font-mono-tabular font-semibold text-[var(--text-primary)]"
            >
              {pricing.formattedPrice}
            </span>
          ) : pricing.kind === 'PAID_UNAVAILABLE' ? (
            <span
              data-testid="resource-pricing-label"
              className="font-medium text-[var(--text-muted)]"
            >
              Purchase unavailable
            </span>
          ) : pricing.kind === 'FREE' ? (
            <span
              data-testid="resource-pricing-label"
              className="font-medium text-emerald-700 dark:text-emerald-300"
            >
              Free
            </span>
          ) : null}
          {pricing.label && (fileInfo || publishedAtFormatted) ? (
            <span aria-hidden="true">·</span>
          ) : null}
          {fileInfo ? (
            <span className="font-mono-tabular font-medium text-[var(--text-secondary)]">
              {fileInfo}
            </span>
          ) : null}
          {fileInfo && publishedAtFormatted ? <span aria-hidden="true">·</span> : null}
          {publishedAtFormatted ? (
            <span>Published {publishedAtFormatted}</span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {resource.publishedVersion?.id ? (
            <BookmarkButton
              variant="card"
              resourceVersionId={resource.publishedVersion.id}
              resourceTitle={resource.title}
              fallbackPath={resourceHref}
            />
          ) : null}

          <Link
            href={resourceHref}
            className="font-medium text-[var(--status-ok-text)] hover:text-[var(--accent-primary-hover)] dark:hover:text-[var(--focus-ring)] hover:underline inline-flex min-h-11 items-center gap-1 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] rounded-xs"
          >
            View Resource <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </article>
  );
}
