import Link from 'next/link';
import React from 'react';
import { SurfaceCard } from '@/components/ui/surface-card';
import type { OfficialCalendarEventDetailDto } from '@/lib/api/types';
import {
  buildCalendarPortalHref,
  formatCalendarDateRange,
  formatCalendarTimeRange,
  isSharedCoCurricularEvent,
} from './calendar-event-card';

export interface CalendarEventDetailViewProps {
  event: OfficialCalendarEventDetailDto;
  country?: string;
}

export function splitCalendarDescriptionParagraphs(description: string): string[] {
  return description
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

export function CalendarEventDetailView({
  event,
  country = 'ke',
}: CalendarEventDetailViewProps) {
  const countryPrefix =
    event.country?.urlPrefix?.trim().toLowerCase() || country.trim().toLowerCase() || 'ke';
  const calendarPortalHref = buildCalendarPortalHref({
    country: countryPrefix,
    academicYear: event.academicYear || undefined,
  });
  const isShared = isSharedCoCurricularEvent(event);
  const scopeLabel = isShared
    ? 'All Education Levels (Shared Co-Curricular)'
    : event.educationLevelName || 'National Academic Schedule';
  const dateRange = formatCalendarDateRange(event.startDate, event.endDate);
  const timeRange = formatCalendarTimeRange(event.allDay, event.startTime, event.endTime);
  const paragraphs = splitCalendarDescriptionParagraphs(event.description || '');

  const levelHref =
    !isShared && event.educationLevelSlug
      ? buildCalendarPortalHref({
          country: countryPrefix,
          academicYear: event.academicYear || undefined,
          level: event.educationLevelSlug,
        })
      : null;

  const eventTypeHref = buildCalendarPortalHref({
    country: countryPrefix,
    academicYear: event.academicYear || undefined,
    eventType: event.eventTypeSlug,
  });

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      {/* Breadcrumb Navigation */}
      <nav aria-label="Breadcrumb" className="text-xs text-[var(--text-muted)]">
        <ol role="list" className="flex flex-wrap items-center gap-1.5">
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
              href={calendarPortalHref}
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              Academic Calendar
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li
            aria-current="page"
            className="truncate max-w-[240px] sm:max-w-md font-semibold text-[var(--text-primary)]"
          >
            {event.title}
          </li>
        </ol>
      </nav>

      {/* Main Event Detail */}
      <article className="space-y-6">
        <header>
          <SurfaceCard as="div" padding="lg" className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-[var(--text-secondary)]">
                <span className="font-semibold text-[var(--accent-secondary)]">
                  {event.eventTypeName}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {isShared ? 'Shared National Co-Curricular' : 'Official National Calendar'}
                </span>
                <span aria-hidden="true">·</span>
                <span>Read-only</span>
              </div>
              {event.academicYear ? (
                <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                  Academic Year {event.academicYear}
                </span>
              ) : null}
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl text-balance">
              {event.title}
            </h1>

            <dl className="grid grid-cols-1 gap-4 border-t border-[var(--border-hairline)] pt-5 sm:grid-cols-2">
              <div className="space-y-1">
                <dt className="text-xs font-medium text-[var(--text-muted)]">Dates</dt>
                <dd className="font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">
                  {dateRange}
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-xs font-medium text-[var(--text-muted)]">Schedule</dt>
                <dd className="font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">
                  {timeRange}
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-xs font-medium text-[var(--text-muted)]">
                  Education Scope
                </dt>
                <dd className="text-sm font-medium text-[var(--text-primary)]">
                  {scopeLabel}
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-xs font-medium text-[var(--text-muted)]">
                  Location / Venue
                </dt>
                <dd className="text-sm font-medium text-[var(--text-primary)]">
                  {event.location || 'National / Venue to be confirmed'}
                </dd>
              </div>
            </dl>
          </SurfaceCard>
        </header>

        {/* Safe Plain-Text Event Description */}
        <SurfaceCard padding="lg" data-testid="calendar-event-description" className="space-y-4">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Official Schedule Details
          </h2>
          {paragraphs.length > 0 ? (
            paragraphs.map((paragraph, pIdx) => {
              const lines = paragraph.split(/\r?\n/);
              return (
                <p
                  key={pIdx}
                  className="text-sm sm:text-base leading-relaxed text-[var(--text-primary)]"
                >
                  {lines.map((line, lIdx) => (
                    <React.Fragment key={lIdx}>
                      {lIdx > 0 ? <br /> : null}
                      {line}
                    </React.Fragment>
                  ))}
                </p>
              );
            })
          ) : (
            <p className="text-sm text-[var(--text-muted)]">
              No additional circular notes were provided for this official event.
            </p>
          )}
        </SurfaceCard>

        {/* Calendar Provenance */}
        <SurfaceCard padding="md" className="space-y-3 bg-[var(--bg-subtle)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Calendar Source
            </h2>
            <span className="text-xs text-[var(--text-secondary)]">
              {event.country?.name || 'Kenya'}
              {event.curriculumName ? ` · ${event.curriculumName}` : ''}
            </span>
          </div>
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {event.calendar.name}
          </p>
          {event.calendar.description ? (
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {event.calendar.description}
            </p>
          ) : null}
        </SurfaceCard>
      </article>

      {/* Related Filters & Back Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-hairline)] pt-4 text-sm">
        <Link
          href={calendarPortalHref}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xs font-semibold text-[var(--status-ok-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          <span aria-hidden="true">&larr;</span>
          <span>Back to Academic Calendar</span>
        </Link>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          {levelHref ? (
            <Link
              href={levelHref}
              className="inline-flex min-h-11 items-center font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              All {event.educationLevelName} dates
            </Link>
          ) : null}
          <Link
            href={eventTypeHref}
            className="inline-flex min-h-11 items-center font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            All {event.eventTypeName} events
          </Link>
        </div>
      </div>
    </div>
  );
}
