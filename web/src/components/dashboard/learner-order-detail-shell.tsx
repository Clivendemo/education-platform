'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import { sanitizeCommerceErrorMessage } from '@/lib/api/commerce-format';
import {
  ApiClientError,
  type EntitlementDto,
  type OrderDto,
} from '@/lib/api/types';
import { useAuth } from '@/lib/auth/auth-context';
import { normalizeEntityUuid } from '@/lib/commerce/checkout-url';
import { isAbortError, isUnauthenticatedError } from '@/lib/commerce/checkout-verification';
import {
  buildLearnerOrderViewModel,
  formatLearnerDateTime,
  getStatusToneClasses,
} from '@/lib/learner/learner-commerce';

export interface LearnerOrderDetailShellProps {
  orderId: string;
  apiClient?: Pick<BrowserApiClient, 'getOrderById' | 'getUserEntitlements'>;
}

export function LearnerOrderDetailShell({
  orderId,
  apiClient = browserApiClient,
}: LearnerOrderDetailShellProps) {
  const router = useRouter();
  const { user, isAuthenticated, refreshUser } = useAuth();
  const activeUserId = isAuthenticated && user?.id ? user.id : null;
  const normalizedOrderId = normalizeEntityUuid(orderId);

  const [order, setOrder] = useState<OrderDto | null>(null);
  const [entitlements, setEntitlements] = useState<EntitlementDto[]>([]);
  const [entitlementsLoaded, setEntitlementsLoaded] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorState, setErrorState] = useState<{
    kind: 'not_found' | 'forbidden' | 'error';
    message: string;
  } | null>(null);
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
      setOrder(null);
      setEntitlements([]);
      setEntitlementsLoaded(false);
      setIsLoading(false);
      setErrorState(null);
      return;
    }

    if (!normalizedOrderId) {
      setOrder(null);
      setEntitlements([]);
      setEntitlementsLoaded(false);
      setIsLoading(false);
      setErrorState({
        kind: 'not_found',
        message: 'This order reference is invalid or could not be found.',
      });
      return;
    }

    const controller = new AbortController();
    setOrder(null);
    setEntitlements([]);
    setEntitlementsLoaded(false);
    setIsLoading(true);
    setErrorState(null);

    const isStaleAttempt = () =>
      controller.signal.aborted ||
      attemptIdRef.current !== currentAttemptId ||
      activeScopeUserIdRef.current !== activeUserId;

    async function loadOrderDetail() {
      const [orderResult, entitlementsResult] = await Promise.allSettled([
        apiClient.getOrderById(normalizedOrderId!, controller.signal),
        apiClient.getUserEntitlements(controller.signal),
      ]);

      if (isStaleAttempt()) {
        return;
      }

      if (
        (orderResult.status === 'rejected' && isUnauthenticatedError(orderResult.reason)) ||
        (entitlementsResult.status === 'rejected' &&
          isUnauthenticatedError(entitlementsResult.reason))
      ) {
        void refreshUserRef.current().catch(() => undefined);
        const nextUrl = `/dashboard/orders/${encodeURIComponent(normalizedOrderId!)}`;
        routerRef.current.replace(`/login?next=${encodeURIComponent(nextUrl)}`);
        return;
      }

      if (orderResult.status === 'rejected') {
        if (isAbortError(orderResult.reason)) {
          return;
        }
        const err = orderResult.reason;
        if (err instanceof ApiClientError) {
          if (err.status === 404 || err.code === 'ORDER_NOT_FOUND') {
            setErrorState({
              kind: 'not_found',
              message: 'This order could not be found on your account.',
            });
          } else if (err.status === 403 || err.code === 'UNAUTHORIZED_COMMERCE_ACCESS') {
            setErrorState({
              kind: 'forbidden',
              message: 'You do not have permission to view this order.',
            });
          } else {
            setErrorState({
              kind: 'error',
              message: sanitizeCommerceErrorMessage(err.code, err.message),
            });
          }
        } else {
          setErrorState({
            kind: 'error',
            message: 'Unable to load order details right now. Please try again.',
          });
        }
        setIsLoading(false);
        return;
      }

      setOrder(orderResult.value);

      if (entitlementsResult.status === 'fulfilled') {
        setEntitlements(
          Array.isArray(entitlementsResult.value) ? entitlementsResult.value : [],
        );
        setEntitlementsLoaded(true);
      } else {
        setEntitlements([]);
        setEntitlementsLoaded(false);
      }

      setIsLoading(false);
    }

    void loadOrderDetail();

    return () => {
      attemptIdRef.current += 1;
      controller.abort();
    };
  }, [activeUserId, apiClient, normalizedOrderId, reloadNonce]);

  const handleRetry = useCallback(() => {
    setReloadNonce((prev) => prev + 1);
  }, []);

  const viewModel = useMemo(() => {
    if (!order) return null;
    return buildLearnerOrderViewModel({
      order,
      entitlements,
      entitlementsLoaded,
    });
  }, [entitlements, entitlementsLoaded, order]);

  return (
    <div
      data-testid="learner-order-detail-shell"
      className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 lg:px-8 space-y-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/dashboard/orders"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--accent-primary)] hover:underline"
        >
          ← Back to Orders &amp; Purchases
        </Link>
      </div>

      {isLoading ? (
        <div
          data-testid="order-detail-loading"
          aria-busy="true"
          className="space-y-4"
        >
          <div className="h-44 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
          <div className="h-36 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
        </div>
      ) : errorState || !viewModel ? (
        <div
          role="alert"
          data-testid="order-detail-error"
          className="rounded-2xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-6 text-sm text-[var(--status-error-text)] space-y-4"
        >
          <div className="space-y-1">
            <h1 className="text-lg font-bold">
              {errorState?.kind === 'not_found'
                ? 'Order not found'
                : errorState?.kind === 'forbidden'
                  ? 'Access denied'
                  : 'Unable to load order details'}
            </h1>
            <p>{errorState?.message ?? 'Order details are unavailable.'}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {errorState?.kind === 'error' ? (
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                Retry
              </button>
            ) : null}
            <Link
              href="/dashboard/orders"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)]"
            >
              Return to Orders
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Summary Card */}
          <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1">
                <p className="font-mono-tabular text-xs font-semibold text-[var(--text-muted)]">
                  Order Reference: {viewModel.shortReference}
                </p>
                <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                  {viewModel.resourceTitle}
                </h1>
                <p className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                  Created {formatLearnerDateTime(viewModel.createdAtIso)} · Updated{' '}
                  {formatLearnerDateTime(viewModel.updatedAtIso)}
                </p>
              </div>
              <p className="font-mono-tabular text-2xl font-bold text-[var(--text-primary)]">
                {viewModel.formattedTotal}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Order Status
                </p>
                <span
                  data-testid="detail-order-status"
                  className={`inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-semibold ${getStatusToneClasses(viewModel.orderStatusDisplay.tone)}`}
                >
                  {viewModel.orderStatusDisplay.label}
                </span>
              </div>

              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Payment Status
                </p>
                <span
                  data-testid="detail-payment-status"
                  className={`inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-semibold ${getStatusToneClasses(viewModel.paymentStatusDisplay.tone)}`}
                >
                  {viewModel.paymentStatusDisplay.label}
                </span>
              </div>
            </div>

            {viewModel.verifiedReceipt ? (
              <div
                data-testid="detail-verified-receipt"
                className="rounded-xl border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] p-4 text-sm text-[var(--status-ok-text)] space-y-1"
              >
                <p className="text-xs font-semibold uppercase tracking-wider">
                  {viewModel.verifiedReceipt.verificationLabel}
                </p>
                <p className="font-mono-tabular text-base font-bold">
                  {viewModel.verifiedReceipt.receiptNumber}
                </p>
              </div>
            ) : null}

            <div
              role="status"
              className={`rounded-xl border p-4 text-sm ${getStatusToneClasses(viewModel.lifecycle.statusTone)} space-y-1`}
            >
              <p className="font-semibold">{viewModel.lifecycle.statusTitle}</p>
              <p>{viewModel.lifecycle.statusDescription}</p>
            </div>

            {/* Entitlement Verification Separation Notice */}
            <div
              data-testid="detail-entitlement-verification"
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 text-sm space-y-2"
            >
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Account Entitlement Check
              </p>
              {viewModel.entitlementVerificationState === 'VERIFIED_ACTIVE' ? (
                <p className="font-medium text-[var(--status-ok-text)]">
                  Active entitlement verified on your account for this resource.
                </p>
              ) : viewModel.entitlementVerificationState === 'UNAVAILABLE' ? (
                <p className="text-[var(--text-secondary)]">
                  Could not confirm account entitlement status right now. Visit Purchased Resources to verify active access.
                </p>
              ) : (
                <p className="text-[var(--text-secondary)]">
                  No active entitlement is currently active on your account for this order. Access is granted strictly after payment verification and entitlement activation.
                </p>
              )}
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {viewModel.recoveryAction.kind !== 'NONE' && viewModel.recoveryAction.href ? (
                <Link
                  href={viewModel.recoveryAction.href}
                  data-testid="detail-recovery-link"
                  className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  {viewModel.recoveryAction.label}
                </Link>
              ) : null}

              {viewModel.hasActiveEntitlement ? (
                <Link
                  href="/dashboard/entitlements"
                  className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  Open Purchased Resources
                </Link>
              ) : null}

              {viewModel.resourceSlug ? (
                <Link
                  href={viewModel.resourceBackHref}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  View Resource Page
                </Link>
              ) : null}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export function ProtectedLearnerOrderDetail({ orderId }: { orderId: string }) {
  const router = useRouter();
  const { user, isAuthenticated, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      const target = `/dashboard/orders/${encodeURIComponent(orderId)}`;
      router.replace(`/login?next=${encodeURIComponent(target)}`);
    }
  }, [isAuthenticated, isLoading, orderId, router]);

  if (isLoading || !isAuthenticated || !user) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 lg:px-8 space-y-4">
        <div className="h-14 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
        <div className="h-44 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
      </div>
    );
  }

  return (
    <>
      <LearnerDashboardNav activeSection="orders" />
      <LearnerOrderDetailShell orderId={orderId} />
    </>
  );
}
