'use client';

import Link from 'next/link';
import React from 'react';
import {
  formatCalendarDateRange,
  formatCalendarTimeRange,
} from '@/components/calendar/calendar-event-card';
import type {
  CalendarEventItemDto,
  CatalogueResourceItemDto,
  NotificationDto,
} from '@/lib/api/types';
import {
  formatSavedResourceTypeLabel,
  resolveSavedResourceHref,
} from '@/lib/learner/dashboard-overview';
import {
  formatLearnerDateTime,
  getStatusToneClasses,
} from '@/lib/learner/learner-commerce';
import {
  getNotificationCategoryLabel,
  getNotificationStatusDisplay,
  resolveNotificationDestination,
} from '@/lib/learner/notifications';

export type OverviewSectionState<T> =
  | { status: 'loading'; data: null; error: null }
  | { status: 'ready'; data: T; error: null }
  | { status: 'error'; data: null; error: string };

export interface NotificationsPreviewPayload {
  items: NotificationDto[];
  unreadCount: number | null;
}

export interface DashboardSavedLibraryPreviewProps {
  state: OverviewSectionState<CatalogueResourceItemDto[]>;
  savedTotal: number;
  onRetry: () => void;
}

export function DashboardSavedLibraryPreview({
  state,
  savedTotal,
  onRetry,
}: DashboardSavedLibraryPreviewProps) {
  const items = state.status === 'ready' ? state.data.slice(0, 4) : [];

  return (
    <section
      aria-labelledby="dashboard-saved-library-heading"
      data-testid="dashboard-saved-section"
      className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="dashboard-saved-library-heading"
            className="text-lg font-bold text-[var(--text-primary)]"
          >
            Saved Library
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Quick access to your bookmarked CBC teaching and revision resources
          </p>
        </div>
        <Link
          href="/dashboard/library"
          className="inline-flex min-h-11 items-center text-xs font-semibold whitespace-nowrap text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          Open Saved Library
        </Link>
      </div>

      {state.status === 'loading' ? (
        <div
          data-testid="dashboard-saved-loading"
          aria-busy="true"
          aria-label="Loading saved resources"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          <div className="h-24 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
          <div className="h-24 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
        </div>
      ) : state.status === 'error' ? (
        <div
          role="alert"
          data-testid="dashboard-saved-error"
          className="rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-4 text-sm text-[var(--status-error-text)] space-y-3"
        >
          <p>{state.error}</p>
          <button
            type="button"
            onClick={onRetry}
            data-testid="dashboard-saved-retry"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div
          data-testid="dashboard-saved-empty"
          className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-5 text-sm text-[var(--text-secondary)] space-y-3"
        >
          <p>
            {savedTotal > 0
              ? 'Open your saved library to view your bookmarked resources.'
              : 'You have not saved any resources yet. Bookmark past papers, lesson plans, and schemes of work while browsing.'}
          </p>
          <Link
            href={savedTotal > 0 ? '/dashboard/library' : '/ke/resources'}
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            {savedTotal > 0 ? 'View Saved Library' : 'Browse Resources'}
          </Link>
        </div>
      ) : (
        <ul
          data-testid="dashboard-saved-list"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          {items.map((resource) => {
            const href = resolveSavedResourceHref(resource);
            const resourceTypeLabel = formatSavedResourceTypeLabel(resource);
            const subjectName = resource.subject?.name?.trim() || null;
            const gradeName = resource.grade?.name?.trim() || null;

            return (
              <li
                key={resource.publishedVersion?.id || resource.id}
                data-testid={`dashboard-saved-item-${resource.id}`}
                className="flex flex-col justify-between gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                    <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 font-semibold text-[var(--text-secondary)]">
                      {resourceTypeLabel}
                    </span>
                    {subjectName ? <span>{subjectName}</span> : null}
                    {subjectName && gradeName ? <span aria-hidden="true">·</span> : null}
                    {gradeName ? <span>{gradeName}</span> : null}
                  </div>

                  <h3 className="text-sm font-semibold leading-snug text-[var(--text-primary)] line-clamp-2">
                    {href ? (
                      <Link
                        href={href}
                        className="rounded-xs hover:text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                      >
                        {resource.title}
                      </Link>
                    ) : (
                      <span>{resource.title}</span>
                    )}
                  </h3>
                </div>

                {href ? (
                  <div>
                    <Link
                      href={href}
                      className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold whitespace-nowrap text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                    >
                      <span>View Resource</span>
                      <span aria-hidden="true">→</span>
                    </Link>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export interface DashboardUpcomingCalendarPreviewProps {
  state: OverviewSectionState<CalendarEventItemDto[]>;
  onRetry: () => void;
}

export function DashboardUpcomingCalendarPreview({
  state,
  onRetry,
}: DashboardUpcomingCalendarPreviewProps) {
  const events = state.status === 'ready' ? state.data.slice(0, 3) : [];

  return (
    <section
      aria-labelledby="dashboard-calendar-heading"
      data-testid="dashboard-calendar-section"
      className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="dashboard-calendar-heading"
            className="text-lg font-bold text-[var(--text-primary)]"
          >
            Upcoming Personal Calendar
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Next scheduled lessons, assessments, and personal term reminders
          </p>
        </div>
        <Link
          href="/dashboard/calendar"
          className="inline-flex min-h-11 items-center text-xs font-semibold whitespace-nowrap text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          Open Calendar
        </Link>
      </div>

      {state.status === 'loading' ? (
        <div
          data-testid="dashboard-calendar-loading"
          aria-busy="true"
          aria-label="Loading upcoming calendar events"
          className="space-y-3"
        >
          <div className="h-20 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
          <div className="h-20 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
        </div>
      ) : state.status === 'error' ? (
        <div
          role="alert"
          data-testid="dashboard-calendar-error"
          className="rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-4 text-sm text-[var(--status-error-text)] space-y-3"
        >
          <p>{state.error}</p>
          <button
            type="button"
            onClick={onRetry}
            data-testid="dashboard-calendar-retry"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : events.length === 0 ? (
        <div
          data-testid="dashboard-calendar-empty"
          className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-5 text-sm text-[var(--text-secondary)] space-y-3"
        >
          <p>No upcoming personal events scheduled.</p>
          <Link
            href="/dashboard/calendar"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            Plan Term Events
          </Link>
        </div>
      ) : (
        <ul data-testid="dashboard-calendar-list" className="space-y-3">
          {events.map((ev) => {
            const dateLabel = formatCalendarDateRange(ev.startDate, ev.endDate);
            const timeLabel = formatCalendarTimeRange(
              ev.allDay,
              ev.startTime,
              ev.endTime,
            );

            return (
              <li
                key={ev.id}
                data-testid={`dashboard-calendar-item-${ev.id}`}
                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                    {ev.eventTypeName}
                  </span>
                  <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                    {dateLabel}
                  </span>
                </div>

                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  {ev.title}
                </h3>

                <p className="text-xs text-[var(--text-muted)]">
                  <span className="font-mono-tabular">{timeLabel}</span>
                  {ev.location ? (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span>{ev.location}</span>
                    </>
                  ) : null}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export interface DashboardNotificationsPreviewProps {
  state: OverviewSectionState<NotificationsPreviewPayload>;
  onRetry: () => void;
}

export function DashboardNotificationsPreview({
  state,
  onRetry,
}: DashboardNotificationsPreviewProps) {
  const items = state.status === 'ready' ? state.data.items.slice(0, 3) : [];
  const unreadCount =
    state.status === 'ready' && typeof state.data.unreadCount === 'number'
      ? state.data.unreadCount
      : null;

  return (
    <section
      aria-labelledby="dashboard-notifications-heading"
      data-testid="dashboard-notifications-section"
      className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="dashboard-notifications-heading"
              className="text-lg font-bold text-[var(--text-primary)]"
            >
              Recent Notifications
            </h2>
            {unreadCount !== null ? (
              <span
                data-testid="dashboard-notifications-unread-count"
                className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono-tabular text-[11px] font-semibold ${
                  unreadCount > 0
                    ? getStatusToneClasses('info')
                    : getStatusToneClasses('neutral')
                }`}
              >
                {unreadCount} unread
              </span>
            ) : null}
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            Latest account, order, security, and curriculum updates
          </p>
        </div>

        <Link
          href="/dashboard/notifications"
          className="inline-flex min-h-11 items-center text-xs font-semibold whitespace-nowrap text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          Open Notifications
        </Link>
      </div>

      {state.status === 'loading' ? (
        <div
          data-testid="dashboard-notifications-loading"
          aria-busy="true"
          aria-label="Loading recent notifications"
          className="space-y-3"
        >
          <div className="h-20 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
          <div className="h-20 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
        </div>
      ) : state.status === 'error' ? (
        <div
          role="alert"
          data-testid="dashboard-notifications-error"
          className="rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-4 text-sm text-[var(--status-error-text)] space-y-3"
        >
          <p>{state.error}</p>
          <button
            type="button"
            onClick={onRetry}
            data-testid="dashboard-notifications-retry"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div
          data-testid="dashboard-notifications-empty"
          className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-5 text-sm text-[var(--text-secondary)] space-y-3"
        >
          <p>No notifications yet. Account and purchase alerts will appear here.</p>
          <Link
            href="/dashboard/notifications"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            View Notification Inbox
          </Link>
        </div>
      ) : (
        <ul data-testid="dashboard-notifications-list" className="space-y-3">
          {items.map((item) => {
            const isUnread = item.status === 'UNREAD';
            const statusDisplay = getNotificationStatusDisplay(item.status);
            const categoryLabel = getNotificationCategoryLabel(item.category);
            const destination = resolveNotificationDestination(item);

            return (
              <li
                key={item.id}
                data-testid={`dashboard-notification-item-${item.id}`}
                className={`rounded-xl border p-4 space-y-2 ${
                  isUnread
                    ? 'border-[var(--status-info-border)] bg-[var(--bg-surface)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isUnread ? (
                      <span
                        aria-hidden="true"
                        className="inline-block h-2 w-2 rounded-xs bg-[var(--accent-primary)]"
                      />
                    ) : null}
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-semibold ${getStatusToneClasses(statusDisplay.tone)}`}
                    >
                      {statusDisplay.label}
                    </span>
                    <span className="font-medium text-[var(--text-secondary)]">
                      {categoryLabel}
                    </span>
                  </div>
                  <time
                    dateTime={item.createdAt}
                    className="font-mono-tabular text-[var(--text-muted)]"
                  >
                    {formatLearnerDateTime(item.createdAt)}
                  </time>
                </div>

                <div className="space-y-1">
                  <h3
                    className={`text-sm text-[var(--text-primary)] ${
                      isUnread ? 'font-bold' : 'font-semibold'
                    }`}
                  >
                    {item.title}
                  </h3>
                  <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {item.message}
                  </p>
                </div>

                {destination ? (
                  <div>
                    <Link
                      href={destination.href}
                      className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                    >
                      <span>{destination.label}</span>
                      <span aria-hidden="true">→</span>
                    </Link>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
