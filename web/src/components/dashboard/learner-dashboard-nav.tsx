'use client';

import Link from 'next/link';
import React from 'react';

export type DashboardSectionId =
  | 'overview'
  | 'orders'
  | 'entitlements'
  | 'library'
  | 'calendar'
  | 'profile'
  | 'settings';

export interface LearnerDashboardNavProps {
  activeSection: DashboardSectionId;
}

const DASHBOARD_NAV_ITEMS: ReadonlyArray<{
  id: DashboardSectionId;
  href: string;
  label: string;
}> = [
  { id: 'overview', href: '/dashboard', label: 'Overview' },
  { id: 'orders', href: '/dashboard/orders', label: 'Orders & Purchases' },
  { id: 'entitlements', href: '/dashboard/entitlements', label: 'Purchased Resources' },
  { id: 'library', href: '/dashboard/library', label: 'Saved Library' },
  { id: 'calendar', href: '/dashboard/calendar', label: 'My Term Calendar' },
  { id: 'profile', href: '/dashboard/profile', label: 'Profile' },
  { id: 'settings', href: '/dashboard/settings', label: 'Settings' },
];

export function LearnerDashboardNav({ activeSection }: LearnerDashboardNavProps) {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 pt-6 sm:px-6 lg:px-8">
      <nav
        aria-label="Learner dashboard navigation"
        data-testid="learner-dashboard-nav"
        className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2 shadow-xs"
      >
        {DASHBOARD_NAV_ITEMS.map((item) => {
          const isActive = item.id === activeSection;
          return (
            <Link
              key={item.id}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={`inline-flex min-h-11 items-center justify-center rounded-lg px-3.5 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                isActive
                  ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
