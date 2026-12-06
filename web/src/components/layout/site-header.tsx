'use client';

import Link from 'next/link';
import React, { useState } from 'react';
import { UserNav } from '@/components/auth/user-nav';
import { ElimuPinLogo } from '@/components/brand/elimupin-logo';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth/auth-context';
import { useNotificationUnreadIndicator } from '@/lib/learner/notification-unread-context';
import { useTheme } from '@/providers/theme-provider';

const PRIMARY_NAV_ITEMS = [
  { href: '/ke/resources', label: 'Explore Resources' },
  { href: '/#pillars', label: 'Curriculum Pillars' },
  { href: '/#trending', label: 'Trending' },
  { href: '/ke/updates', label: 'Updates' },
  { href: '/ke/calendar', label: 'Calendar' },
] as const;

export function SiteHeader() {
  const { theme, toggleTheme } = useTheme();
  const { user, isAuthenticated } = useAuth();
  const unreadCount = useNotificationUnreadIndicator(Boolean(isAuthenticated && user?.id));
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-xs">
      <div className="mx-auto flex h-16 w-full max-w-[1440px] items-center justify-between gap-2 px-2.5 sm:gap-6 sm:px-6 lg:px-8">
        {/* Zone 1: Brand mark */}
        <Link
          href="/"
          aria-label="ElimuPin home"
          className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-0 sm:px-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          <ElimuPinLogo />
        </Link>

        {/* Zone 2: Primary navigation (single-line links, zero wrap) */}
        <nav aria-label="Primary navigation" className="hidden md:flex md:items-center md:gap-2">
          {PRIMARY_NAV_ITEMS.map((item) => {
            const isRoute = item.href.startsWith('/');
            const className = "inline-flex min-h-11 items-center rounded-lg px-3.5 text-sm font-medium whitespace-nowrap shrink-0 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]";
            return isRoute ? (
              <Link key={item.href} href={item.href} className={className}>
                {item.label}
              </Link>
            ) : (
              <a key={item.href} href={item.href} className={className}>
                {item.label}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Theme, account navigation & mobile drawer controls */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <Button
            variant="secondary"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="px-2 sm:px-4 text-xs sm:text-sm"
          >
            <span>
              {theme === 'dark' ? 'Light' : 'Dark'}
              <span className="hidden sm:inline"> mode</span>
            </span>
          </Button>

          <UserNav />

          <Button
            variant="ghost"
            className="md:hidden px-2 sm:px-4 text-xs sm:text-sm"
            aria-expanded={mobileOpen}
            aria-controls="mobile-site-nav"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMobileOpen((prev) => !prev)}
          >
            Menu
          </Button>
        </div>
      </div>

      {mobileOpen ? (
        <nav
          id="mobile-site-nav"
          aria-label="Mobile navigation"
          className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 md:hidden"
        >
          <ul className="flex flex-col gap-1">
            {PRIMARY_NAV_ITEMS.map((item) => {
              const isRoute = item.href.startsWith('/');
              const className = "flex min-h-11 items-center rounded-lg px-3 text-sm font-medium whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]";
              return (
                <li key={item.href}>
                  {isRoute ? (
                    <Link
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={className}
                    >
                      {item.label}
                    </Link>
                  ) : (
                    <a
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={className}
                    >
                      {item.label}
                    </a>
                  )}
                </li>
              );
            })}
            {isAuthenticated ? (
              <>
                <li>
                  <Link
                    href="/dashboard"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold whitespace-nowrap text-[var(--status-ok-text)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Dashboard
                  </Link>
                </li>
                <li>
                  <Link
                    href="/dashboard/orders"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold whitespace-nowrap text-[var(--status-ok-text)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Orders &amp; Purchases
                  </Link>
                </li>
                <li>
                  <Link
                    href="/dashboard/entitlements"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold whitespace-nowrap text-[var(--status-ok-text)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Purchased Resources
                  </Link>
                </li>
                <li>
                  <Link
                    href="/dashboard/library"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold whitespace-nowrap text-[var(--status-ok-text)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Saved Library
                  </Link>
                </li>
                <li>
                  <Link
                    href="/dashboard/calendar"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold whitespace-nowrap text-[var(--status-ok-text)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    My Term Calendar
                  </Link>
                </li>
                <li>
                  <Link
                    href="/dashboard/notifications"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 text-sm font-semibold whitespace-nowrap text-[var(--status-ok-text)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    <span>Notifications</span>
                    {unreadCount !== null && unreadCount > 0 ? (
                      <>
                        <span
                          aria-hidden="true"
                          data-testid="mobile-nav-notifications-unread-badge"
                          className="inline-flex min-w-5 items-center justify-center rounded-md border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-1.5 py-0.5 font-mono-tabular text-[11px] font-bold leading-none text-[var(--status-info-text)]"
                        >
                          {unreadCount}
                        </span>
                        <span className="sr-only"> ({unreadCount} unread)</span>
                      </>
                    ) : null}
                  </Link>
                </li>
                <li>
                  <Link
                    href="/dashboard/profile"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold whitespace-nowrap text-[var(--status-ok-text)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Teacher Profile
                  </Link>
                </li>
                <li>
                  <Link
                    href="/dashboard/settings"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold whitespace-nowrap text-[var(--status-ok-text)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Account Settings
                  </Link>
                </li>
              </>
            ) : (
              <>
                <li>
                  <Link
                    href="/ke/calendar/personal"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Personal Calendar
                  </Link>
                </li>
                <li>
                  <Link
                    href="/login"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold whitespace-nowrap text-[var(--status-ok-text)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Sign In
                  </Link>
                </li>
                <li>
                  <Link
                    href="/register"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold whitespace-nowrap text-[var(--status-ok-text)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Create Account
                  </Link>
                </li>
              </>
            )}
          </ul>
        </nav>
      ) : null}
    </header>
  );
}
