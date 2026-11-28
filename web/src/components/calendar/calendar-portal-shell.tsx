'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React from 'react';
import { EmptyState } from '@/components/ui/empty-state';
import { StatusNotice } from '@/components/ui/status-notice';
import { SurfaceCard } from '@/components/ui/surface-card';
import { useOptionalAuth } from '@/lib/auth/auth-context';
import type {
  CalendarEventTypeDto,
  OfficialCalendarEventItemDto,
  OfficialCalendarResponseDto,
} from '@/lib/api/types';
import {
  buildCalendarPortalHref,
  CALENDAR_MONTH_NAMES,
  CalendarEventCard,
  type CalendarPortalViewMode,
  isSharedCoCurricularEvent,
  parseIsoCalendarDateUtc,
  resolveCalendarEventDetailHref,
} from './calendar-event-card';

export {
  buildCalendarPortalHref,
  CALENDAR_MONTH_NAMES,
  type CalendarPortalViewMode,
};

export interface CalendarEducationLevelOption {
  slug: string;
  name: string;
}

export interface CalendarPortalShellProps {
  country?: string;
  initialData: OfficialCalendarResponseDto;
  eventTypes: CalendarEventTypeDto[];
  educationLevels: CalendarEducationLevelOption[];
  availableYears: string[];
  academicYear: string;
  selectedMonth: string; // '' or '1'..'12'
  selectedLevel: string;
  selectedEventType: string;
  includeShared: boolean;
  viewMode: CalendarPortalViewMode;
  hasError?: boolean;
}

const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function getMonthKeyFromEvent(event: OfficialCalendarEventItemDto): string {
  const parsed = parseIsoCalendarDateUtc(event.startDate);
  if (!parsed) return 'other';
  const y = parsed.getUTCFullYear();
  const m = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function formatMonthHeading(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return 'Scheduled Dates';
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const label = CALENDAR_MONTH_NAMES[monthIdx] ?? match[2];
  return `${label} ${year}`;
}

interface MonthGridCell {
  isoDate: string;
  dayNumber: number;
  isCurrentMonth: boolean;
  events: OfficialCalendarEventItemDto[];
}

function buildMonthGridCells(
  year: number,
  monthOneBased: number,
  events: OfficialCalendarEventItemDto[],
): MonthGridCell[] {
  const firstOfMonth = new Date(Date.UTC(year, monthOneBased - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, monthOneBased, 0)).getUTCDate();
  // Convert JS getUTCDay() (0=Sun..6=Sat) to Monday-first offset (0=Mon..6=Sun)
  const leadingEmptyDays = (firstOfMonth.getUTCDay() + 6) % 7;

  const cells: MonthGridCell[] = [];
  const totalCells = Math.ceil((leadingEmptyDays + daysInMonth) / 7) * 7;

  for (let idx = 0; idx < totalCells; idx += 1) {
    const dayOffset = idx - leadingEmptyDays + 1;
    const cellDate = new Date(Date.UTC(year, monthOneBased - 1, dayOffset));
    const cellYear = cellDate.getUTCFullYear();
    const cellMonth = cellDate.getUTCMonth() + 1;
    const cellDay = cellDate.getUTCDate();
    const isoDate = `${cellYear}-${String(cellMonth).padStart(2, '0')}-${String(cellDay).padStart(2, '0')}`;
    const isCurrentMonth = cellYear === year && cellMonth === monthOneBased;

    const matchingEvents = isCurrentMonth
      ? events.filter((ev) => {
          const evEnd = ev.endDate && ev.endDate.trim().length > 0 ? ev.endDate : ev.startDate;
          return ev.startDate <= isoDate && evEnd >= isoDate;
        })
      : [];

    cells.push({
      isoDate,
      dayNumber: cellDay,
      isCurrentMonth,
      events: matchingEvents,
    });
  }

  return cells;
}

export function CalendarPortalShell({
  country = 'ke',
  initialData,
  eventTypes,
  educationLevels,
  availableYears,
  academicYear,
  selectedMonth,
  selectedLevel,
  selectedEventType,
  includeShared,
  viewMode,
  hasError = false,
}: CalendarPortalShellProps) {
  const router = useRouter();
  const auth = useOptionalAuth();
  const personalCalendarHref = auth?.isAuthenticated
    ? '/dashboard/calendar'
    : `/${country}/calendar/personal`;
  const events = initialData.events ?? [];

  const academicEventsCount = events.filter((ev) => !isSharedCoCurricularEvent(ev)).length;
  const sharedEventsCount = events.filter((ev) => isSharedCoCurricularEvent(ev)).length;

  const activeLevelObj = educationLevels.find((lvl) => lvl.slug === selectedLevel);
  const activeTypeObj = eventTypes.find((et) => et.slug === selectedEventType);

  const hasActiveFilters =
    Boolean(selectedMonth.trim()) ||
    Boolean(selectedLevel.trim()) ||
    Boolean(selectedEventType.trim()) ||
    !includeShared;

  const applyFilters = (next: {
    academicYear?: string;
    month?: string;
    level?: string;
    eventType?: string;
    includeShared?: boolean;
    view?: CalendarPortalViewMode;
  }) => {
    const href = buildCalendarPortalHref({
      country,
      academicYear: next.academicYear !== undefined ? next.academicYear : academicYear,
      month: next.month !== undefined ? next.month : selectedMonth,
      level: next.level !== undefined ? next.level : selectedLevel,
      eventType: next.eventType !== undefined ? next.eventType : selectedEventType,
      includeShared:
        next.includeShared !== undefined ? next.includeShared : includeShared,
      view: next.view !== undefined ? next.view : viewMode,
    });
    router.push(href);
  };

  // Resolve numeric grid year and month when in month grid mode
  const numericYear =
    /^\d{4}$/.test(academicYear) ? Number(academicYear) : 2027;
  const parsedSelectedMonth =
    selectedMonth && /^\d{1,2}$/.test(selectedMonth)
      ? Math.min(12, Math.max(1, Number(selectedMonth)))
      : null;

  const activeGridMonth =
    parsedSelectedMonth ??
    (() => {
      const firstEv = events[0];
      const parsed = firstEv ? parseIsoCalendarDateUtc(firstEv.startDate) : null;
      return parsed ? parsed.getUTCMonth() + 1 : 1;
    })();

  const prevMonthTarget =
    activeGridMonth === 1
      ? { year: String(numericYear - 1), month: '12' }
      : { year: String(numericYear), month: String(activeGridMonth - 1) };
  const nextMonthTarget =
    activeGridMonth === 12
      ? { year: String(numericYear + 1), month: '1' }
      : { year: String(numericYear), month: String(activeGridMonth + 1) };

  const gridCells =
    viewMode === 'month'
      ? buildMonthGridCells(numericYear, activeGridMonth, events)
      : [];

  const gridMonthPrefix = `${numericYear}-${String(activeGridMonth).padStart(2, '0')}`;
  const agendaEvents =
    viewMode === 'month' && !parsedSelectedMonth
      ? events.filter((ev) => {
          const monthStart = `${gridMonthPrefix}-01`;
          const lastDay = new Date(Date.UTC(numericYear, activeGridMonth, 0)).getUTCDate();
          const monthEnd = `${gridMonthPrefix}-${String(lastDay).padStart(2, '0')}`;
          const evEnd = ev.endDate && ev.endDate.trim().length > 0 ? ev.endDate : ev.startDate;
          return ev.startDate <= monthEnd && evEnd >= monthStart;
        })
      : events;

  // Group events by start month for structured chronological list rendering
  const groupedEvents: Array<{ monthKey: string; label: string; items: OfficialCalendarEventItemDto[] }> = [];
  const groupMap = new Map<string, OfficialCalendarEventItemDto[]>();
  for (const ev of agendaEvents) {
    const key = getMonthKeyFromEvent(ev);
    const list = groupMap.get(key) ?? [];
    list.push(ev);
    groupMap.set(key, list);
  }
  for (const [monthKey, items] of groupMap.entries()) {
    groupedEvents.push({
      monthKey,
      label: formatMonthHeading(monthKey),
      items,
    });
  }

  return (
    <div className="space-y-8">
      {/* Header & Controls */}
      <header className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8 space-y-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="max-w-3xl space-y-2">
            <p className="text-xs font-semibold tracking-wide text-[var(--accent-secondary)]">
              ElimuPin Kenya · Official Ministry of Education Calendar
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl text-balance">
              Kenya {academicYear !== 'all' ? `${academicYear} ` : ''}Academic Calendar
            </h1>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              Official Kenyan term dates, half-term breaks, school holidays, national examinations,
              and national co-curricular schedules. Publicly accessible with read-only official records.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link
              href={personalCalendarHref}
              className="inline-flex min-h-11 items-center rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Personal Calendar
            </Link>
            <Link
              href={`/${country}/updates`}
              className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-4 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-canvas)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Education Updates
            </Link>
          </div>
        </div>

        {/* Filter Bar & View Switcher */}
        <div className="grid grid-cols-1 gap-4 border-t border-[var(--border-hairline)] pt-5 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
          <div className="flex flex-col gap-1.5 lg:col-span-2">
            <label
              htmlFor="calendar-year-filter"
              className="text-xs font-semibold text-[var(--text-primary)]"
            >
              Academic Year
            </label>
            <select
              id="calendar-year-filter"
              aria-label="Filter by academic year"
              value={academicYear}
              onChange={(e) => applyFilters({ academicYear: e.target.value })}
              className="min-h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm font-mono-tabular text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
              <option value="all">All years</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5 lg:col-span-2">
            <label
              htmlFor="calendar-month-filter"
              className="text-xs font-semibold text-[var(--text-primary)]"
            >
              Month
            </label>
            <select
              id="calendar-month-filter"
              aria-label="Filter by month"
              value={selectedMonth}
              onChange={(e) => applyFilters({ month: e.target.value })}
              className="min-h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All months</option>
              {CALENDAR_MONTH_NAMES.map((monthName, idx) => (
                <option key={monthName} value={String(idx + 1)}>
                  {monthName}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5 lg:col-span-3">
            <label
              htmlFor="calendar-level-filter"
              className="text-xs font-semibold text-[var(--text-primary)]"
            >
              Education Level
            </label>
            <select
              id="calendar-level-filter"
              aria-label="Filter by education level"
              value={selectedLevel}
              onChange={(e) => applyFilters({ level: e.target.value })}
              className="min-h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All education levels</option>
              {educationLevels.map((lvl) => (
                <option key={lvl.slug} value={lvl.slug}>
                  {lvl.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5 lg:col-span-3">
            <label
              htmlFor="calendar-type-filter"
              className="text-xs font-semibold text-[var(--text-primary)]"
            >
              Event Category
            </label>
            <select
              id="calendar-type-filter"
              aria-label="Filter by event category"
              value={selectedEventType}
              onChange={(e) => applyFilters({ eventType: e.target.value })}
              className="min-h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All categories</option>
              {eventTypes.map((et) => (
                <option key={et.id} value={et.slug}>
                  {et.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5 lg:col-span-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Layout View
            </span>
            <div
              role="group"
              aria-label="Calendar layout view"
              className="flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'list'}
                onClick={() => applyFilters({ view: 'list' })}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                  viewMode === 'list'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Schedule
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'month'}
                onClick={() => applyFilters({ view: 'month' })}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                  viewMode === 'month'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Month Grid
              </button>
            </div>
          </div>
        </div>

        {/* Scope & Co-Curricular Toggle Row */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-hairline)] pt-4 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[var(--text-secondary)]">
            <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
              {events.length} {events.length === 1 ? 'event' : 'events'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {academicEventsCount} official academic
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {sharedEventsCount} shared co-curricular
            </span>
            {activeLevelObj ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[var(--text-primary)]">
                  Level: {activeLevelObj.name}
                </span>
              </>
            ) : null}
            {activeTypeObj ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[var(--text-primary)]">
                  Category: {activeTypeObj.name}
                </span>
              </>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={includeShared}
                onChange={(e) => applyFilters({ includeShared: e.target.checked })}
                className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              />
              <span>Include shared co-curricular events</span>
            </label>

            {hasActiveFilters ? (
              <Link
                href={buildCalendarPortalHref({ country, academicYear })}
                className="inline-flex min-h-11 items-center rounded-md px-2 font-semibold whitespace-nowrap text-[var(--status-ok-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Clear filters
              </Link>
            ) : null}
          </div>
        </div>
      </header>

      {/* Error State */}
      {hasError ? (
        <StatusNotice tone="error" title="Official calendar temporarily unavailable">
          Unable to load Kenya&apos;s official academic calendar right now. Please refresh shortly
          or view published Education Updates.
        </StatusNotice>
      ) : null}

      {/* Month Grid View */}
      {!hasError && viewMode === 'month' ? (
        <section aria-labelledby="month-grid-heading" className="space-y-4">
          <SurfaceCard padding="md" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                id="month-grid-heading"
                className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
              >
                {CALENDAR_MONTH_NAMES[activeGridMonth - 1]} {numericYear}
              </h2>
              <div className="flex items-center gap-2">
                <Link
                  href={buildCalendarPortalHref({
                    country,
                    academicYear: prevMonthTarget.year,
                    month: prevMonthTarget.month,
                    level: selectedLevel,
                    eventType: selectedEventType,
                    includeShared,
                    view: 'month',
                  })}
                  className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-canvas)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  &larr; Previous month
                </Link>
                <Link
                  href={buildCalendarPortalHref({
                    country,
                    academicYear: nextMonthTarget.year,
                    month: nextMonthTarget.month,
                    level: selectedLevel,
                    eventType: selectedEventType,
                    includeShared,
                    view: 'month',
                  })}
                  className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-canvas)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  Next month &rarr;
                </Link>
              </div>
            </div>

            {/* 7-column Monthly Grid */}
            <div
              data-testid="calendar-month-grid"
              className="overflow-x-auto"
            >
              <div className="min-w-[680px] grid grid-cols-7 border-t border-l border-[var(--border-hairline)] rounded-lg overflow-hidden">
                {WEEKDAY_HEADERS.map((day) => (
                  <div
                    key={day}
                    className="border-r border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    {day}
                  </div>
                ))}

                {gridCells.map((cell) => {
                  const visibleCellEvents = cell.events.slice(0, 2);
                  const hiddenCount = cell.events.length - visibleCellEvents.length;

                  return (
                    <div
                      key={cell.isoDate}
                      className={`min-h-[104px] border-r border-b border-[var(--border-hairline)] p-2 space-y-1.5 ${
                        cell.isCurrentMonth
                          ? 'bg-[var(--bg-surface)]'
                          : 'bg-[var(--bg-canvas)] text-[var(--text-muted)] opacity-60'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono-tabular font-semibold">
                          {cell.dayNumber}
                        </span>
                        {cell.events.length > 0 ? (
                          <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                            {cell.events.length}
                          </span>
                        ) : null}
                      </div>

                      {visibleCellEvents.length > 0 ? (
                        <ul className="space-y-1">
                          {visibleCellEvents.map((ev) => {
                            const href = resolveCalendarEventDetailHref(ev.id, country);
                            const shared = isSharedCoCurricularEvent(ev);
                            const chipClass = shared
                              ? 'block rounded px-1.5 py-1 text-[11px] font-medium leading-tight bg-[var(--status-info-bg)] text-[var(--status-info-text)] hover:underline truncate'
                              : 'block rounded px-1.5 py-1 text-[11px] font-medium leading-tight bg-[var(--status-ok-bg)] text-[var(--status-ok-text)] hover:underline truncate';

                            return (
                              <li key={`${cell.isoDate}-${ev.id}`}>
                                {href ? (
                                  <Link href={href} className={chipClass} title={ev.title}>
                                    {ev.title}
                                  </Link>
                                ) : (
                                  <span className={chipClass} title={ev.title}>
                                    {ev.title}
                                  </span>
                                )}
                              </li>
                            );
                          })}
                          {hiddenCount > 0 ? (
                            <li className="px-1 text-[11px] font-medium text-[var(--text-muted)]">
                              +{hiddenCount} more
                            </li>
                          ) : null}
                        </ul>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </SurfaceCard>
        </section>
      ) : null}

      {/* Empty State */}
      {!hasError && agendaEvents.length === 0 ? (
        <EmptyState
          title="No official calendar events match this view"
          description={
            hasActiveFilters
              ? 'No academic term dates, examinations, or co-curricular events match the selected filters.'
              : 'There are currently no published official calendar events for this selection.'
          }
          action={
            hasActiveFilters ? (
              <Link
                href={buildCalendarPortalHref({ country, academicYear })}
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Clear filters
              </Link>
            ) : undefined
          }
        />
      ) : null}

      {/* Chronological Agenda / Schedule Cards */}
      {!hasError && groupedEvents.length > 0 ? (
        <div data-testid="calendar-events-list" className="space-y-8">
          {groupedEvents.map((group) => (
            <section
              key={group.monthKey}
              aria-labelledby={`month-group-${group.monthKey}`}
              className="space-y-4"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border-hairline)] pb-2">
                <h2
                  id={`month-group-${group.monthKey}`}
                  className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
                >
                  {group.label}
                </h2>
                <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                  {group.items.length} {group.items.length === 1 ? 'event' : 'events'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {group.items.map((ev) => (
                  <CalendarEventCard
                    key={ev.id}
                    item={ev}
                    country={country}
                    headingLevel="h3"
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );
}
