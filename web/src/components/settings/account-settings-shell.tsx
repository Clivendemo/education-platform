'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChangePasswordForm } from '@/components/settings/change-password-form';
import { NotificationPreferencesForm } from '@/components/settings/notification-preferences-form';
import { Button } from '@/components/ui/button';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import { useAuth } from '@/lib/auth/auth-context';
import { getAccountRoleDisplay } from '@/lib/auth/role-display';
import { formatLearnerDate } from '@/lib/learner/learner-commerce';

export interface AccountSettingsShellProps {
  apiClient?: Pick<
    BrowserApiClient,
    'getNotificationPreferences' | 'updateNotificationPreferences'
  >;
}

export function AccountSettingsShell({
  apiClient = browserApiClient,
}: AccountSettingsShellProps) {
  const router = useRouter();
  const { user, roles, isAuthenticated, refreshUser, logout } = useAuth();
  const activeUserId = isAuthenticated && user?.id ? user.id : null;

  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const authExpiryHandledRef = useRef<string | null>(null);
  const routerRef = useRef(router);
  routerRef.current = router;
  const refreshUserRef = useRef(refreshUser);
  refreshUserRef.current = refreshUser;

  useEffect(() => {
    authExpiryHandledRef.current = null;
    setIsLoggingOut(false);
    setLogoutError(null);
  }, [activeUserId]);

  const handleSessionExpired = useCallback(() => {
    if (!activeUserId || authExpiryHandledRef.current === activeUserId) {
      return;
    }
    authExpiryHandledRef.current = activeUserId;
    void refreshUserRef.current().catch(() => undefined);
    routerRef.current.replace('/login?next=%2Fdashboard%2Fsettings');
  }, [activeUserId]);

  const handleLogout = async () => {
    if (isLoggingOut) {
      return;
    }
    setLogoutError(null);
    setIsLoggingOut(true);
    try {
      await logout();
      router.replace('/login');
      router.refresh();
    } catch {
      setLogoutError('Unable to complete sign out cleanly. Please try again.');
    } finally {
      setIsLoggingOut(false);
    }
  };

  if (!user || !activeUserId) {
    return null;
  }

  const displayName = user.displayName?.trim();
  const phone = user.phone?.trim();
  const status = user.status?.trim();
  const roleDisplay = getAccountRoleDisplay(roles);
  const createdAtLabel = user.createdAt ? formatLearnerDate(user.createdAt) : null;

  return (
    <div
      data-testid="account-settings-shell"
      className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8 space-y-6"
    >
      {/* Header Summary */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              Account Settings &amp; Security
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Manage Your Account
            </h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Review your account identity, update your password, and manage notification
              preferences.
            </p>
          </div>

          <Link
            href="/dashboard/profile"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            Edit Teacher Profile
          </Link>
        </div>
      </section>

      {/* 1. Read-Only Account Identity */}
      <section
        aria-labelledby="settings-identity-heading"
        data-testid="settings-identity-section"
        className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-5"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h2
              id="settings-identity-heading"
              className="text-lg font-bold text-[var(--text-primary)]"
            >
              Account Identity
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Core identity details registered on your ElimuPin account.
            </p>
          </div>

          <Link
            href="/dashboard/profile"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            Update educator profile &amp; phone →
          </Link>
        </div>

        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-1">
            <dt className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Email Address
            </dt>
            <dd
              data-testid="settings-account-email"
              className="break-all text-sm font-semibold text-[var(--text-primary)]"
            >
              {user.email}
            </dd>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-1">
            <dt className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Display Name
            </dt>
            <dd
              data-testid="settings-account-display-name"
              className="text-sm font-semibold text-[var(--text-primary)]"
            >
              {displayName || 'Not set'}
            </dd>
          </div>

          {phone ? (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-1">
              <dt className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Phone Number
              </dt>
              <dd
                data-testid="settings-account-phone"
                className="font-mono-tabular text-sm font-semibold text-[var(--text-primary)]"
              >
                {phone}
              </dd>
            </div>
          ) : null}

          {status ? (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-1">
              <dt className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Account Status
              </dt>
              <dd
                data-testid="settings-account-status"
                className="text-sm font-semibold text-[var(--text-primary)]"
              >
                {status}
              </dd>
            </div>
          ) : null}

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-1">
            <dt className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Account Role
            </dt>
            <dd
              data-testid="settings-account-role"
              className="text-sm font-semibold text-[var(--text-primary)]"
            >
              {roleDisplay.summaryLabel}
            </dd>
          </div>

          {createdAtLabel && createdAtLabel !== 'Date unavailable' ? (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-1">
              <dt className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Member Since
              </dt>
              <dd
                data-testid="settings-account-created-at"
                className="font-mono-tabular text-sm font-semibold text-[var(--text-primary)]"
              >
                {createdAtLabel}
              </dd>
            </div>
          ) : null}
        </dl>

        <p className="text-xs text-[var(--text-muted)]">
          Primary email addresses cannot currently be changed through self-service settings.
          To update your display name, phone number, school, or CBC teaching subjects, visit
          your{' '}
          <Link
            href="/dashboard/profile"
            className="font-semibold text-[var(--accent-primary)] hover:underline"
          >
            Teacher Profile
          </Link>
          .
        </p>
      </section>

      {/* 2. Password Management */}
      <ChangePasswordForm
        userId={activeUserId}
        onSessionExpired={handleSessionExpired}
      />

      {/* 3. Notification Preferences */}
      <NotificationPreferencesForm
        userId={activeUserId}
        apiClient={apiClient}
        onUnauthenticated={handleSessionExpired}
      />

      {/* 4. Current Session Logout */}
      <section
        aria-labelledby="settings-session-heading"
        data-testid="settings-session-section"
        className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-4"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h2
              id="settings-session-heading"
              className="text-lg font-bold text-[var(--text-primary)]"
            >
              Current Browser Session
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Sign out of ElimuPin on this browser only. Other signed-in browsers or
              devices are unaffected.
            </p>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="md"
            disabled={isLoggingOut}
            onClick={handleLogout}
            className="border-[var(--status-error-border)] text-[var(--status-error-text)] hover:bg-[var(--status-error-bg)]"
          >
            {isLoggingOut ? 'Signing Out...' : 'Sign Out'}
          </Button>
        </div>

        {logoutError ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-3 text-sm text-[var(--status-error-text)]"
          >
            {logoutError}
          </div>
        ) : null}
      </section>
    </div>
  );
}
