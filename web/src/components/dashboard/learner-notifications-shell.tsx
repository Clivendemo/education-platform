'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { StatusNotice } from '@/components/ui/status-notice';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type NotificationCategory,
  type NotificationDto,
  type NotificationStatus,
  type NotificationsPaginationMeta,
} from '@/lib/api/types';
import { useAuth } from '@/lib/auth/auth-context';
import { isAbortError, isUnauthenticatedError } from '@/lib/commerce/checkout-verification';
import { useOptionalNotificationUnread } from '@/lib/learner/notification-unread-context';
import {
  formatLearnerDateTime,
  getStatusToneClasses,
} from '@/lib/learner/learner-commerce';
import {
  NOTIFICATION_CATEGORY_OPTIONS,
  getNotificationCategoryLabel,
  getNotificationPriorityDisplay,
  getNotificationStatusDisplay,
  resolveNotificationDestination,
  sanitizeNotificationErrorMessage,
} from '@/lib/learner/notifications';

export interface LearnerNotificationsShellProps {
  apiClient?: Pick<
    BrowserApiClient,
    | 'listNotifications'
    | 'markNotificationRead'
    | 'markAllNotificationsRead'
    | 'archiveNotification'
  >;
}

export type NotificationStatusFilter = 'ALL' | NotificationStatus;
export type NotificationCategoryFilter = 'ALL' | NotificationCategory;

const PAGE_LIMIT = 20;

const STATUS_FILTER_OPTIONS: ReadonlyArray<{
  id: NotificationStatusFilter;
  label: string;
}> = [
  { id: 'ALL', label: 'All' },
  { id: 'UNREAD', label: 'Unread' },
  { id: 'READ', label: 'Read' },
  { id: 'ARCHIVED', label: 'Archived' },
];

export function LearnerNotificationsShell({
  apiClient = browserApiClient,
}: LearnerNotificationsShellProps) {
  const router = useRouter();
  const { user, isAuthenticated, refreshUser } = useAuth();
  const activeUserId = isAuthenticated && user?.id ? user.id : null;

  const [items, setItems] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [pagination, setPagination] = useState<NotificationsPaginationMeta | null>(null);
  const [statusFilter, setStatusFilter] = useState<NotificationStatusFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<NotificationCategoryFilter>('ALL');
  const [page, setPage] = useState<number>(1);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [pendingItemIds, setPendingItemIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [isMarkingAllRead, setIsMarkingAllRead] = useState<boolean>(false);

  const attemptIdRef = useRef<number>(0);
  const userSessionEpochRef = useRef<number>(0);
  const activeScopeUserIdRef = useRef<string | null>(activeUserId);
  const authExpiryHandledForUserRef = useRef<string | null>(null);
  const inFlightItemIdsRef = useRef<Set<string>>(new Set());
  const inFlightMarkAllRef = useRef<boolean>(false);
  const mutationControllersRef = useRef<Set<AbortController>>(new Set());
  const itemsRef = useRef<NotificationDto[]>(items);
  itemsRef.current = items;
  const paginationRef = useRef<NotificationsPaginationMeta | null>(pagination);
  paginationRef.current = pagination;

  const routerRef = useRef(router);
  routerRef.current = router;
  const refreshUserRef = useRef(refreshUser);
  refreshUserRef.current = refreshUser;
  const notificationUnread = useOptionalNotificationUnread();
  const notificationUnreadRef = useRef(notificationUnread);
  notificationUnreadRef.current = notificationUnread;

  const handleAuthExpired = useCallback((forUserId: string | null) => {
    if (!forUserId || authExpiryHandledForUserRef.current === forUserId) {
      return;
    }
    authExpiryHandledForUserRef.current = forUserId;
    void refreshUserRef.current().catch(() => undefined);
    routerRef.current.replace('/login?next=%2Fdashboard%2Fnotifications');
  }, []);

  // Reset user-scoped state cleanly whenever the authenticated user changes
  useEffect(() => {
    activeScopeUserIdRef.current = activeUserId;
    userSessionEpochRef.current += 1;
    authExpiryHandledForUserRef.current = null;

    for (const controller of mutationControllersRef.current) {
      controller.abort();
    }
    mutationControllersRef.current.clear();
    inFlightItemIdsRef.current.clear();
    inFlightMarkAllRef.current = false;

    setItems([]);
    setUnreadCount(0);
    setPagination(null);
    setStatusFilter('ALL');
    setCategoryFilter('ALL');
    setPage(1);
    setLoadError(null);
    setMutationError(null);
    setActionFeedback(null);
    setPendingItemIds(new Set());
    setIsMarkingAllRead(false);
  }, [activeUserId]);

  useEffect(() => {
    attemptIdRef.current += 1;
    const currentAttemptId = attemptIdRef.current;
    const currentUserEpoch = userSessionEpochRef.current;

    if (!activeUserId) {
      setItems([]);
      setUnreadCount(0);
      setPagination(null);
      setIsLoading(false);
      setLoadError(null);
      return;
    }

    const controller = new AbortController();
    const syncToken = notificationUnreadRef.current?.beginExternalSync(activeUserId) ?? null;
    setIsLoading(true);
    setLoadError(null);

    const isStaleFetch = () =>
      controller.signal.aborted ||
      attemptIdRef.current !== currentAttemptId ||
      userSessionEpochRef.current !== currentUserEpoch ||
      activeScopeUserIdRef.current !== activeUserId;

    async function fetchInbox() {
      try {
        const response = await apiClient.listNotifications(
          {
            page,
            limit: PAGE_LIMIT,
            ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
            ...(categoryFilter !== 'ALL' ? { category: categoryFilter } : {}),
          },
          controller.signal,
        );

        if (isStaleFetch()) {
          return;
        }

        const nextItems = Array.isArray(response?.items) ? response.items : [];
        const nextUnreadCount =
          typeof response?.unreadCount === 'number' && Number.isFinite(response.unreadCount)
            ? Math.max(0, response.unreadCount)
            : 0;
        const nextPagination: NotificationsPaginationMeta = response?.pagination ?? {
          page,
          limit: PAGE_LIMIT,
          total: nextItems.length,
          totalPages: Math.max(1, Math.ceil(nextItems.length / PAGE_LIMIT)),
        };

        setItems(nextItems);
        setUnreadCount(nextUnreadCount);
        setPagination(nextPagination);
        setIsLoading(false);
        notificationUnreadRef.current?.syncUnreadCount(activeUserId, nextUnreadCount);
      } catch (err) {
        if (isStaleFetch() || isAbortError(err)) {
          return;
        }

        if (isUnauthenticatedError(err)) {
          notificationUnreadRef.current?.endExternalSync(syncToken, { failed: true });
          handleAuthExpired(activeUserId);
          return;
        }

        const message =
          err instanceof ApiClientError
            ? sanitizeNotificationErrorMessage({
                status: err.status,
                code: err.code,
                message: err.message,
                fallback: 'Unable to load your notifications right now. Please try again.',
              })
            : 'Unable to load your notifications right now. Please try again.';
        setLoadError(message);
        setIsLoading(false);
        notificationUnreadRef.current?.endExternalSync(syncToken, { failed: true });
      }
    }

    void fetchInbox();

    return () => {
      attemptIdRef.current += 1;
      controller.abort();
      notificationUnreadRef.current?.endExternalSync(syncToken);
    };
  }, [activeUserId, apiClient, categoryFilter, handleAuthExpired, page, reloadNonce, statusFilter]);

  useEffect(() => {
    const controllers = mutationControllersRef.current;
    return () => {
      for (const controller of controllers) {
        controller.abort();
      }
      controllers.clear();
    };
  }, []);

  const handleRetry = useCallback(() => {
    setMutationError(null);
    setReloadNonce((prev) => prev + 1);
  }, []);

  const handleStatusFilterChange = useCallback((nextStatus: NotificationStatusFilter) => {
    setStatusFilter(nextStatus);
    setPage(1);
    setMutationError(null);
    setActionFeedback(null);
  }, []);

  const handleCategoryFilterChange = useCallback(
    (event: React.ChangeEvent<HTMLSelectElement>) => {
      const value = event.target.value as NotificationCategoryFilter;
      setCategoryFilter(value);
      setPage(1);
      setMutationError(null);
      setActionFeedback(null);
    },
    [],
  );

  const handleClearFilters = useCallback(() => {
    setStatusFilter('ALL');
    setCategoryFilter('ALL');
    setPage(1);
    setMutationError(null);
    setActionFeedback(null);
  }, []);

  const syncAfterItemRemovalFromFilter = useCallback(
    (remainingItemsCount: number, remainingTotalCount: number) => {
      if (remainingItemsCount === 0 && remainingTotalCount > 0) {
        if (page > 1) {
          setPage((prev) => Math.max(1, prev - 1));
        } else {
          setReloadNonce((prev) => prev + 1);
        }
      }
    },
    [page],
  );

  const handleMarkAsRead = useCallback(
    async (notification: NotificationDto) => {
      if (
        !activeUserId ||
        notification.status !== 'UNREAD' ||
        inFlightItemIdsRef.current.has(notification.id) ||
        inFlightMarkAllRef.current
      ) {
        return;
      }

      const submitUserId = activeUserId;
      const submitEpoch = userSessionEpochRef.current;
      const controller = new AbortController();
      mutationControllersRef.current.add(controller);
      inFlightItemIdsRef.current.add(notification.id);
      setPendingItemIds(new Set(inFlightItemIdsRef.current));
      setMutationError(null);
      setActionFeedback(null);

      const isStale = () =>
        controller.signal.aborted ||
        userSessionEpochRef.current !== submitEpoch ||
        activeScopeUserIdRef.current !== submitUserId;

      try {
        const updated = await apiClient.markNotificationRead(
          notification.id,
          controller.signal,
        );

        if (isStale()) {
          return;
        }

        if (notification.status === 'UNREAD') {
          setUnreadCount((prev) => Math.max(0, prev - 1));
          notificationUnreadRef.current?.adjustUnreadCount(submitUserId, -1);
        }

        if (statusFilter === 'UNREAD') {
          const nextItemsSnapshot = itemsRef.current.filter(
            (entry) => entry.id !== notification.id,
          );
          itemsRef.current = nextItemsSnapshot;
          const nextTotalSnapshot = Math.max(
            0,
            (paginationRef.current?.total ?? nextItemsSnapshot.length + 1) - 1,
          );
          if (paginationRef.current) {
            paginationRef.current = {
              ...paginationRef.current,
              total: nextTotalSnapshot,
              totalPages: Math.ceil(nextTotalSnapshot / paginationRef.current.limit) || 1,
            };
          }
          setItems((prev) => prev.filter((entry) => entry.id !== notification.id));
          setPagination((prev) => {
            if (!prev) return prev;
            const nextTotal = Math.max(0, prev.total - 1);
            return {
              ...prev,
              total: nextTotal,
              totalPages: Math.ceil(nextTotal / prev.limit) || 1,
            };
          });
          syncAfterItemRemovalFromFilter(nextItemsSnapshot.length, nextTotalSnapshot);
        } else {
          setItems((prev) =>
            prev.map((entry) => (entry.id === notification.id ? updated : entry)),
          );
        }
      } catch (err) {
        if (isStale() || isAbortError(err)) {
          return;
        }

        if (isUnauthenticatedError(err)) {
          handleAuthExpired(submitUserId);
          return;
        }

        const message =
          err instanceof ApiClientError
            ? sanitizeNotificationErrorMessage({
                status: err.status,
                code: err.code,
                message: err.message,
                fallback: 'Unable to mark notification as read. Please try again.',
              })
            : 'Unable to mark notification as read. Please try again.';
        setMutationError(message);
      } finally {
        mutationControllersRef.current.delete(controller);
        if (
          userSessionEpochRef.current === submitEpoch &&
          activeScopeUserIdRef.current === submitUserId
        ) {
          inFlightItemIdsRef.current.delete(notification.id);
          setPendingItemIds(new Set(inFlightItemIdsRef.current));
        }
      }
    },
    [
      activeUserId,
      apiClient,
      handleAuthExpired,
      items,
      pagination?.total,
      statusFilter,
      syncAfterItemRemovalFromFilter,
    ],
  );

  const handleArchive = useCallback(
    async (notification: NotificationDto) => {
      if (
        !activeUserId ||
        notification.status === 'ARCHIVED' ||
        inFlightItemIdsRef.current.has(notification.id) ||
        inFlightMarkAllRef.current
      ) {
        return;
      }

      const submitUserId = activeUserId;
      const submitEpoch = userSessionEpochRef.current;
      const controller = new AbortController();
      mutationControllersRef.current.add(controller);
      inFlightItemIdsRef.current.add(notification.id);
      setPendingItemIds(new Set(inFlightItemIdsRef.current));
      setMutationError(null);
      setActionFeedback(null);

      const isStale = () =>
        controller.signal.aborted ||
        userSessionEpochRef.current !== submitEpoch ||
        activeScopeUserIdRef.current !== submitUserId;

      try {
        const updated = await apiClient.archiveNotification(
          notification.id,
          controller.signal,
        );

        if (isStale()) {
          return;
        }

        if (notification.status === 'UNREAD') {
          setUnreadCount((prev) => Math.max(0, prev - 1));
          notificationUnreadRef.current?.adjustUnreadCount(submitUserId, -1);
        }

        if (statusFilter === 'UNREAD' || statusFilter === 'READ') {
          const nextItemsSnapshot = itemsRef.current.filter(
            (entry) => entry.id !== notification.id,
          );
          itemsRef.current = nextItemsSnapshot;
          const nextTotalSnapshot = Math.max(
            0,
            (paginationRef.current?.total ?? nextItemsSnapshot.length + 1) - 1,
          );
          if (paginationRef.current) {
            paginationRef.current = {
              ...paginationRef.current,
              total: nextTotalSnapshot,
              totalPages: Math.ceil(nextTotalSnapshot / paginationRef.current.limit) || 1,
            };
          }
          setItems((prev) => prev.filter((entry) => entry.id !== notification.id));
          setPagination((prev) => {
            if (!prev) return prev;
            const nextTotal = Math.max(0, prev.total - 1);
            return {
              ...prev,
              total: nextTotal,
              totalPages: Math.ceil(nextTotal / prev.limit) || 1,
            };
          });
          syncAfterItemRemovalFromFilter(nextItemsSnapshot.length, nextTotalSnapshot);
        } else {
          setItems((prev) =>
            prev.map((entry) => (entry.id === notification.id ? updated : entry)),
          );
        }
      } catch (err) {
        if (isStale() || isAbortError(err)) {
          return;
        }

        if (isUnauthenticatedError(err)) {
          handleAuthExpired(submitUserId);
          return;
        }

        const message =
          err instanceof ApiClientError
            ? sanitizeNotificationErrorMessage({
                status: err.status,
                code: err.code,
                message: err.message,
                fallback: 'Unable to archive notification. Please try again.',
              })
            : 'Unable to archive notification. Please try again.';
        setMutationError(message);
      } finally {
        mutationControllersRef.current.delete(controller);
        if (
          userSessionEpochRef.current === submitEpoch &&
          activeScopeUserIdRef.current === submitUserId
        ) {
          inFlightItemIdsRef.current.delete(notification.id);
          setPendingItemIds(new Set(inFlightItemIdsRef.current));
        }
      }
    },
    [
      activeUserId,
      apiClient,
      handleAuthExpired,
      items,
      pagination?.total,
      statusFilter,
      syncAfterItemRemovalFromFilter,
    ],
  );

  const handleMarkAllAsRead = useCallback(async () => {
    if (
      !activeUserId ||
      unreadCount === 0 ||
      inFlightMarkAllRef.current ||
      isLoading ||
      Boolean(loadError)
    ) {
      return;
    }

    const submitUserId = activeUserId;
    const submitEpoch = userSessionEpochRef.current;
    const controller = new AbortController();
    mutationControllersRef.current.add(controller);
    inFlightMarkAllRef.current = true;
    setIsMarkingAllRead(true);
    setMutationError(null);
    setActionFeedback(null);

    const isStale = () =>
      controller.signal.aborted ||
      userSessionEpochRef.current !== submitEpoch ||
      activeScopeUserIdRef.current !== submitUserId;

    try {
      const result = await apiClient.markAllNotificationsRead(controller.signal);

      if (isStale()) {
        return;
      }

      const nowIso = new Date().toISOString();
      setUnreadCount(0);
      notificationUnreadRef.current?.syncUnreadCount(submitUserId, 0);

      if (statusFilter === 'UNREAD') {
        setItems([]);
        setPage(1);
        setPagination((prev) =>
          prev
            ? {
                ...prev,
                page: 1,
                total: 0,
                totalPages: 1,
              }
            : prev,
        );
      } else {
        setItems((prev) =>
          prev.map((entry) =>
            entry.status === 'UNREAD'
              ? {
                  ...entry,
                  status: 'READ',
                  readAt: entry.readAt ?? nowIso,
                  archivedAt: null,
                }
              : entry,
          ),
        );
      }

      const count = typeof result?.updatedCount === 'number' ? result.updatedCount : 0;
      setActionFeedback(
        count > 0
          ? `Marked ${count} ${count === 1 ? 'notification' : 'notifications'} as read.`
          : 'All notifications are already marked as read.',
      );
    } catch (err) {
      if (isStale() || isAbortError(err)) {
        return;
      }

      if (isUnauthenticatedError(err)) {
        handleAuthExpired(submitUserId);
        return;
      }

      const message =
        err instanceof ApiClientError
          ? sanitizeNotificationErrorMessage({
              status: err.status,
              code: err.code,
              message: err.message,
              fallback: 'Unable to mark all notifications as read. Please try again.',
            })
          : 'Unable to mark all notifications as read. Please try again.';
      setMutationError(message);
    } finally {
      mutationControllersRef.current.delete(controller);
      if (
        userSessionEpochRef.current === submitEpoch &&
        activeScopeUserIdRef.current === submitUserId
      ) {
        inFlightMarkAllRef.current = false;
        setIsMarkingAllRead(false);
      }
    }
  }, [activeUserId, apiClient, handleAuthExpired, isLoading, loadError, statusFilter, unreadCount]);

  if (!user || !activeUserId) {
    return null;
  }

  const hasActiveFilters = statusFilter !== 'ALL' || categoryFilter !== 'ALL';
  const showPagination = Boolean(
    !isLoading &&
      !loadError &&
      pagination &&
      pagination.total > 0 &&
      pagination.totalPages > 1,
  );
  const markAllDisabled =
    isLoading || Boolean(loadError) || unreadCount === 0 || isMarkingAllRead;

  return (
    <div
      data-testid="learner-notifications-shell"
      className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8 space-y-6"
    >
      {/* Header Summary */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              Account Activity
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                Notification Inbox
              </h1>
              <span
                data-testid="notifications-unread-count"
                className={`inline-flex items-center rounded-md border px-2.5 py-0.5 font-mono-tabular text-xs font-semibold ${
                  unreadCount > 0
                    ? getStatusToneClasses('info')
                    : getStatusToneClasses('neutral')
                }`}
              >
                {isLoading && pagination === null ? '…' : `${unreadCount} unread`}
              </span>
            </div>
            <p className="text-sm text-[var(--text-secondary)]">
              Review purchase receipts, account security notices, editorial activity, and curriculum updates.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={markAllDisabled}
              onClick={() => void handleMarkAllAsRead()}
              data-testid="notifications-mark-all-button"
            >
              {isMarkingAllRead ? 'Marking all...' : 'Mark all as read'}
            </Button>

            <Link
              href="/dashboard/settings"
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Notification Preferences
            </Link>
          </div>
        </div>
      </section>

      {/* Filter Controls */}
      <section
        aria-label="Notification filters"
        className="flex flex-col gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between"
      >
        <div
          role="group"
          aria-label="Filter notifications by status"
          className="flex flex-wrap items-center gap-2"
        >
          {STATUS_FILTER_OPTIONS.map((option) => {
            const isSelected = statusFilter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleStatusFilterChange(option.id)}
                data-testid={`notifications-status-filter-${option.id}`}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                  isSelected
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{option.label}</span>
                {option.id === 'UNREAD' && pagination !== null ? (
                  <span className="font-mono-tabular opacity-90">({unreadCount})</span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <label
            htmlFor="notifications-category-filter"
            className="text-xs font-semibold text-[var(--text-secondary)] whitespace-nowrap"
          >
            Category
          </label>
          <select
            id="notifications-category-filter"
            data-testid="notifications-category-select"
            value={categoryFilter}
            onChange={handleCategoryFilterChange}
            className="min-h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <option value="ALL">All categories</option>
            {NOTIFICATION_CATEGORY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Non-destructive Mutation Error & Bulk Status Feedback */}
      {mutationError ? (
        <div data-testid="notifications-mutation-error">
          <StatusNotice tone="error" title="Could not update notification">
            <p>{mutationError}</p>
          </StatusNotice>
        </div>
      ) : null}

      {actionFeedback ? (
        <div data-testid="notifications-action-feedback">
          <StatusNotice tone="ok" title="Inbox updated">
            <p>{actionFeedback}</p>
          </StatusNotice>
        </div>
      ) : null}

      {/* Content States */}
      {isLoading ? (
        <div
          data-testid="notifications-loading-skeleton"
          aria-busy="true"
          aria-label="Loading notifications"
          className="space-y-4"
        >
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-32 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5"
            />
          ))}
        </div>
      ) : loadError ? (
        <div
          role="alert"
          data-testid="notifications-error-state"
          className="rounded-2xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-6 text-sm text-[var(--status-error-text)] space-y-4"
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold">Unable to load notifications</h2>
            <p>{loadError}</p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={handleRetry}
            data-testid="notifications-retry-button"
          >
            Retry
          </Button>
        </div>
      ) : items.length === 0 ? (
        hasActiveFilters ? (
          <div
            data-testid="notifications-filter-empty-state"
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center space-y-4"
          >
            <div className="mx-auto max-w-md space-y-1.5">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                No notifications match the selected filters
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                Try switching status tabs or resetting your category filter to view all notifications.
              </p>
            </div>
            <div>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={handleClearFilters}
                data-testid="notifications-clear-filters-button"
              >
                Clear filters
              </Button>
            </div>
          </div>
        ) : (
          <div data-testid="notifications-empty-state">
            <EmptyState
              title="No notifications yet"
              description="Account, order, security, and update notifications appear here once delivered to your account."
              action={
                <div className="flex flex-wrap items-center gap-2.5">
                  <Link
                    href="/ke/resources"
                    className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Browse Resources
                  </Link>
                  <Link
                    href="/dashboard/settings"
                    className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Notification Preferences
                  </Link>
                </div>
              }
            />
          </div>
        )
      ) : (
        <ul data-testid="notifications-list" className="space-y-4">
          {items.map((item) => {
            const isUnread = item.status === 'UNREAD';
            const isArchived = item.status === 'ARCHIVED';
            const isItemPending = pendingItemIds.has(item.id) || isMarkingAllRead;
            const statusDisplay = getNotificationStatusDisplay(item.status);
            const priorityDisplay = getNotificationPriorityDisplay(item.priority);
            const categoryLabel = getNotificationCategoryLabel(item.category);
            const destination = resolveNotificationDestination(item);

            return (
              <li
                key={item.id}
                data-testid={`notification-card-${item.id}`}
                className={`rounded-2xl border p-5 shadow-xs space-y-3 transition-colors ${
                  isUnread
                    ? 'border-[var(--status-info-border)] bg-[var(--bg-surface)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                }`}
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {isUnread ? (
                      <span
                        aria-hidden="true"
                        className="inline-block h-2.5 w-2.5 rounded-xs bg-[var(--accent-primary)]"
                      />
                    ) : null}
                    <span
                      data-testid={`notification-status-${item.id}`}
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-semibold ${getStatusToneClasses(statusDisplay.tone)}`}
                    >
                      {statusDisplay.label}
                    </span>
                    <span className="inline-flex items-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-semibold text-[var(--text-secondary)]">
                      {categoryLabel}
                    </span>
                    {priorityDisplay.emphasize ? (
                      <span
                        data-testid={`notification-priority-${item.id}`}
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 font-semibold ${getStatusToneClasses(priorityDisplay.tone)}`}
                      >
                        {priorityDisplay.label}
                      </span>
                    ) : null}
                  </div>

                  <time
                    dateTime={item.createdAt}
                    className="font-mono-tabular text-xs text-[var(--text-muted)] shrink-0"
                  >
                    {formatLearnerDateTime(item.createdAt)}
                  </time>
                </div>

                <div className="space-y-1">
                  <h2
                    className={`text-base text-[var(--text-primary)] ${
                      isUnread ? 'font-bold' : 'font-semibold'
                    }`}
                  >
                    {item.title}
                  </h2>
                  <p className="text-sm leading-relaxed text-[var(--text-secondary)] whitespace-pre-line">
                    {item.message}
                  </p>
                </div>

                {(destination || !isArchived) ? (
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    {destination ? (
                      <Link
                        href={destination.href}
                        data-testid={`notification-destination-${item.id}`}
                        className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                      >
                        {destination.label}
                      </Link>
                    ) : null}

                    {isUnread ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        disabled={isItemPending}
                        onClick={() => void handleMarkAsRead(item)}
                        data-testid={`notification-mark-read-${item.id}`}
                        className="text-xs"
                      >
                        {pendingItemIds.has(item.id) ? 'Updating...' : 'Mark as read'}
                      </Button>
                    ) : null}

                    {!isArchived ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="md"
                        disabled={isItemPending}
                        onClick={() => void handleArchive(item)}
                        data-testid={`notification-archive-${item.id}`}
                        className="text-xs"
                      >
                        Archive
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {/* Pagination Controls */}
      {showPagination && pagination ? (
        <nav
          aria-label="Notification inbox pagination"
          data-testid="notifications-pagination"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-3.5 shadow-xs"
        >
          <p className="font-mono-tabular text-xs text-[var(--text-secondary)]">
            Page {pagination.page} of {pagination.totalPages} ({pagination.total}{' '}
            {pagination.total === 1 ? 'notification' : 'notifications'})
          </p>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={pagination.page <= 1}
              onClick={() => setPage((prev) => Math.max(1, prev - 1))}
              data-testid="notifications-prev-page"
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() =>
                setPage((prev) => Math.min(pagination.totalPages, prev + 1))
              }
              data-testid="notifications-next-page"
            >
              Next
            </Button>
          </div>
        </nav>
      ) : null}
    </div>
  );
}
