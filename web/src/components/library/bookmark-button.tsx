'use client';

import React, { useCallback, useRef, useState } from 'react';
import { ApiClientError } from '@/lib/api/types';
import { useOptionalAuth } from '@/lib/auth/auth-context';
import { validateRedirectDestination } from '@/lib/auth/redirect-validator';

export type BookmarkButtonVariant = 'card' | 'detail';

export interface BookmarkButtonProps {
  resourceVersionId?: string | null;
  variant?: BookmarkButtonVariant;
  resourceTitle?: string;
  fallbackPath?: string;
  className?: string;
  onRedirectToLogin?: (loginUrl: string) => void;
}

export function buildSafeLoginRedirectUrl(fallbackPath = '/ke/resources'): string {
  const safeFallback = validateRedirectDestination(fallbackPath, '/ke/resources');
  if (typeof window === 'undefined') {
    return `/login?next=${encodeURIComponent(safeFallback)}`;
  }

  const currentLocation = `${window.location.pathname}${window.location.search}`;
  const safeCurrentPath = validateRedirectDestination(currentLocation, safeFallback);
  return `/login?next=${encodeURIComponent(safeCurrentPath)}`;
}

export function BookmarkButton({
  resourceVersionId,
  variant = 'card',
  resourceTitle,
  fallbackPath = '/ke/resources',
  className = '',
  onRedirectToLogin,
}: BookmarkButtonProps) {
  const auth = useOptionalAuth();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [localPending, setLocalPending] = useState(false);
  const inFlightRef = useRef(false);

  const normalizedVersionId =
    typeof resourceVersionId === 'string' && resourceVersionId.trim().length > 0
      ? resourceVersionId.trim()
      : null;

  const isAuthenticated = Boolean(auth?.isAuthenticated);
  const isSaved = Boolean(
    normalizedVersionId &&
      isAuthenticated &&
      auth?.isResourceVersionSaved(normalizedVersionId),
  );
  const isContextPending = Boolean(
    normalizedVersionId && auth?.pendingBookmarkIds.has(normalizedVersionId),
  );
  const isBusy = localPending || isContextPending;

  const handleClick = useCallback(
    async (event: React.MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();

      if (!normalizedVersionId || inFlightRef.current || isContextPending) {
        return;
      }

      if (!auth || !auth.isAuthenticated) {
        const loginUrl = buildSafeLoginRedirectUrl(fallbackPath);
        if (onRedirectToLogin) {
          onRedirectToLogin(loginUrl);
        } else if (typeof window !== 'undefined') {
          window.location.assign(loginUrl);
        }
        return;
      }

      inFlightRef.current = true;
      setLocalPending(true);
      setErrorMessage(null);

      try {
        if (isSaved) {
          await auth.removeResourceVersion(normalizedVersionId);
        } else {
          await auth.saveResourceVersion(normalizedVersionId);
        }
      } catch (err) {
        if (err instanceof ApiClientError) {
          if (err.status === 401 || err.code === 'UNAUTHENTICATED') {
            setErrorMessage('Please sign in again to update your saved library.');
          } else if (err.status === 429 || err.code === 'RATE_LIMITED') {
            setErrorMessage('Too many bookmark requests. Please wait a moment and try again.');
          } else {
            setErrorMessage(
              err.message || 'Unable to update your library right now. Please try again.',
            );
          }
        } else {
          setErrorMessage('Unable to update your library right now. Please try again.');
        }
      } finally {
        inFlightRef.current = false;
        setLocalPending(false);
      }
    },
    [
      auth,
      fallbackPath,
      isContextPending,
      isSaved,
      normalizedVersionId,
      onRedirectToLogin,
    ],
  );

  if (!normalizedVersionId) {
    return null;
  }

  const idleLabel =
    variant === 'detail'
      ? isSaved
        ? 'Saved to Library'
        : 'Save to Library'
      : isSaved
        ? 'Saved'
        : 'Save';

  const label = isBusy ? (isSaved ? 'Removing...' : 'Saving...') : idleLabel;

  const titleSuffix = resourceTitle ? ` ${resourceTitle}` : ' this resource';
  const ariaLabel = isSaved
    ? `Remove${titleSuffix} from library`
    : `Save${titleSuffix} to library`;

  const variantClasses =
    variant === 'detail'
      ? 'px-4 py-2.5 text-sm rounded-lg'
      : 'px-3.5 py-2 text-xs rounded-lg';

  const stateClasses = isSaved
    ? 'border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok-text)] hover:opacity-90'
    : 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]';

  return (
    <div
      className={`inline-flex flex-col ${variant === 'detail' ? 'items-start sm:items-end' : 'items-start'} gap-1.5`}
      onClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        onClick={handleClick}
        disabled={isBusy}
        aria-pressed={isSaved}
        aria-busy={isBusy}
        aria-label={ariaLabel}
        data-testid={`bookmark-button-${variant}`}
        data-version-id={normalizedVersionId}
        className={`inline-flex min-h-11 items-center justify-center gap-2 font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer ${variantClasses} ${stateClasses} ${className}`.trim()}
      >
        {isBusy ? (
          <svg
            className="h-4 w-4 animate-spin text-current shrink-0"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            />
          </svg>
        ) : (
          <svg
            className="h-4 w-4 shrink-0"
            viewBox="0 0 24 24"
            fill={isSaved ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
          </svg>
        )}
        <span>{label}</span>
      </button>

      {errorMessage ? (
        <div
          role="alert"
          aria-live="assertive"
          data-testid={`bookmark-error-${variant}`}
          className="max-w-xs rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs font-medium text-[var(--status-error-text)]"
        >
          {errorMessage}
        </div>
      ) : null}
    </div>
  );
}
