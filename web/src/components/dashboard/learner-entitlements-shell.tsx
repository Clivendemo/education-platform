'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DownloadButton } from '@/components/resource-detail/download-button';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import { sanitizeCommerceErrorMessage } from '@/lib/api/commerce-format';
import {
  ApiClientError,
  type CatalogueResourceDetailDto,
  type EntitlementDto,
} from '@/lib/api/types';
import { useAuth } from '@/lib/auth/auth-context';
import { normalizeEntityUuid } from '@/lib/commerce/checkout-url';
import { isAbortError, isUnauthenticatedError } from '@/lib/commerce/checkout-verification';
import {
  buildLearnerEntitlementViewModel,
  formatLearnerDate,
  getStatusToneClasses,
} from '@/lib/learner/learner-commerce';

export interface LearnerEntitlementsShellProps {
  apiClient?: Pick<BrowserApiClient, 'getUserEntitlements' | 'request'>;
}

export function LearnerEntitlementsShell({
  apiClient = browserApiClient,
}: LearnerEntitlementsShellProps) {
  const router = useRouter();
  const { user, isAuthenticated, refreshUser } = useAuth();
  const activeUserId = isAuthenticated && user?.id ? user.id : null;

  const [entitlements, setEntitlements] = useState<EntitlementDto[]>([]);
  const [resourceDetails, setResourceDetails] = useState<
    Record<string, CatalogueResourceDetailDto | null>
  >({});
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const attemptIdRef = useRef<number>(0);
  const activeScopeUserIdRef = useRef<string | null>(activeUserId);
  const routerRef = useRef(router);
  routerRef.current = router;
  const refreshUserRef = useRef(refreshUser);
  refreshUserRef.current = refreshUser;

  useEffect(() => {
    activeScopeUserIdRef.current = activeUserId;
    attemptIdRef.current += 1;
    const currentAttemptId = attemptIdRef.current;

    if (!activeUserId) {
      setEntitlements([]);
      setResourceDetails({});
      setIsLoading(false);
      setErrorMessage(null);
      return;
    }

    const controller = new AbortController();
    setEntitlements([]);
    setResourceDetails({});
    setIsLoading(true);
    setErrorMessage(null);

    const isStaleAttempt = () =>
      controller.signal.aborted ||
      attemptIdRef.current !== currentAttemptId ||
      activeScopeUserIdRef.current !== activeUserId;

    async function loadEntitlements() {
      let entList: EntitlementDto[];
      try {
        const fetched = await apiClient.getUserEntitlements(controller.signal);
        entList = Array.isArray(fetched) ? fetched : [];
      } catch (err) {
        if (isStaleAttempt() || isAbortError(err)) {
          return;
        }
        if (isUnauthenticatedError(err)) {
          void refreshUserRef.current().catch(() => undefined);
          routerRef.current.replace('/login?next=%2Fdashboard%2Fentitlements');
          return;
        }
        const message =
          err instanceof ApiClientError
            ? sanitizeCommerceErrorMessage(err.code, err.message)
            : 'Unable to load your purchased resources right now. Please try again.';
        setErrorMessage(message);
        setIsLoading(false);
        return;
      }

      if (isStaleAttempt()) {
        return;
      }

      const uniqueResourceIds = Array.from(
        new Set(
          entList
            .map((ent) => normalizeEntityUuid(ent?.resourceId))
            .filter((id): id is string => Boolean(id)),
        ),
      );

      const resolvedMap: Record<string, CatalogueResourceDetailDto | null> = {};
      if (uniqueResourceIds.length > 0 && typeof apiClient.request === 'function') {
        const detailPairs = await Promise.all(
          uniqueResourceIds.map(async (resourceId) => {
            try {
              const detail = await apiClient.request<CatalogueResourceDetailDto>(
                `/catalogue/resources/${encodeURIComponent(resourceId)}`,
                { method: 'GET', signal: controller.signal },
              );
              return [resourceId, detail ?? null] as const;
            } catch {
              return [resourceId, null] as const;
            }
          }),
        );

        if (isStaleAttempt()) {
          return;
        }

        for (const [id, detail] of detailPairs) {
          resolvedMap[id] = detail;
        }
      }

      setEntitlements(entList);
      setResourceDetails(resolvedMap);
      setIsLoading(false);
    }

    void loadEntitlements();

    return () => {
      attemptIdRef.current += 1;
      controller.abort();
    };
  }, [activeUserId, apiClient, reloadNonce]);

  const handleRetry = useCallback(() => {
    setReloadNonce((prev) => prev + 1);
  }, []);

  const viewModels = useMemo(
    () =>
      entitlements.map((entitlement) => {
        const normalizedResId = normalizeEntityUuid(entitlement.resourceId);
        const detail = normalizedResId ? (resourceDetails[normalizedResId] ?? null) : null;
        return buildLearnerEntitlementViewModel({
          entitlement,
          resourceDetail: detail,
        });
      }),
    [entitlements, resourceDetails],
  );

  const activeItems = useMemo(
    () => viewModels.filter((item) => item.isAccessActive),
    [viewModels],
  );
  const inactiveItems = useMemo(
    () => viewModels.filter((item) => !item.isAccessActive),
    [viewModels],
  );

  return (
    <div
      data-testid="learner-entitlements-shell"
      className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8 space-y-6"
    >
      {/* Header */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              Purchased Access
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Purchased Resources &amp; Entitlements
            </h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Download access is strictly governed by your verified active entitlements. Final file delivery is always authorized server-side.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)]">
              Active Access:{' '}
              <span
                data-testid="entitlements-active-count"
                className="font-mono-tabular font-semibold text-[var(--text-primary)]"
              >
                {isLoading ? '…' : activeItems.length}
              </span>
            </div>
            <Link
              href="/dashboard/orders"
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Order History
            </Link>
          </div>
        </div>
      </section>

      {isLoading ? (
        <div
          data-testid="entitlements-loading-skeleton"
          aria-busy="true"
          aria-label="Loading purchased resources"
          className="grid grid-cols-1 gap-4 md:grid-cols-2"
        >
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-52 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5"
            />
          ))}
        </div>
      ) : errorMessage ? (
        <div
          role="alert"
          data-testid="entitlements-error-state"
          className="rounded-2xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-6 text-sm text-[var(--status-error-text)] space-y-4"
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold">
              Unable to verify your purchased resources
            </h2>
            <p>{errorMessage}</p>
          </div>
          <button
            type="button"
            onClick={handleRetry}
            data-testid="entitlements-retry-button"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : viewModels.length === 0 ? (
        <div
          data-testid="entitlements-empty-state"
          className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center space-y-4"
        >
          <div className="mx-auto max-w-md space-y-2">
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">
              No purchased resource entitlements yet
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Once an M-Pesa purchase is verified and an active entitlement is granted to your account, your unlocked curriculum resources and download controls appear here.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/ke/resources"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-5 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)]"
            >
              Browse Resources
            </Link>
            <Link
              href="/dashboard/orders"
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              Check Order History
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Active Entitlements Section */}
          <section aria-labelledby="active-entitlements-heading" className="space-y-4">
            <h2
              id="active-entitlements-heading"
              className="text-lg font-bold text-[var(--text-primary)]"
            >
              Active Purchased Resources ({activeItems.length})
            </h2>

            {activeItems.length === 0 ? (
              <div
                data-testid="entitlements-no-active-state"
                className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]"
              >
                None of your entitlement records are currently active.
              </div>
            ) : (
              <div
                data-testid="entitlements-active-list"
                className="grid grid-cols-1 gap-4 md:grid-cols-2"
              >
                {activeItems.map((item) => {
                  const detail = item.resourceDetail;
                  const metadataParts = [
                    detail?.resourceType?.name,
                    detail?.grade?.name,
                    detail?.subject?.name,
                  ].filter((part): part is string => Boolean(part && part.trim().length > 0));

                  return (
                    <article
                      key={item.entitlementId}
                      data-testid={`entitlement-card-${item.entitlementId}`}
                      className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-xs flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold ${getStatusToneClasses(item.statusDisplay.tone)}`}
                          >
                            {item.statusDisplay.label}
                          </span>
                          <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                            Granted {formatLearnerDate(item.startsAtIso)}
                          </span>
                        </div>

                        <h3 className="text-base font-bold text-[var(--text-primary)]">
                          {item.displayTitle}
                        </h3>

                        {metadataParts.length > 0 ? (
                          <p className="text-xs font-medium text-[var(--text-secondary)]">
                            {metadataParts.join(' · ')}
                          </p>
                        ) : null}

                        <p className="font-mono-tabular text-xs text-[var(--text-muted)]">
                          {item.endsAtIso
                            ? `Valid until ${formatLearnerDate(item.endsAtIso)}`
                            : 'Ongoing access (no expiry set)'}
                        </p>
                      </div>

                      <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
                        {item.resourceAvailability === 'AVAILABLE' && detail ? (
                          <DownloadButton
                            resourceId={item.resourceId}
                            fileId={detail.primaryFile?.id}
                            filename={
                              detail.primaryFile?.originalFilename ?? item.displayTitle
                            }
                            qualityLabel={detail.qualityLabel}
                            commerce={detail.commerce}
                            resourceSlug={detail.slug}
                            countryPrefix={detail.country.urlPrefix}
                            isPrimary
                            label="Download Resource"
                            apiClient={apiClient}
                          />
                        ) : (
                          <div
                            data-testid={`entitlement-unavailable-${item.entitlementId}`}
                            className="rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2.5 text-xs text-[var(--status-warn-text)]"
                          >
                            Resource details are currently unavailable in the public catalogue, so download actions are paused.
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2.5">
                          {item.canonicalResourceHref ? (
                            <Link
                              href={item.canonicalResourceHref}
                              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                            >
                              Open Resource Page
                            </Link>
                          ) : null}
                          {item.sourceOrderId ? (
                            <Link
                              href={`/dashboard/orders/${encodeURIComponent(item.sourceOrderId)}`}
                              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                            >
                              View Source Order
                            </Link>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Inactive / Expired / Revoked Entitlements Section (Never shows download CTA) */}
          {inactiveItems.length > 0 ? (
            <section aria-labelledby="inactive-entitlements-heading" className="space-y-4">
              <h2
                id="inactive-entitlements-heading"
                className="text-lg font-bold text-[var(--text-primary)]"
              >
                Inactive or Expired Entitlements ({inactiveItems.length})
              </h2>
              <div
                data-testid="entitlements-inactive-list"
                className="grid grid-cols-1 gap-4 md:grid-cols-2"
              >
                {inactiveItems.map((item) => (
                  <article
                    key={item.entitlementId}
                    data-testid={`entitlement-inactive-card-${item.entitlementId}`}
                    className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-xs space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold ${getStatusToneClasses(item.statusDisplay.tone)}`}
                      >
                        {item.statusDisplay.label}
                      </span>
                      <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                        Started {formatLearnerDate(item.startsAtIso)}
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)]">
                      {item.displayTitle}
                    </h3>

                    <p className="text-xs text-[var(--text-secondary)]">
                      {item.accessState === 'REVOKED'
                        ? 'This entitlement has been revoked and cannot be downloaded.'
                        : item.accessState === 'NOT_YET_ACTIVE'
                          ? `Access begins on ${formatLearnerDate(item.startsAtIso)}.`
                          : 'This entitlement window has expired and download access is locked.'}
                    </p>

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      {item.canonicalResourceHref ? (
                        <Link
                          href={item.canonicalResourceHref}
                          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                        >
                          View Resource
                        </Link>
                      ) : null}
                      {item.sourceOrderId ? (
                        <Link
                          href={`/dashboard/orders/${encodeURIComponent(item.sourceOrderId)}`}
                          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                        >
                          View Source Order
                        </Link>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
