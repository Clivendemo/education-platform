'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckoutOrderCard } from '@/components/checkout/checkout-order-card';
import {
  CheckoutPaymentPanel,
  type EntitlementReadinessState,
  type RefreshRecoveredOrderOptions,
  type RefreshRecoveredOrderOutcome,
} from '@/components/checkout/checkout-payment-panel';
import { CheckoutSummaryCard } from '@/components/checkout/checkout-summary-card';
import { Button } from '@/components/ui/button';
import { StatusNotice } from '@/components/ui/status-notice';
import { SurfaceCard } from '@/components/ui/surface-card';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import { useAuth } from '@/lib/auth/auth-context';
import { getOrCreateCheckoutIdempotencyKey } from '@/lib/commerce/checkout-idempotency';
import {
  buildCheckoutOrderRecoveryHref,
  buildValidatedCheckoutLoginHref,
  buildValidatedCheckoutRegisterHref,
  parseCheckoutSearchParams,
} from '@/lib/commerce/checkout-url';
import {
  loadRecoveredOrderById,
  readCheckoutAttemptMarker,
  reconcileAmbiguousOrderFromMeOrders,
  submitCheckoutOrder,
  type ValidatedOrderSnapshot,
  writeCheckoutAttemptMarker,
} from '@/lib/commerce/checkout-order';
import { assessCheckoutPaymentLifecycle } from '@/lib/commerce/checkout-payment';
import {
  type CheckoutVerificationResult,
  isAbortError,
  isUnauthenticatedError,
  runCheckoutVerification,
} from '@/lib/commerce/checkout-verification';

export function CheckoutPageSkeleton() {
  return (
    <div
      className="mx-auto w-full max-w-2xl space-y-5"
      aria-busy="true"
      aria-label="Loading checkout workspace"
    >
      <div className="h-24 animate-pulse motion-reduce:animate-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
      <div className="h-64 animate-pulse motion-reduce:animate-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
    </div>
  );
}

type ShellVerificationState =
  | { kind: 'IDLE' }
  | { kind: 'VERIFYING' }
  | { kind: 'RESOLVED'; result: CheckoutVerificationResult }
  | { kind: 'UNAUTHENTICATED' };

type OrderFlowState =
  | { kind: 'IDLE' }
  | { kind: 'CREATING_ORDER' }
  | { kind: 'RECONCILING_ORDERS' }
  | { kind: 'ORDER_ACTIVE'; snapshot: ValidatedOrderSnapshot; isNewlyCreated: boolean }
  | { kind: 'AMBIGUOUS'; idempotencyKey: string; message: string }
  | {
      kind: 'REJECTED';
      code: string;
      message: string;
      canReverify: boolean;
      resourceBackHref: string;
    }
  | {
      kind: 'CONFLICT';
      message: string;
      conflictingOrder?: ValidatedOrderSnapshot;
      resourceBackHref: string;
    }
  | { kind: 'ALREADY_ENTITLED_CONFLICT'; message: string; resourceBackHref: string }
  | { kind: 'UNAUTHENTICATED' };

type OrderRecoveryState =
  | { kind: 'IDLE' }
  | { kind: 'LOADING' }
  | { kind: 'RECOVERED'; snapshot: ValidatedOrderSnapshot; isRefreshing: boolean }
  | { kind: 'ORDER_NOT_FOUND'; message: string }
  | { kind: 'ORDER_ACCESS_DENIED'; message: string }
  | { kind: 'ORDER_LOAD_ERROR'; message: string }
  | { kind: 'UNAUTHENTICATED' };

export interface CheckoutShellProps {
  apiClient?: Pick<
    BrowserApiClient,
    | 'request'
    | 'getProductById'
    | 'getUserEntitlements'
    | 'createCheckoutOrder'
    | 'getOrderById'
    | 'getUserOrders'
    | 'initiatePayment'
  >;
}

function formatEntitlementExpiry(endsAt: string | null): string {
  if (!endsAt) {
    return 'No expiration date (ongoing access)';
  }
  const parsed = Date.parse(endsAt);
  if (Number.isNaN(parsed)) {
    return 'Active entitlement window';
  }
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
  }).format(new Date(parsed));
}

export function CheckoutShell({ apiClient = browserApiClient }: CheckoutShellProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isAuthenticated, isLoading, refreshUser } = useAuth();

  const searchParamsString = searchParams.toString();
  const parsedRoute = useMemo(
    () => parseCheckoutSearchParams(new URLSearchParams(searchParamsString)),
    [searchParamsString],
  );

  const [verificationState, setVerificationState] = useState<ShellVerificationState>({
    kind: 'IDLE',
  });
  const [orderFlowState, setOrderFlowState] = useState<OrderFlowState>({ kind: 'IDLE' });
  const [orderRecoveryState, setOrderRecoveryState] = useState<OrderRecoveryState>({
    kind: 'IDLE',
  });
  const [entitlementReadiness, setEntitlementReadiness] =
    useState<EntitlementReadinessState>({ status: 'IDLE' });
  const [retryToken, setRetryToken] = useState(0);
  const [recoveryRetryToken, setRecoveryRetryToken] = useState(0);
  const [entitlementRetryToken, setEntitlementRetryToken] = useState(0);

  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const activeAttemptIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const orderActionInFlightRef = useRef(false);
  const orderAttemptSeqRef = useRef(0);
  const reconcileAbortControllerRef = useRef<AbortController | null>(null);

  const recoveryInFlightRef = useRef(false);
  const recoveryAttemptIdRef = useRef(0);
  const recoveryAbortControllerRef = useRef<AbortController | null>(null);
  const preservedCreatedOrderRef = useRef<ValidatedOrderSnapshot | null>(null);

  const entitlementInFlightRef = useRef(false);
  const entitlementAttemptIdRef = useRef(0);
  const entitlementAbortControllerRef = useRef<AbortController | null>(null);
  const completedEntitlementSyncedOrderRef = useRef<string | null>(null);

  const routerRef = useRef(router);
  const refreshUserRef = useRef(refreshUser);

  const routeScopeKey = useMemo(() => {
    if (parsedRoute.mode === 'RESOURCE_OFFER') {
      return `RESOURCE_OFFER:${parsedRoute.resourceId}:${parsedRoute.offerId}:${user?.id ?? 'anon'}`;
    }
    if (parsedRoute.mode === 'ORDER_RECOVERY') {
      return `ORDER_RECOVERY:${parsedRoute.orderId}:${user?.id ?? 'anon'}`;
    }
    return `INVALID:${parsedRoute.reason}`;
  }, [parsedRoute, user?.id]);

  const activeRouteScopeKeyRef = useRef(routeScopeKey);
  activeRouteScopeKeyRef.current = routeScopeKey;

  useEffect(() => {
    routerRef.current = router;
    refreshUserRef.current = refreshUser;
  }, [router, refreshUser]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
      reconcileAbortControllerRef.current?.abort();
      recoveryAbortControllerRef.current?.abort();
      entitlementAbortControllerRef.current?.abort();
    };
  }, []);

  const loginHref =
    parsedRoute.mode !== 'INVALID'
      ? buildValidatedCheckoutLoginHref(parsedRoute.canonicalPath)
      : '/login';

  const registerHref =
    parsedRoute.mode !== 'INVALID'
      ? buildValidatedCheckoutRegisterHref(parsedRoute.canonicalPath)
      : '/register';

  useEffect(() => {
    if (parsedRoute.mode !== 'INVALID' && !isLoading && !isAuthenticated) {
      routerRef.current.replace(loginHref);
    }
  }, [isAuthenticated, isLoading, loginHref, parsedRoute.mode]);

  useEffect(() => {
    if (
      parsedRoute.mode === 'RESOURCE_OFFER' &&
      !isLoading &&
      isAuthenticated &&
      user?.id
    ) {
      getOrCreateCheckoutIdempotencyKey({
        userId: user.id,
        resourceId: parsedRoute.resourceId,
        offerId: parsedRoute.offerId,
      });
    }
  }, [isAuthenticated, isLoading, parsedRoute, user?.id]);

  // Stage 2B.2 read-only verification orchestration for authenticated RESOURCE_OFFER route
  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    inFlightRef.current = false;

    if (
      parsedRoute.mode !== 'RESOURCE_OFFER' ||
      isLoading ||
      !isAuthenticated ||
      !user?.id
    ) {
      setVerificationState({ kind: 'IDLE' });
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const attemptId = activeAttemptIdRef.current + 1;
    activeAttemptIdRef.current = attemptId;
    inFlightRef.current = true;

    setVerificationState({ kind: 'VERIFYING' });

    const attemptTimestampMs = Date.now();

    void (async () => {
      try {
        const result = await runCheckoutVerification({
          apiClient,
          resourceId: parsedRoute.resourceId,
          offerId: parsedRoute.offerId,
          country: parsedRoute.country,
          fallbackResourceBackHref: parsedRoute.resourceBackHref,
          signal: controller.signal,
          nowMs: attemptTimestampMs,
        });

        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          activeAttemptIdRef.current !== attemptId
        ) {
          return;
        }

        inFlightRef.current = false;

        if (result.status === 'UNAUTHENTICATED') {
          setVerificationState({ kind: 'UNAUTHENTICATED' });
          void refreshUserRef.current();
          routerRef.current.replace(loginHref);
          return;
        }

        setVerificationState({ kind: 'RESOLVED', result });
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          isAbortError(err) ||
          activeAttemptIdRef.current !== attemptId
        ) {
          return;
        }

        inFlightRef.current = false;
        setVerificationState({
          kind: 'RESOLVED',
          result: {
            status: 'CONTEXT_LOAD_ERROR',
            message: 'Unable to verify checkout details right now. Please try again.',
            resourceBackHref: parsedRoute.resourceBackHref,
          },
        });
      }
    })();

    return () => {
      controller.abort();
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (activeAttemptIdRef.current === attemptId) {
        inFlightRef.current = false;
      }
    };
  }, [
    apiClient,
    isAuthenticated,
    isLoading,
    loginHref,
    parsedRoute,
    retryToken,
    user?.id,
  ]);

  const runReadOnlyReconciliation = useCallback(
    async (params: {
      scope: { userId: string; resourceId: string; offerId: string };
      idempotencyKey?: string | null;
      country: string | null;
      resourceSlug: string | null;
      expectedScopeKey: string;
    }) => {
      reconcileAbortControllerRef.current?.abort();
      const controller = new AbortController();
      reconcileAbortControllerRef.current = controller;

      const seq = orderAttemptSeqRef.current + 1;
      orderAttemptSeqRef.current = seq;
      orderActionInFlightRef.current = true;
      setOrderFlowState({ kind: 'RECONCILING_ORDERS' });

      try {
        const reconciled = await reconcileAmbiguousOrderFromMeOrders({
          apiClient,
          scope: params.scope,
          idempotencyKey: params.idempotencyKey,
          country: params.country,
          resourceSlug: params.resourceSlug,
          signal: controller.signal,
        });

        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          orderAttemptSeqRef.current !== seq ||
          activeRouteScopeKeyRef.current !== params.expectedScopeKey
        ) {
          return;
        }

        orderActionInFlightRef.current = false;

        if (reconciled.status === 'UNAUTHENTICATED') {
          setOrderFlowState({ kind: 'UNAUTHENTICATED' });
          void refreshUserRef.current();
          routerRef.current.replace(loginHref);
          return;
        }

        if (reconciled.status === 'RECOVERED') {
          preservedCreatedOrderRef.current = reconciled.snapshot;
          setOrderFlowState({
            kind: 'ORDER_ACTIVE',
            snapshot: reconciled.snapshot,
            isNewlyCreated: false,
          });
          routerRef.current.replace(reconciled.recoveryHref);
          return;
        }

        if (reconciled.status === 'CONFLICT') {
          setOrderFlowState({
            kind: 'CONFLICT',
            message: reconciled.message,
            resourceBackHref: buildSafeResourceHrefFallback(params.resourceSlug, params.country),
          });
          return;
        }

        writeCheckoutAttemptMarker(params.scope, {
          idempotencyKey: reconciled.idempotencyKey || params.idempotencyKey || '',
          state: 'AMBIGUOUS',
        });

        setOrderFlowState({
          kind: 'AMBIGUOUS',
          idempotencyKey: reconciled.idempotencyKey,
          message: reconciled.message,
        });
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          isAbortError(err) ||
          orderAttemptSeqRef.current !== seq ||
          activeRouteScopeKeyRef.current !== params.expectedScopeKey
        ) {
          return;
        }

        orderActionInFlightRef.current = false;
        setOrderFlowState({
          kind: 'AMBIGUOUS',
          idempotencyKey: params.idempotencyKey ?? '',
          message:
            'Unable to confirm your order status right now. Use Check Order Status to verify safely.',
        });
      } finally {
        if (reconcileAbortControllerRef.current === controller) {
          reconcileAbortControllerRef.current = null;
        }
        if (orderAttemptSeqRef.current === seq) {
          orderActionInFlightRef.current = false;
        }
      }
    },
    [apiClient, loginHref],
  );

  // Reset RESOURCE_OFFER order state on route/auth changes and auto-reconcile ONLY if a prior
  // interrupted/ambiguous submission marker already exists for this scope in sessionStorage.
  useEffect(() => {
    reconcileAbortControllerRef.current?.abort();
    reconcileAbortControllerRef.current = null;
    orderAttemptSeqRef.current += 1;
    orderActionInFlightRef.current = false;

    if (
      parsedRoute.mode !== 'RESOURCE_OFFER' ||
      isLoading ||
      !isAuthenticated ||
      !user?.id
    ) {
      setOrderFlowState({ kind: 'IDLE' });
      return;
    }

    if (
      verificationState.kind !== 'RESOLVED' ||
      verificationState.result.status !== 'VERIFIED_READY_FOR_CHECKOUT'
    ) {
      setOrderFlowState({ kind: 'IDLE' });
      return;
    }

    const scope = {
      userId: user.id,
      resourceId: parsedRoute.resourceId,
      offerId: parsedRoute.offerId,
    };
    const pendingMarker = readCheckoutAttemptMarker(scope);

    if (!pendingMarker) {
      setOrderFlowState({ kind: 'IDLE' });
      return;
    }

    const expectedScopeKey = `RESOURCE_OFFER:${parsedRoute.resourceId}:${parsedRoute.offerId}:${user.id}`;
    void runReadOnlyReconciliation({
      scope,
      idempotencyKey: pendingMarker.idempotencyKey,
      country: verificationState.result.resource.country?.urlPrefix ?? parsedRoute.country,
      resourceSlug: verificationState.result.resource.slug ?? parsedRoute.resourceSlug,
      expectedScopeKey,
    });

    return () => {
      reconcileAbortControllerRef.current?.abort();
      if (reconcileAbortControllerRef.current) {
        reconcileAbortControllerRef.current = null;
      }
      orderAttemptSeqRef.current += 1;
      orderActionInFlightRef.current = false;
    };
  }, [
    isAuthenticated,
    isLoading,
    parsedRoute,
    runReadOnlyReconciliation,
    user?.id,
    verificationState,
  ]);

  const runEntitlementVerification = useCallback(
    async (options: {
      expectedScopeKey: string;
      preserveVerifiedOnError?: boolean;
    }): Promise<void> => {
      entitlementAbortControllerRef.current?.abort();
      const controller = new AbortController();
      entitlementAbortControllerRef.current = controller;
      const attemptId = entitlementAttemptIdRef.current + 1;
      entitlementAttemptIdRef.current = attemptId;
      entitlementInFlightRef.current = true;

      if (!options.preserveVerifiedOnError) {
        setEntitlementReadiness({
          status: 'CHECKING',
          scopeKey: options.expectedScopeKey,
        });
      }

      try {
        const entitlements = await apiClient.getUserEntitlements(controller.signal);
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          entitlementAttemptIdRef.current !== attemptId ||
          activeRouteScopeKeyRef.current !== options.expectedScopeKey
        ) {
          return;
        }

        entitlementInFlightRef.current = false;
        setEntitlementReadiness({
          status: 'VERIFIED',
          scopeKey: options.expectedScopeKey,
          entitlements: Array.isArray(entitlements) ? entitlements : [],
        });
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          isAbortError(err) ||
          entitlementAttemptIdRef.current !== attemptId ||
          activeRouteScopeKeyRef.current !== options.expectedScopeKey
        ) {
          return;
        }

        entitlementInFlightRef.current = false;

        if (isUnauthenticatedError(err)) {
          setEntitlementReadiness({
            status: 'UNAUTHENTICATED',
            scopeKey: options.expectedScopeKey,
          });
          void refreshUserRef.current();
          routerRef.current.replace(loginHref);
          return;
        }

        if (options.preserveVerifiedOnError) {
          return;
        }

        setEntitlementReadiness({
          status: 'UNAVAILABLE',
          scopeKey: options.expectedScopeKey,
          message:
            'We could not verify whether you already hold active access to this resource.',
        });
      } finally {
        if (entitlementAbortControllerRef.current === controller) {
          entitlementAbortControllerRef.current = null;
        }
        if (entitlementAttemptIdRef.current === attemptId) {
          entitlementInFlightRef.current = false;
        }
      }
    },
    [apiClient, loginHref],
  );

  // Entitlement readiness verification for ORDER_RECOVERY (isolated from order-recovery polling)
  useEffect(() => {
    entitlementAbortControllerRef.current?.abort();
    entitlementAbortControllerRef.current = null;
    entitlementAttemptIdRef.current += 1;
    entitlementInFlightRef.current = false;

    if (
      parsedRoute.mode !== 'ORDER_RECOVERY' ||
      isLoading ||
      !isAuthenticated ||
      !user?.id
    ) {
      completedEntitlementSyncedOrderRef.current = null;
      setEntitlementReadiness({ status: 'IDLE' });
      return;
    }

    const expectedScopeKey = `ORDER_RECOVERY:${parsedRoute.orderId}:${user.id}`;
    void runEntitlementVerification({ expectedScopeKey });

    return () => {
      entitlementAbortControllerRef.current?.abort();
      if (entitlementAbortControllerRef.current) {
        entitlementAbortControllerRef.current = null;
      }
      entitlementAttemptIdRef.current += 1;
      entitlementInFlightRef.current = false;
    };
  }, [
    entitlementRetryToken,
    isAuthenticated,
    isLoading,
    parsedRoute,
    runEntitlementVerification,
    user?.id,
  ]);

  const syncEntitlementsAfterCompletion = useCallback(
    (orderId: string, expectedScopeKey: string) => {
      if (completedEntitlementSyncedOrderRef.current === orderId) {
        return;
      }
      completedEntitlementSyncedOrderRef.current = orderId;
      void runEntitlementVerification({
        expectedScopeKey,
        preserveVerifiedOnError: true,
      });
    },
    [runEntitlementVerification],
  );

  // Stage 2B.3 ORDER_RECOVERY orchestration (`GET /api/v1/orders/:id`)
  useEffect(() => {
    recoveryAbortControllerRef.current?.abort();
    recoveryAbortControllerRef.current = null;
    recoveryAttemptIdRef.current += 1;
    recoveryInFlightRef.current = false;

    if (
      parsedRoute.mode !== 'ORDER_RECOVERY' ||
      isLoading ||
      !isAuthenticated ||
      !user?.id
    ) {
      setOrderRecoveryState({ kind: 'IDLE' });
      return;
    }

    const expectedScopeKey = `ORDER_RECOVERY:${parsedRoute.orderId}:${user.id}`;
    const preserved = preservedCreatedOrderRef.current;
    if (preserved && preserved.orderId === parsedRoute.orderId && recoveryRetryToken === 0) {
      setOrderRecoveryState({
        kind: 'RECOVERED',
        snapshot: preserved,
        isRefreshing: false,
      });
      if (preserved.status === 'COMPLETED') {
        syncEntitlementsAfterCompletion(preserved.orderId, expectedScopeKey);
      }
      return;
    }

    const controller = new AbortController();
    recoveryAbortControllerRef.current = controller;
    const attemptId = recoveryAttemptIdRef.current + 1;
    recoveryAttemptIdRef.current = attemptId;
    recoveryInFlightRef.current = true;

    setOrderRecoveryState((prev) =>
      prev.kind === 'RECOVERED' && prev.snapshot.orderId === parsedRoute.orderId
        ? { ...prev, isRefreshing: true }
        : { kind: 'LOADING' },
    );

    void (async () => {
      try {
        const result = await loadRecoveredOrderById({
          apiClient,
          orderId: parsedRoute.orderId,
          country: parsedRoute.country,
          resourceSlug: parsedRoute.resourceSlug,
          signal: controller.signal,
        });

        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          recoveryAttemptIdRef.current !== attemptId ||
          activeRouteScopeKeyRef.current !== expectedScopeKey
        ) {
          return;
        }

        recoveryInFlightRef.current = false;

        if (result.status === 'UNAUTHENTICATED') {
          setOrderRecoveryState({ kind: 'UNAUTHENTICATED' });
          void refreshUserRef.current();
          routerRef.current.replace(loginHref);
          return;
        }

        if (result.status === 'RECOVERED') {
          preservedCreatedOrderRef.current = result.snapshot;
          setOrderRecoveryState({
            kind: 'RECOVERED',
            snapshot: result.snapshot,
            isRefreshing: false,
          });
          if (result.snapshot.status === 'COMPLETED') {
            syncEntitlementsAfterCompletion(result.snapshot.orderId, expectedScopeKey);
          }
          return;
        }

        if (result.status === 'ORDER_NOT_FOUND') {
          setOrderRecoveryState({
            kind: 'ORDER_NOT_FOUND',
            message: result.message,
          });
          return;
        }

        if (result.status === 'ORDER_ACCESS_DENIED') {
          setOrderRecoveryState({
            kind: 'ORDER_ACCESS_DENIED',
            message: result.message,
          });
          return;
        }

        setOrderRecoveryState({
          kind: 'ORDER_LOAD_ERROR',
          message: result.message,
        });
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          isAbortError(err) ||
          recoveryAttemptIdRef.current !== attemptId ||
          activeRouteScopeKeyRef.current !== expectedScopeKey
        ) {
          return;
        }

        recoveryInFlightRef.current = false;
        setOrderRecoveryState({
          kind: 'ORDER_LOAD_ERROR',
          message: 'Unable to load your order details right now. Please try again.',
        });
      } finally {
        if (recoveryAbortControllerRef.current === controller) {
          recoveryAbortControllerRef.current = null;
        }
        if (recoveryAttemptIdRef.current === attemptId) {
          recoveryInFlightRef.current = false;
        }
      }
    })();

    return () => {
      controller.abort();
      if (recoveryAbortControllerRef.current === controller) {
        recoveryAbortControllerRef.current = null;
      }
      recoveryAttemptIdRef.current += 1;
      recoveryInFlightRef.current = false;
    };
  }, [
    apiClient,
    isAuthenticated,
    isLoading,
    loginHref,
    parsedRoute,
    recoveryRetryToken,
    syncEntitlementsAfterCompletion,
    user?.id,
  ]);

  const handleRetryVerification = useCallback(() => {
    if (inFlightRef.current) {
      return;
    }
    inFlightRef.current = true;
    setRetryToken((prev) => prev + 1);
  }, []);

  const refreshRecoveredOrder = useCallback(
    async (options: RefreshRecoveredOrderOptions): Promise<RefreshRecoveredOrderOutcome> => {
      if (
        parsedRoute.mode !== 'ORDER_RECOVERY' ||
        isLoading ||
        !isAuthenticated ||
        !user?.id
      ) {
        return { status: 'ABORTED' };
      }

      if (
        (options.reason === 'POLL' || options.reason === 'MANUAL_REFRESH') &&
        recoveryInFlightRef.current
      ) {
        return { status: 'SKIPPED_IN_FLIGHT' };
      }

      if (
        options.reason === 'POST_PAYMENT_INIT' ||
        options.reason === 'POST_PAYMENT_RECONCILE'
      ) {
        recoveryAbortControllerRef.current?.abort();
      }

      const expectedScopeKey = `ORDER_RECOVERY:${parsedRoute.orderId}:${user.id}`;
      const controller = new AbortController();
      recoveryAbortControllerRef.current = controller;
      const attemptId = recoveryAttemptIdRef.current + 1;
      recoveryAttemptIdRef.current = attemptId;
      recoveryInFlightRef.current = true;

      setOrderRecoveryState((prev) =>
        prev.kind === 'RECOVERED' && prev.snapshot.orderId === parsedRoute.orderId
          ? { ...prev, isRefreshing: true }
          : prev,
      );

      if (options.refreshEntitlements) {
        void runEntitlementVerification({ expectedScopeKey });
      }

      try {
        const result = await loadRecoveredOrderById({
          apiClient,
          orderId: parsedRoute.orderId,
          country: parsedRoute.country,
          resourceSlug: parsedRoute.resourceSlug,
          signal: controller.signal,
        });

        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          recoveryAttemptIdRef.current !== attemptId ||
          activeRouteScopeKeyRef.current !== expectedScopeKey
        ) {
          return { status: 'ABORTED' };
        }

        recoveryInFlightRef.current = false;

        if (result.status === 'UNAUTHENTICATED') {
          setOrderRecoveryState({ kind: 'UNAUTHENTICATED' });
          void refreshUserRef.current();
          routerRef.current.replace(loginHref);
          return { status: 'UNAUTHENTICATED' };
        }

        if (result.status === 'RECOVERED') {
          preservedCreatedOrderRef.current = result.snapshot;
          setOrderRecoveryState({
            kind: 'RECOVERED',
            snapshot: result.snapshot,
            isRefreshing: false,
          });
          if (result.snapshot.status === 'COMPLETED' && !options.refreshEntitlements) {
            syncEntitlementsAfterCompletion(result.snapshot.orderId, expectedScopeKey);
          }
          return { status: 'RECOVERED', snapshot: result.snapshot };
        }

        if (result.status === 'ORDER_NOT_FOUND') {
          setOrderRecoveryState({
            kind: 'ORDER_NOT_FOUND',
            message: result.message,
          });
          return { status: 'TERMINAL_ERROR', message: result.message };
        }

        if (result.status === 'ORDER_ACCESS_DENIED') {
          setOrderRecoveryState({
            kind: 'ORDER_ACCESS_DENIED',
            message: result.message,
          });
          return { status: 'TERMINAL_ERROR', message: result.message };
        }

        setOrderRecoveryState((prev) =>
          prev.kind === 'RECOVERED' && prev.snapshot.orderId === parsedRoute.orderId
            ? { ...prev, isRefreshing: false }
            : { kind: 'ORDER_LOAD_ERROR', message: result.message },
        );

        const httpStatus =
          result.code === 'RATE_LIMITED' || result.code === 'HTTP_429' ? 429 : undefined;

        return {
          status: 'TRANSIENT_ERROR',
          code: result.code,
          httpStatus,
          message: result.message,
        };
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          isAbortError(err) ||
          recoveryAttemptIdRef.current !== attemptId ||
          activeRouteScopeKeyRef.current !== expectedScopeKey
        ) {
          return { status: 'ABORTED' };
        }

        recoveryInFlightRef.current = false;
        setOrderRecoveryState((prev) =>
          prev.kind === 'RECOVERED' && prev.snapshot.orderId === parsedRoute.orderId
            ? { ...prev, isRefreshing: false }
            : {
                kind: 'ORDER_LOAD_ERROR',
                message: 'Unable to load your order details right now. Please try again.',
              },
        );

        return {
          status: 'TRANSIENT_ERROR',
          message: 'Unable to load your order details right now. Please try again.',
        };
      } finally {
        if (recoveryAbortControllerRef.current === controller) {
          recoveryAbortControllerRef.current = null;
        }
        if (recoveryAttemptIdRef.current === attemptId) {
          recoveryInFlightRef.current = false;
        }
      }
    },
    [
      apiClient,
      isAuthenticated,
      isLoading,
      loginHref,
      parsedRoute,
      runEntitlementVerification,
      syncEntitlementsAfterCompletion,
      user?.id,
    ],
  );

  const handleRetryOrderRecovery = useCallback(() => {
    if (orderRecoveryState.kind === 'ORDER_LOAD_ERROR') {
      if (recoveryInFlightRef.current) {
        return;
      }
      recoveryInFlightRef.current = true;
      setRecoveryRetryToken((prev) => prev + 1);
      return;
    }
    void refreshRecoveredOrder({ reason: 'MANUAL_REFRESH' });
  }, [orderRecoveryState.kind, refreshRecoveredOrder]);

  const handleApplyValidatedOrderSnapshot = useCallback(
    (snapshot: ValidatedOrderSnapshot) => {
      if (
        !mountedRef.current ||
        parsedRoute.mode !== 'ORDER_RECOVERY' ||
        parsedRoute.orderId !== snapshot.orderId
      ) {
        return;
      }
      preservedCreatedOrderRef.current = snapshot;
      setOrderRecoveryState({
        kind: 'RECOVERED',
        snapshot,
        isRefreshing: false,
      });
    },
    [parsedRoute],
  );

  const handleRetryEntitlementCheck = useCallback(() => {
    if (entitlementInFlightRef.current) {
      return;
    }
    setEntitlementRetryToken((prev) => prev + 1);
  }, []);

  const handlePaymentUnauthenticated = useCallback(() => {
    setOrderRecoveryState({ kind: 'UNAUTHENTICATED' });
    void refreshUserRef.current();
    routerRef.current.replace(loginHref);
  }, [loginHref]);

  const handleCreateOrder = useCallback(() => {
    if (
      orderActionInFlightRef.current ||
      parsedRoute.mode !== 'RESOURCE_OFFER' ||
      !isAuthenticated ||
      !user?.id ||
      verificationState.kind !== 'RESOLVED' ||
      verificationState.result.status !== 'VERIFIED_READY_FOR_CHECKOUT'
    ) {
      return;
    }

    orderActionInFlightRef.current = true;
    const seq = orderAttemptSeqRef.current + 1;
    orderAttemptSeqRef.current = seq;
    const expectedScopeKey = activeRouteScopeKeyRef.current;

    const verifiedResult = verificationState.result;
    const scope = {
      userId: user.id,
      resourceId: parsedRoute.resourceId,
      offerId: parsedRoute.offerId,
    };
    const country = verifiedResult.resource.country?.urlPrefix ?? parsedRoute.country;
    const resourceSlug = verifiedResult.resource.slug ?? parsedRoute.resourceSlug;

    setOrderFlowState({ kind: 'CREATING_ORDER' });

    void (async () => {
      const outcome = await submitCheckoutOrder({
        apiClient,
        scope,
        country,
        resourceSlug,
      });

      if (
        !mountedRef.current ||
        orderAttemptSeqRef.current !== seq ||
        activeRouteScopeKeyRef.current !== expectedScopeKey
      ) {
        return;
      }

      if (outcome.status === 'UNAUTHENTICATED') {
        orderActionInFlightRef.current = false;
        setOrderFlowState({ kind: 'UNAUTHENTICATED' });
        void refreshUserRef.current();
        routerRef.current.replace(loginHref);
        return;
      }

      if (outcome.status === 'CREATED' || outcome.status === 'RECOVERED_EXISTING_ORDER') {
        orderActionInFlightRef.current = false;
        preservedCreatedOrderRef.current = outcome.snapshot;
        setOrderFlowState({
          kind: 'ORDER_ACTIVE',
          snapshot: outcome.snapshot,
          isNewlyCreated: outcome.status === 'CREATED',
        });
        routerRef.current.replace(outcome.recoveryHref);
        return;
      }

      if (outcome.status === 'ALREADY_ENTITLED') {
        orderActionInFlightRef.current = false;
        setOrderFlowState({
          kind: 'ALREADY_ENTITLED_CONFLICT',
          message: outcome.message,
          resourceBackHref: verifiedResult.resourceBackHref,
        });
        return;
      }

      if (outcome.status === 'REJECTED_PRE_CREATION') {
        orderActionInFlightRef.current = false;
        setOrderFlowState({
          kind: 'REJECTED',
          code: outcome.code,
          message: outcome.message,
          canReverify: outcome.canReverify,
          resourceBackHref: verifiedResult.resourceBackHref,
        });
        return;
      }

      if (outcome.status === 'IDEMPOTENCY_CONFLICT') {
        orderActionInFlightRef.current = false;
        setOrderFlowState({
          kind: 'CONFLICT',
          message: outcome.message,
          conflictingOrder: outcome.conflictingOrder,
          resourceBackHref: verifiedResult.resourceBackHref,
        });
        return;
      }

      // Refinement D: Perform exactly ONE automatic read-only GET /me/orders reconciliation
      await runReadOnlyReconciliation({
        scope,
        idempotencyKey: outcome.idempotencyKey,
        country,
        resourceSlug,
        expectedScopeKey,
      });
    })();
  }, [
    apiClient,
    isAuthenticated,
    loginHref,
    parsedRoute,
    runReadOnlyReconciliation,
    user?.id,
    verificationState,
  ]);

  const handleCheckOrderStatus = useCallback(() => {
    if (
      orderActionInFlightRef.current ||
      parsedRoute.mode !== 'RESOURCE_OFFER' ||
      !isAuthenticated ||
      !user?.id
    ) {
      return;
    }

    const scope = {
      userId: user.id,
      resourceId: parsedRoute.resourceId,
      offerId: parsedRoute.offerId,
    };
    const currentKey =
      orderFlowState.kind === 'AMBIGUOUS' ? orderFlowState.idempotencyKey : null;

    const verifiedResource =
      verificationState.kind === 'RESOLVED' &&
      verificationState.result.status === 'VERIFIED_READY_FOR_CHECKOUT'
        ? verificationState.result.resource
        : null;

    void runReadOnlyReconciliation({
      scope,
      idempotencyKey: currentKey,
      country: verifiedResource?.country?.urlPrefix ?? parsedRoute.country,
      resourceSlug: verifiedResource?.slug ?? parsedRoute.resourceSlug,
      expectedScopeKey: activeRouteScopeKeyRef.current,
    });
  }, [
    isAuthenticated,
    orderFlowState,
    parsedRoute,
    runReadOnlyReconciliation,
    user?.id,
    verificationState,
  ]);

  if (parsedRoute.mode === 'INVALID') {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-6" data-testid="checkout-invalid-state">
        <SurfaceCard padding="lg" className="space-y-5">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              ElimuPin Checkout
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Checkout link needs verification
            </h1>
          </div>

          <StatusNotice tone="error" title="Unable to open checkout with these parameters">
            <p>{parsedRoute.message}</p>
          </StatusNotice>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href={parsedRoute.resourceBackHref}
              data-testid="checkout-invalid-back-link"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              {parsedRoute.resourceSlug ? 'Return to Resource' : 'Browse Curriculum Resources'}
            </Link>
            {parsedRoute.resourceSlug ? (
              <Link
                href={`/${parsedRoute.country ?? 'ke'}/resources`}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Browse All Resources
              </Link>
            ) : null}
          </div>
        </SurfaceCard>
      </div>
    );
  }

  if (isLoading) {
    return <CheckoutPageSkeleton />;
  }

  if (
    !isAuthenticated ||
    !user ||
    verificationState.kind === 'UNAUTHENTICATED' ||
    orderFlowState.kind === 'UNAUTHENTICATED' ||
    orderRecoveryState.kind === 'UNAUTHENTICATED' ||
    entitlementReadiness.status === 'UNAUTHENTICATED'
  ) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-6" data-testid="checkout-auth-required">
        <SurfaceCard padding="lg" className="space-y-5">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              ElimuPin Checkout
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Sign in to continue checkout
            </h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Your resource purchases and downloads are linked to your ElimuPin educator account.
            </p>
          </div>

          <StatusNotice tone="info" title="Redirecting to sign in">
            <p>
              After signing in or creating an account, you will return directly to this checkout
              session.
            </p>
          </StatusNotice>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={loginHref}
              data-testid="checkout-signin-link"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Sign In to Continue
            </Link>
            <Link
              href={registerHref}
              data-testid="checkout-register-link"
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Create Teacher Account
            </Link>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  const learnerLabel = user.displayName?.trim() || user.email;

  if (parsedRoute.mode === 'ORDER_RECOVERY') {
    const verifiedScopeEntitlements =
      entitlementReadiness.status === 'VERIFIED' &&
      entitlementReadiness.scopeKey === routeScopeKey
        ? entitlementReadiness.entitlements
        : null;

    const recoveredLifecycle =
      orderRecoveryState.kind === 'RECOVERED'
        ? assessCheckoutPaymentLifecycle({
            order: orderRecoveryState.snapshot.order,
            entitlements: verifiedScopeEntitlements,
          })
        : null;

    return (
      <div className="mx-auto w-full max-w-2xl space-y-6" data-testid="checkout-foundation-ready">
        <div className="space-y-2">
          <Link
            href={
              orderRecoveryState.kind === 'RECOVERED'
                ? orderRecoveryState.snapshot.resourceBackHref
                : parsedRoute.resourceBackHref
            }
            data-testid="checkout-back-link"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg text-sm font-semibold text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <span aria-hidden="true">&larr;</span>
            <span>
              {parsedRoute.resourceSlug ||
              (orderRecoveryState.kind === 'RECOVERED' && orderRecoveryState.snapshot.resourceSlug)
                ? 'Back to resource'
                : 'Back to curriculum resources'}
            </span>
          </Link>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            ElimuPin M-Pesa Checkout
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            {recoveredLifecycle?.phase === 'COMPLETED'
              ? 'Order Completed'
              : recoveredLifecycle?.phase === 'TERMINAL_CANCELLED'
                ? 'Order Cancelled'
                : 'Checkout Order Summary'}
          </h1>
        </div>

        {orderRecoveryState.kind === 'IDLE' || orderRecoveryState.kind === 'LOADING' ? (
          <div data-testid="checkout-order-recovery-loading">
            <CheckoutPageSkeleton />
          </div>
        ) : null}

        {orderRecoveryState.kind === 'RECOVERED' && recoveredLifecycle ? (
          <div className="space-y-5" data-testid="checkout-order-recovery-ready">
            <CheckoutOrderCard
              snapshot={orderRecoveryState.snapshot}
              accountLabel={learnerLabel}
              lifecycle={recoveredLifecycle}
              isNewlyCreated={
                preservedCreatedOrderRef.current?.orderId === orderRecoveryState.snapshot.orderId &&
                recoveryRetryToken === 0 &&
                orderFlowState.kind === 'ORDER_ACTIVE' &&
                orderFlowState.isNewlyCreated
              }
              isRefreshingStatus={orderRecoveryState.isRefreshing}
              onRefreshStatus={handleRetryOrderRecovery}
            />
            <CheckoutPaymentPanel
              apiClient={apiClient}
              snapshot={orderRecoveryState.snapshot}
              lifecycle={recoveredLifecycle}
              entitlementReadiness={entitlementReadiness}
              currentScopeKey={routeScopeKey}
              country={parsedRoute.country}
              profilePhone={user.phone}
              isRefreshingOrderStatus={orderRecoveryState.isRefreshing}
              onRefreshRecoveredOrder={refreshRecoveredOrder}
              onApplyValidatedOrderSnapshot={handleApplyValidatedOrderSnapshot}
              onRetryEntitlementCheck={handleRetryEntitlementCheck}
              onUnauthenticated={handlePaymentUnauthenticated}
            />
          </div>
        ) : null}

        {orderRecoveryState.kind === 'ORDER_NOT_FOUND' ? (
          <SurfaceCard padding="lg" className="space-y-5" data-testid="checkout-order-not-found">
            <StatusNotice tone="error" title="Checkout order not found">
              <p>{orderRecoveryState.message}</p>
            </StatusNotice>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href={parsedRoute.resourceBackHref}
                data-testid="checkout-order-not-found-back-link"
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                {parsedRoute.resourceSlug ? 'Return to Resource' : 'Browse Curriculum Resources'}
              </Link>
              <Link
                href="/dashboard/library"
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Go to My Library
              </Link>
            </div>
          </SurfaceCard>
        ) : null}

        {orderRecoveryState.kind === 'ORDER_ACCESS_DENIED' ? (
          <SurfaceCard
            padding="lg"
            className="space-y-5"
            data-testid="checkout-order-access-denied"
          >
            <StatusNotice tone="error" title="Order not accessible">
              <p>{orderRecoveryState.message}</p>
            </StatusNotice>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href={parsedRoute.resourceBackHref}
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Browse Curriculum Resources
              </Link>
              <Link
                href="/dashboard/library"
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Go to My Library
              </Link>
            </div>
          </SurfaceCard>
        ) : null}

        {orderRecoveryState.kind === 'ORDER_LOAD_ERROR' ? (
          <SurfaceCard padding="lg" className="space-y-5" data-testid="checkout-order-load-error">
            <StatusNotice tone="error" title="Unable to load checkout order">
              <p>{orderRecoveryState.message}</p>
            </StatusNotice>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                onClick={handleRetryOrderRecovery}
                data-testid="checkout-retry-order-recovery-btn"
              >
                Retry Loading Order
              </Button>
              <Link
                href={parsedRoute.resourceBackHref}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Return to Resource
              </Link>
            </div>
          </SurfaceCard>
        ) : null}
      </div>
    );
  }

  const resolvedResult =
    verificationState.kind === 'RESOLVED' ? verificationState.result : null;
  const effectiveBackHref =
    resolvedResult && 'resourceBackHref' in resolvedResult
      ? resolvedResult.resourceBackHref
      : parsedRoute.resourceBackHref;

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6" data-testid="checkout-foundation-ready">
      <div className="space-y-2">
        <Link
          href={effectiveBackHref}
          data-testid="checkout-back-link"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg text-sm font-semibold text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          <span aria-hidden="true">&larr;</span>
          <span>
            {parsedRoute.resourceSlug ? 'Back to resource' : 'Back to curriculum resources'}
          </span>
        </Link>
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
          ElimuPin M-Pesa Checkout
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          {resolvedResult?.status === 'ALREADY_ENTITLED'
            ? 'Resource Access Already Active'
            : 'Verify Resource Checkout'}
        </h1>
      </div>

      {verificationState.kind === 'IDLE' || verificationState.kind === 'VERIFYING' ? (
        <div data-testid="checkout-verifying-state">
          <CheckoutPageSkeleton />
        </div>
      ) : null}

      {resolvedResult?.status === 'VERIFIED_READY_FOR_CHECKOUT' ? (
        <div className="space-y-5" data-testid="checkout-verified-ready">
          {orderFlowState.kind === 'ORDER_ACTIVE' ? (
            <div data-testid="checkout-order-created">
              <CheckoutOrderCard
                snapshot={orderFlowState.snapshot}
                accountLabel={learnerLabel}
                isNewlyCreated={orderFlowState.isNewlyCreated}
              />
            </div>
          ) : orderFlowState.kind === 'ALREADY_ENTITLED_CONFLICT' ? (
            <SurfaceCard
              padding="lg"
              className="space-y-5"
              data-testid="checkout-already-entitled"
            >
              <StatusNotice tone="ok" title="You already own active access to this resource">
                <p>{orderFlowState.message}</p>
              </StatusNotice>
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href={orderFlowState.resourceBackHref}
                  data-testid="checkout-entitled-download-link"
                  className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  Return to Resource to Download
                </Link>
              </div>
            </SurfaceCard>
          ) : (
            <>
              <CheckoutSummaryCard
                resource={resolvedResult.resource}
                formattedPrice={resolvedResult.formattedPrice}
                accountLabel={learnerLabel}
              />

              {orderFlowState.kind === 'IDLE' || orderFlowState.kind === 'CREATING_ORDER' ? (
                <SurfaceCard padding="md" className="space-y-4">
                  <StatusNotice tone="info" title="Offer and account verified">
                    <p>
                      Create your checkout order below to lock this verified KES price before M-Pesa
                      payment confirmation.
                    </p>
                  </StatusNotice>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      onClick={handleCreateOrder}
                      disabled={orderFlowState.kind === 'CREATING_ORDER'}
                      aria-busy={orderFlowState.kind === 'CREATING_ORDER'}
                      data-testid="checkout-create-order-btn"
                    >
                      {orderFlowState.kind === 'CREATING_ORDER'
                        ? 'Creating Checkout Order...'
                        : 'Confirm & Create Order'}
                    </Button>
                  </div>
                </SurfaceCard>
              ) : null}

              {orderFlowState.kind === 'RECONCILING_ORDERS' ? (
                <SurfaceCard
                  padding="md"
                  className="space-y-3"
                  data-testid="checkout-order-reconciling"
                >
                  <StatusNotice tone="info" title="Checking your existing order status">
                    <p>
                      Verifying whether an order has already been recorded for this resource before
                      any new request is sent.
                    </p>
                  </StatusNotice>
                </SurfaceCard>
              ) : null}

              {orderFlowState.kind === 'AMBIGUOUS' ? (
                <SurfaceCard
                  padding="md"
                  className="space-y-4"
                  data-testid="checkout-order-ambiguous"
                >
                  <StatusNotice
                    tone="warn"
                    title="Order confirmation could not be verified yet"
                  >
                    <p>{orderFlowState.message}</p>
                  </StatusNotice>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      onClick={handleCheckOrderStatus}
                      data-testid="checkout-check-order-status-btn"
                    >
                      Check Order Status
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={handleCreateOrder}
                      data-testid="checkout-retry-same-key-btn"
                    >
                      Retry Order Creation (Same Reference)
                    </Button>
                  </div>
                </SurfaceCard>
              ) : null}

              {orderFlowState.kind === 'REJECTED' ? (
                <SurfaceCard
                  padding="md"
                  className="space-y-4"
                  data-testid="checkout-order-rejected"
                >
                  <StatusNotice tone="warn" title="Order could not be created">
                    <p>{orderFlowState.message}</p>
                  </StatusNotice>
                  <div className="flex flex-wrap items-center gap-3">
                    {orderFlowState.canReverify ? (
                      <Button
                        type="button"
                        onClick={handleRetryVerification}
                        data-testid="checkout-reverify-offer-btn"
                      >
                        Re-verify Resource Offer
                      </Button>
                    ) : null}
                    <Link
                      href={orderFlowState.resourceBackHref}
                      data-testid="checkout-rejected-return-link"
                      className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                    >
                      Return to Resource
                    </Link>
                  </div>
                </SurfaceCard>
              ) : null}

              {orderFlowState.kind === 'CONFLICT' ? (
                <SurfaceCard
                  padding="md"
                  className="space-y-4"
                  data-testid="checkout-order-conflict"
                >
                  <StatusNotice tone="warn" title="Checkout reference conflict">
                    <p>{orderFlowState.message}</p>
                  </StatusNotice>
                  <div className="flex flex-wrap items-center gap-3">
                    {orderFlowState.conflictingOrder ? (
                      <Link
                        href={buildCheckoutOrderRecoveryHref({
                          orderId: orderFlowState.conflictingOrder.orderId,
                          resourceSlug:
                            orderFlowState.conflictingOrder.resourceSlug ??
                            parsedRoute.resourceSlug,
                          country: parsedRoute.country,
                        })}
                        data-testid="checkout-conflict-existing-order-link"
                        className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                      >
                        Open Existing Order
                      </Link>
                    ) : null}
                    <Link
                      href={orderFlowState.resourceBackHref}
                      data-testid="checkout-conflict-return-link"
                      className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                    >
                      Return to Resource
                    </Link>
                  </div>
                </SurfaceCard>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {resolvedResult?.status === 'ALREADY_ENTITLED' ? (
        <SurfaceCard padding="lg" className="space-y-5" data-testid="checkout-already-entitled">
          <StatusNotice tone="ok" title="You already own active access to this resource">
            <p>
              No duplicate purchase is needed. You can return directly to{' '}
              <span className="font-semibold">{resolvedResult.resource.title}</span> to download
              the resource files.
            </p>
          </StatusNotice>

          <dl className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 text-sm">
            <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-[var(--text-secondary)]">Account</dt>
              <dd className="font-medium text-[var(--text-primary)]">{learnerLabel}</dd>
            </div>
            <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-[var(--text-secondary)]">Access Status</dt>
              <dd className="font-medium text-[var(--text-primary)]">Active entitlement</dd>
            </div>
            <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-[var(--text-secondary)]">Access Valid Through</dt>
              <dd className="font-medium text-[var(--text-primary)]">
                {formatEntitlementExpiry(resolvedResult.entitlement.endsAt)}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={resolvedResult.resourceBackHref}
              data-testid="checkout-entitled-download-link"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Return to Resource to Download
            </Link>
          </div>
        </SurfaceCard>
      ) : null}

      {resolvedResult?.status === 'RESOURCE_IS_FREE' ? (
        <SurfaceCard padding="lg" className="space-y-5" data-testid="checkout-resource-free">
          <StatusNotice tone="info" title="This resource is free">
            <p>
              <span className="font-semibold">{resolvedResult.resource.title}</span> does not
              require M-Pesa payment. Return to the resource page to download it directly.
            </p>
          </StatusNotice>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={resolvedResult.resourceBackHref}
              data-testid="checkout-free-return-link"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Return to Resource
            </Link>
          </div>
        </SurfaceCard>
      ) : null}

      {resolvedResult?.status === 'RESOURCE_NOT_FOUND' ? (
        <SurfaceCard padding="lg" className="space-y-5" data-testid="checkout-resource-not-found">
          <StatusNotice tone="error" title="Resource not found">
            <p>{resolvedResult.message}</p>
          </StatusNotice>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={resolvedResult.resourceBackHref}
              data-testid="checkout-not-found-browse-link"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Browse Curriculum Resources
            </Link>
          </div>
        </SurfaceCard>
      ) : null}

      {resolvedResult?.status === 'PRODUCT_OR_OFFER_UNAVAILABLE' ? (
        <SurfaceCard padding="lg" className="space-y-5" data-testid="checkout-offer-unavailable">
          <StatusNotice tone="warn" title="Checkout currently unavailable">
            <p>{resolvedResult.message}</p>
          </StatusNotice>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={resolvedResult.resourceBackHref}
              data-testid="checkout-unavailable-return-link"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Return to Resource
            </Link>
          </div>
        </SurfaceCard>
      ) : null}

      {resolvedResult?.status === 'OFFER_MISMATCH' ? (
        <SurfaceCard padding="lg" className="space-y-5" data-testid="checkout-offer-mismatch">
          <StatusNotice tone="warn" title="Pricing offer has changed">
            <p>{resolvedResult.message}</p>
          </StatusNotice>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={resolvedResult.resourceBackHref}
              data-testid="checkout-mismatch-return-link"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Return to Resource
            </Link>
            {resolvedResult.updatedCheckoutHref ? (
              <Link
                href={resolvedResult.updatedCheckoutHref}
                data-testid="checkout-mismatch-reload-link"
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Review Latest Offer
              </Link>
            ) : null}
          </div>
        </SurfaceCard>
      ) : null}

      {resolvedResult?.status === 'CONTEXT_LOAD_ERROR' ? (
        <SurfaceCard padding="lg" className="space-y-5" data-testid="checkout-context-load-error">
          <StatusNotice tone="error" title="Unable to verify checkout details">
            <p>{resolvedResult.message}</p>
          </StatusNotice>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              onClick={handleRetryVerification}
              data-testid="checkout-retry-verification-btn"
            >
              Retry Verification
            </Button>
            <Link
              href={resolvedResult.resourceBackHref}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Return to Resource
            </Link>
          </div>
        </SurfaceCard>
      ) : null}
    </div>
  );
}

function buildSafeResourceHrefFallback(
  resourceSlug: string | null,
  country: string | null,
): string {
  const safeCountry = country && /^[a-z]{2}$/i.test(country) ? country.toLowerCase() : 'ke';
  if (resourceSlug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(resourceSlug)) {
    return `/${safeCountry}/resources/${resourceSlug.toLowerCase()}`;
  }
  return `/${safeCountry}/resources`;
}
