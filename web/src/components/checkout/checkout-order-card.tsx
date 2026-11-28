import Link from 'next/link';
import React from 'react';
import { Button } from '@/components/ui/button';
import { StatusNotice } from '@/components/ui/status-notice';
import { SurfaceCard } from '@/components/ui/surface-card';
import { type ValidatedOrderSnapshot } from '@/lib/commerce/checkout-order';
import {
  assessCheckoutPaymentLifecycle,
  type CheckoutPaymentLifecycleAssessment,
} from '@/lib/commerce/checkout-payment';

export interface CheckoutOrderCardProps {
  snapshot: ValidatedOrderSnapshot;
  accountLabel?: string;
  lifecycle?: CheckoutPaymentLifecycleAssessment;
  isNewlyCreated?: boolean;
  isRefreshingStatus?: boolean;
  onRefreshStatus?: () => void;
}

const ORDER_STATUS_BADGE_LABELS: Record<ValidatedOrderSnapshot['effectiveRecoveryStatus'], string> = {
  READY_TO_PAY: 'Ready for M-Pesa Payment',
  PAYMENT_PENDING_DISPATCH: 'Verification Pending',
  PAYMENT_PROCESSING: 'Payment Processing',
  RECONCILIATION_REQUIRED: 'Under Verification',
  COMPLETED: 'Completed',
  RETRY_ALLOWED: 'Payment Retry Available',
};

export function CheckoutOrderCard({
  snapshot,
  accountLabel,
  lifecycle,
  isNewlyCreated = false,
  isRefreshingStatus = false,
  onRefreshStatus,
}: CheckoutOrderCardProps) {
  const resolvedLifecycle =
    lifecycle ?? assessCheckoutPaymentLifecycle({ order: snapshot.order });

  const isCompleted = resolvedLifecycle.phase === 'COMPLETED';
  const isAlreadyEntitled = resolvedLifecycle.phase === 'ALREADY_ENTITLED';
  const isTerminalCancelled = resolvedLifecycle.phase === 'TERMINAL_CANCELLED';
  const isTerminalClosed =
    isTerminalCancelled || resolvedLifecycle.phase === 'TERMINAL_FAILED';
  const hasDownloadAccess = isCompleted || isAlreadyEntitled;

  const badgeLabel = isTerminalCancelled
    ? 'Cancelled'
    : resolvedLifecycle.phase === 'TERMINAL_FAILED'
      ? 'Closed'
      : isCompleted
        ? 'Completed'
        : isAlreadyEntitled
          ? 'Access Active'
          : ORDER_STATUS_BADGE_LABELS[snapshot.effectiveRecoveryStatus];

  return (
    <SurfaceCard
      as="section"
      padding="lg"
      aria-labelledby="checkout-order-heading"
      data-testid="checkout-order-card"
      className="space-y-5"
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            {isNewlyCreated ? 'Order Created' : 'Recovered Order Summary'}
          </p>
          <span
            data-testid="checkout-order-status-badge"
            className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]"
          >
            {badgeLabel}
          </span>
        </div>

        <h2
          id="checkout-order-heading"
          className="text-xl font-bold tracking-tight text-[var(--text-primary)]"
        >
          {snapshot.resourceTitle}
        </h2>
      </div>

      <StatusNotice tone={resolvedLifecycle.statusTone} title={resolvedLifecycle.statusTitle}>
        <p>{resolvedLifecycle.statusDescription}</p>
      </StatusNotice>

      <dl className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 text-sm">
        {accountLabel ? (
          <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <dt className="text-[var(--text-secondary)]">Educator Account</dt>
            <dd className="font-medium text-[var(--text-primary)]">{accountLabel}</dd>
          </div>
        ) : null}

        <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <dt className="text-[var(--text-secondary)]">Order Reference</dt>
          <dd
            data-testid="checkout-order-id"
            className="font-mono-tabular text-xs font-medium text-[var(--text-primary)]"
          >
            {snapshot.orderId}
          </dd>
        </div>

        <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <dt className="text-[var(--text-secondary)]">Quantity</dt>
          <dd className="font-mono-tabular font-medium text-[var(--text-primary)]">1</dd>
        </div>

        <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <dt className="text-[var(--text-secondary)]">Payment Method</dt>
          <dd className="font-medium text-[var(--text-primary)]">M-Pesa (KES)</dd>
        </div>

        {isCompleted && resolvedLifecycle.verifiedReceipt ? (
          <div
            data-testid="checkout-order-verified-receipt-row"
            className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <dt className="text-[var(--text-secondary)]">
              {resolvedLifecycle.verifiedReceipt.verificationLabel}
            </dt>
            <dd
              data-testid="checkout-order-verified-receipt"
              className="font-mono-tabular font-semibold text-[var(--text-primary)]"
            >
              {resolvedLifecycle.verifiedReceipt.receiptNumber}
            </dd>
          </div>
        ) : null}

        <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <dt className="font-semibold text-[var(--text-primary)]">Order Total</dt>
          <dd
            data-testid="checkout-order-total"
            className="font-mono-tabular text-lg font-bold text-[var(--text-primary)]"
          >
            {snapshot.formattedTotal}
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        {hasDownloadAccess ? (
          <>
            <Link
              href={snapshot.resourceBackHref}
              data-testid="checkout-order-download-link"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Return to Resource to Download
            </Link>
            <Link
              href="/dashboard/library"
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Go to My Library
            </Link>
          </>
        ) : (
          <>
            {onRefreshStatus && !isTerminalClosed && resolvedLifecycle.canManualCheckStatus ? (
              <Button
                type="button"
                variant="secondary"
                onClick={onRefreshStatus}
                disabled={isRefreshingStatus}
                data-testid="checkout-order-refresh-btn"
              >
                {isRefreshingStatus ? 'Checking Order Status...' : 'Refresh Order Status'}
              </Button>
            ) : null}
            <Link
              href={snapshot.resourceBackHref}
              data-testid="checkout-order-return-link"
              className={
                isTerminalClosed
                  ? 'inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]'
                  : 'inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]'
              }
            >
              Return to Resource
            </Link>
          </>
        )}
      </div>
    </SurfaceCard>
  );
}
