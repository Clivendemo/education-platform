import React from 'react';
import Link from 'next/link';
import type { CatalogueResourceDetailDto } from '@/lib/api/types';
import { resolveResourcePricingDisplay } from '@/lib/api/commerce-format';
import { BookmarkButton } from '@/components/library/bookmark-button';
import { ResourceRecommendationsSection } from '@/components/recommendations/resource-recommendations-section';
import { ResourceFeedbackPanel } from './resource-feedback-panel';
import { ResourceFileDownloadList } from './resource-file-download-list';

export interface ResourceDetailShellProps {
  resource: CatalogueResourceDetailDto;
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

export function ResourceDetailShell({ resource }: ResourceDetailShellProps) {
  const countryPrefix = resource.country?.urlPrefix || 'ke';
  const pillarLabel =
    PILLAR_DISPLAY_NAMES[resource.resourceType?.pillar] ||
    resource.resourceType?.pillar ||
    'Educational Resource';

  const publishedDateFormatted = formatDate(
    resource.publishedVersion?.publishedAt || null,
  );

  const isVerified =
    resource.qualityLabel === 'VERIFIED' || Boolean(resource.quality?.isVerified);
  const isPremium = resource.qualityLabel === 'PREMIUM';
  const displayMark = resource.quality?.displayMark;
  const pricing = resolveResourcePricingDisplay({
    resourceId: resource.id,
    resourceSlug: resource.slug,
    countryCode: countryPrefix,
    commerce: resource.commerce,
    qualityLabel: resource.qualityLabel,
  });

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      {/* Breadcrumb Navigation */}
      <nav aria-label="Breadcrumb" className="text-xs text-[var(--text-muted)]">
        <ol role="list" className="flex items-center gap-1.5 flex-wrap">
          <li>
            <Link
              href={`/${countryPrefix}`}
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              Home
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link
              href={`/${countryPrefix}/resources`}
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              Resources
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link
              href={`/${countryPrefix}/resources?pillar=${resource.resourceType?.pillar}`}
              className="hover:text-[var(--text-primary)] transition-colors font-medium text-[var(--text-secondary)]"
            >
              {pillarLabel}
            </Link>
          </li>
          {resource.grade ? (
            <>
              <li aria-hidden="true">/</li>
              <li>
                <Link
                  href={`/${countryPrefix}/resources?grade=${resource.grade.code || resource.grade.name}`}
                  className="hover:text-[var(--text-primary)] transition-colors"
                >
                  {resource.grade.name}
                </Link>
              </li>
            </>
          ) : null}
          <li aria-hidden="true">/</li>
          <li
            aria-current="page"
            className="truncate max-w-[200px] sm:max-w-xs font-semibold text-[var(--text-primary)]"
          >
            {resource.title}
          </li>
        </ol>
      </nav>

      {/* Main Header Card */}
      <header className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          {/* Pillar & Type Badge */}
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center rounded-lg border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-2.5 py-1 font-semibold text-[var(--status-ok-text)]">
              {pillarLabel}
            </span>
            {resource.resourceType?.name && resource.resourceType.name !== pillarLabel ? (
              <span className="text-[var(--text-muted)]">
                / {resource.resourceType.name}
              </span>
            ) : null}
          </div>

          {/* Quality Classification Badge */}
          <div className="flex items-center gap-2">
            {isVerified ? (
              <span
                data-testid="badge-verified"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1 font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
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
                <span>{displayMark || 'Verified Educational Quality'}</span>
              </span>
            ) : isPremium ? (
              <span
                data-testid="badge-premium"
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-1 font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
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
                <span>{displayMark || 'Premium Resource'}</span>
              </span>
            ) : (
              <span
                data-testid="badge-standard"
                className="inline-flex items-center rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] px-2.5 py-1 text-[var(--text-muted)]"
              >
                Standard Content
              </span>
            )}
          </div>
        </div>

        {/* Title & Header Actions */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)] leading-tight">
            {resource.title}
          </h1>

          {resource.publishedVersion?.id ? (
            <div className="shrink-0">
              <BookmarkButton
                variant="detail"
                resourceVersionId={resource.publishedVersion.id}
                resourceTitle={resource.title}
                fallbackPath={`/${countryPrefix}/resources/${resource.slug}`}
              />
            </div>
          ) : null}
        </div>

        {/* Version & Date Metadata */}
        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)] border-t border-[var(--border-hairline)] pt-4">
          {resource.publishedVersion?.versionLabel ? (
            <div className="flex items-center gap-1 font-mono-tabular">
              <span className="font-semibold text-[var(--text-secondary)]">Version:</span>
              <span>{resource.publishedVersion.versionLabel}</span>
            </div>
          ) : null}

          {publishedDateFormatted ? (
            <>
              <span aria-hidden="true">·</span>
              <div>
                <span>Published on {publishedDateFormatted}</span>
              </div>
            </>
          ) : null}

          {resource.country?.name ? (
            <>
              <span aria-hidden="true">·</span>
              <div className="flex items-center gap-1">
                <span>Country:</span>
                <span className="font-medium text-[var(--text-secondary)]">
                  {resource.country.name} ({resource.country.isoCode})
                </span>
              </div>
            </>
          ) : null}
        </div>
      </header>

      {/* Grid: Details & CBC Taxonomy Deck */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Main Content Column */}
        <div className="lg:col-span-2 space-y-8">
          {/* Description Section */}
          <section aria-labelledby="overview-heading" className="space-y-3">
            <h2
              id="overview-heading"
              className="text-lg font-semibold text-[var(--text-primary)]"
            >
              Overview & Context
            </h2>
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)] leading-relaxed space-y-3">
              {resource.description ? (
                <p className="whitespace-pre-line">{resource.description}</p>
              ) : (
                <p className="italic text-[var(--text-muted)]">
                  No detailed description has been provided for this educational resource.
                </p>
              )}

              {resource.sourceName || resource.sourceReference ? (
                <div className="border-t border-[var(--border-hairline)] pt-3 text-xs text-[var(--text-muted)] flex flex-wrap gap-4">
                  {resource.sourceName ? (
                    <div>
                      <span className="font-semibold text-[var(--text-secondary)]">Source: </span>
                      <span>{resource.sourceName}</span>
                    </div>
                  ) : null}
                  {resource.sourceReference ? (
                    <div>
                      <span className="font-semibold text-[var(--text-secondary)]">Reference: </span>
                      <span className="font-mono">{resource.sourceReference}</span>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </section>

          {/* Public Pricing & Purchase Entry Panel (user-agnostic SSR safe) */}
          {pricing.kind === 'PAID_AVAILABLE' && pricing.formattedPrice && pricing.checkoutHref ? (
            <section
              aria-labelledby="resource-access-heading"
              data-testid="resource-pricing-panel"
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 shadow-xs flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-1">
                <p
                  id="resource-access-heading"
                  className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]"
                >
                  Paid Curriculum Resource
                </p>
                <div className="flex items-baseline gap-2">
                  <span
                    data-testid="resource-detail-price"
                    className="font-mono-tabular text-2xl font-bold text-[var(--text-primary)]"
                  >
                    {pricing.formattedPrice}
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    One-time M-Pesa purchase
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Unlocks direct download access to all files attached to this resource.
                </p>
              </div>
              <Link
                href={pricing.checkoutHref}
                data-testid="buy-with-mpesa-link"
                className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-primary)] px-5 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] shadow-xs transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Buy with M-Pesa
              </Link>
            </section>
          ) : pricing.kind === 'PAID_UNAVAILABLE' ? (
            <section
              aria-labelledby="resource-access-heading"
              data-testid="resource-pricing-panel"
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-sm space-y-1"
            >
              <p
                id="resource-access-heading"
                className="font-semibold text-[var(--text-primary)]"
              >
                Purchase currently unavailable
              </p>
              <p
                data-testid="purchase-unavailable-notice"
                className="text-xs text-[var(--text-secondary)]"
              >
                This premium resource does not have an active purchasable offer at the moment.
                If you already own an active entitlement, you can download directly below after signing in.
              </p>
            </section>
          ) : pricing.kind === 'FREE' ? (
            <div
              data-testid="resource-pricing-panel"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-3 text-xs"
            >
              <span
                data-testid="resource-detail-price"
                className="font-semibold text-emerald-700 dark:text-emerald-300"
              >
                Free Educational Resource
              </span>
              <span className="text-[var(--text-muted)]">
                Available for immediate download below
              </span>
            </div>
          ) : null}

          {/* Download Deck */}
          <ResourceFileDownloadList
            resourceId={resource.id}
            qualityLabel={resource.qualityLabel}
            files={resource.files}
            primaryFile={resource.primaryFile}
            commerce={resource.commerce}
            resourceSlug={resource.slug}
            countryPrefix={countryPrefix}
          />

          {/* Structured Quality Feedback */}
          <ResourceFeedbackPanel
            resourceId={resource.id}
            resourceVersionId={resource.publishedVersion?.id ?? null}
          />
        </div>

        {/* Sidebar: CBC Curriculum & Taxonomy Metadata */}
        <aside aria-label="Curriculum Details" className="space-y-6">
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Curriculum Metadata
            </h3>

            <dl className="space-y-3 text-xs">
              {resource.curriculum?.name ? (
                <div>
                  <dt className="text-[var(--text-muted)]">Curriculum</dt>
                  <dd className="font-medium text-[var(--text-primary)] mt-0.5">
                    {resource.curriculum.name}
                  </dd>
                </div>
              ) : null}

              {resource.educationLevel?.name ? (
                <div>
                  <dt className="text-[var(--text-muted)]">Education Level</dt>
                  <dd className="font-medium text-[var(--text-primary)] mt-0.5">
                    {resource.educationLevel.name}
                  </dd>
                </div>
              ) : null}

              {resource.grade?.name ? (
                <div>
                  <dt className="text-[var(--text-muted)]">Grade / Class</dt>
                  <dd className="font-medium text-[var(--text-primary)] mt-0.5">
                    {resource.grade.name}
                  </dd>
                </div>
              ) : null}

              {resource.pathway?.name ? (
                <div>
                  <dt className="text-[var(--text-muted)]">CBC Pathway</dt>
                  <dd className="font-medium text-[var(--text-primary)] mt-0.5">
                    {resource.pathway.name}
                  </dd>
                </div>
              ) : null}

              {resource.subject?.name ? (
                <div>
                  <dt className="text-[var(--text-muted)]">Subject</dt>
                  <dd className="font-medium text-[var(--text-primary)] mt-0.5">
                    {resource.subject.name}
                  </dd>
                </div>
              ) : null}

              {resource.topic?.name ? (
                <div>
                  <dt className="text-[var(--text-muted)]">Topic</dt>
                  <dd className="font-medium text-[var(--text-primary)] mt-0.5">
                    {resource.topic.name}
                  </dd>
                </div>
              ) : null}

              {resource.academicYear ? (
                <div>
                  <dt className="text-[var(--text-muted)]">Academic Year</dt>
                  <dd className="font-mono-tabular font-medium text-[var(--text-primary)] mt-0.5">
                    {resource.academicYear}
                  </dd>
                </div>
              ) : null}

              {resource.term ? (
                <div>
                  <dt className="text-[var(--text-muted)]">Term</dt>
                  <dd className="font-medium text-[var(--text-primary)] mt-0.5">
                    Term {resource.term}
                  </dd>
                </div>
              ) : null}

              {resource.school?.name ? (
                <div>
                  <dt className="text-[var(--text-muted)]">School Origin</dt>
                  <dd className="font-medium text-[var(--text-primary)] mt-0.5">
                    {resource.school.name}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>

          {/* Quality Provenance Box */}
          {isVerified && resource.quality?.verifiedAt ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-5 text-xs text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200 space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                <span aria-hidden="true">✓</span>
                <span>Verified Quality Stamp</span>
              </div>
              <p className="text-[11px] leading-relaxed">
                This resource was audited and verified against the official CBC curriculum standard on{' '}
                {formatDate(resource.quality.verifiedAt)}.
              </p>
            </div>
          ) : isPremium ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
                <span aria-hidden="true">⭐</span>
                <span>Premium Content Tier</span>
              </div>
              <p className="text-[11px] leading-relaxed">
                {pricing.kind === 'PAID_AVAILABLE' && pricing.formattedPrice
                  ? `Available via M-Pesa checkout (${pricing.formattedPrice}). Access is verified automatically at download time.`
                  : 'Premium curriculum resource. Access is verified automatically at download time.'}
              </p>
            </div>
          ) : null}
        </aside>
      </div>

      {/* Resource-Anchored Recommendations */}
      <ResourceRecommendationsSection
        resourceId={resource.id}
        countryPrefix={countryPrefix}
      />
    </div>
  );
}
