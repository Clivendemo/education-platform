'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DashboardNotificationsPreview,
  DashboardSavedLibraryPreview,
  DashboardUpcomingCalendarPreview,
  type NotificationsPreviewPayload,
  type OverviewSectionState,
} from '@/components/dashboard/dashboard-overview-sections';
import { DownloadButton } from '@/components/resource-detail/download-button';
import { ContinueExploringSection } from '@/components/recommendations/continue-exploring-section';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import { sanitizeCommerceErrorMessage } from '@/lib/api/commerce-format';
import {
  ApiClientError,
  type CalendarEventItemDto,
  type CatalogueResourceDetailDto,
  type CatalogueResourceItemDto,
  type EntitlementDto,
  type ListSavedResourcesResponseDto,
  type OrderDto,
} from '@/lib/api/types';
import { useAuth } from '@/lib/auth/auth-context';
import { normalizeEntityUuid } from '@/lib/commerce/checkout-url';
import { isAbortError, isUnauthenticatedError } from '@/lib/commerce/checkout-verification';
import {
  computeUpcomingCalendarWindow,
  sanitizeDashboardDomainError,
  selectUpcomingPersonalEvents,
} from '@/lib/learner/dashboard-overview';
import { useOptionalNotificationUnread } from '@/lib/learner/notification-unread-context';
import {
  buildLearnerEntitlementViewModel,
  buildLearnerOrderViewModel,
  buildSafeAccountSummary,
  formatLearnerDate,
  getStatusToneClasses,
} from '@/lib/learner/learner-commerce';
import { sanitizeNotificationErrorMessage } from '@/lib/learner/notifications';
import { buildCurriculumDiscoveryPlan } from '@/lib/profile/curriculum-discovery';
import { assessTeacherProfileCompleteness } from '@/lib/profile/teacher-completeness';

export interface LearnerDashboardShellProps {
  apiClient?: Pick<BrowserApiClient, 'getUserOrders' | 'getUserEntitlements' | 'request'> &
    Partial<
      Pick<
        BrowserApiClient,
        | 'requestEnvelope'
        | 'getContinueExploringRecommendations'
        | 'getPersonalCalendar'
        | 'listNotifications'
      >
    >;
  nowIso?: string;
}

type DomainLoadState<T> =
  | { status: 'loading'; data: T | null; error: null }
  | { status: 'ready'; data: T; error: null }
  | { status: 'error'; data: null; error: string };

export function LearnerDashboardShell({
  apiClient = browserApiClient,
  nowIso,
}: LearnerDashboardShellProps) {
  const router = useRouter();
  const { user, isAuthenticated, refreshUser } = useAuth();
  const activeUserId = isAuthenticated && user?.id ? user.id : null;

  const [ordersState, setOrdersState] = useState<DomainLoadState<OrderDto[]>>({
    status: 'loading',
    data: null,
    error: null,
  });
  const [entitlementsState, setEntitlementsState] = useState<DomainLoadState<EntitlementDto[]>>({
    status: 'loading',
    data: null,
    error: null,
  });
  const [resourceDetails, setResourceDetails] = useState<
    Record<string, CatalogueResourceDetailDto | null>
  >({});
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const [savedLibraryState, setSavedLibraryState] = useState<
    OverviewSectionState<CatalogueResourceItemDto[]>
  >({
    status: 'loading',
    data: null,
    error: null,
  });
  const [savedReloadNonce, setSavedReloadNonce] = useState<number>(0);

  const [calendarState, setCalendarState] = useState<
    OverviewSectionState<CalendarEventItemDto[]>
  >({
    status: 'loading',
    data: null,
    error: null,
  });
  const [calendarReloadNonce, setCalendarReloadNonce] = useState<number>(0);

  const [notificationsState, setNotificationsState] = useState<
    OverviewSectionState<NotificationsPreviewPayload>
  >({
    status: 'loading',
    data: null,
    error: null,
  });
  const [notificationsReloadNonce, setNotificationsReloadNonce] = useState<number>(0);

  const attemptIdRef = useRef<number>(0);
  const savedAttemptIdRef = useRef<number>(0);
  const calendarAttemptIdRef = useRef<number>(0);
  const notificationsAttemptIdRef = useRef<number>(0);
  const activeScopeUserIdRef = useRef<string | null>(activeUserId);
  const authExpiryHandledForUserRef = useRef<string | null>(null);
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
    routerRef.current.replace('/login?next=%2Fdashboard');
  }, []);

  useEffect(() => {
    authExpiryHandledForUserRef.current = null;
  }, [activeUserId]);

  useEffect(() => {
    activeScopeUserIdRef.current = activeUserId;
    attemptIdRef.current += 1;
    const currentAttemptId = attemptIdRef.current;

    if (!activeUserId) {
      setOrdersState({ status: 'ready', data: [], error: null });
      setEntitlementsState({ status: 'ready', data: [], error: null });
      setResourceDetails({});
      return;
    }

    const controller = new AbortController();
    setOrdersState({ status: 'loading', data: null, error: null });
    setEntitlementsState({ status: 'loading', data: null, error: null });
    setResourceDetails({});

    const isStaleAttempt = () =>
      controller.signal.aborted ||
      attemptIdRef.current !== currentAttemptId ||
      activeScopeUserIdRef.current !== activeUserId;

    async function loadDashboardData() {
      const ordersPromise = apiClient.getUserOrders(controller.signal);
      const entitlementsPromise = apiClient.getUserEntitlements(controller.signal);

      const [ordersResult, entitlementsResult] = await Promise.allSettled([
        ordersPromise,
        entitlementsPromise,
      ]);

      if (isStaleAttempt()) {
        return;
      }

      const authExpired =
        (ordersResult.status === 'rejected' && isUnauthenticatedError(ordersResult.reason)) ||
        (entitlementsResult.status === 'rejected' &&
          isUnauthenticatedError(entitlementsResult.reason));

      if (authExpired) {
        handleAuthExpired(activeUserId);
        return;
      }

      if (ordersResult.status === 'fulfilled') {
        const list = Array.isArray(ordersResult.value) ? ordersResult.value : [];
        setOrdersState({ status: 'ready', data: list, error: null });
      } else if (!isAbortError(ordersResult.reason)) {
        const msg =
          ordersResult.reason instanceof ApiClientError
            ? sanitizeCommerceErrorMessage(
                ordersResult.reason.code,
                ordersResult.reason.message,
              )
            : 'Unable to load your orders right now.';
        setOrdersState({ status: 'error', data: null, error: msg });
      }

      if (entitlementsResult.status === 'fulfilled') {
        const entList = Array.isArray(entitlementsResult.value)
          ? entitlementsResult.value
          : [];
        setEntitlementsState({ status: 'ready', data: entList, error: null });

        const uniqueResourceIds = Array.from(
          new Set(
            entList
              .slice(0, 4)
              .map((ent) => normalizeEntityUuid(ent?.resourceId))
              .filter((id): id is string => Boolean(id)),
          ),
        );

        if (uniqueResourceIds.length > 0 && typeof apiClient.request === 'function') {
          const detailEntries = await Promise.all(
            uniqueResourceIds.map(async (resourceId) => {
              try {
                const detail = await apiClient.request<CatalogueResourceDetailDto>(
                  `/catalogue/resources/${encodeURIComponent(resourceId)}`,
                  { method: 'GET', signal: controller.signal },
                );
                return [resourceId, detail ?? null] as const;
              } catch {
                return [resourceId, null] as const;
              }
            }),
          );

          if (!isStaleAttempt()) {
            const nextDetails: Record<string, CatalogueResourceDetailDto | null> = {};
            for (const [id, detail] of detailEntries) {
              nextDetails[id] = detail;
            }
            setResourceDetails(nextDetails);
          }
        }
      } else if (!isAbortError(entitlementsResult.reason)) {
        const msg =
          entitlementsResult.reason instanceof ApiClientError
            ? sanitizeCommerceErrorMessage(
                entitlementsResult.reason.code,
                entitlementsResult.reason.message,
              )
            : 'Unable to verify your purchased resource access right now.';
        setEntitlementsState({ status: 'error', data: null, error: msg });
      }
    }

    void loadDashboardData();

    return () => {
      attemptIdRef.current += 1;
      controller.abort();
    };
  }, [activeUserId, apiClient, handleAuthExpired, reloadNonce]);

  useEffect(() => {
    activeScopeUserIdRef.current = activeUserId;
    savedAttemptIdRef.current += 1;
    const currentAttempt = savedAttemptIdRef.current;

    if (!activeUserId) {
      setSavedCount(null);
      setSavedLibraryState({ status: 'ready', data: [], error: null });
      return;
    }

    setSavedCount(null);

    if (typeof apiClient.requestEnvelope !== 'function') {
      setSavedLibraryState({
        status: 'error',
        data: null,
        error: 'Unable to load your saved resources right now.',
      });
      return;
    }

    const controller = new AbortController();
    setSavedLibraryState({ status: 'loading', data: null, error: null });

    const isStale = () =>
      controller.signal.aborted ||
      savedAttemptIdRef.current !== currentAttempt ||
      activeScopeUserIdRef.current !== activeUserId;

    async function loadSavedLibrary() {
      try {
        const response =
          await apiClient.requestEnvelope!<ListSavedResourcesResponseDto>(
            '/library/resources?page=1&pageSize=4',
            { method: 'GET', signal: controller.signal },
          );

        if (isStale()) {
          return;
        }

        const nextItems = Array.isArray(response?.data) ? response.data.slice(0, 4) : [];
        if (typeof response?.pagination?.total === 'number' && response.pagination.total >= 0) {
          setSavedCount(response.pagination.total);
        }
        setSavedLibraryState({ status: 'ready', data: nextItems, error: null });
      } catch (err) {
        if (isStale() || isAbortError(err)) {
          return;
        }

        if (isUnauthenticatedError(err)) {
          handleAuthExpired(activeUserId);
          return;
        }

        const msg =
          err instanceof ApiClientError
            ? sanitizeDashboardDomainError(
                err.message,
                'Unable to load your saved resources right now.',
              )
            : 'Unable to load your saved resources right now.';
        setSavedLibraryState({ status: 'error', data: null, error: msg });
      }
    }

    void loadSavedLibrary();

    return () => {
      savedAttemptIdRef.current += 1;
      controller.abort();
    };
  }, [activeUserId, apiClient, handleAuthExpired, savedReloadNonce]);

  useEffect(() => {
    activeScopeUserIdRef.current = activeUserId;
    calendarAttemptIdRef.current += 1;
    const currentAttempt = calendarAttemptIdRef.current;

    if (!activeUserId) {
      setCalendarState({ status: 'ready', data: [], error: null });
      return;
    }

    if (typeof apiClient.getPersonalCalendar !== 'function') {
      setCalendarState({
        status: 'error',
        data: null,
        error: 'Unable to load your personal calendar right now.',
      });
      return;
    }

    const controller = new AbortController();
    setCalendarState({ status: 'loading', data: null, error: null });

    const isStale = () =>
      controller.signal.aborted ||
      calendarAttemptIdRef.current !== currentAttempt ||
      activeScopeUserIdRef.current !== activeUserId;

    async function loadPersonalCalendarPreview() {
      const windowBounds = computeUpcomingCalendarWindow(nowIso);
      try {
        const view = await apiClient.getPersonalCalendar!(
          {
            country: 'ke',
            startDate: windowBounds.startDate,
            endDate: windowBounds.endDate,
          },
          controller.signal,
        );

        if (isStale()) {
          return;
        }

        const upcomingEvents = selectUpcomingPersonalEvents(
          view,
          windowBounds.todayIso,
          3,
        );
        setCalendarState({ status: 'ready', data: upcomingEvents, error: null });
      } catch (err) {
        if (isStale() || isAbortError(err)) {
          return;
        }

        if (isUnauthenticatedError(err)) {
          handleAuthExpired(activeUserId);
          return;
        }

        const msg =
          err instanceof ApiClientError
            ? sanitizeDashboardDomainError(
                err.message,
                'Unable to load your upcoming calendar events right now.',
              )
            : 'Unable to load your upcoming calendar events right now.';
        setCalendarState({ status: 'error', data: null, error: msg });
      }
    }

    void loadPersonalCalendarPreview();

    return () => {
      calendarAttemptIdRef.current += 1;
      controller.abort();
    };
  }, [activeUserId, apiClient, calendarReloadNonce, handleAuthExpired, nowIso]);

  useEffect(() => {
    activeScopeUserIdRef.current = activeUserId;
    notificationsAttemptIdRef.current += 1;
    const currentAttempt = notificationsAttemptIdRef.current;

    if (!activeUserId) {
      setNotificationsState({
        status: 'ready',
        data: { items: [], unreadCount: null },
        error: null,
      });
      return;
    }

    if (typeof apiClient.listNotifications !== 'function') {
      setNotificationsState({
        status: 'error',
        data: null,
        error: 'Unable to load your recent notifications right now.',
      });
      return;
    }

    const controller = new AbortController();
    const syncToken = notificationUnreadRef.current?.beginExternalSync(activeUserId) ?? null;
    setNotificationsState({ status: 'loading', data: null, error: null });

    const isStale = () =>
      controller.signal.aborted ||
      notificationsAttemptIdRef.current !== currentAttempt ||
      activeScopeUserIdRef.current !== activeUserId;

    async function loadRecentNotifications() {
      try {
        const response = await apiClient.listNotifications!(
          { page: 1, limit: 3 },
          controller.signal,
        );

        if (isStale()) {
          return;
        }

        const items = Array.isArray(response?.items) ? response.items.slice(0, 3) : [];
        const unreadCount =
          typeof response?.unreadCount === 'number' &&
          Number.isFinite(response.unreadCount) &&
          response.unreadCount >= 0
            ? response.unreadCount
            : null;

        setNotificationsState({
          status: 'ready',
          data: { items, unreadCount },
          error: null,
        });
        if (unreadCount !== null) {
          notificationUnreadRef.current?.syncUnreadCount(activeUserId, unreadCount);
        } else {
          notificationUnreadRef.current?.endExternalSync(syncToken);
        }
      } catch (err) {
        if (isStale() || isAbortError(err)) {
          return;
        }

        if (isUnauthenticatedError(err)) {
          notificationUnreadRef.current?.endExternalSync(syncToken, { failed: true });
          handleAuthExpired(activeUserId);
          return;
        }

        const msg =
          err instanceof ApiClientError
            ? sanitizeNotificationErrorMessage({
                status: err.status,
                code: err.code,
                message: err.message,
                fallback: 'Unable to load your recent notifications right now.',
              })
            : 'Unable to load your recent notifications right now.';
        setNotificationsState({ status: 'error', data: null, error: msg });
        notificationUnreadRef.current?.endExternalSync(syncToken, { failed: true });
      }
    }

    void loadRecentNotifications();

    return () => {
      notificationsAttemptIdRef.current += 1;
      controller.abort();
      notificationUnreadRef.current?.endExternalSync(syncToken);
    };
  }, [activeUserId, apiClient, handleAuthExpired, notificationsReloadNonce]);

  const handleRetry = useCallback(() => {
    setReloadNonce((prev) => prev + 1);
  }, []);

  const handleRetrySaved = useCallback(() => {
    setSavedReloadNonce((prev) => prev + 1);
  }, []);

  const handleRetryCalendar = useCallback(() => {
    setCalendarReloadNonce((prev) => prev + 1);
  }, []);

  const handleRetryNotifications = useCallback(() => {
    setNotificationsReloadNonce((prev) => prev + 1);
  }, []);

  const accountSummary = useMemo(() => {
    if (!user) return null;
    return buildSafeAccountSummary(user, savedCount);
  }, [savedCount, user]);

  const profileCompleteness = useMemo(() => {
    if (!user) return null;
    return assessTeacherProfileCompleteness(user);
  }, [user]);

  const discoveryPlan = useMemo(() => {
    if (!user) return null;
    return buildCurriculumDiscoveryPlan(user);
  }, [user]);

  const entitlementViewModels = useMemo(() => {
    if (entitlementsState.status !== 'ready') return [];
    return entitlementsState.data.map((entitlement) => {
      const normalizedResId = normalizeEntityUuid(entitlement.resourceId);
      const detail = normalizedResId ? (resourceDetails[normalizedResId] ?? null) : null;
      return buildLearnerEntitlementViewModel({
        entitlement,
        resourceDetail: detail,
      });
    });
  }, [entitlementsState, resourceDetails]);

  const activeEntitlements = useMemo(
    () => entitlementViewModels.filter((item) => item.isAccessActive),
    [entitlementViewModels],
  );

  const orderViewModels = useMemo(() => {
    if (ordersState.status !== 'ready') return [];
    const entList = entitlementsState.status === 'ready' ? entitlementsState.data : [];
    const entLoaded = entitlementsState.status === 'ready';
    return ordersState.data.map((order) =>
      buildLearnerOrderViewModel({
        order,
        entitlements: entList,
        entitlementsLoaded: entLoaded,
      }),
    );
  }, [entitlementsState, ordersState]);

  const actionOrProcessingCount = useMemo(
    () =>
      orderViewModels.filter(
        (item) =>
          item.filterCategory === 'ACTION_REQUIRED' ||
          item.filterCategory === 'PROCESSING',
      ).length,
    [orderViewModels],
  );

  if (!user || !accountSummary) {
    return null;
  }

  return (
    <div
      data-testid="learner-dashboard-shell"
      className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8 space-y-6"
    >
      {/* Welcome & Safe Account Summary */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              ElimuPin Workspace
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Dashboard
            </h1>
            <p className="text-sm font-medium text-[var(--text-primary)]">
              Welcome back, {accountSummary.displayName}
            </p>
            <p
              data-testid="dashboard-account-meta"
              className="text-sm text-[var(--text-secondary)]"
            >
              {accountSummary.email}
              {accountSummary.schoolName ? ` · ${accountSummary.schoolName}` : ''}
              {' · '}
              <span>{accountSummary.roleSummaryLabel}</span>
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {accountSummary.curriculum} curriculum ·{' '}
              <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                {accountSummary.gradeCount}
              </span>{' '}
              selected grades ·{' '}
              <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                {accountSummary.subjectCount}
              </span>{' '}
              subjects
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/dashboard/profile"
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Teacher Profile
            </Link>
            <Link
              href="/ke/resources"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Browse Catalogue
            </Link>
          </div>
        </div>
      </section>

      {/* 3 Authoritative Summary Cards */}
      <section
        aria-label="Account summary"
        className="grid grid-cols-1 gap-4 sm:grid-cols-3"
      >
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-xs flex flex-col justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Purchased Resources
            </p>
            <p
              data-testid="dashboard-entitlements-count"
              className="font-mono-tabular text-2xl font-bold text-[var(--text-primary)]"
            >
              {entitlementsState.status === 'loading'
                ? '…'
                : entitlementsState.status === 'error'
                  ? 'Unavailable'
                  : activeEntitlements.length}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {entitlementsState.status === 'error'
                ? 'Could not verify active entitlements'
                : 'Verified active entitlements on your account'}
            </p>
          </div>
          <Link
            href="/dashboard/entitlements"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            View Purchased Resources →
          </Link>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-xs flex flex-col justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Orders &amp; Purchases
            </p>
            <p
              data-testid="dashboard-orders-count"
              className="font-mono-tabular text-2xl font-bold text-[var(--text-primary)]"
            >
              {ordersState.status === 'loading'
                ? '…'
                : ordersState.status === 'error'
                  ? 'Unavailable'
                  : orderViewModels.length}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {ordersState.status === 'error'
                ? 'Could not load order history'
                : actionOrProcessingCount > 0
                  ? `${actionOrProcessingCount} pending or in-progress`
                  : 'All M-Pesa checkout records'}
            </p>
          </div>
          <Link
            href="/dashboard/orders"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            View Orders →
          </Link>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-xs flex flex-col justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Saved Library
            </p>
            <p
              data-testid="dashboard-saved-count"
              className="font-mono-tabular text-2xl font-bold text-[var(--text-primary)]"
            >
              {accountSummary.savedCount}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Bookmarked CBC teaching &amp; revision materials
            </p>
          </div>
          <Link
            href="/dashboard/library"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            Open Saved Library →
          </Link>
        </div>
      </section>

      {/* Compact Teaching-Focus & Profile-Completeness Callout */}
      {profileCompleteness && discoveryPlan ? (
        <section
          aria-label="Teaching focus and profile completeness"
          data-testid="dashboard-profile-completeness-callout"
          className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-5 py-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Teaching Profile Completeness:{' '}
                <span className="font-mono-tabular">{profileCompleteness.percentage}%</span>
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {profileCompleteness.nextIncompleteDimension
                  ? `Next optional step: ${profileCompleteness.nextIncompleteDimension.label}.`
                  : profileCompleteness.statusMessage}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/dashboard/profile"
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                {profileCompleteness.missingActionableCount > 0
                  ? 'Complete Profile Details'
                  : 'Review Profile Preferences'}
              </Link>
              {discoveryPlan.hasProfilePreferences ? (
                <Link
                  href={discoveryPlan.primaryShortcut.href}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--accent-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  {discoveryPlan.primaryShortcut.label}
                </Link>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      {/* Main Two-Column Activity & Access Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Purchased Resources Preview */}
        <section
          aria-labelledby="dashboard-entitlements-heading"
          className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="dashboard-entitlements-heading"
                className="text-lg font-bold text-[var(--text-primary)]"
              >
                Active Purchased Resources
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Verified directly from your account entitlements
              </p>
            </div>
            <Link
              href="/dashboard/entitlements"
              className="inline-flex min-h-11 items-center text-xs font-semibold text-[var(--accent-primary)] hover:underline"
            >
              All Purchased Resources
            </Link>
          </div>

          {entitlementsState.status === 'loading' ? (
            <div
              data-testid="dashboard-entitlements-loading"
              aria-busy="true"
              className="space-y-3"
            >
              <div className="h-24 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
              <div className="h-24 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
            </div>
          ) : entitlementsState.status === 'error' ? (
            <div
              role="alert"
              data-testid="dashboard-entitlements-error"
              className="rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-4 text-sm text-[var(--status-error-text)] space-y-3"
            >
              <p>{entitlementsState.error}</p>
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : activeEntitlements.length === 0 ? (
            <div
              data-testid="dashboard-entitlements-empty"
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-5 text-sm text-[var(--text-secondary)] space-y-3"
            >
              <p>You do not have any active purchased resource entitlements yet.</p>
              <Link
                href="/ke/resources"
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                Explore Paid &amp; Free Resources
              </Link>
            </div>
          ) : (
            <ul
              data-testid="dashboard-entitlements-list"
              className="space-y-3"
            >
              {activeEntitlements.slice(0, 3).map((item) => (
                <li
                  key={item.entitlementId}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        {item.displayTitle}
                      </h3>
                      <p className="font-mono-tabular text-xs text-[var(--text-muted)]">
                        Granted {formatLearnerDate(item.startsAtIso)}
                        {item.endsAtIso
                          ? ` · Expires ${formatLearnerDate(item.endsAtIso)}`
                          : ' · Ongoing access'}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${getStatusToneClasses(item.statusDisplay.tone)}`}
                    >
                      {item.statusDisplay.label}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {item.resourceAvailability === 'AVAILABLE' && item.resourceDetail ? (
                      <DownloadButton
                        resourceId={item.resourceId}
                        fileId={item.resourceDetail.primaryFile?.id}
                        filename={
                          item.resourceDetail.primaryFile?.originalFilename ??
                          item.displayTitle
                        }
                        qualityLabel={item.resourceDetail.qualityLabel}
                        commerce={item.resourceDetail.commerce}
                        resourceSlug={item.resourceDetail.slug}
                        countryPrefix={item.resourceDetail.country.urlPrefix}
                        label="Download"
                        apiClient={apiClient}
                      />
                    ) : null}
                    {item.canonicalResourceHref ? (
                      <Link
                        href={item.canonicalResourceHref}
                        className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                      >
                        Open Resource
                      </Link>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Recent Orders Preview */}
        <section
          aria-labelledby="dashboard-orders-heading"
          className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="dashboard-orders-heading"
                className="text-lg font-bold text-[var(--text-primary)]"
              >
                Recent Orders
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Separate order and M-Pesa payment verification state
              </p>
            </div>
            <Link
              href="/dashboard/orders"
              className="inline-flex min-h-11 items-center text-xs font-semibold text-[var(--accent-primary)] hover:underline"
            >
              All Orders
            </Link>
          </div>

          {ordersState.status === 'loading' ? (
            <div
              data-testid="dashboard-orders-loading"
              aria-busy="true"
              className="space-y-3"
            >
              <div className="h-24 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
              <div className="h-24 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
            </div>
          ) : ordersState.status === 'error' ? (
            <div
              role="alert"
              data-testid="dashboard-orders-error"
              className="rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-4 text-sm text-[var(--status-error-text)] space-y-3"
            >
              <p>{ordersState.error}</p>
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : orderViewModels.length === 0 ? (
            <div
              data-testid="dashboard-orders-empty"
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-5 text-sm text-[var(--text-secondary)] space-y-3"
            >
              <p>You have not placed any orders yet.</p>
              <Link
                href="/ke/resources"
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                Browse Resources
              </Link>
            </div>
          ) : (
            <ul
              data-testid="dashboard-orders-list"
              className="space-y-3"
            >
              {orderViewModels.slice(0, 4).map((item) => (
                <li
                  key={item.orderId}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="font-mono-tabular text-[11px] font-semibold text-[var(--text-muted)]">
                        {item.shortReference} · {formatLearnerDate(item.createdAtIso)}
                      </p>
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        {item.resourceTitle}
                      </h3>
                    </div>
                    <span className="font-mono-tabular text-sm font-bold text-[var(--text-primary)]">
                      {item.formattedTotal}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-semibold ${getStatusToneClasses(item.orderStatusDisplay.tone)}`}
                    >
                      Order: {item.orderStatusDisplay.label}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-semibold ${getStatusToneClasses(item.paymentStatusDisplay.tone)}`}
                    >
                      Payment: {item.paymentStatusDisplay.label}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <Link
                      href={`/dashboard/orders/${encodeURIComponent(item.orderId)}`}
                      className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      Order Details
                    </Link>
                    {item.recoveryAction.kind !== 'NONE' && item.recoveryAction.href ? (
                      <Link
                        href={item.recoveryAction.href}
                        className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)]"
                      >
                        {item.recoveryAction.label}
                      </Link>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Saved Library Preview */}
      <DashboardSavedLibraryPreview
        state={savedLibraryState}
        savedTotal={accountSummary.savedCount}
        onRetry={handleRetrySaved}
      />

      {/* Upcoming Personal Calendar & Recent Notifications Two-Column Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <DashboardUpcomingCalendarPreview
          state={calendarState}
          onRetry={handleRetryCalendar}
        />

        <DashboardNotificationsPreview
          state={notificationsState}
          onRetry={handleRetryNotifications}
        />
      </div>

      {/* Continue Exploring Recommendations */}
      <ContinueExploringSection
        country="ke"
        limit={6}
        userScopeKey={activeUserId}
        apiClient={apiClient}
      />
    </div>
  );
}
