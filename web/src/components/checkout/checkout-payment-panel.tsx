'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/input-field';
import { StatusNotice } from '@/components/ui/status-notice';
import { SurfaceCard } from '@/components/ui/surface-card';
import { type BrowserApiClient } from '@/lib/api/browser-client';
import { ApiClientError, type EntitlementDto } from '@/lib/api/types';
import { type ValidatedOrderSnapshot } from '@/lib/commerce/checkout-order';
import {
  assessCheckoutPaymentLifecycle,
  type CheckoutPaymentLifecycleAssessment,
  getNextPaymentPollDelayMs,
  sanitizePaymentErrorMessage,
  validateInitiatePaymentResponse,
} from '@/lib/commerce/checkout-payment';
import {
  normalizeMpesaPhoneNumber,
  resolveProfileMpesaPhonePrefill,
} from '@/lib/commerce/checkout-phone';
import { isAbortError, isUnauthenticatedError } from '@/lib/commerce/checkout-verification';

export type EntitlementReadinessState =
  | { readonly status: 'IDLE' }
  | { readonly status: 'CHECKING'; readonly scopeKey: string }
  | {
      readonly status: 'VERIFIED';
      readonly scopeKey: string;
      readonly entitlements: ReadonlyArray<EntitlementDto>;
    }
  | {
      readonly status: 'UNAVAILABLE';
      readonly scopeKey: string;
      readonly message: string;
    }
  | { readonly status: 'UNAUTHENTICATED'; readonly scopeKey: string };

export type OrderRefreshReason =
  | 'MANUAL_REFRESH'
  | 'POST_PAYMENT_INIT'
  | 'POST_PAYMENT_RECONCILE'
  | 'POLL';

export interface RefreshRecoveredOrderOptions {
  readonly reason: OrderRefreshReason;
  readonly refreshEntitlements?: boolean;
}

export type RefreshRecoveredOrderOutcome =
  | { readonly status: 'RECOVERED'; readonly snapshot: ValidatedOrderSnapshot }
  | { readonly status: 'SKIPPED_IN_FLIGHT' }
  | { readonly status: 'ABORTED' }
  | { readonly status: 'UNAUTHENTICATED' }
  | {
      readonly status: 'TRANSIENT_ERROR';
      readonly httpStatus?: number;
      readonly code?: string;
      readonly message: string;
    }
  | { readonly status: 'TERMINAL_ERROR'; readonly message: string };

export interface CheckoutPaymentPanelProps {
  apiClient: Pick<BrowserApiClient, 'initiatePayment'>;
  snapshot: ValidatedOrderSnapshot;
  lifecycle: CheckoutPaymentLifecycleAssessment;
  entitlementReadiness: EntitlementReadinessState;
  currentScopeKey: string;
  country?: string | null;
  profilePhone: string | null | undefined;
  isRefreshingOrderStatus: boolean;
  onRefreshRecoveredOrder: (
    options: RefreshRecoveredOrderOptions,
  ) => Promise<RefreshRecoveredOrderOutcome>;
  onApplyValidatedOrderSnapshot: (snapshot: ValidatedOrderSnapshot) => void;
  onRetryEntitlementCheck: () => void;
  onUnauthenticated: () => void;
}

export function CheckoutPaymentPanel({
  apiClient,
  snapshot,
  lifecycle,
  entitlementReadiness,
  currentScopeKey,
  country,
  profilePhone,
  isRefreshingOrderStatus,
  onRefreshRecoveredOrder,
  onApplyValidatedOrderSnapshot,
  onRetryEntitlementCheck,
  onUnauthenticated,
}: CheckoutPaymentPanelProps) {
  const prefill = useMemo(
    () => resolveProfileMpesaPhonePrefill(profilePhone),
    [profilePhone],
  );

  const [phoneInput, setPhoneInput] = useState<string>(prefill.initialInputValue);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [isPhoneConfirmed, setIsPhoneConfirmed] = useState(false);
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [pollTimedOut, setPollTimedOut] = useState(false);

  const mountedRef = useRef(true);
  const submitInFlightRef = useRef(false);
  const initiateSeqRef = useRef(0);
  const initiateAbortControllerRef = useRef<AbortController | null>(null);
  const pollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollingStartedAtMsRef = useRef<number | null>(null);
  const pollingSessionKeyRef = useRef<string | null>(null);
  const activeScopeKeyRef = useRef(currentScopeKey);
  activeScopeKeyRef.current = currentScopeKey;

  const latestEntitlementsRef = useRef<ReadonlyArray<EntitlementDto> | null>(null);
  latestEntitlementsRef.current =
    entitlementReadiness.status === 'VERIFIED' &&
    entitlementReadiness.scopeKey === currentScopeKey
      ? entitlementReadiness.entitlements
      : null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      initiateAbortControllerRef.current?.abort();
      if (pollTimeoutRef.current !== null) {
        clearTimeout(pollTimeoutRef.current);
        pollTimeoutRef.current = null;
      }
    };
  }, []);

  // Reset payment form & initiation state cleanly across order/user scope changes
  useEffect(() => {
    initiateAbortControllerRef.current?.abort();
    initiateAbortControllerRef.current = null;
    initiateSeqRef.current += 1;
    submitInFlightRef.current = false;

    const nextPrefill = resolveProfileMpesaPhonePrefill(profilePhone);
    setPhoneInput(nextPrefill.initialInputValue);
    setPhoneError(null);
    setIsPhoneConfirmed(false);
    setIsSubmittingPayment(false);
    setPaymentError(null);
    setPollTimedOut(false);
    pollingStartedAtMsRef.current = null;
    pollingSessionKeyRef.current = null;
  }, [currentScopeKey, profilePhone]);

  const paymentAttemptKey = `${currentScopeKey}:${snapshot.order.latestPayment?.id ?? 'none'}`;

  // Clear poll timeout flag when leaving polling or switching payment/order attempt
  useEffect(() => {
    if (!lifecycle.shouldPoll) {
      setPollTimedOut(false);
      pollingStartedAtMsRef.current = null;
      pollingSessionKeyRef.current = null;
    } else if (pollingSessionKeyRef.current !== paymentAttemptKey) {
      setPollTimedOut(false);
      pollingStartedAtMsRef.current = Date.now();
      pollingSessionKeyRef.current = paymentAttemptKey;
    }
  }, [lifecycle.shouldPoll, paymentAttemptKey]);

  // Bounded sequential polling during PAYMENT_PROCESSING (strict 180s cap)
  useEffect(() => {
    if (pollTimeoutRef.current !== null) {
      clearTimeout(pollTimeoutRef.current);
      pollTimeoutRef.current = null;
    }

    if (!lifecycle.shouldPoll || isSubmittingPayment || pollTimedOut) {
      return;
    }

    let cancelled = false;
    const scopeAtStart = currentScopeKey;

    if (pollingStartedAtMsRef.current === null) {
      pollingStartedAtMsRef.current = Date.now();
      pollingSessionKeyRef.current = paymentAttemptKey;
    }

    const scheduleNextPoll = (isRateLimited: boolean) => {
      if (cancelled || !mountedRef.current || activeScopeKeyRef.current !== scopeAtStart) {
        return;
      }

      const startedAt = pollingStartedAtMsRef.current ?? Date.now();
      const elapsedMs = Date.now() - startedAt;
      const decision = getNextPaymentPollDelayMs({
        elapsedMs,
        isRateLimited,
        retryAfterHeaderSeconds: null,
      });

      if (!decision.shouldContinue || decision.delayMs === null) {
        setPollTimedOut(true);
        return;
      }

      pollTimeoutRef.current = setTimeout(() => {
        pollTimeoutRef.current = null;
        if (cancelled || !mountedRef.current || activeScopeKeyRef.current !== scopeAtStart) {
          return;
        }
        void runPollTick();
      }, decision.delayMs);
    };

    const runPollTick = async () => {
      const outcome = await onRefreshRecoveredOrder({ reason: 'POLL' });
      if (cancelled || !mountedRef.current || activeScopeKeyRef.current !== scopeAtStart) {
        return;
      }

      if (outcome.status === 'UNAUTHENTICATED') {
        onUnauthenticated();
        return;
      }

      if (outcome.status === 'ABORTED' || outcome.status === 'TERMINAL_ERROR') {
        return;
      }

      if (outcome.status === 'SKIPPED_IN_FLIGHT') {
        scheduleNextPoll(false);
        return;
      }

      if (outcome.status === 'TRANSIENT_ERROR') {
        const isRateLimited =
          outcome.httpStatus === 429 ||
          outcome.code === 'RATE_LIMITED' ||
          outcome.code === 'HTTP_429';
        scheduleNextPoll(isRateLimited);
        return;
      }

      const nextLifecycle = assessCheckoutPaymentLifecycle({
        order: outcome.snapshot.order,
        entitlements: latestEntitlementsRef.current,
      });
      if (nextLifecycle.shouldPoll) {
        scheduleNextPoll(false);
      }
    };

    scheduleNextPoll(false);

    return () => {
      cancelled = true;
      if (pollTimeoutRef.current !== null) {
        clearTimeout(pollTimeoutRef.current);
        pollTimeoutRef.current = null;
      }
    };
  }, [
    currentScopeKey,
    isSubmittingPayment,
    lifecycle.shouldPoll,
    onRefreshRecoveredOrder,
    onUnauthenticated,
    paymentAttemptKey,
    pollTimedOut,
  ]);

  const phoneValidation = useMemo(
    () => normalizeMpesaPhoneNumber(phoneInput),
    [phoneInput],
  );

  const isEntitlementVerifiedForScope =
    entitlementReadiness.status === 'VERIFIED' &&
    entitlementReadiness.scopeKey === currentScopeKey;

  const canProceedToPayment =
    lifecycle.canInitiatePayment && isEntitlementVerifiedForScope;

  const handlePhoneInputChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setPhoneInput(event.target.value);
      setIsPhoneConfirmed(false);
      setPhoneError(null);
      setPaymentError(null);
    },
    [],
  );

  const handleInitiatePayment = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();

      if (submitInFlightRef.current || !canProceedToPayment) {
        return;
      }

      const validation = normalizeMpesaPhoneNumber(phoneInput);
      if (!validation.ok) {
        setPhoneError(validation.message);
        return;
      }

      if (!isPhoneConfirmed) {
        setPhoneError('Confirm your masked M-Pesa number above before sending the prompt.');
        return;
      }

      submitInFlightRef.current = true;
      setIsSubmittingPayment(true);
      setPhoneError(null);
      setPaymentError(null);

      initiateAbortControllerRef.current?.abort();
      const controller = new AbortController();
      initiateAbortControllerRef.current = controller;
      const seq = initiateSeqRef.current + 1;
      initiateSeqRef.current = seq;
      const expectedScopeKey = activeScopeKeyRef.current;

      void (async () => {
        try {
          const rawResponse = await apiClient.initiatePayment(
            {
              orderId: snapshot.orderId,
              providerCode: 'MPESA',
              phoneNumber: validation.normalizedMsisdn,
            },
            controller.signal,
          );

          if (
            !mountedRef.current ||
            controller.signal.aborted ||
            initiateSeqRef.current !== seq ||
            activeScopeKeyRef.current !== expectedScopeKey
          ) {
            return;
          }

          const validated = validateInitiatePaymentResponse(rawResponse, {
            expectedOrderId: snapshot.orderId,
            expectedResourceId: snapshot.resourceId,
            expectedOfferId: snapshot.offerId,
            fallbackCountry: country,
            fallbackResourceSlug: snapshot.resourceSlug,
          });

          if (!validated.ok) {
            setPaymentError(
              'Received an incomplete payment confirmation from the server. Refreshing your order status now.',
            );
            const reconcileOutcome = await onRefreshRecoveredOrder({
              reason: 'POST_PAYMENT_RECONCILE',
            });
            if (
              mountedRef.current &&
              activeScopeKeyRef.current === expectedScopeKey &&
              reconcileOutcome.status === 'UNAUTHENTICATED'
            ) {
              onUnauthenticated();
            }
            return;
          }

          pollingStartedAtMsRef.current = Date.now();
          pollingSessionKeyRef.current = `${expectedScopeKey}:${validated.payment.paymentId}`;
          setPollTimedOut(false);

          const refreshOutcome = await onRefreshRecoveredOrder({
            reason: 'POST_PAYMENT_INIT',
          });

          if (
            !mountedRef.current ||
            initiateSeqRef.current !== seq ||
            activeScopeKeyRef.current !== expectedScopeKey
          ) {
            return;
          }

          if (refreshOutcome.status === 'UNAUTHENTICATED') {
            onUnauthenticated();
            return;
          }

          if (refreshOutcome.status === 'TRANSIENT_ERROR') {
            onApplyValidatedOrderSnapshot(validated.order);
          }
        } catch (err) {
          if (
            !mountedRef.current ||
            controller.signal.aborted ||
            isAbortError(err) ||
            initiateSeqRef.current !== seq ||
            activeScopeKeyRef.current !== expectedScopeKey
          ) {
            return;
          }

          if (isUnauthenticatedError(err)) {
            onUnauthenticated();
            return;
          }

          const code = err instanceof ApiClientError ? err.code : null;
          const httpStatus = err instanceof ApiClientError ? err.status : null;
          const safeMessage = sanitizePaymentErrorMessage({ code, httpStatus });

          if (code === 'MPESA_PHONE_INVALID') {
            setPhoneError(safeMessage);
            return;
          }

          setPaymentError(safeMessage);
          const reconcileOutcome = await onRefreshRecoveredOrder({
            reason: 'POST_PAYMENT_RECONCILE',
            refreshEntitlements: code === 'ALREADY_ENTITLED',
          });

          if (
            mountedRef.current &&
            activeScopeKeyRef.current === expectedScopeKey &&
            reconcileOutcome.status === 'UNAUTHENTICATED'
          ) {
            onUnauthenticated();
          }
        } finally {
          if (initiateAbortControllerRef.current === controller) {
            initiateAbortControllerRef.current = null;
          }
          if (initiateSeqRef.current === seq) {
            submitInFlightRef.current = false;
            if (mountedRef.current) {
              setIsSubmittingPayment(false);
            }
          }
        }
      })();
    },
    [
      apiClient,
      canProceedToPayment,
      country,
      isPhoneConfirmed,
      onApplyValidatedOrderSnapshot,
      onRefreshRecoveredOrder,
      onUnauthenticated,
      phoneInput,
      snapshot.offerId,
      snapshot.orderId,
      snapshot.resourceId,
      snapshot.resourceSlug,
    ],
  );

  // Terminal or satisfied states are fully communicated by CheckoutOrderCard
  if (
    lifecycle.phase === 'COMPLETED' ||
    lifecycle.phase === 'ALREADY_ENTITLED' ||
    lifecycle.phase === 'TERMINAL_CANCELLED' ||
    lifecycle.phase === 'TERMINAL_FAILED'
  ) {
    return null;
  }

  // Active STK Push processing & bounded polling state
  if (lifecycle.phase === 'PAYMENT_PROCESSING') {
    return (
      <SurfaceCard
        as="section"
        padding="lg"
        aria-labelledby="checkout-payment-processing-heading"
        data-testid="checkout-payment-panel"
        className="space-y-4"
      >
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            M-Pesa STK Push
          </p>
          <h2
            id="checkout-payment-processing-heading"
            className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
          >
            {pollTimedOut
              ? 'Automatic confirmation check paused'
              : 'Waiting for M-Pesa PIN confirmation'}
          </h2>
        </div>

        {pollTimedOut ? (
          <StatusNotice tone="warn" title="Confirmation check reached 3-minute limit">
            <p data-testid="checkout-payment-polling-timeout">
              We have paused automatic status checks after 3 minutes. Do not send another payment
              for this order; use Check Payment Status below to inspect the latest server update.
            </p>
          </StatusNotice>
        ) : (
          <StatusNotice tone="info" title="Checking M-Pesa confirmation automatically">
            <p data-testid="checkout-payment-polling-active">
              Keep your phone unlocked and enter your M-Pesa PIN when prompted. We will verify your
              order automatically — do not submit another payment.
            </p>
          </StatusNotice>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant={pollTimedOut ? 'primary' : 'secondary'}
            onClick={() => void onRefreshRecoveredOrder({ reason: 'MANUAL_REFRESH' })}
            disabled={isRefreshingOrderStatus}
            data-testid="checkout-payment-manual-check-btn"
          >
            {isRefreshingOrderStatus ? 'Checking Payment Status...' : 'Check Payment Status'}
          </Button>
        </div>
      </SurfaceCard>
    );
  }

  // Pending dispatch, reconciliation, or inconsistent state: fail closed without retry controls
  if (
    lifecycle.phase === 'PAYMENT_PENDING_DISPATCH' ||
    lifecycle.phase === 'RECONCILIATION_REQUIRED' ||
    lifecycle.phase === 'INCONSISTENT_BLOCKED'
  ) {
    return (
      <SurfaceCard
        as="section"
        padding="lg"
        aria-labelledby="checkout-payment-blocked-heading"
        data-testid="checkout-payment-panel"
        className="space-y-4"
      >
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            M-Pesa Payment Verification
          </p>
          <h2
            id="checkout-payment-blocked-heading"
            className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
          >
            Payment initiation paused
          </h2>
        </div>

        <StatusNotice tone={lifecycle.statusTone} title={lifecycle.statusTitle}>
          <p data-testid="checkout-payment-blocked-notice">{lifecycle.statusDescription}</p>
        </StatusNotice>
      </SurfaceCard>
    );
  }

  // Initiable phases (READY_TO_PAY or RETRY_ALLOWED) gated on explicit entitlement readiness
  if (
    entitlementReadiness.status === 'IDLE' ||
    entitlementReadiness.status === 'CHECKING' ||
    entitlementReadiness.scopeKey !== currentScopeKey
  ) {
    return (
      <SurfaceCard
        as="section"
        padding="lg"
        aria-labelledby="checkout-payment-eligibility-heading"
        data-testid="checkout-payment-panel"
        className="space-y-4"
      >
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            M-Pesa Payment
          </p>
          <h2
            id="checkout-payment-eligibility-heading"
            className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
          >
            Checking resource access eligibility
          </h2>
        </div>

        <StatusNotice tone="info" title="Verifying your existing access">
          <p data-testid="checkout-entitlement-checking">
            Confirming whether your account already holds active access to this resource before
            enabling M-Pesa payment.
          </p>
        </StatusNotice>
      </SurfaceCard>
    );
  }

  if (entitlementReadiness.status === 'UNAVAILABLE') {
    return (
      <SurfaceCard
        as="section"
        padding="lg"
        aria-labelledby="checkout-payment-unavailable-heading"
        data-testid="checkout-payment-panel"
        className="space-y-4"
      >
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            M-Pesa Payment
          </p>
          <h2
            id="checkout-payment-unavailable-heading"
            className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
          >
            Access check temporarily unavailable
          </h2>
        </div>

        <StatusNotice tone="warn" title="Payment initiation paused">
          <p data-testid="checkout-entitlement-unavailable">
            {entitlementReadiness.message} M-Pesa payment initiation is paused until access
            eligibility can be verified.
          </p>
        </StatusNotice>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={onRetryEntitlementCheck}
            data-testid="checkout-retry-entitlement-btn"
          >
            Retry Access Check
          </Button>
        </div>
      </SurfaceCard>
    );
  }

  // VERIFIED with no active matching entitlement and lifecycle permits payment
  return (
    <SurfaceCard
      as="section"
      padding="lg"
      aria-labelledby="checkout-payment-form-heading"
      data-testid="checkout-payment-panel"
      className="space-y-5"
    >
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
          M-Pesa STK Push
        </p>
        <h2
          id="checkout-payment-form-heading"
          className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
        >
          {lifecycle.phase === 'RETRY_ALLOWED'
            ? 'Retry M-Pesa Payment'
            : 'Complete Payment via M-Pesa'}
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Enter and confirm your Kenyan M-Pesa mobile number to receive a prompt for{' '}
          <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
            {snapshot.formattedTotal}
          </span>
          .
        </p>
      </div>

      {paymentError ? (
        <StatusNotice tone="error" title="Unable to start M-Pesa payment">
          <p data-testid="checkout-payment-error">{paymentError}</p>
        </StatusNotice>
      ) : null}

      {prefill.profileHadInvalidPhone ? (
        <StatusNotice tone="info" title="Enter your M-Pesa number">
          <p data-testid="checkout-profile-phone-invalid-note">
            Your saved profile phone number cannot be used for M-Pesa STK Push. Enter a valid
            Kenyan 07XX or 01XX number below.
          </p>
        </StatusNotice>
      ) : null}

      <form onSubmit={handleInitiatePayment} noValidate className="space-y-4">
        <InputField
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          label="M-Pesa Phone Number"
          placeholder="0712 345 678"
          value={phoneInput}
          onChange={handlePhoneInputChange}
          disabled={isSubmittingPayment}
          errorMessage={phoneError ?? undefined}
          helperText={
            prefill.source === 'PROFILE'
              ? 'Pre-filled from your educator profile. Confirm the masked number below before paying.'
              : 'Use a Kenyan M-Pesa number such as 0712345678 or 0112345678.'
          }
          data-testid="checkout-mpesa-phone-input"
        />

        {phoneValidation.ok ? (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-3 text-sm text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={isPhoneConfirmed}
              disabled={isSubmittingPayment}
              onChange={(event) => {
                setIsPhoneConfirmed(event.target.checked);
                if (event.target.checked) {
                  setPhoneError(null);
                }
              }}
              data-testid="checkout-mpesa-confirm-checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--accent-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            />
            <span>
              I confirm sending the M-Pesa STK Push of{' '}
              <strong className="font-mono-tabular">{snapshot.formattedTotal}</strong> to{' '}
              <strong
                data-testid="checkout-mpesa-masked-phone"
                className="font-mono-tabular"
              >
                {phoneValidation.maskedMsisdn}
              </strong>
              .
            </span>
          </label>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button
            type="submit"
            disabled={isSubmittingPayment || !canProceedToPayment}
            aria-busy={isSubmittingPayment}
            data-testid="checkout-pay-mpesa-btn"
          >
            {isSubmittingPayment
              ? 'Sending M-Pesa Prompt...'
              : lifecycle.phase === 'RETRY_ALLOWED'
                ? 'Retry M-Pesa Payment'
                : 'Send M-Pesa STK Push'}
          </Button>
        </div>
      </form>
    </SurfaceCard>
  );
}
