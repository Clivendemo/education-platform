import Link from 'next/link';
import React from 'react';
import { EmptyState } from '@/components/ui/empty-state';
import { SurfaceCard } from '@/components/ui/surface-card';
import { resolveCalendarEventDetailHref } from '@/components/calendar/calendar-event-card';
import { resolveUpdateDetailHref } from '@/components/updates/update-summary-card';
import type {
  CurriculumShortcutCardDto,
  HomepageCalendarHighlightCardDto,
  HomepageResourceCardDto,
  HomepageSectionDto,
  HomepageSlotKey,
  HomepageUpdateCardDto,
} from '@/lib/api/types';

export interface SlotSectionRendererProps {
  sections: HomepageSectionDto[];
}

function formatDateDisplay(rawDate: string): string {
  try {
    const d = new Date(rawDate);
    if (Number.isNaN(d.getTime())) return rawDate;
    return d.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return rawDate;
  }
}

function getSectionCatalogueAction(
  slotKey: HomepageSlotKey,
  hasItems: boolean,
): { href: string; label: string } | null {
  if (!hasItems) return null;

  switch (slotKey) {
    case 'trending_resources':
    case 'most_downloaded_resources':
      return {
        href: '/ke/resources',
        label: 'Browse all resources',
      };
    case 'curated_resources':
      return {
        href: '/ke/resources?quality=VERIFIED',
        label: 'Browse verified resources',
      };
    case 'education_updates':
      return {
        href: '/ke/updates',
        label: 'Browse all updates',
      };
    case 'calendar_highlights':
      return {
        href: '/ke/calendar',
        label: 'Browse official calendar',
      };
    default:
      return null;
  }
}

export function ResourceCard({ item }: { item: HomepageResourceCardDto }) {
  const metaLine = [
    item.curriculum?.name,
    item.grade?.name,
    item.subject?.name,
  ]
    .filter(Boolean)
    .join(' · ');

  const normalizedSlug = typeof item.slug === 'string' ? item.slug.trim() : '';
  const resourceHref =
    normalizedSlug.length > 0
      ? `/ke/resources/${encodeURIComponent(normalizedSlug)}`
      : null;

  return (
    <SurfaceCard
      as="article"
      padding="md"
      data-testid={`resource-card-${item.id}`}
      className="flex flex-col justify-between gap-4"
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--accent-secondary)]">
            {item.resourceType.name}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {item.quality.isVerified ? (
              <span className="rounded-md bg-[var(--status-ok-bg)] border border-[var(--status-ok-border)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-ok-text)]">
                Verified
              </span>
            ) : item.quality.isPremium ? (
              <span className="rounded-md bg-[var(--status-info-bg)] border border-[var(--status-info-border)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-info-text)]">
                Premium
              </span>
            ) : null}
            <span className="font-mono-tabular rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)]">
              {item.publishedVersion.versionLabel}
            </span>
          </div>
        </div>

        <h3 className="text-base font-semibold text-[var(--text-primary)] line-clamp-2">
          {resourceHref ? (
            <Link
              href={resourceHref}
              className="rounded-xs hover:text-[var(--status-ok-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              {item.title}
            </Link>
          ) : (
            item.title
          )}
        </h3>

        {metaLine ? (
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            {metaLine}
          </p>
        ) : null}

        {item.description ? (
          <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">
            {item.description}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2 text-xs text-[var(--text-muted)]">
        <span className="font-mono-tabular">
          {formatDateDisplay(item.publishedVersion.publishedAt)}
        </span>
        {resourceHref ? (
          <Link
            href={resourceHref}
            className="inline-flex min-h-11 items-center gap-1 rounded-xs text-xs font-semibold whitespace-nowrap text-[var(--status-ok-text)] transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <span>View Resource</span>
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

export function UpdateCard({ item }: { item: HomepageUpdateCardDto }) {
  const categoryLabel = item.category?.name || 'Education Update';
  const updateHref = resolveUpdateDetailHref(item);

  return (
    <SurfaceCard
      as="article"
      padding="md"
      data-testid={`update-card-${item.id}`}
      className="flex flex-col justify-between gap-4"
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--accent-secondary)]">
            {categoryLabel}
          </span>
          <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
            {formatDateDisplay(item.publishedAt)}
          </span>
        </div>

        <h3 className="text-base font-semibold text-[var(--text-primary)] line-clamp-2">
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
        </h3>

        {item.summary ? (
          <p className="text-xs text-[var(--text-secondary)] line-clamp-3 leading-relaxed">
            {item.summary}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2 text-xs text-[var(--text-muted)]">
        <span className="font-mono-tabular">
          {item.country === null ? 'Regional Advisory' : item.country?.name || 'Summary notice'}
        </span>
        {updateHref ? (
          <Link
            href={updateHref}
            className="inline-flex min-h-11 items-center gap-1 rounded-xs text-xs font-semibold whitespace-nowrap text-[var(--status-ok-text)] transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <span>View Update</span>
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

export function CalendarCard({
  item,
}: {
  item: HomepageCalendarHighlightCardDto;
}) {
  const timeInfo = item.allDay
    ? 'All Day'
    : [item.startTime, item.endTime].filter(Boolean).join(' - ');
  const eventHref = resolveCalendarEventDetailHref(item.id, 'ke');

  return (
    <SurfaceCard
      as="article"
      padding="md"
      data-testid={`calendar-card-${item.id}`}
      className="flex flex-col justify-between gap-4"
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--accent-secondary)]">
            {item.eventType.name}
          </span>
          <span className="font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">
            {formatDateDisplay(item.startDate)}
          </span>
        </div>

        <h3 className="text-base font-semibold text-[var(--text-primary)] line-clamp-2">
          {eventHref ? (
            <Link
              href={eventHref}
              className="rounded-xs hover:text-[var(--status-ok-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              {item.title}
            </Link>
          ) : (
            item.title
          )}
        </h3>

        {item.description ? (
          <p className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
            {item.description}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2 text-xs text-[var(--text-muted)]">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span>{timeInfo || item.calendar.name}</span>
          {item.location ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{item.location}</span>
            </>
          ) : null}
        </div>
        {eventHref ? (
          <Link
            href={eventHref}
            className="inline-flex min-h-11 items-center gap-1 rounded-xs text-xs font-semibold whitespace-nowrap text-[var(--status-ok-text)] transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <span>View Event</span>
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

export function CurriculumShortcutCard({
  item,
}: {
  item: CurriculumShortcutCardDto;
}) {
  const rawSubjectIdentifier =
    typeof item.code === 'string' && item.code.trim().length > 0
      ? item.code.trim()
      : typeof item.id === 'string'
        ? item.id.trim()
        : '';

  const subjectHref =
    rawSubjectIdentifier.length > 0
      ? `/ke/resources?subject=${encodeURIComponent(rawSubjectIdentifier)}`
      : null;

  return (
    <SurfaceCard
      as="article"
      padding="md"
      data-testid={`shortcut-card-${item.id}`}
      className="flex flex-col justify-between gap-4"
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--accent-secondary)]">
            {item.curriculum.name}
          </span>
          <span className="font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">
            {item.publishedResourceCount} Published
          </span>
        </div>

        <h3 className="text-base font-semibold text-[var(--text-primary)]">
          {subjectHref ? (
            <Link
              href={subjectHref}
              className="rounded-xs hover:text-[var(--status-ok-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              {item.name}
            </Link>
          ) : (
            item.name
          )}
        </h3>

        <p className="text-xs text-[var(--text-secondary)]">
          {item.educationLevel.name} · {item.grade.name}
        </p>

        {item.description ? (
          <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">
            {item.description}
          </p>
        ) : null}
      </div>

      {subjectHref ? (
        <div className="border-t border-[var(--border-hairline)] pt-2 text-right">
          <Link
            href={subjectHref}
            className="inline-flex min-h-11 items-center gap-1 rounded-xs text-xs font-semibold whitespace-nowrap text-[var(--status-ok-text)] transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <span>Browse Subject</span>
            <span aria-hidden="true">&rarr;</span>
          </Link>
        </div>
      ) : null}
    </SurfaceCard>
  );
}

export function SlotSectionRenderer({ sections }: SlotSectionRendererProps) {
  // Enforce numerical slotOrder sequence (1..6)
  const orderedSections = [...sections].sort(
    (a, b) => a.slotOrder - b.slotOrder,
  );

  return (
    <div className="space-y-10 sm:space-y-14 lg:space-y-16">
      {orderedSections.map((section) => {
        const hasItems = section.count > 0 && section.items.length > 0;
        const sectionAction = getSectionCatalogueAction(section.slotKey, hasItems);
        const sectionId =
          section.slotKey === 'trending_resources'
            ? 'trending'
            : section.slotKey === 'education_updates'
              ? 'updates'
              : section.slotKey === 'calendar_highlights'
                ? 'calendar'
                : `slot-${section.slotKey}`;

        return (
          <section
            key={section.slotKey}
            id={sectionId}
            aria-labelledby={`heading-${section.slotKey}`}
            data-testid={`slot-section-${section.slotKey}`}
            className="space-y-6"
          >
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
              <div className="max-w-2xl space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    id={`heading-${section.slotKey}`}
                    className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl"
                  >
                    {section.title}
                  </h2>
                  <span className="font-mono-tabular rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-semibold text-[var(--text-secondary)]">
                    {section.count}
                  </span>
                </div>
                {section.subtitle ? (
                  <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                    {section.subtitle}
                  </p>
                ) : null}
              </div>

              {sectionAction ? (
                <Link
                  href={sectionAction.href}
                  data-testid={`slot-action-${section.slotKey}`}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xs text-sm font-semibold whitespace-nowrap shrink-0 text-[var(--status-ok-text)] transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  <span>{sectionAction.label}</span>
                  <span aria-hidden="true">&rarr;</span>
                </Link>
              ) : null}
            </div>

            {!hasItems ? (
              <EmptyState
                title={`No ${section.title.toLowerCase()} currently available`}
                description="Materials for this section are being reviewed and catalogued. They will appear automatically as they are verified."
              />
            ) : (
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {section.items.map((item) => {
                  switch (section.entityType) {
                    case 'RESOURCE':
                      return (
                        <ResourceCard
                          key={item.id}
                          item={item as HomepageResourceCardDto}
                        />
                      );
                    case 'UPDATE':
                      return (
                        <UpdateCard
                          key={item.id}
                          item={item as HomepageUpdateCardDto}
                        />
                      );
                    case 'CALENDAR_EVENT':
                      return (
                        <CalendarCard
                          key={item.id}
                          item={item as HomepageCalendarHighlightCardDto}
                        />
                      );
                    case 'SUBJECT':
                      return (
                        <CurriculumShortcutCard
                          key={item.id}
                          item={item as CurriculumShortcutCardDto}
                        />
                      );
                    default:
                      return null;
                  }
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
