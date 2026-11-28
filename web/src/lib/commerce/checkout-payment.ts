import {
  isEntitlementCurrentlyActive,
  parseWholeKesFromMinor,
} from '@/lib/api/commerce-format';
import type {
  EntitlementDto,
  OrderDto,
  OrderItemDto,
  OrderRecoveryStatus,
  OrderStatus,
  PaymentDto,
  PaymentStatus,
  ReceiptVerificationSource,
} from '@/lib/api/types';
import {
  type ValidatedOrderSnapshot,
  validateOrderDtoShape,
} from '@/lib/commerce/checkout-order';
import { normalizeEntityUuid } from '@/lib/commerce/checkout-url';
import { parseStrictWholeKesMinor } from '@/lib/commerce/checkout-verification';

export type CheckoutPaymentPhase =
  | 'READY_TO_PAY'
  | 'ALREADY_ENTITLED'
  | 'PAYMENT_PENDING_DISPATCH'
  | 'PAYMENT_PROCESSING'
  | 'RECONCILIATION_REQUIRED'
  | 'COMPLETED'
  | 'RETRY_ALLOWED'
  | 'TERMINAL_CANCELLED'
  | 'TERMINAL_FAILED'
  | 'INCONSISTENT_BLOCKED';

export interface ValidatedPaymentReceipt {
  readonly receiptNumber: string;
  readonly verificationSource: ReceiptVerificationSource;
  readonly verificationLabel: string;
}

export interface ValidatedPaymentSnapshot {
  readonly paymentId: string;
  readonly orderId: string;
  readonly providerCode: string;
  readonly status: PaymentStatus;
  readonly amountMinor: string;
  readonly wholeKes: bigint;
  readonly formattedAmount: string;
  readonly verificationAttempts: number;
  readonly isReconciliationPending: boolean;
  readonly requestedAtIso: string;
  readonly completedAtIso: string | null;
  readonly failedAtIso: string | null;
  readonly verifiedReceipt: ValidatedPaymentReceipt | null;
}

export type ValidatePaymentResult =
  | { readonly ok: true; readonly payment: ValidatedPaymentSnapshot }
  | { readonly ok: false; readonly reason: string };

export type ValidateInitiatePaymentResponseResult =
  | {
      readonly ok: true;
      readonly payment: ValidatedPaymentSnapshot;
      readonly order: ValidatedOrderSnapshot;
    }
  | { readonly ok: false; readonly reason: string };

export interface CheckoutPaymentLifecycleAssessment {
  readonly phase: CheckoutPaymentPhase;
  readonly canInitiatePayment: boolean;
  readonly canRetryPayment: boolean;
  readonly shouldPoll: boolean;
  readonly canManualCheckStatus: boolean;
  readonly isTerminal: boolean;
  readonly isBlockedPending: boolean;
  readonly isReconciliationBlocked: boolean;
  readonly isBlockedByActiveEntitlement: boolean;
  readonly isWholeKesValidForMpesa: boolean;
  readonly verifiedReceipt: ValidatedPaymentReceipt | null;
  readonly statusTone: 'ok' | 'info' | 'warn' | 'error';
  readonly statusTitle: string;
  readonly statusDescription: string;
}

export interface PaymentPollingScheduleConfig {
  readonly fastIntervalMs: number;
  readonly slowIntervalMs: number;
  readonly fastWindowMs: number;
  readonly maxPollingWindowMs: number;
  readonly rateLimitBackoffMs: number;
}

export interface NextPaymentPollDecision {
  readonly shouldContinue: boolean;
  readonly delayMs: number | null;
  readonly reason: 'SCHEDULED' | 'RATE_LIMIT_BACKOFF' | 'WINDOW_EXHAUSTED';
}

export const DEFAULT_PAYMENT_POLLING_CONFIG: PaymentPollingScheduleConfig = {
  fastIntervalMs: 4_000,
  slowIntervalMs: 8_000,
  fastWindowMs: 60_000,
  maxPollingWindowMs: 180_000,
  rateLimitBackoffMs: 15_000,
};

const VALID_ORDER_STATUSES = new Set<OrderStatus>([
  'PENDING',
  'PROCESSING',
  'COMPLETED',
  'CANCELLED',
  'FAILED',
]);

const VALID_PAYMENT_STATUSES = new Set<PaymentStatus>([
  'PENDING',
  'PROCESSING',
  'RECONCILIATION_REQUIRED',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
]);

const VALID_RECOVERY_STATUSES = new Set<OrderRecoveryStatus>([
  'READY_TO_PAY',
  'PAYMENT_PENDING_DISPATCH',
  'PAYMENT_PROCESSING',
  'RECONCILIATION_REQUIRED',
  'COMPLETED',
  'RETRY_ALLOWED',
]);

const VALID_RECEIPT_SOURCES = new Set<ReceiptVerificationSource>([
  'PROVIDER_VERIFIED_RECEIPT',
  'ADMIN_RECONCILED_RECEIPT',
]);

const SAFE_RECEIPT_TOKEN_REGEX = /^[\x21-\x7E]{1,64}$/;
const MSISDN_LIKE_REGEX = /(?:\+?254|0)[17]\d{8}/;
const STRICT_UNSIGNED_INT_REGEX = /^\d+$/;

const SAFE_PAYMENT_ERROR_MESSAGES: Record<string, string> = {
  MPESA_PHONE_INVALID:
    'Enter a valid Kenyan M-Pesa mobile number (for example 07XX XXX XXX or 01XX XXX XXX).',
  MPESA_WHOLE_KES_REQUIRED:
    'M-Pesa STK Push requires a whole-KES amount of at least KES 1.',
  MPESA_PROVIDER_ERROR:
    'We could not confirm M-Pesa STK Push dispatch yet. Check your order status before attempting another payment.',
  ORDER_PAYMENT_IN_PROGRESS:
    'An M-Pesa payment attempt is already reserved or processing for this order. Checking your latest order status instead.',
  INVALID_STATE_TRANSITION:
    'This order cannot accept a payment request in its current state.',
  PAYMENT_PROVIDER_NOT_FOUND:
    'M-Pesa payment initiation is currently unavailable. Please check back shortly.',
  PAYMENT_SIMULATION_DISABLED:
    'This payment method is not enabled for checkout.',
  ORDER_NOT_FOUND: 'This checkout order could not be found.',
  PAYMENT_NOT_FOUND: 'This payment record could not be found.',
  UNAUTHORIZED_COMMERCE_ACCESS: 'You do not have permission to access this order.',
  VALIDATION_ERROR: 'Please check your M-Pesa phone number and order details.',
  RATE_LIMITED:
    'Too many payment status or initiation requests. Please wait a moment before checking again.',
  SERVER_BUSY:
    'Checkout is experiencing high traffic right now. Check your order status before retrying.',
  SERVICE_UNAVAILABLE:
    'Payment verification service is temporarily unavailable. Check your order status before retrying.',
  UNAUTHENTICATED: 'Your session has expired. Please sign in again to continue.',
};

const GENERIC_SAFE_PAYMENT_ERROR_MESSAGE =
  'Unable to complete this payment request right now. Check your order status before trying again.';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseStrictNonNegativeBigInt(raw: unknown): bigint | null {
  if (typeof raw === 'bigint') {
    return raw >= BigInt(0) ? raw : null;
  }
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!STRICT_UNSIGNED_INT_REGEX.test(trimmed)) {
    return null;
  }
  try {
    return BigInt(trimmed);
  } catch {
    return null;
  }
}

function parseOptionalIsoDate(raw: unknown): { ok: true; value: string | null } | { ok: false } {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string' || raw.trim().length === 0 || Number.isNaN(Date.parse(raw))) {
    return { ok: false };
  }
  return { ok: true, value: raw };
}

function resolveOrderResourceId(
  order: Pick<OrderDto, 'resourceId' | 'items'>,
): string | null {
  const direct = normalizeEntityUuid(
    typeof order.resourceId === 'string' ? order.resourceId : null,
  );
  if (direct) {
    return direct;
  }
  if (Array.isArray(order.items) && order.items.length === 1) {
    const item = order.items[0] as OrderItemDto | undefined;
    return normalizeEntityUuid(typeof item?.resourceId === 'string' ? item.resourceId : null);
  }
  return null;
}

function hasActiveMatchingEntitlement(
  resourceId: string | null,
  entitlements: ReadonlyArray<EntitlementDto> | null | undefined,
  nowMs: number,
): boolean {
  if (!resourceId || !Array.isArray(entitlements) || entitlements.length === 0) {
    return false;
  }

  return entitlements.some((entitlement) => {
    if (!entitlement || typeof entitlement !== 'object') {
      return false;
    }
    const entResourceId = normalizeEntityUuid(
      typeof entitlement.resourceId === 'string' ? entitlement.resourceId : null,
    );
    if (!entResourceId || entResourceId !== resourceId) {
      return false;
    }
    return isEntitlementCurrentlyActive(entitlement, nowMs);
  });
}

/**
 * Validates a verified M-Pesa receipt strictly before UI presentation.
 * Only returns a receipt when BOTH order and payment are consistently `COMPLETED`,
 * `receiptVerificationSource` is authoritative, and `verifiedReceiptNumber` is safe.
 */
export function validateVerifiedPaymentReceipt(params: {
  orderStatus: OrderStatus;
  payment:
    | Pick<PaymentDto, 'status' | 'verifiedReceiptNumber' | 'receiptVerificationSource'>
    | null
    | undefined;
}): ValidatedPaymentReceipt | null {
  const { orderStatus, payment } = params;
  if (orderStatus !== 'COMPLETED' || !payment || payment.status !== 'COMPLETED') {
    return null;
  }

  if (
    typeof payment.receiptVerificationSource !== 'string' ||
    !VALID_RECEIPT_SOURCES.has(payment.receiptVerificationSource)
  ) {
    return null;
  }

  if (typeof payment.verifiedReceiptNumber !== 'string') {
    return null;
  }

  const trimmedReceipt = payment.verifiedReceiptNumber.trim();
  if (
    !SAFE_RECEIPT_TOKEN_REGEX.test(trimmedReceipt) ||
    trimmedReceipt.includes('<') ||
    trimmedReceipt.includes('>') ||
    MSISDN_LIKE_REGEX.test(trimmedReceipt)
  ) {
    return null;
  }

  return {
    receiptNumber: trimmedReceipt,
    verificationSource: payment.receiptVerificationSource,
    verificationLabel:
      payment.receiptVerificationSource === 'ADMIN_RECONCILED_RECEIPT'
        ? 'Verified M-Pesa Receipt (Reconciled)'
        : 'Verified M-Pesa Receipt',
  };
}

/**
 * Strictly validates a learner `PaymentDto` payload and strips sensitive/internal
 * fields (`providerReference`, `providerTransactionId`, `failureReason`, raw payloads).
 */
export function validatePaymentDtoShape(
  candidate: unknown,
  options: {
    expectedOrderId?: string;
    expectedAmountMinor?: string | bigint;
    expectedOrderStatus?: OrderStatus;
  } = {},
): ValidatePaymentResult {
  if (!isPlainRecord(candidate)) {
    return { ok: false, reason: 'Payment payload is not an object.' };
  }

  const paymentId = normalizeEntityUuid(typeof candidate.id === 'string' ? candidate.id : null);
  const orderId = normalizeEntityUuid(
    typeof candidate.orderId === 'string' ? candidate.orderId : null,
  );
  if (!paymentId || !orderId) {
    return { ok: false, reason: 'Payment identifiers are missing or invalid.' };
  }

  if (options.expectedOrderId !== undefined) {
    const normExpectedOrderId = normalizeEntityUuid(options.expectedOrderId);
    if (!normExpectedOrderId || orderId !== normExpectedOrderId) {
      return { ok: false, reason: 'Payment orderId does not match the expected order.' };
    }
  }

  if (candidate.currencyCode !== 'KES') {
    return { ok: false, reason: 'Payment currency must be KES.' };
  }

  if (
    typeof candidate.providerCode !== 'string' ||
    candidate.providerCode.trim().length === 0 ||
    candidate.providerCode.trim().length > 50
  ) {
    return { ok: false, reason: 'Payment providerCode is missing or invalid.' };
  }

  if (
    typeof candidate.status !== 'string' ||
    !VALID_PAYMENT_STATUSES.has(candidate.status as PaymentStatus)
  ) {
    return { ok: false, reason: 'Payment status is unrecognized.' };
  }
  const status = candidate.status as PaymentStatus;

  const validatedAmount = parseStrictWholeKesMinor(candidate.amountMinor);
  if (!validatedAmount) {
    return { ok: false, reason: 'Payment amountMinor must be a valid whole-KES integer amount.' };
  }

  if (options.expectedAmountMinor !== undefined) {
    const expectedMinor = parseStrictNonNegativeBigInt(options.expectedAmountMinor);
    if (expectedMinor === null || validatedAmount.minor !== expectedMinor) {
      return { ok: false, reason: 'Payment amountMinor does not match the order total.' };
    }
  }

  let verificationAttempts = 0;
  if (candidate.verificationAttempts !== undefined) {
    if (
      typeof candidate.verificationAttempts !== 'number' ||
      !Number.isInteger(candidate.verificationAttempts) ||
      candidate.verificationAttempts < 0
    ) {
      return { ok: false, reason: 'Payment verificationAttempts must be a non-negative integer.' };
    }
    verificationAttempts = candidate.verificationAttempts;
  }

  let isReconciliationPending = status === 'RECONCILIATION_REQUIRED';
  if (candidate.isReconciliationPending !== undefined) {
    if (typeof candidate.isReconciliationPending !== 'boolean') {
      return { ok: false, reason: 'Payment isReconciliationPending must be a boolean.' };
    }
    isReconciliationPending = candidate.isReconciliationPending;
  }

  if (
    typeof candidate.requestedAt !== 'string' ||
    candidate.requestedAt.trim().length === 0 ||
    Number.isNaN(Date.parse(candidate.requestedAt))
  ) {
    return { ok: false, reason: 'Payment requestedAt timestamp is invalid.' };
  }

  const completedAt = parseOptionalIsoDate(candidate.completedAt);
  const failedAt = parseOptionalIsoDate(candidate.failedAt);
  if (!completedAt.ok || !failedAt.ok) {
    return { ok: false, reason: 'Payment lifecycle timestamps are malformed.' };
  }

  const verifiedReceipt =
    options.expectedOrderStatus !== undefined
      ? validateVerifiedPaymentReceipt({
          orderStatus: options.expectedOrderStatus,
          payment: {
            status,
            verifiedReceiptNumber:
              typeof candidate.verifiedReceiptNumber === 'string'
                ? candidate.verifiedReceiptNumber
                : null,
            receiptVerificationSource:
              typeof candidate.receiptVerificationSource === 'string'
                ? (candidate.receiptVerificationSource as ReceiptVerificationSource)
                : null,
          },
        })
      : null;

  return {
    ok: true,
    payment: {
      paymentId,
      orderId,
      providerCode: candidate.providerCode.trim().toUpperCase(),
      status,
      amountMinor: validatedAmount.normalizedMinorString,
      wholeKes: validatedAmount.wholeKes,
      formattedAmount: validatedAmount.formattedPrice,
      verificationAttempts,
      isReconciliationPending,
      requestedAtIso: candidate.requestedAt,
      completedAtIso: completedAt.value,
      failedAtIso: failedAt.value,
      verifiedReceipt,
    },
  };
}

/**
 * Validates the `POST /api/v1/payments` (`{ payment, order }`) response contract
 * using `validateOrderDtoShape` from `checkout-order.ts` and `validatePaymentDtoShape`.
 * Never returns an unchecked `OrderDto`.
 */
export function validateInitiatePaymentResponse(
  candidate: unknown,
  options: {
    expectedOrderId?: string;
    expectedResourceId?: string;
    expectedOfferId?: string;
    fallbackCountry?: string | null;
    fallbackResourceSlug?: string | null;
  } = {},
): ValidateInitiatePaymentResponseResult {
  if (!isPlainRecord(candidate)) {
    return { ok: false, reason: 'Payment initiation response is not an object.' };
  }

  const orderValidation = validateOrderDtoShape(candidate.order, {
    expectedResourceId: options.expectedResourceId,
    expectedOfferId: options.expectedOfferId,
    fallbackCountry: options.fallbackCountry,
    fallbackResourceSlug: options.fallbackResourceSlug,
  });

  if (!orderValidation.ok) {
    return { ok: false, reason: orderValidation.reason };
  }

  const orderSnapshot = orderValidation.snapshot;
  if (options.expectedOrderId !== undefined) {
    const expectedOrderId = normalizeEntityUuid(options.expectedOrderId);
    if (!expectedOrderId || orderSnapshot.orderId !== expectedOrderId) {
      return { ok: false, reason: 'Initiated payment response returned a different order.' };
    }
  }

  const paymentValidation = validatePaymentDtoShape(candidate.payment, {
    expectedOrderId: orderSnapshot.orderId,
    expectedAmountMinor: orderSnapshot.totalMinor,
    expectedOrderStatus: orderSnapshot.status,
  });

  if (!paymentValidation.ok) {
    return { ok: false, reason: paymentValidation.reason };
  }

  const paymentSnapshot = paymentValidation.payment;
  const embeddedLatest = orderSnapshot.order.latestPayment;
  if (embeddedLatest !== undefined && embeddedLatest !== null) {
    const embeddedId = normalizeEntityUuid(
      typeof embeddedLatest.id === 'string' ? embeddedLatest.id : null,
    );
    if (!embeddedId || embeddedId !== paymentSnapshot.paymentId) {
      return {
        ok: false,
        reason: 'Payment response does not match embedded order latestPayment.',
      };
    }
    if (embeddedLatest.status !== paymentSnapshot.status) {
      return {
        ok: false,
        reason: 'Payment status conflicts with embedded order latestPayment status.',
      };
    }
  }

  if (paymentSnapshot.status === 'COMPLETED' && orderSnapshot.status !== 'COMPLETED') {
    return {
      ok: false,
      reason: 'Payment reports COMPLETED while the order is not COMPLETED.',
    };
  }

  return {
    ok: true,
    payment: paymentSnapshot,
    order: orderSnapshot,
  };
}

/**
 * Evaluates authoritative order/payment/entitlement fields in strict fail-closed precedence.
 *
 * Enforces:
 * - Mandatory terminal override for ANY `CANCELLED` order or `CANCELLED` payment (never retryable).
 * - Strict consistent `COMPLETED` check (both order and latest payment `COMPLETED`, receipt optional).
 * - Active matching entitlement protection blocking new payment initiation.
 * - Independent `isReconciliationPending === true` blocking protection.
 * - `PENDING` / `PAYMENT_PENDING_DISPATCH` deadlock protection (no auto-expiry, no duplicate POST).
 * - Conservative `FAILED` retry requiring all backend flags and whole-KES validity to agree.
 */
export function assessCheckoutPaymentLifecycle(params: {
  order: Pick<
    OrderDto,
    | 'id'
    | 'resourceId'
    | 'currencyCode'
    | 'totalMinor'
    | 'status'
    | 'latestPayment'
    | 'canRetryPayment'
    | 'recoveryStatus'
    | 'items'
  >;
  entitlements?: ReadonlyArray<EntitlementDto> | null;
  nowMs?: number;
}): CheckoutPaymentLifecycleAssessment {
  const { order, entitlements, nowMs = Date.now() } = params;

  const orderStatusValid =
    typeof order?.status === 'string' && VALID_ORDER_STATUSES.has(order.status);
  const wholeKes = parseWholeKesFromMinor(order?.totalMinor);
  const isWholeKesValidForMpesa = wholeKes !== null;
  const orderTotalBigInt = parseStrictNonNegativeBigInt(order?.totalMinor);
  const latestPayment = order?.latestPayment ?? null;

  const paymentStatusValid =
    latestPayment === null ||
    (isPlainRecord(latestPayment) &&
      typeof latestPayment.status === 'string' &&
      VALID_PAYMENT_STATUSES.has(latestPayment.status as PaymentStatus));

  const paymentCurrencyAndAmountValid =
    latestPayment === null ||
    (isPlainRecord(latestPayment) &&
      latestPayment.currencyCode === 'KES' &&
      orderTotalBigInt !== null &&
      parseStrictNonNegativeBigInt(latestPayment.amountMinor) === orderTotalBigInt);

  const recoveryStatusValid =
    order?.recoveryStatus === undefined ||
    order?.recoveryStatus === null ||
    (typeof order.recoveryStatus === 'string' &&
      VALID_RECOVERY_STATUSES.has(order.recoveryStatus));

  if (
    !order ||
    order.currencyCode !== 'KES' ||
    !orderStatusValid ||
    !paymentStatusValid ||
    !paymentCurrencyAndAmountValid ||
    !recoveryStatusValid ||
    orderTotalBigInt === null
  ) {
    return {
      phase: 'INCONSISTENT_BLOCKED',
      canInitiatePayment: false,
      canRetryPayment: false,
      shouldPoll: false,
      canManualCheckStatus: true,
      isTerminal: false,
      isBlockedPending: false,
      isReconciliationBlocked: false,
      isBlockedByActiveEntitlement: false,
      isWholeKesValidForMpesa,
      verifiedReceipt: null,
      statusTone: 'error',
      statusTitle: 'Order payment status could not be verified',
      statusDescription:
        'Received incomplete or inconsistent order payment details. Refresh order status before taking further action.',
    };
  }

  // Precedence 1: Mandatory CANCELLED terminal override (Daraja 1032, admin cancel, cancelled order)
  if (order.status === 'CANCELLED' || latestPayment?.status === 'CANCELLED') {
    return {
      phase: 'TERMINAL_CANCELLED',
      canInitiatePayment: false,
      canRetryPayment: false,
      shouldPoll: false,
      canManualCheckStatus: false,
      isTerminal: true,
      isBlockedPending: false,
      isReconciliationBlocked: false,
      isBlockedByActiveEntitlement: false,
      isWholeKesValidForMpesa,
      verifiedReceipt: null,
      statusTone: 'error',
      statusTitle: 'Order cancelled',
      statusDescription:
        'This payment was cancelled and cannot be retried or reopened. Return to the resource page if you would like to start a new checkout.',
    };
  }

  const isReconciliationSignal =
    latestPayment?.isReconciliationPending === true ||
    latestPayment?.status === 'RECONCILIATION_REQUIRED' ||
    order.recoveryStatus === 'RECONCILIATION_REQUIRED';

  // Precedence 2: Strict consistent COMPLETED check (verified receipt optional)
  if (
    order.status === 'COMPLETED' &&
    latestPayment?.status === 'COMPLETED' &&
    !isReconciliationSignal
  ) {
    const verifiedReceipt = validateVerifiedPaymentReceipt({
      orderStatus: 'COMPLETED',
      payment: latestPayment,
    });
    return {
      phase: 'COMPLETED',
      canInitiatePayment: false,
      canRetryPayment: false,
      shouldPoll: false,
      canManualCheckStatus: false,
      isTerminal: true,
      isBlockedPending: false,
      isReconciliationBlocked: false,
      isBlockedByActiveEntitlement: false,
      isWholeKesValidForMpesa,
      verifiedReceipt,
      statusTone: 'ok',
      statusTitle: 'Order completed — resource access active',
      statusDescription:
        'Your M-Pesa payment has been confirmed and access to this curriculum resource is active on your account.',
    };
  }

  // Fail closed on contradictory/incomplete completion states
  if (order.status === 'COMPLETED' || latestPayment?.status === 'COMPLETED') {
    const shouldKeepPolling = !isReconciliationSignal && order.status === 'PROCESSING';
    return {
      phase: isReconciliationSignal ? 'RECONCILIATION_REQUIRED' : 'INCONSISTENT_BLOCKED',
      canInitiatePayment: false,
      canRetryPayment: false,
      shouldPoll: shouldKeepPolling,
      canManualCheckStatus: true,
      isTerminal: false,
      isBlockedPending: false,
      isReconciliationBlocked: isReconciliationSignal,
      isBlockedByActiveEntitlement: false,
      isWholeKesValidForMpesa,
      verifiedReceipt: null,
      statusTone: 'warn',
      statusTitle: isReconciliationSignal
        ? 'Payment verification requires reconciliation'
        : 'Order completion confirmation in progress',
      statusDescription:
        'Your payment completion is still being finalized against the order record. Refresh order status shortly; do not pay again.',
    };
  }

  // Precedence 3: Active matching entitlement blocks payment initiation (overrides retry flags)
  const resourceId = resolveOrderResourceId(order);
  if (hasActiveMatchingEntitlement(resourceId, entitlements, nowMs)) {
    return {
      phase: 'ALREADY_ENTITLED',
      canInitiatePayment: false,
      canRetryPayment: false,
      shouldPoll: false,
      canManualCheckStatus: false,
      isTerminal: false,
      isBlockedPending: false,
      isReconciliationBlocked: false,
      isBlockedByActiveEntitlement: true,
      isWholeKesValidForMpesa,
      verifiedReceipt: null,
      statusTone: 'ok',
      statusTitle: 'You already own active access to this resource',
      statusDescription:
        'An active entitlement for this resource is already present on your account. No additional payment is required.',
    };
  }

  // Precedence 4: Independent reconciliation block (including isReconciliationPending === true)
  if (isReconciliationSignal) {
    return {
      phase: 'RECONCILIATION_REQUIRED',
      canInitiatePayment: false,
      canRetryPayment: false,
      shouldPoll: false,
      canManualCheckStatus: true,
      isTerminal: false,
      isBlockedPending: false,
      isReconciliationBlocked: true,
      isBlockedByActiveEntitlement: false,
      isWholeKesValidForMpesa,
      verifiedReceipt: null,
      statusTone: 'warn',
      statusTitle: 'Payment verification requires reconciliation',
      statusDescription:
        'A previous M-Pesa payment attempt is undergoing verification. Do not send another payment for this order while verification is pending.',
    };
  }

  // Precedence 5: PENDING dispatch reservation deadlock protection
  if (
    latestPayment?.status === 'PENDING' ||
    order.recoveryStatus === 'PAYMENT_PENDING_DISPATCH'
  ) {
    return {
      phase: 'PAYMENT_PENDING_DISPATCH',
      canInitiatePayment: false,
      canRetryPayment: false,
      shouldPoll: false,
      canManualCheckStatus: true,
      isTerminal: false,
      isBlockedPending: true,
      isReconciliationBlocked: false,
      isBlockedByActiveEntitlement: false,
      isWholeKesValidForMpesa,
      verifiedReceipt: null,
      statusTone: 'info',
      statusTitle: 'Payment request dispatch is unresolved',
      statusDescription:
        'An M-Pesa payment reservation already exists for this order, so another payment request cannot be submitted. Refresh your order status to check for updates; if it remains pending, support verification may be required.',
    };
  }

  // Precedence 6: Active STK Push processing
  if (
    latestPayment?.status === 'PROCESSING' ||
    order.recoveryStatus === 'PAYMENT_PROCESSING'
  ) {
    return {
      phase: 'PAYMENT_PROCESSING',
      canInitiatePayment: false,
      canRetryPayment: false,
      shouldPoll: true,
      canManualCheckStatus: true,
      isTerminal: false,
      isBlockedPending: false,
      isReconciliationBlocked: false,
      isBlockedByActiveEntitlement: false,
      isWholeKesValidForMpesa,
      verifiedReceipt: null,
      statusTone: 'info',
      statusTitle: 'M-Pesa payment confirmation in progress',
      statusDescription:
        'Check your phone for the M-Pesa STK Push prompt and enter your PIN to complete payment. We will check your order status automatically.',
    };
  }

  // Precedence 7: Conservative FAILED retry (all authoritative conditions must agree)
  if (
    order.status === 'FAILED' &&
    latestPayment?.status === 'FAILED' &&
    order.recoveryStatus === 'RETRY_ALLOWED' &&
    order.canRetryPayment === true
  ) {
    if (!isWholeKesValidForMpesa) {
      return {
        phase: 'INCONSISTENT_BLOCKED',
        canInitiatePayment: false,
        canRetryPayment: false,
        shouldPoll: false,
        canManualCheckStatus: true,
        isTerminal: false,
        isBlockedPending: false,
        isReconciliationBlocked: false,
        isBlockedByActiveEntitlement: false,
        isWholeKesValidForMpesa: false,
        verifiedReceipt: null,
        statusTone: 'error',
        statusTitle: 'Order amount is not eligible for M-Pesa STK Push',
        statusDescription:
          'This order total does not meet M-Pesa whole-KES requirements. Return to the resource page to review current pricing.',
      };
    }

    return {
      phase: 'RETRY_ALLOWED',
      canInitiatePayment: true,
      canRetryPayment: true,
      shouldPoll: false,
      canManualCheckStatus: true,
      isTerminal: false,
      isBlockedPending: false,
      isReconciliationBlocked: false,
      isBlockedByActiveEntitlement: false,
      isWholeKesValidForMpesa: true,
      verifiedReceipt: null,
      statusTone: 'warn',
      statusTitle: 'Previous M-Pesa payment attempt did not complete',
      statusDescription:
        'Your order and locked KES total are preserved. Confirm your M-Pesa phone number below to retry payment.',
    };
  }

  // Precedence 8: Terminal / non-retryable FAILED or inconsistent FAILED states
  if (order.status === 'FAILED' || latestPayment?.status === 'FAILED') {
    const isConfirmedTerminalFailure =
      order.status === 'FAILED' &&
      (order.canRetryPayment === false || latestPayment === null) &&
      order.recoveryStatus !== 'RETRY_ALLOWED';

    if (isConfirmedTerminalFailure) {
      return {
        phase: 'TERMINAL_FAILED',
        canInitiatePayment: false,
        canRetryPayment: false,
        shouldPoll: false,
        canManualCheckStatus: false,
        isTerminal: true,
        isBlockedPending: false,
        isReconciliationBlocked: false,
        isBlockedByActiveEntitlement: false,
        isWholeKesValidForMpesa,
        verifiedReceipt: null,
        statusTone: 'error',
        statusTitle: 'This order is closed',
        statusDescription:
          'This order cannot proceed to payment. Return to the resource page if you would like to start a new checkout.',
      };
    }

    return {
      phase: 'INCONSISTENT_BLOCKED',
      canInitiatePayment: false,
      canRetryPayment: false,
      shouldPoll: false,
      canManualCheckStatus: true,
      isTerminal: false,
      isBlockedPending: false,
      isReconciliationBlocked: false,
      isBlockedByActiveEntitlement: false,
      isWholeKesValidForMpesa,
      verifiedReceipt: null,
      statusTone: 'warn',
      statusTitle: 'Payment retry is currently unavailable',
      statusDescription:
        'Order and payment statuses are not aligned for a safe retry yet. Refresh order status before trying again.',
    };
  }

  // Precedence 9: Fresh READY_TO_PAY order
  if (
    order.status === 'PENDING' &&
    latestPayment === null &&
    (order.recoveryStatus === undefined ||
      order.recoveryStatus === null ||
      order.recoveryStatus === 'READY_TO_PAY') &&
    order.canRetryPayment !== false
  ) {
    if (!isWholeKesValidForMpesa) {
      return {
        phase: 'INCONSISTENT_BLOCKED',
        canInitiatePayment: false,
        canRetryPayment: false,
        shouldPoll: false,
        canManualCheckStatus: false,
        isTerminal: false,
        isBlockedPending: false,
        isReconciliationBlocked: false,
        isBlockedByActiveEntitlement: false,
        isWholeKesValidForMpesa: false,
        verifiedReceipt: null,
        statusTone: 'error',
        statusTitle: 'Order amount is not eligible for M-Pesa STK Push',
        statusDescription:
          'This order total must be a whole KES amount of at least KES 1 for M-Pesa STK Push.',
      };
    }

    return {
      phase: 'READY_TO_PAY',
      canInitiatePayment: true,
      canRetryPayment: false,
      shouldPoll: false,
      canManualCheckStatus: true,
      isTerminal: false,
      isBlockedPending: false,
      isReconciliationBlocked: false,
      isBlockedByActiveEntitlement: false,
      isWholeKesValidForMpesa: true,
      verifiedReceipt: null,
      statusTone: 'info',
      statusTitle: 'Order ready for M-Pesa payment',
      statusDescription:
        'Confirm your Kenyan M-Pesa phone number below to receive the STK Push payment prompt.',
    };
  }

  // Precedence 10: Catch-all fail-closed guard
  return {
    phase: 'INCONSISTENT_BLOCKED',
    canInitiatePayment: false,
    canRetryPayment: false,
    shouldPoll: false,
    canManualCheckStatus: true,
    isTerminal: false,
    isBlockedPending: false,
    isReconciliationBlocked: false,
    isBlockedByActiveEntitlement: false,
    isWholeKesValidForMpesa,
    verifiedReceipt: null,
    statusTone: 'warn',
    statusTitle: 'Order payment verification in progress',
    statusDescription:
      'Unable to confirm safe payment initiation from the current order state. Refresh order status before retrying.',
  };
}

/**
 * Computes the next bounded frontend polling delay (4s for first 60s, 8s thereafter,
 * capped strictly within `maxPollingWindowMs = 180_000 ms`).
 *
 * Guarantees neither normal polling nor `429 Retry-After` rate-limit backoff ever
 * schedules a request beyond `maxPollingWindowMs`.
 */
export function getNextPaymentPollDelayMs(params: {
  elapsedMs: number;
  isRateLimited?: boolean;
  retryAfterHeaderSeconds?: number | null;
  config?: Partial<PaymentPollingScheduleConfig>;
}): NextPaymentPollDecision {
  const fastIntervalMs =
    typeof params.config?.fastIntervalMs === 'number' &&
    Number.isFinite(params.config.fastIntervalMs) &&
    params.config.fastIntervalMs > 0
      ? Math.floor(params.config.fastIntervalMs)
      : DEFAULT_PAYMENT_POLLING_CONFIG.fastIntervalMs;

  const slowIntervalMs =
    typeof params.config?.slowIntervalMs === 'number' &&
    Number.isFinite(params.config.slowIntervalMs) &&
    params.config.slowIntervalMs > 0
      ? Math.floor(params.config.slowIntervalMs)
      : DEFAULT_PAYMENT_POLLING_CONFIG.slowIntervalMs;

  const fastWindowMs =
    typeof params.config?.fastWindowMs === 'number' &&
    Number.isFinite(params.config.fastWindowMs) &&
    params.config.fastWindowMs >= 0
      ? Math.floor(params.config.fastWindowMs)
      : DEFAULT_PAYMENT_POLLING_CONFIG.fastWindowMs;

  const maxPollingWindowMs =
    typeof params.config?.maxPollingWindowMs === 'number' &&
    Number.isFinite(params.config.maxPollingWindowMs) &&
    params.config.maxPollingWindowMs > 0
      ? Math.floor(params.config.maxPollingWindowMs)
      : DEFAULT_PAYMENT_POLLING_CONFIG.maxPollingWindowMs;

  const rateLimitBackoffMs =
    typeof params.config?.rateLimitBackoffMs === 'number' &&
    Number.isFinite(params.config.rateLimitBackoffMs) &&
    params.config.rateLimitBackoffMs > 0
      ? Math.floor(params.config.rateLimitBackoffMs)
      : DEFAULT_PAYMENT_POLLING_CONFIG.rateLimitBackoffMs;

  if (!Number.isFinite(params.elapsedMs) || params.elapsedMs >= maxPollingWindowMs) {
    return {
      shouldContinue: false,
      delayMs: null,
      reason: 'WINDOW_EXHAUSTED',
    };
  }

  const safeElapsedMs = Math.max(0, Math.floor(params.elapsedMs));
  const remainingWindowMs = maxPollingWindowMs - safeElapsedMs;
  const normalIntervalMs = safeElapsedMs < fastWindowMs ? fastIntervalMs : slowIntervalMs;

  if (params.isRateLimited) {
    const retryAfterMs =
      typeof params.retryAfterHeaderSeconds === 'number' &&
      Number.isFinite(params.retryAfterHeaderSeconds) &&
      params.retryAfterHeaderSeconds > 0
        ? Math.ceil(params.retryAfterHeaderSeconds * 1000)
        : rateLimitBackoffMs;

    const requiredBackoffMs = Math.max(normalIntervalMs, retryAfterMs);
    if (requiredBackoffMs > remainingWindowMs) {
      return {
        shouldContinue: false,
        delayMs: null,
        reason: 'WINDOW_EXHAUSTED',
      };
    }

    return {
      shouldContinue: true,
      delayMs: requiredBackoffMs,
      reason: 'RATE_LIMIT_BACKOFF',
    };
  }

  const clampedDelayMs = Math.min(normalIntervalMs, remainingWindowMs);
  if (clampedDelayMs <= 0) {
    return {
      shouldContinue: false,
      delayMs: null,
      reason: 'WINDOW_EXHAUSTED',
    };
  }

  return {
    shouldContinue: true,
    delayMs: clampedDelayMs,
    reason: 'SCHEDULED',
  };
}

/**
 * Maps payment initiation and polling error codes / HTTP statuses to static
 * learner-safe messages without echoing raw upstream text, provider diagnostics,
 * stack traces, or phone numbers.
 */
export function sanitizePaymentErrorMessage(params: {
  code?: string | null;
  httpStatus?: number | null;
}): string {
  const normalizedCode =
    typeof params.code === 'string' && params.code.trim().length > 0
      ? params.code.trim().toUpperCase()
      : null;

  if (normalizedCode && normalizedCode in SAFE_PAYMENT_ERROR_MESSAGES) {
    return SAFE_PAYMENT_ERROR_MESSAGES[normalizedCode];
  }

  switch (params.httpStatus) {
    case 401:
      return SAFE_PAYMENT_ERROR_MESSAGES.UNAUTHENTICATED;
    case 403:
      return SAFE_PAYMENT_ERROR_MESSAGES.UNAUTHORIZED_COMMERCE_ACCESS;
    case 404:
      return SAFE_PAYMENT_ERROR_MESSAGES.ORDER_NOT_FOUND;
    case 409:
      return SAFE_PAYMENT_ERROR_MESSAGES.ORDER_PAYMENT_IN_PROGRESS;
    case 429:
      return SAFE_PAYMENT_ERROR_MESSAGES.RATE_LIMITED;
    case 502:
      return SAFE_PAYMENT_ERROR_MESSAGES.MPESA_PROVIDER_ERROR;
    case 503:
      return SAFE_PAYMENT_ERROR_MESSAGES.SERVICE_UNAVAILABLE;
    default:
      return GENERIC_SAFE_PAYMENT_ERROR_MESSAGE;
  }
}
