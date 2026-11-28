import React from 'react';
import { SurfaceCard } from '@/components/ui/surface-card';
import type { CatalogueResourceDetailDto } from '@/lib/api/types';

export interface CheckoutSummaryCardProps {
  resource: CatalogueResourceDetailDto;
  formattedPrice: string;
  accountLabel?: string;
}

export function CheckoutSummaryCard({
  resource,
  formattedPrice,
  accountLabel,
}: CheckoutSummaryCardProps) {
  const metadataItems = [
    resource.curriculum?.name,
    resource.grade?.name,
    resource.subject?.name,
    resource.resourceType?.name,
  ].filter((item): item is string => typeof item === 'string' && item.trim().length > 0);

  return (
    <SurfaceCard
      as="section"
      padding="lg"
      aria-labelledby="checkout-summary-heading"
      data-testid="checkout-summary-card"
      className="space-y-5"
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            Verified Order Summary
          </p>
          <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]">
            M-Pesa Direct
          </span>
        </div>

        <h2
          id="checkout-summary-heading"
          className="text-xl font-bold tracking-tight text-[var(--text-primary)]"
        >
          {resource.title}
        </h2>

        {metadataItems.length > 0 ? (
          <ul
            aria-label="Curriculum metadata"
            className="flex flex-wrap gap-2 pt-1 text-xs text-[var(--text-secondary)]"
          >
            {metadataItems.map((label) => (
              <li
                key={label}
                className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 font-medium"
              >
                {label}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <dl className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 text-sm">
        {accountLabel ? (
          <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <dt className="text-[var(--text-secondary)]">Educator Account</dt>
            <dd className="font-medium text-[var(--text-primary)]">{accountLabel}</dd>
          </div>
        ) : null}

        <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <dt className="text-[var(--text-secondary)]">Quantity</dt>
          <dd className="font-mono-tabular font-medium text-[var(--text-primary)]">1</dd>
        </div>

        <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <dt className="text-[var(--text-secondary)]">Payment Method</dt>
          <dd className="font-medium text-[var(--text-primary)]">M-Pesa (KES)</dd>
        </div>

        <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <dt className="font-semibold text-[var(--text-primary)]">Verified Total</dt>
          <dd
            data-testid="checkout-summary-total"
            className="font-mono-tabular text-lg font-bold text-[var(--text-primary)]"
          >
            {formattedPrice}
          </dd>
        </div>
      </dl>
    </SurfaceCard>
  );
}
