'use client';

import Link from 'next/link';
import React from 'react';
import { useOptionalAuth } from '@/lib/auth/auth-context';
import { useNotificationUnreadIndicator } from '@/lib/learner/notification-unread-context';

export type DashboardSectionId =
  | 'overview'
  | 'orders'
  | 'entitlements'
  | 'library'
  | 'calendar'
  | 'notifications'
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
  { id: 'notifications', href: '/dashboard/notifications', label: 'Notifications' },
  { id: 'profile', href: '/dashboard/profile', label: 'Teacher Profile' },
  { id: 'settings', href: '/dashboard/settings', label: 'Settings' },
];

export function LearnerDashboardNav({ activeSection }: LearnerDashboardNavProps) {
  const auth = useOptionalAuth();
  const isAuthenticated = Boolean(auth?.isAuthenticated && auth?.user?.id);
  const unreadCount = useNotificationUnreadIndicator(isAuthenticated);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pt-6 sm:px-6 lg:px-8">
      <nav
        aria-label="Dashboard workspace navigation"
        data-testid="learner-dashboard-nav"
        className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2 shadow-xs"
      >
        {DASHBOARD_NAV_ITEMS.map((item) => {
          const isActive = item.id === activeSection;
          const showUnreadBadge =
            item.id === 'notifications' && unreadCount !== null && unreadCount > 0;
          return (
            <Link
              key={item.id}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                isActive
                  ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>{item.label}</span>
              {showUnreadBadge ? (
                <>
                  <span
                    aria-hidden="true"
                    data-testid="dashboard-nav-notifications-unread-badge"
                    className={`inline-flex min-w-5 items-center justify-center rounded-md border px-1.5 py-0.5 font-mono-tabular text-[11px] font-bold leading-none ${
                      isActive
                        ? 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                        : 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-text)]'
                    }`}
                  >
                    {unreadCount}
                  </span>
                  <span className="sr-only"> ({unreadCount} unread)</span>
                </>
              ) : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
