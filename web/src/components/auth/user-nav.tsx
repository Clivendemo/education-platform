'use client';

import Link from 'next/link';
import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAuth, useOptionalAuth } from '@/lib/auth/auth-context';
import { getAccountRoleDisplay } from '@/lib/auth/role-display';
import { useNotificationUnreadIndicator } from '@/lib/learner/notification-unread-context';

function getInitials(displayName: string | null | undefined, email: string): string {
  const source = (displayName ?? '').trim() || email;
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function FooterAccountLinks() {
  const auth = useOptionalAuth();
  const isAuthenticated = Boolean(auth?.isAuthenticated && auth?.user);

  if (isAuthenticated) {
    return (
      <ul className="space-y-0.5 text-xs text-[var(--text-secondary)]">
        <li>
          <Link
            href="/dashboard"
            className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            Dashboard
          </Link>
        </li>
        <li>
          <Link
            href="/dashboard/orders"
            className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            Orders &amp; Purchases
          </Link>
        </li>
        <li>
          <Link
            href="/dashboard/entitlements"
            className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            Purchased Resources
          </Link>
        </li>
        <li>
          <Link
            href="/dashboard/library"
            className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            Saved Library
          </Link>
        </li>
        <li>
          <Link
            href="/dashboard/calendar"
            className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            My Term Calendar
          </Link>
        </li>
        <li>
          <Link
            href="/dashboard/notifications"
            className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            Notifications
          </Link>
        </li>
        <li>
          <Link
            href="/dashboard/profile"
            className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            Teacher Profile
          </Link>
        </li>
        <li>
          <Link
            href="/dashboard/settings"
            className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            Account Settings
          </Link>
        </li>
      </ul>
    );
  }

  return (
    <ul className="space-y-0.5 text-xs text-[var(--text-secondary)]">
      <li>
        <Link
          href="/ke/calendar/personal"
          className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          Personal Calendar
        </Link>
      </li>
      <li>
        <Link
          href="/login"
          className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          Sign In
        </Link>
      </li>
      <li>
        <Link
          href="/register"
          className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          Create Account
        </Link>
      </li>
    </ul>
  );
}

export function UserNav() {
  const { user, roles, isAuthenticated, logout } = useAuth();
  const unreadCount = useNotificationUnreadIndicator(Boolean(isAuthenticated && user?.id));
  const [menuOpen, setMenuOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  if (!isAuthenticated || !user) {
    return (
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <Link
          href="/login"
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 sm:px-3.5 text-xs sm:text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          Sign In
        </Link>
        <Link
          href="/register"
          className="hidden sm:inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-3.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          Create Account
        </Link>
      </div>
    );
  }

  const displayName = user.displayName?.trim() || user.email;
  const initials = getInitials(user.displayName, user.email);
  const roleDisplay = getAccountRoleDisplay(roles);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      setMenuOpen(false);
      if (typeof window !== 'undefined') {
        window.location.assign('/login');
      }
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <Button
        variant="secondary"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={`Account menu for ${displayName}`}
        onClick={() => setMenuOpen((prev) => !prev)}
        className="gap-2 pl-2 pr-2 sm:gap-2.5 sm:pr-3"
      >
        <span
          aria-hidden="true"
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent-primary)] text-xs font-bold text-[var(--text-on-accent)]"
        >
          {initials}
        </span>
        <span className="hidden max-w-[140px] truncate text-sm font-medium sm:inline">
          {displayName}
        </span>
      </Button>

      {menuOpen ? (
        <div
          role="menu"
          aria-label="Account actions"
          className="absolute right-0 mt-2 w-64 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-2 shadow-lg z-50"
        >
          <div className="border-b border-[var(--border-hairline)] px-3 py-2.5">
            <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
              {displayName}
            </p>
            <p className="truncate text-xs text-[var(--text-muted)]">{user.email}</p>
            <p className="mt-1 text-xs font-medium text-[var(--status-ok-text)]">
              {roleDisplay.summaryLabel}
            </p>
          </div>

          <div className="mt-1.5 flex flex-col gap-1">
            <Link
              role="menuitem"
              href="/dashboard"
              onClick={() => setMenuOpen(false)}
              className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Dashboard
            </Link>
            <Link
              role="menuitem"
              href="/dashboard/orders"
              onClick={() => setMenuOpen(false)}
              className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Orders &amp; Purchases
            </Link>
            <Link
              role="menuitem"
              href="/dashboard/entitlements"
              onClick={() => setMenuOpen(false)}
              className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Purchased Resources
            </Link>
            <Link
              role="menuitem"
              href="/dashboard/library"
              onClick={() => setMenuOpen(false)}
              className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Saved Library
            </Link>
            <Link
              role="menuitem"
              href="/dashboard/profile"
              onClick={() => setMenuOpen(false)}
              className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Teacher Profile
            </Link>
            <Link
              role="menuitem"
              href="/dashboard/settings"
              onClick={() => setMenuOpen(false)}
              className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Account Settings
            </Link>
            <Link
              role="menuitem"
              href="/dashboard/calendar"
              onClick={() => setMenuOpen(false)}
              className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              My Term Calendar
            </Link>
            <Link
              role="menuitem"
              href="/dashboard/notifications"
              onClick={() => setMenuOpen(false)}
              className="flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <span>Notifications</span>
              {unreadCount !== null && unreadCount > 0 ? (
                <>
                  <span
                    aria-hidden="true"
                    data-testid="user-nav-notifications-unread-badge"
                    className="inline-flex min-w-5 items-center justify-center rounded-md border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-1.5 py-0.5 font-mono-tabular text-[11px] font-bold leading-none text-[var(--status-info-text)]"
                  >
                    {unreadCount}
                  </span>
                  <span className="sr-only"> ({unreadCount} unread)</span>
                </>
              ) : null}
            </Link>
            <button
              role="menuitem"
              type="button"
              disabled={isLoggingOut}
              onClick={handleLogout}
              className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-[var(--status-error-text)] transition-colors hover:bg-[var(--status-error-bg)] disabled:opacity-50 cursor-pointer"
            >
              {isLoggingOut ? 'Signing out...' : 'Sign Out'}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
