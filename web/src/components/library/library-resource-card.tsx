'use client';

import Link from 'next/link';
import React, { useCallback, useRef, useState } from 'react';
import { ApiClientError, type CatalogueResourceItemDto } from '@/lib/api/types';
import { useOptionalAuth } from '@/lib/auth/auth-context';

export interface LibraryResourceCardProps {
  resource: CatalogueResourceItemDto;
  onRemove?: (resourceVersionId: string) => Promise<void> | void;
  isRemoving?: boolean;
  removeError?: string | null;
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
    const parsed = new Date(isoString);
    if (Number.isNaN(parsed.getTime())) return '';
    return parsed.toLocaleDateString('en-KE', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export function LibraryResourceCard({
  resource,
  onRemove,
  isRemoving = false,
  removeError = null,
}: LibraryResourceCardProps) {
  const auth = useOptionalAuth();
  const [localPending, setLocalPending] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const versionId =
    typeof resource.publishedVersion?.id === 'string' &&
    resource.publishedVersion.id.trim().length > 0
      ? resource.publishedVersion.id.trim()
      : null;

  const isContextPending = Boolean(
    versionId && auth?.pendingBookmarkIds.has(versionId),
  );
  const isBusy = isRemoving || localPending || isContextPending;
  const effectiveError = removeError ?? localError;

  const pillarLabel =
    PILLAR_DISPLAY_NAMES[resource.resourceType?.pillar] ||
    resource.resourceType?.pillar ||
    'Educational Resource';

  const versionLabel = resource.publishedVersion?.versionLabel || null;
  const publishedAtFormatted = formatDate(resource.publishedVersion?.publishedAt || null);

  const isVerified =
    resource.qualityLabel === 'VERIFIED' || Boolean(resource.quality?.isVerified);
  const isPremium = resource.qualityLabel === 'PREMIUM';
  const displayMark = resource.quality?.displayMark;

  const curriculumGrade = [resource.curriculum?.name, resource.grade?.name]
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

  const handleRemoveClick = useCallback(async () => {
    if (!versionId || isBusy || inFlightRef.current) {
      return;
    }

    inFlightRef.current = true;
    setLocalPending(true);
    setLocalError(null);

    try {
      if (onRemove) {
        await onRemove(versionId);
      } else if (auth) {
        await auth.removeResourceVersion(versionId);
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setLocalError(err.message || 'Unable to remove resource from library.');
      } else {
        setLocalError('Unable to remove resource from library. Please try again.');
      }
    } finally {
      inFlightRef.current = false;
      setLocalPending(false);
    }
  }, [auth, isBusy, onRemove, versionId]);

  return (
    <article
      data-testid="library-resource-card"
      data-version-id={versionId ?? undefined}
      aria-label={resource.title}
      className="flex flex-col justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-xs"
    >
      <div className="space-y-3">
        {/* Top metadata row: Pillar, Resource Type, Version, Quality */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-[var(--text-muted)]">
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

          {isVerified ? (
            <span
              data-testid="library-badge-verified"
              className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
            >
              <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 20 20" aria-hidden="true">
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
              data-testid="library-badge-premium"
              className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
            >
              <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 20 20" aria-hidden="true">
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
              data-testid="library-badge-standard"
              className="inline-flex items-center text-xs text-[var(--text-muted)]"
            >
              Standard
            </span>
          )}
        </div>

        {/* Canonical Title Link */}
        <h2 className="text-base font-semibold leading-snug">
          <Link
            href={resourceHref}
            className="text-[var(--text-primary)] hover:text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] rounded-xs"
          >
            {resource.title}
          </Link>
        </h2>

        {/* Optional Description */}
        {resource.description ? (
          <p className="line-clamp-2 text-sm leading-relaxed text-[var(--text-secondary)]">
            {resource.description}
          </p>
        ) : null}

        {/* CBC Context */}
        {curriculumGrade || pathwaySubject ? (
          <div className="space-y-1 text-xs text-[var(--text-secondary)]">
            {curriculumGrade ? (
              <p className="font-medium text-[var(--text-primary)]">{curriculumGrade}</p>
            ) : null}
            {pathwaySubject ? <p className="text-[var(--text-muted)]">{pathwaySubject}</p> : null}
          </div>
        ) : null}
      </div>

      {/* Footer: File Info, Publication Date & Actions */}
      <div className="mt-4 space-y-2 border-t border-[var(--border-hairline)] pt-3">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
          <div className="flex flex-wrap items-center gap-2">
            {fileInfo ? (
              <span className="font-mono-tabular font-medium text-[var(--text-secondary)]">
                {fileInfo}
              </span>
            ) : null}
            {fileInfo && publishedAtFormatted ? <span aria-hidden="true">·</span> : null}
            {publishedAtFormatted ? <span>Published {publishedAtFormatted}</span> : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {versionId ? (
              <button
                type="button"
                onClick={handleRemoveClick}
                disabled={isBusy}
                aria-busy={isBusy}
                aria-label={`Remove ${resource.title} from library`}
                data-testid="remove-from-library-button"
                data-version-id={versionId}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              >
                {isBusy ? 'Removing...' : 'Remove from Library'}
              </button>
            ) : null}

            <Link
              href={resourceHref}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-semibold whitespace-nowrap text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              View Resource <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>

        {effectiveError ? (
          <div
            role="alert"
            aria-live="assertive"
            data-testid="library-card-error"
            className="rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs font-medium text-[var(--status-error-text)]"
          >
            {effectiveError}
          </div>
        ) : null}
      </div>
    </article>
  );
}
