import Link from 'next/link';
import React from 'react';
import { SurfaceCard } from '@/components/ui/surface-card';
import type { OfficialCalendarEventItemDto } from '@/lib/api/types';

export type CalendarPortalViewMode = 'list' | 'month';

export const CALENDAR_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function buildCalendarPortalHref(options: {
  country?: string;
  academicYear?: string;
  month?: string;
  level?: string;
  eventType?: string;
  includeShared?: boolean;
  view?: CalendarPortalViewMode;
}): string {
  const countryPrefix = (options.country || 'ke').trim().toLowerCase() || 'ke';
  const params = new URLSearchParams();

  if (options.academicYear && options.academicYear.trim().length > 0) {
    params.set('year', options.academicYear.trim());
  }
  if (options.month && options.month.trim().length > 0) {
    params.set('month', options.month.trim());
  }
  if (options.level && options.level.trim().length > 0) {
    params.set('level', options.level.trim());
  }
  if (options.eventType && options.eventType.trim().length > 0) {
    params.set('type', options.eventType.trim());
  }
  if (options.includeShared === false) {
    params.set('includeShared', 'false');
  }
  if (options.view && options.view !== 'list') {
    params.set('view', options.view);
  }

  const qs = params.toString();
  return `/${countryPrefix}/calendar${qs ? `?${qs}` : ''}`;
}

const SAFE_COUNTRY_PREFIX_REGEX = /^[a-z0-9-]+$/;

const UTC_DATE_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const UTC_DAY_MONTH_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

export function parseIsoCalendarDateUtc(rawDate: string | null | undefined): Date | null {
  if (typeof rawDate !== 'string') {
    return null;
  }
  const trimmed = rawDate.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return null;
  }
  const [yearStr, monthStr, dayStr] = trimmed.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return parsed;
}

export function formatCalendarDateRange(
  startDate: string,
  endDate?: string | null,
): string {
  const start = parseIsoCalendarDateUtc(startDate);
  if (!start) {
    return startDate;
  }

  if (!endDate || endDate.trim() === '' || endDate.trim() === startDate.trim()) {
    return UTC_DATE_FORMATTER.format(start);
  }

  const end = parseIsoCalendarDateUtc(endDate);
  if (!end) {
    return UTC_DATE_FORMATTER.format(start);
  }

  if (start.getUTCFullYear() === end.getUTCFullYear()) {
    return `${UTC_DAY_MONTH_FORMATTER.format(start)} – ${UTC_DATE_FORMATTER.format(end)}`;
  }

  return `${UTC_DATE_FORMATTER.format(start)} – ${UTC_DATE_FORMATTER.format(end)}`;
}

export function formatCalendarTimeRange(
  allDay: boolean,
  startTime?: string | null,
  endTime?: string | null,
): string {
  if (allDay) {
    return 'All day';
  }
  const normalizeTime = (value: string | null | undefined): string => {
    if (!value) return '';
    const trimmed = value.trim();
    const match = /^(\d{2}:\d{2})/.exec(trimmed);
    return match ? match[1] : trimmed;
  };
  const start = normalizeTime(startTime);
  const end = normalizeTime(endTime);
  if (start && end) {
    return `${start} – ${end}`;
  }
  return start || end || 'Scheduled time';
}

export function resolveCalendarEventDetailHref(
  eventId: string | null | undefined,
  country = 'ke',
): string | null {
  if (typeof eventId !== 'string') {
    return null;
  }
  const cleanId = eventId.trim();
  if (cleanId.length === 0 || cleanId.includes('/') || cleanId.includes('\\')) {
    return null;
  }
  const cleanCountry = country.trim().toLowerCase();
  if (!SAFE_COUNTRY_PREFIX_REGEX.test(cleanCountry)) {
    return null;
  }
  return `/${cleanCountry}/calendar/${encodeURIComponent(cleanId)}`;
}

export function isSharedCoCurricularEvent(
  item: Pick<OfficialCalendarEventItemDto, 'educationLevelId'>,
): boolean {
  return !item.educationLevelId;
}

export interface CalendarEventCardProps {
  item: OfficialCalendarEventItemDto;
  country?: string;
  headingLevel?: 'h2' | 'h3';
}

export function CalendarEventCard({
  item,
  country = 'ke',
  headingLevel = 'h2',
}: CalendarEventCardProps) {
  const eventHref = resolveCalendarEventDetailHref(item.id, country);
  const dateLabel = formatCalendarDateRange(item.startDate, item.endDate);
  const timeLabel = formatCalendarTimeRange(item.allDay, item.startTime, item.endTime);
  const isShared = isSharedCoCurricularEvent(item);
  const scopeLabel = isShared
    ? 'All Education Levels · Shared Co-Curricular'
    : item.educationLevelName || 'National Academic Schedule';
  const HeadingTag = headingLevel;

  return (
    <SurfaceCard
      as="article"
      padding="md"
      data-testid={`calendar-event-card-${item.id}`}
      className="flex flex-col justify-between gap-4"
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 text-[var(--text-secondary)]">
            <span className="font-semibold text-[var(--accent-secondary)]">
              {item.eventTypeName}
            </span>
            <span aria-hidden="true">·</span>
            <span>{isShared ? 'Co-Curricular Activity' : 'Official Academic Date'}</span>
          </div>
          <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
            {dateLabel}
          </span>
        </div>

        <HeadingTag className="text-base font-semibold text-[var(--text-primary)] line-clamp-2">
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
        </HeadingTag>

        <p className="text-xs font-medium text-[var(--text-secondary)]">
          <span>{scopeLabel}</span>
          {item.academicYear ? (
            <>
              <span aria-hidden="true"> · </span>
              <span className="font-mono-tabular">{item.academicYear}</span>
            </>
          ) : null}
        </p>

        {item.description ? (
          <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">
            {item.description}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2 text-xs text-[var(--text-muted)]">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="font-mono-tabular">{timeLabel}</span>
          {item.location ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[200px]">{item.location}</span>
            </>
          ) : null}
        </div>
        {eventHref ? (
          <Link
            href={eventHref}
            className="inline-flex min-h-11 items-center gap-1 rounded-xs text-xs font-semibold whitespace-nowrap shrink-0 text-[var(--status-ok-text)] transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <span>View Details</span>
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
