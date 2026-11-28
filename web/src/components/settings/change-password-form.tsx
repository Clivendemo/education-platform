'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ApiClientError } from '@/lib/api/types';
import { useAuth } from '@/lib/auth/auth-context';

export interface ChangePasswordFormProps {
  userId: string;
  onSessionExpired?: () => void;
}

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

export function ChangePasswordForm({
  userId,
  onSessionExpired,
}: ChangePasswordFormProps) {
  const { changePassword } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const activeUserIdRef = useRef(userId);
  const isSubmittingRef = useRef(false);
  const onSessionExpiredRef = useRef(onSessionExpired);
  onSessionExpiredRef.current = onSessionExpired;

  // Reset form state cleanly on account switch so no credential input or message leaks across users
  useEffect(() => {
    activeUserIdRef.current = userId;
    isSubmittingRef.current = false;
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setIsSubmitting(false);
    setErrorMessage(null);
    setSuccessMessage(null);
  }, [userId]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmittingRef.current) {
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);

    if (!currentPassword) {
      setErrorMessage('Please enter your current password.');
      return;
    }

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setErrorMessage('New password must be at least 8 characters long.');
      return;
    }

    if (newPassword.length > MAX_PASSWORD_LENGTH) {
      setErrorMessage('New password must not exceed 128 characters.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('New password and confirmation do not match.');
      return;
    }

    const submitUserId = userId;
    isSubmittingRef.current = true;
    setIsSubmitting(true);

    try {
      await changePassword({
        currentPassword,
        newPassword,
      });

      if (activeUserIdRef.current !== submitUserId) {
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMessage(
        'Password updated successfully. All other active sessions and devices have been signed out, while this browser session remains active.',
      );
    } catch (err) {
      if (activeUserIdRef.current !== submitUserId) {
        return;
      }

      if (err instanceof ApiClientError) {
        if (err.code === 'INVALID_CREDENTIALS') {
          setErrorMessage('Your current password is incorrect. Please check it and try again.');
        } else if (err.code === 'PASSWORD_UNCHANGED') {
          setErrorMessage('Your new password must differ from your current password.');
        } else if (err.status === 429 || err.code === 'RATE_LIMITED') {
          setErrorMessage(
            'Too many password change attempts. Please wait a few minutes and try again.',
          );
        } else if (err.status === 401 || err.code === 'UNAUTHENTICATED') {
          onSessionExpiredRef.current?.();
          setErrorMessage('Your session has expired. Please sign in again.');
        } else if (err.status === 503 || err.code === 'SERVICE_UNAVAILABLE') {
          setErrorMessage(
            'Password security verification is temporarily unavailable. Please try again shortly.',
          );
        } else {
          setErrorMessage(err.message || 'Unable to change your password right now.');
        }
      } else {
        setErrorMessage('Unable to change your password right now. Please try again.');
      }
    } finally {
      if (activeUserIdRef.current === submitUserId) {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  };

  return (
    <section
      aria-labelledby="settings-password-heading"
      data-testid="settings-password-section"
      className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-5"
    >
      <div className="space-y-1">
        <h2
          id="settings-password-heading"
          className="text-lg font-bold text-[var(--text-primary)]"
        >
          Password &amp; Session Security
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Update the password used to sign in to your ElimuPin account.
        </p>
      </div>

      <div className="rounded-xl border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--status-info-text)]">
        Changing your password immediately revokes all other active sessions across your
        other devices while keeping this current browser session signed in.
      </div>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {errorMessage ? (
          <div
            role="alert"
            data-testid="password-change-error"
            className="rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-3 text-sm text-[var(--status-error-text)]"
          >
            {errorMessage}
          </div>
        ) : null}

        {successMessage ? (
          <div
            role="status"
            data-testid="password-change-success"
            className="rounded-lg border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-4 py-3 text-sm text-[var(--status-ok-text)]"
          >
            {successMessage}
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label
            htmlFor="settings-current-password"
            className="block text-sm font-medium text-[var(--text-primary)]"
          >
            Current password
          </label>
          <input
            id="settings-current-password"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            required
            disabled={isSubmitting}
            value={currentPassword}
            onChange={(e) => {
              setCurrentPassword(e.target.value);
              setErrorMessage(null);
            }}
            placeholder="Enter your current password"
            className="h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] disabled:opacity-60"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="settings-new-password"
              className="block text-sm font-medium text-[var(--text-primary)]"
            >
              New password
            </label>
            <input
              id="settings-new-password"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={MAX_PASSWORD_LENGTH}
              disabled={isSubmitting}
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                setErrorMessage(null);
              }}
              placeholder="8 to 128 characters"
              className="h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="settings-confirm-password"
              className="block text-sm font-medium text-[var(--text-primary)]"
            >
              Confirm new password
            </label>
            <input
              id="settings-confirm-password"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={MAX_PASSWORD_LENGTH}
              disabled={isSubmitting}
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                setErrorMessage(null);
              }}
              placeholder="Re-enter your new password"
              className="h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] disabled:opacity-60"
            />
          </div>
        </div>

        <p className="text-xs text-[var(--text-muted)]">
          Use between 8 and 128 characters. Choose a strong password you do not use
          elsewhere.
        </p>

        <div className="flex justify-end pt-2">
          <Button type="submit" size="md" disabled={isSubmitting}>
            {isSubmitting ? 'Updating Password...' : 'Update Password'}
          </Button>
        </div>
      </form>
    </section>
  );
}
