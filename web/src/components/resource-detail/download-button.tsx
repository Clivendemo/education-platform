'use client';

import Link from 'next/link';
import React, { useState } from 'react';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import { resolveResourcePricingDisplay } from '@/lib/api/commerce-format';
import {
  ApiClientError,
  type DownloadFileResponseDto,
  type ResourceCommerceSummaryDto,
} from '@/lib/api/types';
import { useOptionalAuth } from '@/lib/auth/auth-context';

export interface DownloadButtonProps {
  resourceId: string;
  fileId?: string;
  filename: string;
  qualityLabel?: 'STANDARD' | 'VERIFIED' | 'PREMIUM';
  commerce?: ResourceCommerceSummaryDto;
  resourceSlug?: string;
  countryPrefix?: string;
  isPrimary?: boolean;
  className?: string;
  label?: string;
  apiClient?: Pick<BrowserApiClient, 'request'>;
}

export function DownloadButton({
  resourceId,
  fileId,
  filename,
  qualityLabel,
  commerce,
  resourceSlug,
  countryPrefix = 'ke',
  isPrimary = false,
  className = '',
  label,
  apiClient = browserApiClient,
}: DownloadButtonProps) {
  const auth = useOptionalAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPremiumLocked, setIsPremiumLocked] = useState(false);
  const [isAuthRequired, setIsAuthRequired] = useState(false);

  const pricing = resolveResourcePricingDisplay({
    resourceId,
    resourceSlug,
    countryCode: countryPrefix,
    commerce,
    qualityLabel,
  });

  const handleDownload = async () => {
    setIsLoading(true);
    setErrorMessage(null);
    setIsPremiumLocked(false);
    setIsAuthRequired(false);

    try {
      const response = await apiClient.request<DownloadFileResponseDto>(
        `/resources/${resourceId}/download`,
        {
          method: 'POST',
          body: fileId ? { fileId } : undefined,
        },
      );

      if (response?.downloadUrl) {
        // Trigger browser file download via temporary anchor
        const tempLink = document.createElement('a');
        tempLink.href = response.downloadUrl;
        tempLink.setAttribute('download', response.file?.originalFilename || filename);
        tempLink.setAttribute('rel', 'noopener noreferrer');
        document.body.appendChild(tempLink);
        tempLink.click();
        document.body.removeChild(tempLink);
      } else {
        setErrorMessage('Download link could not be generated. Please try again.');
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 403 && err.code === 'PREMIUM_RESOURCE_LOCKED') {
          setIsPremiumLocked(true);
        } else if (err.status === 401 || err.code === 'UNAUTHENTICATED') {
          setIsAuthRequired(true);
        } else if (err.status === 403) {
          setErrorMessage(
            err.message || 'You do not have permission to download this file.',
          );
        } else if (err.code === 'FILE_NOT_FOUND' || err.status === 404) {
          setErrorMessage('The requested file is no longer available.');
        } else if (err.code === 'FILE_NOT_AVAILABLE') {
          setErrorMessage('This file is currently undergoing safety verification.');
        } else if (err.code === 'RATE_LIMITED' || err.status === 429) {
          setErrorMessage('Download rate limit reached. Please wait a moment and try again.');
        } else {
          setErrorMessage(err.message || 'Unable to download file. Please try again.');
        }
      } else {
        setErrorMessage('A network error occurred. Please check your connection and try again.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const defaultButtonText = label
    ? label
    : isPrimary
      ? 'Download Resource'
      : 'Download File';

  const returnTarget =
    pricing.checkoutHref ??
    (resourceSlug
      ? `/${countryPrefix.toLowerCase()}/resources/${resourceSlug}`
      : '/ke/resources');
  const loginHref = `/login?next=${encodeURIComponent(returnTarget)}`;
  const showUnauthenticatedPrompt =
    isAuthRequired || (isPremiumLocked && auth !== null && !auth.isLoading && !auth.isAuthenticated);

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={handleDownload}
        disabled={isLoading}
        aria-busy={isLoading}
        aria-label={`Download ${filename}`}
        data-testid={`download-button-${fileId || 'primary'}`}
        className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl font-medium transition-colors focus:outline-hidden focus:ring-2 focus:ring-[var(--focus-ring)] focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer ${
          isPrimary
            ? 'bg-[var(--accent-primary)] px-6 py-3 text-sm text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] shadow-xs'
            : 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
        } ${className}`}
      >
        {isLoading ? (
          <>
            <svg
              className="h-4 w-4 animate-spin text-current"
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
            <span>Preparing Download...</span>
          </>
        ) : (
          <>
            <svg
              className="h-4 w-4 fill-none stroke-current stroke-2"
              viewBox="0 0 24 24"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>{defaultButtonText}</span>
          </>
        )}
      </button>

      {/* Contextual Purchase / Sign-In Recovery on 403 PREMIUM_RESOURCE_LOCKED or 401 */}
      {isPremiumLocked || isAuthRequired ? (
        <div
          data-testid="premium-locked-notice"
          role="status"
          aria-live="polite"
          className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200 space-y-2"
        >
          {showUnauthenticatedPrompt ? (
            <>
              <p>
                {pricing.kind === 'PAID_AVAILABLE' && pricing.formattedPrice
                  ? `Sign in to access this resource if you already purchased it, or continue to M-Pesa checkout (${pricing.formattedPrice}).`
                  : 'Sign in to access your purchased resources or review available purchase options.'}
              </p>
              <Link
                href={loginHref}
                data-testid="premium-locked-signin-link"
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Sign In to Continue
              </Link>
            </>
          ) : pricing.kind === 'PAID_AVAILABLE' && pricing.formattedPrice && pricing.checkoutHref ? (
            <>
              <p>
                Purchase required to download this resource (
                <span className="font-mono-tabular font-semibold">{pricing.formattedPrice}</span>
                ).
              </p>
              <Link
                href={pricing.checkoutHref}
                data-testid="premium-locked-buy-link"
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Buy for {pricing.formattedPrice} with M-Pesa
              </Link>
            </>
          ) : pricing.kind === 'PAID_UNAVAILABLE' ? (
            <p>
              This paid resource is currently unavailable for purchase. If you already own an active entitlement, try refreshing your session.
            </p>
          ) : (
            <p>
              Purchase or an active entitlement is required to download this resource. Sign in or check available pricing on the resource page.
            </p>
          )}
        </div>
      ) : null}

      {/* Standard Error Notice */}
      {errorMessage ? (
        <div
          data-testid="download-error-notice"
          role="alert"
          aria-live="assertive"
          className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
        >
          {errorMessage}
        </div>
      ) : null}
    </div>
  );
}
