'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import { sanitizeCommerceErrorMessage } from '@/lib/api/commerce-format';
import {
  ApiClientError,
  type EntitlementDto,
  type OrderDto,
} from '@/lib/api/types';
import { useAuth } from '@/lib/auth/auth-context';
import { isAbortError, isUnauthenticatedError } from '@/lib/commerce/checkout-verification';
import {
  buildLearnerOrderViewModel,
  formatLearnerDateTime,
  getStatusToneClasses,
  type OrderFilterCategory,
} from '@/lib/learner/learner-commerce';

export interface LearnerOrdersShellProps {
  apiClient?: Pick<BrowserApiClient, 'getUserOrders' | 'getUserEntitlements'>;
}

const FILTER_OPTIONS: ReadonlyArray<{
  id: OrderFilterCategory;
  label: string;
}> = [
  { id: 'ALL', label: 'All Orders' },
  { id: 'ACTION_REQUIRED', label: 'Action Needed' },
  { id: 'PROCESSING', label: 'In Progress' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'CLOSED', label: 'Cancelled / Closed' },
];

export function LearnerOrdersShell({
  apiClient = browserApiClient,
}: LearnerOrdersShellProps) {
  const router = useRouter();
  const { user, isAuthenticated, refreshUser } = useAuth();
  const activeUserId = isAuthenticated && user?.id ? user.id : null;

  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [entitlements, setEntitlements] = useState<EntitlementDto[]>([]);
  const [entitlementsLoaded, setEntitlementsLoaded] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<OrderFilterCategory>('ALL');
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
      setOrders([]);
      setEntitlements([]);
      setEntitlementsLoaded(false);
      setIsLoading(false);
      setErrorMessage(null);
      return;
    }

    const controller = new AbortController();
    setOrders([]);
    setEntitlements([]);
    setEntitlementsLoaded(false);
    setIsLoading(true);
    setErrorMessage(null);

    const isStaleAttempt = () =>
      controller.signal.aborted ||
      attemptIdRef.current !== currentAttemptId ||
      activeScopeUserIdRef.current !== activeUserId;

    async function loadOrders() {
      const [ordersResult, entitlementsResult] = await Promise.allSettled([
        apiClient.getUserOrders(controller.signal),
        apiClient.getUserEntitlements(controller.signal),
      ]);

      if (isStaleAttempt()) {
        return;
      }

      if (
        (ordersResult.status === 'rejected' && isUnauthenticatedError(ordersResult.reason)) ||
        (entitlementsResult.status === 'rejected' &&
          isUnauthenticatedError(entitlementsResult.reason))
      ) {
        void refreshUserRef.current().catch(() => undefined);
        routerRef.current.replace('/login?next=%2Fdashboard%2Forders');
        return;
      }

      if (ordersResult.status === 'rejected') {
        if (isAbortError(ordersResult.reason)) {
          return;
        }
        const message =
          ordersResult.reason instanceof ApiClientError
            ? sanitizeCommerceErrorMessage(
                ordersResult.reason.code,
                ordersResult.reason.message,
              )
            : 'Unable to load your order history right now. Please try again.';
        setErrorMessage(message);
        setIsLoading(false);
        return;
      }

      const rawOrders = Array.isArray(ordersResult.value) ? ordersResult.value : [];
      setOrders(rawOrders);

      if (entitlementsResult.status === 'fulfilled') {
        setEntitlements(
          Array.isArray(entitlementsResult.value) ? entitlementsResult.value : [],
        );
        setEntitlementsLoaded(true);
      } else {
        // Fail closed on entitlements if that secondary call fails
        setEntitlements([]);
        setEntitlementsLoaded(false);
      }

      setIsLoading(false);
    }

    void loadOrders();

    return () => {
      attemptIdRef.current += 1;
      controller.abort();
    };
  }, [activeUserId, apiClient, reloadNonce]);

  const handleRetry = useCallback(() => {
    setReloadNonce((prev) => prev + 1);
  }, []);

  const orderViewModels = useMemo(
    () =>
      orders.map((order) =>
        buildLearnerOrderViewModel({
          order,
          entitlements,
          entitlementsLoaded,
        }),
      ),
    [entitlements, entitlementsLoaded, orders],
  );

  const filterCounts = useMemo(() => {
    const counts: Record<OrderFilterCategory, number> = {
      ALL: orderViewModels.length,
      ACTION_REQUIRED: 0,
      PROCESSING: 0,
      COMPLETED: 0,
      CLOSED: 0,
    };
    for (const item of orderViewModels) {
      counts[item.filterCategory] += 1;
    }
    return counts;
  }, [orderViewModels]);

  const filteredOrders = useMemo(() => {
    if (activeFilter === 'ALL') {
      return orderViewModels;
    }
    return orderViewModels.filter((item) => item.filterCategory === activeFilter);
  }, [activeFilter, orderViewModels]);

  return (
    <div
      data-testid="learner-orders-shell"
      className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8 space-y-6"
    >
      {/* Header */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              Purchase History
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Orders &amp; M-Pesa Payments
            </h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Track order lifecycle, M-Pesa payment confirmation, and verified receipts. Resource downloads are granted exclusively by active entitlements.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)]">
              Total Orders:{' '}
              <span
                data-testid="orders-total-count"
                className="font-mono-tabular font-semibold text-[var(--text-primary)]"
              >
                {isLoading ? '…' : orderViewModels.length}
              </span>
            </div>
            <Link
              href="/dashboard/entitlements"
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Purchased Resources
            </Link>
          </div>
        </div>
      </section>

      {/* Filter Bar */}
      {!isLoading && !errorMessage && orderViewModels.length > 0 ? (
        <div
          role="group"
          aria-label="Filter orders by status"
          className="flex flex-wrap items-center gap-2"
        >
          {FILTER_OPTIONS.map((option) => {
            const isSelected = activeFilter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setActiveFilter(option.id)}
                className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                  isSelected
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{option.label}</span>
                <span className="font-mono-tabular opacity-90">
                  ({filterCounts[option.id]})
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Content States */}
      {isLoading ? (
        <div
          data-testid="orders-loading-skeleton"
          aria-busy="true"
          aria-label="Loading orders"
          className="space-y-4"
        >
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-36 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5"
            />
          ))}
        </div>
      ) : errorMessage ? (
        <div
          role="alert"
          data-testid="orders-error-state"
          className="rounded-2xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-6 text-sm text-[var(--status-error-text)] space-y-4"
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold">Unable to load your orders</h2>
            <p>{errorMessage}</p>
          </div>
          <button
            type="button"
            onClick={handleRetry}
            data-testid="orders-retry-button"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : orderViewModels.length === 0 ? (
        <div
          data-testid="orders-empty-state"
          className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center space-y-4"
        >
          <div className="mx-auto max-w-md space-y-2">
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">
              No orders recorded yet
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              When you initiate checkout for a premium curriculum resource, your order reference, M-Pesa payment status, and verified receipt appear here.
            </p>
          </div>
          <div>
            <Link
              href="/ke/resources"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-5 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)]"
            >
              Browse Resources
            </Link>
          </div>
        </div>
      ) : filteredOrders.length === 0 ? (
        <div
          data-testid="orders-filter-empty-state"
          className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-center space-y-3"
        >
          <p className="text-sm text-[var(--text-secondary)]">
            No orders match this status filter.
          </p>
          <button
            type="button"
            onClick={() => setActiveFilter('ALL')}
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            Show All Orders
          </button>
        </div>
      ) : (
        <ul data-testid="orders-list" className="space-y-4">
          {filteredOrders.map((item) => (
            <li
              key={item.orderId}
              data-testid={`order-card-${item.orderId}`}
              className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-xs space-y-4"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <p className="font-mono-tabular text-xs font-semibold text-[var(--text-muted)]">
                    {item.shortReference} · Created {formatLearnerDateTime(item.createdAtIso)}
                  </p>
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    {item.resourceTitle}
                  </h2>
                </div>

                <p className="font-mono-tabular text-lg font-bold text-[var(--text-primary)] shrink-0">
                  {item.formattedTotal}
                </p>
              </div>

              {/* Dual Authoritative Status Row */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  data-testid={`order-status-${item.orderId}`}
                  className={`inline-flex items-center rounded-md border px-2.5 py-1 font-semibold ${getStatusToneClasses(item.orderStatusDisplay.tone)}`}
                >
                  Order Status: {item.orderStatusDisplay.label}
                </span>
                <span
                  data-testid={`payment-status-${item.orderId}`}
                  className={`inline-flex items-center rounded-md border px-2.5 py-1 font-semibold ${getStatusToneClasses(item.paymentStatusDisplay.tone)}`}
                >
                  Payment Status: {item.paymentStatusDisplay.label}
                </span>
                {item.verifiedReceipt ? (
                  <span
                    data-testid={`verified-receipt-${item.orderId}`}
                    className="inline-flex items-center rounded-md border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-2.5 py-1 font-mono-tabular font-semibold text-[var(--status-ok-text)]"
                  >
                    Receipt: {item.verifiedReceipt.receiptNumber}
                  </span>
                ) : null}
              </div>

              {/* Fail-closed Lifecycle & Access Verification Guidance */}
              <div
                className={`rounded-xl border px-4 py-3 text-xs ${getStatusToneClasses(
                  item.lifecycle.statusTone,
                )} space-y-1`}
              >
                <p className="font-semibold">{item.lifecycle.statusTitle}</p>
                <p>{item.lifecycle.statusDescription}</p>
                {item.orderStatus === 'COMPLETED' &&
                item.entitlementVerificationState === 'NOT_ACTIVE' ? (
                  <p
                    data-testid={`order-missing-entitlement-warning-${item.orderId}`}
                    className="pt-1 font-semibold"
                  >
                    Access verification: No active entitlement is currently linked on your account for this resource yet. Do not assume download access until Purchased Resources confirms an active entitlement.
                  </p>
                ) : null}
              </div>

              {/* Action Row */}
              <div className="flex flex-wrap items-center gap-2.5">
                <Link
                  href={`/dashboard/orders/${encodeURIComponent(item.orderId)}`}
                  data-testid={`order-detail-link-${item.orderId}`}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  View Order Details
                </Link>

                {item.recoveryAction.kind !== 'NONE' && item.recoveryAction.href ? (
                  <Link
                    href={item.recoveryAction.href}
                    data-testid={`order-recovery-link-${item.orderId}`}
                    className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold whitespace-nowrap text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    {item.recoveryAction.label}
                  </Link>
                ) : null}

                {item.hasActiveEntitlement ? (
                  <Link
                    href="/dashboard/entitlements"
                    className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold whitespace-nowrap text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Access Purchased Resource
                  </Link>
                ) : item.resourceSlug ? (
                  <Link
                    href={item.resourceBackHref}
                    className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-xs font-semibold whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    View Resource Page
                  </Link>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
