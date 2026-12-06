import Link from 'next/link';
import React from 'react';
import { BookmarkButton } from '@/components/library/bookmark-button';
import { SurfaceCard } from '@/components/ui/surface-card';
import type { RecommendationCardDto } from '@/lib/api/types';
import { resolveSafeRecommendationResourceHref } from '@/lib/learner/feedback-recommendations';

export interface RecommendationResourceCardProps {
  resource: RecommendationCardDto;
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

function formatPublishedDate(isoString?: string | null): string {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-KE', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export function resolveRecommendationPublishedVersionId(
  resource: Pick<RecommendationCardDto, 'publishedVersion'>,
): string | null {
  const rawId = resource.publishedVersion?.id;
  if (typeof rawId !== 'string') {
    return null;
  }
  const trimmed = rawId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function RecommendationResourceCard({
  resource,
}: RecommendationResourceCardProps) {
  const pillarLabel =
    PILLAR_DISPLAY_NAMES[resource.resourceType?.pillar] ||
    resource.resourceType?.name ||
    'Educational Resource';

  const isVerified =
    resource.qualityLabel === 'VERIFIED' || Boolean(resource.quality?.isVerified);
  const isPremium =
    resource.qualityLabel === 'PREMIUM' || Boolean(resource.quality?.isPremium);

  const curriculumGrade = [
    resource.curriculum?.name,
    resource.grade?.name,
  ]
    .filter(Boolean)
    .join(' · ');

  const subjectTopic = [
    resource.subject?.name,
    resource.topic?.name,
  ]
    .filter(Boolean)
    .join(' · ');

  const publishedAtFormatted = formatPublishedDate(
    resource.publishedVersion?.publishedAt,
  );
  const versionLabel = resource.publishedVersion?.versionLabel || null;
  const resourceHref = resolveSafeRecommendationResourceHref(resource);
  const publishedVersionId = resolveRecommendationPublishedVersionId(resource);

  return (
    <SurfaceCard
      as="article"
      padding="md"
      data-testid={`recommendation-card-${resource.id}`}
      className="flex flex-col justify-between gap-4 shadow-xs transition-shadow hover:shadow-sm"
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 text-[var(--text-muted)]">
            <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-medium text-[var(--accent-secondary)]">
              {pillarLabel}
            </span>
            {resource.resourceType?.name && resource.resourceType.name !== pillarLabel ? (
              <span className="text-[var(--text-muted)]">{resource.resourceType.name}</span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isVerified ? (
              <span
                data-testid="recommendation-badge-verified"
                className="rounded-md border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-ok-text)]"
              >
                {resource.quality?.displayMark
                  ? `${resource.quality.displayMark} Verified`
                  : 'Verified'}
              </span>
            ) : isPremium ? (
              <span
                data-testid="recommendation-badge-premium"
                className="rounded-md border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-info-text)]"
              >
                Premium
              </span>
            ) : (
              <span
                data-testid="recommendation-badge-standard"
                className="text-[11px] text-[var(--text-muted)]"
              >
                Standard
              </span>
            )}
            {versionLabel ? (
              <span className="font-mono-tabular rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                {versionLabel}
              </span>
            ) : null}
          </div>
        </div>

        <h3 className="text-base font-semibold leading-snug text-[var(--text-primary)] line-clamp-2">
          {resourceHref ? (
            <Link
              href={resourceHref}
              className="rounded-xs hover:text-[var(--status-ok-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              {resource.title}
            </Link>
          ) : (
            <span>{resource.title}</span>
          )}
        </h3>

        {resource.description ? (
          <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
            {resource.description}
          </p>
        ) : null}

        {curriculumGrade || subjectTopic ? (
          <div className="space-y-0.5 text-xs">
            {curriculumGrade ? (
              <p className="font-medium text-[var(--text-primary)]">{curriculumGrade}</p>
            ) : null}
            {subjectTopic ? (
              <p className="text-[var(--text-muted)]">{subjectTopic}</p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2.5 text-xs text-[var(--text-muted)]">
        <span className="font-mono-tabular">
          {publishedAtFormatted ? `Published ${publishedAtFormatted}` : resource.country?.name || ''}
        </span>
        <div className="flex flex-wrap items-center gap-3">
          {publishedVersionId ? (
            <BookmarkButton
              variant="card"
              resourceVersionId={publishedVersionId}
              resourceTitle={resource.title}
              fallbackPath={resourceHref ?? '/ke/resources'}
            />
          ) : null}
          {resourceHref ? (
            <Link
              href={resourceHref}
              className="inline-flex min-h-11 items-center gap-1 rounded-xs text-xs font-semibold whitespace-nowrap text-[var(--status-ok-text)] transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <span>View Resource</span>
              <span aria-hidden="true">→</span>
            </Link>
          ) : (
            <span
              data-testid={`recommendation-link-unavailable-${resource.id}`}
              className="text-[11px] text-[var(--text-muted)]"
            >
              Destination unavailable
            </span>
          )}
        </div>
      </div>
    </SurfaceCard>
  );
}
