'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DownloadButton } from '@/components/resource-detail/download-button';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import { sanitizeCommerceErrorMessage } from '@/lib/api/commerce-format';
import {
  ApiClientError,
  type CatalogueResourceDetailDto,
  type EntitlementDto,
  type ListSavedResourcesResponseDto,
  type OrderDto,
} from '@/lib/api/types';
import { useAuth } from '@/lib/auth/auth-context';
import { normalizeEntityUuid } from '@/lib/commerce/checkout-url';
import { isAbortError, isUnauthenticatedError } from '@/lib/commerce/checkout-verification';
import {
  buildLearnerEntitlementViewModel,
  buildLearnerOrderViewModel,
  buildSafeAccountSummary,
  formatLearnerDate,
  getStatusToneClasses,
} from '@/lib/learner/learner-commerce';

export interface LearnerDashboardShellProps {
  apiClient?: Pick<BrowserApiClient, 'getUserOrders' | 'getUserEntitlements' | 'request'> &
    Partial<Pick<BrowserApiClient, 'requestEnvelope'>>;
}

type DomainLoadState<T> =
  | { status: 'loading'; data: T | null; error: null }
  | { status: 'ready'; data: T; error: null }
  | { status: 'error'; data: null; error: string };

export function LearnerDashboardShell({
  apiClient = browserApiClient,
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

  const attemptIdRef = useRef<number>(0);
  const activeScopeUserIdRef = useRef<string | null>(activeUserId);
  const routerRef = useRef(router);
  routerRef.current = router;
  const refreshUserRef = useRef(refreshUser);
  refreshUserRef.current = refreshUser;

  useEffect(() => {
    activeScopeUserIdRef.current = activeUserId;
    attemptIdRef.current += 1;
    const currentAttemptId = attemptIdRef.current;

    if (!activeUserId) {
      setOrdersState({ status: 'ready', data: [], error: null });
      setEntitlementsState({ status: 'ready', data: [], error: null });
      setResourceDetails({});
      setSavedCount(null);
      return;
    }

    const controller = new AbortController();
    setOrdersState({ status: 'loading', data: null, error: null });
    setEntitlementsState({ status: 'loading', data: null, error: null });
    setResourceDetails({});
    setSavedCount(null);

    const isStaleAttempt = () =>
      controller.signal.aborted ||
      attemptIdRef.current !== currentAttemptId ||
      activeScopeUserIdRef.current !== activeUserId;

    async function loadDashboardData() {
      const ordersPromise = apiClient.getUserOrders(controller.signal);
      const entitlementsPromise = apiClient.getUserEntitlements(controller.signal);
      const savedLibraryPromise =
        typeof apiClient.requestEnvelope === 'function'
          ? apiClient.requestEnvelope<ListSavedResourcesResponseDto>(
              '/library/resources?page=1&pageSize=1',
              { method: 'GET', signal: controller.signal },
            )
          : Promise.resolve(null);

      const [ordersResult, entitlementsResult, libraryResult] = await Promise.allSettled([
        ordersPromise,
        entitlementsPromise,
        savedLibraryPromise,
      ]);

      if (isStaleAttempt()) {
        return;
      }

      const authExpired =
        (ordersResult.status === 'rejected' && isUnauthenticatedError(ordersResult.reason)) ||
        (entitlementsResult.status === 'rejected' &&
          isUnauthenticatedError(entitlementsResult.reason));

      if (authExpired) {
        void refreshUserRef.current().catch(() => undefined);
        routerRef.current.replace('/login?next=%2Fdashboard');
        return;
      }

      if (
        libraryResult.status === 'fulfilled' &&
        libraryResult.value &&
        typeof libraryResult.value.pagination?.total === 'number'
      ) {
        setSavedCount(libraryResult.value.pagination.total);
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
  }, [activeUserId, apiClient, reloadNonce]);

  const handleRetry = useCallback(() => {
    setReloadNonce((prev) => prev + 1);
  }, []);

  const accountSummary = useMemo(() => {
    if (!user) return null;
    return buildSafeAccountSummary(user, savedCount);
  }, [savedCount, user]);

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
              Learner Workspace
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Welcome back, {accountSummary.displayName}
            </h1>
            <p
              data-testid="dashboard-account-meta"
              className="text-sm text-[var(--text-secondary)]"
            >
              {accountSummary.email}
              {accountSummary.schoolName ? ` · ${accountSummary.schoolName}` : ''}
              {' · '}
              <span className="capitalize">{accountSummary.primaryRoleLabel}</span>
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
              Account Profile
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
    </div>
  );
}
