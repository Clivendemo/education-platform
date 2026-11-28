import { describe, expect, it } from 'vitest';
import type {
  EntitlementDto,
  OrderDto,
  PaymentDto,
} from '@/lib/api/types';
import {
  assessCheckoutPaymentLifecycle,
  getNextPaymentPollDelayMs,
  sanitizePaymentErrorMessage,
  validateInitiatePaymentResponse,
  validatePaymentDtoShape,
  validateVerifiedPaymentReceipt,
} from '@/lib/commerce/checkout-payment';

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RESOURCE_ID = '11111111-1111-1111-1111-111111111111';
const OTHER_RESOURCE_ID = '99999999-9999-4999-8999-999999999999';
const PRODUCT_ID = 'aaaaaaaa-1111-1111-1111-111111111111';
const OFFER_ID = '22222222-2222-2222-2222-222222222222';
const ORDER_ID = '44444444-4444-4444-4444-444444444444';
const PAYMENT_ID = '66666666-6666-4666-8666-666666666666';

const FIXED_NOW_MS = Date.parse('2026-11-24T12:00:00.000Z');

function makePayment(overrides: Partial<PaymentDto> = {}): PaymentDto {
  return {
    id: PAYMENT_ID,
    orderId: ORDER_ID,
    providerCode: 'MPESA',
    providerReference: 'ws_CO_SECRET_12345',
    providerTransactionId: 'TXN_SECRET_999',
    verifiedReceiptNumber: null,
    receiptVerificationSource: null,
    amountMinor: '150000',
    currencyCode: 'KES',
    status: 'PROCESSING',
    verificationAttempts: 1,
    isReconciliationPending: false,
    isRetryableFailure: false,
    requestedAt: '2026-11-24T11:58:00.000Z',
    completedAt: null,
    failedAt: null,
    failureReason: null,
    createdAt: '2026-11-24T11:58:00.000Z',
    updatedAt: '2026-11-24T11:58:00.000Z',
    ...overrides,
  };
}

function makeOrder(overrides: Partial<OrderDto> = {}): OrderDto {
  const totalMinor = overrides.totalMinor ?? '150000';
  return {
    id: ORDER_ID,
    userId: USER_ID,
    currencyCode: 'KES',
    totalMinor,
    status: 'PENDING',
    idempotencyKey: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    resourceId: RESOURCE_ID,
    latestPayment: null,
    canRetryPayment: true,
    recoveryStatus: 'READY_TO_PAY',
    items: [
      {
        id: '77777777-7777-4777-8777-777777777777',
        orderId: overrides.id ?? ORDER_ID,
        productId: PRODUCT_ID,
        productName: 'Grade 10 Physics CBC Kit',
        resourceId: RESOURCE_ID,
        resourceTitle: 'Grade 10 Physics CBC Kit',
        resourceSlug: 'grade-10-physics-kit',
        offerId: OFFER_ID,
        quantity: 1,
        unitPriceMinor: totalMinor,
        totalMinor,
        createdAt: '2026-11-24T11:57:00.000Z',
      },
    ],
    createdAt: '2026-11-24T11:57:00.000Z',
    updatedAt: '2026-11-24T11:57:00.000Z',
    ...overrides,
  };
}

function makeEntitlement(overrides: Partial<EntitlementDto> = {}): EntitlementDto {
  return {
    id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    userId: USER_ID,
    resourceId: RESOURCE_ID,
    sourceOrderId: '33333333-3333-4333-8333-333333333333',
    status: 'ACTIVE',
    startsAt: '2026-11-01T00:00:00.000Z',
    endsAt: '2027-11-01T00:00:00.000Z',
    revokedAt: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Stage 2C Phase 1: Payment Lifecycle, Validation, Receipts & Bounded Polling', () => {
  describe('Consistent completion & fail-closed contradictions', () => {
    it('COMPLETED payment with a non-COMPLETED order does NOT grant completed access', () => {
      for (const nonCompletedOrderStatus of ['PROCESSING', 'PENDING', 'FAILED'] as const) {
        const assessment = assessCheckoutPaymentLifecycle({
          order: makeOrder({
            status: nonCompletedOrderStatus,
            recoveryStatus: 'COMPLETED',
            canRetryPayment: false,
            latestPayment: makePayment({
              status: 'COMPLETED',
              completedAt: '2026-11-24T11:59:00.000Z',
              verifiedReceiptNumber: 'UA123XYZ',
              receiptVerificationSource: 'PROVIDER_VERIFIED_RECEIPT',
            }),
          }),
        });

        expect(assessment.phase).not.toBe('COMPLETED');
        expect(assessment.isTerminal).toBe(false);
        expect(assessment.canInitiatePayment).toBe(false);
        expect(assessment.canRetryPayment).toBe(false);
        expect(assessment.verifiedReceipt).toBeNull();
        expect(assessment.canManualCheckStatus).toBe(true);
      }
    });

    it('COMPLETED order without a consistently COMPLETED payment fails closed', () => {
      const noPayment = assessCheckoutPaymentLifecycle({
        order: makeOrder({
          status: 'COMPLETED',
          recoveryStatus: 'COMPLETED',
          canRetryPayment: false,
          latestPayment: null,
        }),
      });
      expect(noPayment.phase).toBe('INCONSISTENT_BLOCKED');
      expect(noPayment.isTerminal).toBe(false);
      expect(noPayment.canInitiatePayment).toBe(false);

      const processingPayment = assessCheckoutPaymentLifecycle({
        order: makeOrder({
          status: 'COMPLETED',
          recoveryStatus: 'COMPLETED',
          canRetryPayment: false,
          latestPayment: makePayment({ status: 'PROCESSING' }),
        }),
      });
      expect(processingPayment.phase).toBe('INCONSISTENT_BLOCKED');
      expect(processingPayment.isTerminal).toBe(false);
      expect(processingPayment.canInitiatePayment).toBe(false);
    });

    it('recognizes consistent COMPLETED order + payment even when verifiedReceiptNumber is null', () => {
      const assessment = assessCheckoutPaymentLifecycle({
        order: makeOrder({
          status: 'COMPLETED',
          recoveryStatus: 'COMPLETED',
          canRetryPayment: false,
          latestPayment: makePayment({
            status: 'COMPLETED',
            completedAt: '2026-11-24T11:59:00.000Z',
            verifiedReceiptNumber: null,
            receiptVerificationSource: null,
          }),
        }),
      });

      expect(assessment.phase).toBe('COMPLETED');
      expect(assessment.isTerminal).toBe(true);
      expect(assessment.canInitiatePayment).toBe(false);
      expect(assessment.canRetryPayment).toBe(false);
      expect(assessment.verifiedReceipt).toBeNull();
      expect(assessment.statusTone).toBe('ok');
    });
  });

  describe('Active entitlement & reconciliation protections', () => {
    it('active matching entitlement blocks payment initiation even when backend retry flags permit it', () => {
      const readyOrder = makeOrder({
        status: 'PENDING',
        recoveryStatus: 'READY_TO_PAY',
        canRetryPayment: true,
        latestPayment: null,
      });

      const failedRetryableOrder = makeOrder({
        status: 'FAILED',
        recoveryStatus: 'RETRY_ALLOWED',
        canRetryPayment: true,
        latestPayment: makePayment({ status: 'FAILED', isRetryableFailure: true }),
      });

      for (const order of [readyOrder, failedRetryableOrder]) {
        const assessment = assessCheckoutPaymentLifecycle({
          order,
          entitlements: [makeEntitlement()],
          nowMs: FIXED_NOW_MS,
        });

        expect(assessment.phase).toBe('ALREADY_ENTITLED');
        expect(assessment.isBlockedByActiveEntitlement).toBe(true);
        expect(assessment.canInitiatePayment).toBe(false);
        expect(assessment.canRetryPayment).toBe(false);
        expect(assessment.shouldPoll).toBe(false);
      }
    });

    it('does not block on an entitlement for a different resource or an expired/revoked entitlement', () => {
      const readyOrder = makeOrder({
        status: 'PENDING',
        recoveryStatus: 'READY_TO_PAY',
        canRetryPayment: true,
        latestPayment: null,
      });

      const otherResourceEnt = assessCheckoutPaymentLifecycle({
        order: readyOrder,
        entitlements: [makeEntitlement({ resourceId: OTHER_RESOURCE_ID })],
        nowMs: FIXED_NOW_MS,
      });
      expect(otherResourceEnt.phase).toBe('READY_TO_PAY');
      expect(otherResourceEnt.canInitiatePayment).toBe(true);

      const expiredEnt = assessCheckoutPaymentLifecycle({
        order: readyOrder,
        entitlements: [makeEntitlement({ endsAt: '2026-11-10T00:00:00.000Z' })],
        nowMs: FIXED_NOW_MS,
      });
      expect(expiredEnt.phase).toBe('READY_TO_PAY');
      expect(expiredEnt.canInitiatePayment).toBe(true);
    });

    it('isReconciliationPending === true blocks initiation and retry even when other status fields contradict', () => {
      const assessment = assessCheckoutPaymentLifecycle({
        order: makeOrder({
          status: 'FAILED',
          recoveryStatus: 'RETRY_ALLOWED',
          canRetryPayment: true,
          latestPayment: makePayment({
            status: 'FAILED',
            isReconciliationPending: true,
            isRetryableFailure: true,
          }),
        }),
      });

      expect(assessment.phase).toBe('RECONCILIATION_REQUIRED');
      expect(assessment.isReconciliationBlocked).toBe(true);
      expect(assessment.canInitiatePayment).toBe(false);
      expect(assessment.canRetryPayment).toBe(false);
      expect(assessment.shouldPoll).toBe(false);
      expect(assessment.canManualCheckStatus).toBe(true);
    });
  });

  describe('Mandatory CANCELLED terminal override & PENDING deadlock protection', () => {
    it('treats every CANCELLED payment/order as terminal regardless of contradictory backend retry flags', () => {
      const cancelledPaymentWithRetryFlags = assessCheckoutPaymentLifecycle({
        order: makeOrder({
          status: 'CANCELLED',
          recoveryStatus: 'RETRY_ALLOWED',
          canRetryPayment: true,
          latestPayment: makePayment({
            status: 'CANCELLED',
            isRetryableFailure: true,
            failureReason: 'Request cancelled by user 254712345678',
          }),
        }),
      });

      expect(cancelledPaymentWithRetryFlags.phase).toBe('TERMINAL_CANCELLED');
      expect(cancelledPaymentWithRetryFlags.isTerminal).toBe(true);
      expect(cancelledPaymentWithRetryFlags.canInitiatePayment).toBe(false);
      expect(cancelledPaymentWithRetryFlags.canRetryPayment).toBe(false);
      expect(cancelledPaymentWithRetryFlags.shouldPoll).toBe(false);

      const processingOrderWithCancelledPayment = assessCheckoutPaymentLifecycle({
        order: makeOrder({
          status: 'PROCESSING',
          recoveryStatus: 'RETRY_ALLOWED',
          canRetryPayment: true,
          latestPayment: makePayment({ status: 'CANCELLED', isRetryableFailure: true }),
        }),
      });
      expect(processingOrderWithCancelledPayment.phase).toBe('TERMINAL_CANCELLED');
      expect(processingOrderWithCancelledPayment.canRetryPayment).toBe(false);

      const cancelledOrderNoPayment = assessCheckoutPaymentLifecycle({
        order: makeOrder({
          status: 'CANCELLED',
          recoveryStatus: 'READY_TO_PAY',
          canRetryPayment: true,
          latestPayment: null,
        }),
      });
      expect(cancelledOrderNoPayment.phase).toBe('TERMINAL_CANCELLED');
      expect(cancelledOrderNoPayment.isTerminal).toBe(true);
      expect(cancelledOrderNoPayment.canInitiatePayment).toBe(false);
    });

    it('handles PENDING / PAYMENT_PENDING_DISPATCH conservatively without retry, auto-expiry, or self-recovery promise', () => {
      const assessment = assessCheckoutPaymentLifecycle({
        order: makeOrder({
          status: 'PROCESSING',
          recoveryStatus: 'PAYMENT_PENDING_DISPATCH',
          canRetryPayment: false,
          latestPayment: makePayment({ status: 'PENDING', isReconciliationPending: false }),
        }),
      });

      expect(assessment.phase).toBe('PAYMENT_PENDING_DISPATCH');
      expect(assessment.isBlockedPending).toBe(true);
      expect(assessment.canInitiatePayment).toBe(false);
      expect(assessment.canRetryPayment).toBe(false);
      expect(assessment.shouldPoll).toBe(false);
      expect(assessment.canManualCheckStatus).toBe(true);
      expect(assessment.isTerminal).toBe(false);
    });

    it('enables bounded polling on PROCESSING / PAYMENT_PROCESSING', () => {
      const assessment = assessCheckoutPaymentLifecycle({
        order: makeOrder({
          status: 'PROCESSING',
          recoveryStatus: 'PAYMENT_PROCESSING',
          canRetryPayment: false,
          latestPayment: makePayment({ status: 'PROCESSING' }),
        }),
      });

      expect(assessment.phase).toBe('PAYMENT_PROCESSING');
      expect(assessment.shouldPoll).toBe(true);
      expect(assessment.canInitiatePayment).toBe(false);
      expect(assessment.canRetryPayment).toBe(false);
    });
  });

  describe('Conservative FAILED retry & whole-KES monetary validation', () => {
    it('allows retry ONLY when order, payment, recoveryStatus, canRetryPayment, and whole-KES amount all agree', () => {
      const allowed = assessCheckoutPaymentLifecycle({
        order: makeOrder({
          status: 'FAILED',
          recoveryStatus: 'RETRY_ALLOWED',
          canRetryPayment: true,
          totalMinor: '150000',
          latestPayment: makePayment({
            status: 'FAILED',
            amountMinor: '150000',
            isReconciliationPending: false,
          }),
        }),
      });

      expect(allowed.phase).toBe('RETRY_ALLOWED');
      expect(allowed.canRetryPayment).toBe(true);
      expect(allowed.canInitiatePayment).toBe(true);
      expect(allowed.isWholeKesValidForMpesa).toBe(true);
    });

    it('fails closed on contradictory FAILED fields or non-whole-KES amounts', () => {
      const processingOrderFailedPayment = assessCheckoutPaymentLifecycle({
        order: makeOrder({
          status: 'PROCESSING',
          recoveryStatus: 'RETRY_ALLOWED',
          canRetryPayment: true,
          latestPayment: makePayment({ status: 'FAILED' }),
        }),
      });
      expect(processingOrderFailedPayment.canRetryPayment).toBe(false);
      expect(processingOrderFailedPayment.canInitiatePayment).toBe(false);

      const canRetryFalse = assessCheckoutPaymentLifecycle({
        order: makeOrder({
          status: 'FAILED',
          recoveryStatus: 'RETRY_ALLOWED',
          canRetryPayment: false,
          latestPayment: makePayment({ status: 'FAILED' }),
        }),
      });
      expect(canRetryFalse.canRetryPayment).toBe(false);
      expect(canRetryFalse.canInitiatePayment).toBe(false);

      const terminalNoPayment = assessCheckoutPaymentLifecycle({
        order: makeOrder({
          status: 'FAILED',
          recoveryStatus: undefined,
          canRetryPayment: false,
          latestPayment: null,
        }),
      });
      expect(terminalNoPayment.phase).toBe('TERMINAL_FAILED');
      expect(terminalNoPayment.isTerminal).toBe(true);
      expect(terminalNoPayment.canRetryPayment).toBe(false);

      const fractionalKesReady = assessCheckoutPaymentLifecycle({
        order: makeOrder({
          status: 'PENDING',
          totalMinor: '150',
          recoveryStatus: 'READY_TO_PAY',
          canRetryPayment: true,
          latestPayment: null,
        }),
      });
      expect(fractionalKesReady.isWholeKesValidForMpesa).toBe(false);
      expect(fractionalKesReady.canInitiatePayment).toBe(false);
    });
  });

  describe('DTO validation, receipt validation & PII redaction', () => {
    it('validatePaymentDtoShape strips sensitive fields and rejects malformed payloads', () => {
      const valid = validatePaymentDtoShape(
        makePayment({
          providerReference: 'ws_CO_SECRET_REF',
          providerTransactionId: 'TXN_SECRET',
          failureReason: 'RAW_ERROR_WITH_254712345678',
          verifiedReceiptNumber: 'UAB123XYZ',
          receiptVerificationSource: 'ADMIN_RECONCILED_RECEIPT',
          status: 'COMPLETED',
        }),
        {
          expectedOrderId: ORDER_ID,
          expectedAmountMinor: '150000',
          expectedOrderStatus: 'COMPLETED',
        },
      );

      expect(valid.ok).toBe(true);
      if (valid.ok) {
        const serialized = JSON.stringify(valid.payment, (_key, value) =>
          typeof value === 'bigint' ? value.toString() : value,
        );
        expect(serialized).not.toContain('ws_CO_SECRET_REF');
        expect(serialized).not.toContain('TXN_SECRET');
        expect(serialized).not.toContain('254712345678');
        expect(serialized).not.toContain('failureReason');
        expect('providerReference' in valid.payment).toBe(false);
        expect('providerTransactionId' in valid.payment).toBe(false);
        expect('failureReason' in valid.payment).toBe(false);
        expect(valid.payment.verifiedReceipt?.receiptNumber).toBe('UAB123XYZ');
      }

      expect(
        validatePaymentDtoShape(makePayment({ currencyCode: 'USD' as 'KES' })).ok,
      ).toBe(false);
      expect(
        validatePaymentDtoShape(makePayment({ amountMinor: '150' })).ok,
      ).toBe(false);
      expect(
        validatePaymentDtoShape(makePayment({ amountMinor: '140000' }), {
          expectedAmountMinor: '150000',
        }).ok,
      ).toBe(false);
    });

    it('validateInitiatePaymentResponse strictly validates embedded OrderDto and cross-checks payment', () => {
      const validResponse = validateInitiatePaymentResponse(
        {
          payment: makePayment({ status: 'PROCESSING' }),
          order: makeOrder({
            status: 'PROCESSING',
            recoveryStatus: 'PAYMENT_PROCESSING',
            canRetryPayment: false,
            latestPayment: makePayment({ status: 'PROCESSING' }),
          }),
        },
        {
          expectedOrderId: ORDER_ID,
          expectedResourceId: RESOURCE_ID,
          expectedOfferId: OFFER_ID,
        },
      );
      expect(validResponse.ok).toBe(true);
      if (validResponse.ok) {
        expect(validResponse.order.formattedTotal).toBe('KES 1,500');
      }

      const malformedOrderResponse = validateInitiatePaymentResponse({
        payment: makePayment({ status: 'PROCESSING' }),
        order: makeOrder({
          status: 'PROCESSING',
          items: [], // Invalid unchecked OrderDto
        }),
      });
      expect(malformedOrderResponse.ok).toBe(false);

      const inconsistentCompleted = validateInitiatePaymentResponse({
        payment: makePayment({ status: 'COMPLETED' }),
        order: makeOrder({
          status: 'PROCESSING',
          latestPayment: makePayment({ status: 'COMPLETED' }),
        }),
      });
      expect(inconsistentCompleted.ok).toBe(false);
    });

    it('validateVerifiedPaymentReceipt enforces strict completion, authoritative source, and safe format', () => {
      expect(
        validateVerifiedPaymentReceipt({
          orderStatus: 'COMPLETED',
          payment: makePayment({
            status: 'COMPLETED',
            verifiedReceiptNumber: 'QWE987RTY',
            receiptVerificationSource: 'PROVIDER_VERIFIED_RECEIPT',
          }),
        }),
      ).toEqual({
        receiptNumber: 'QWE987RTY',
        verificationSource: 'PROVIDER_VERIFIED_RECEIPT',
        verificationLabel: 'Verified M-Pesa Receipt',
      });

      // Non-completed order rejects receipt
      expect(
        validateVerifiedPaymentReceipt({
          orderStatus: 'PROCESSING',
          payment: makePayment({
            status: 'COMPLETED',
            verifiedReceiptNumber: 'QWE987RTY',
            receiptVerificationSource: 'PROVIDER_VERIFIED_RECEIPT',
          }),
        }),
      ).toBeNull();

      // Missing verification source rejects receipt
      expect(
        validateVerifiedPaymentReceipt({
          orderStatus: 'COMPLETED',
          payment: makePayment({
            status: 'COMPLETED',
            verifiedReceiptNumber: 'QWE987RTY',
            receiptVerificationSource: null,
          }),
        }),
      ).toBeNull();
    });

    it('sanitizePaymentErrorMessage maps known codes and never leaks unknown diagnostics or MSISDNs', () => {
      expect(sanitizePaymentErrorMessage({ code: 'MPESA_PHONE_INVALID' })).toContain(
        'valid Kenyan M-Pesa',
      );
      expect(sanitizePaymentErrorMessage({ code: 'ORDER_PAYMENT_IN_PROGRESS' })).toContain(
        'already reserved or processing',
      );
      const unknown = sanitizePaymentErrorMessage({
        code: 'UNKNOWN_DARAJA_TRACE_254712345678',
        httpStatus: 500,
      });
      expect(unknown).not.toContain('254712345678');
      expect(unknown).not.toContain('UNKNOWN_DARAJA');
    });
  });

  describe('Bounded polling & rate-limit backoff', () => {
    it('uses 4s in the first minute, 8s thereafter, and stops strictly at 180s', () => {
      expect(getNextPaymentPollDelayMs({ elapsedMs: 0 })).toEqual({
        shouldContinue: true,
        delayMs: 4_000,
        reason: 'SCHEDULED',
      });
      expect(getNextPaymentPollDelayMs({ elapsedMs: 59_999 })).toEqual({
        shouldContinue: true,
        delayMs: 4_000,
        reason: 'SCHEDULED',
      });
      expect(getNextPaymentPollDelayMs({ elapsedMs: 60_000 })).toEqual({
        shouldContinue: true,
        delayMs: 8_000,
        reason: 'SCHEDULED',
      });
      expect(getNextPaymentPollDelayMs({ elapsedMs: 180_000 })).toEqual({
        shouldContinue: false,
        delayMs: null,
        reason: 'WINDOW_EXHAUSTED',
      });
    });

    it('never schedules a normal polling request beyond the maximum polling window', () => {
      const nearEnd = getNextPaymentPollDelayMs({ elapsedMs: 176_500 });
      expect(nearEnd.shouldContinue).toBe(true);
      expect(nearEnd.delayMs).toBe(3_500);
      expect(176_500 + (nearEnd.delayMs ?? 0)).toBeLessThanOrEqual(180_000);
    });

    it('respects Retry-After and stops rate-limit backoff when it would exceed maxPollingWindowMs', () => {
      expect(
        getNextPaymentPollDelayMs({
          elapsedMs: 20_000,
          isRateLimited: true,
          retryAfterHeaderSeconds: 10,
        }),
      ).toEqual({
        shouldContinue: true,
        delayMs: 10_000,
        reason: 'RATE_LIMIT_BACKOFF',
      });

      // 172_000 + 10_000 = 182_000 > 180_000 -> must stop rather than violate Retry-After or window
      expect(
        getNextPaymentPollDelayMs({
          elapsedMs: 172_000,
          isRateLimited: true,
          retryAfterHeaderSeconds: 10,
        }),
      ).toEqual({
        shouldContinue: false,
        delayMs: null,
        reason: 'WINDOW_EXHAUSTED',
      });

      // Default 15s backoff at 170_000 would schedule at 185_000 -> must stop
      expect(
        getNextPaymentPollDelayMs({
          elapsedMs: 170_000,
          isRateLimited: true,
        }),
      ).toEqual({
        shouldContinue: false,
        delayMs: null,
        reason: 'WINDOW_EXHAUSTED',
      });
    });
  });
});
