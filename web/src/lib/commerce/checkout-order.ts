import type { BrowserApiClient } from '@/lib/api/browser-client';
import { sanitizeCommerceErrorMessage } from '@/lib/api/commerce-format';
import { assertValidIdempotencyKey } from '@/lib/api/idempotency';
import {
  ApiClientError,
  type OrderDto,
  type OrderItemDto,
  type OrderRecoveryStatus,
  type OrderStatus,
  type PaymentDto,
} from '@/lib/api/types';
import {
  type CheckoutIdempotencyScope,
  type CheckoutIdempotencyStorage,
  clearCheckoutIdempotencyKey,
  getOrCreateCheckoutIdempotencyKey,
  readCheckoutIdempotencyRecord,
} from '@/lib/commerce/checkout-idempotency';
import {
  buildCheckoutOrderRecoveryHref,
  buildSafeResourceBackHref,
  normalizeEntityUuid,
  sanitizeCheckoutCountryCode,
  sanitizeCheckoutResourceSlug,
} from '@/lib/commerce/checkout-url';
import {
  isAbortError,
  isUnauthenticatedError,
  parseStrictWholeKesMinor,
} from '@/lib/commerce/checkout-verification';

export const CHECKOUT_ATTEMPT_STORAGE_PREFIX = 'elimupin:checkout:attempt:v1';

const STRICT_UNSIGNED_INT_REGEX = /^\d+$/;

const VALID_ORDER_STATUSES = new Set<OrderStatus>([
  'PENDING',
  'PROCESSING',
  'COMPLETED',
  'CANCELLED',
  'FAILED',
]);

const VALID_RECOVERY_STATUSES = new Set<OrderRecoveryStatus>([
  'READY_TO_PAY',
  'PAYMENT_PENDING_DISPATCH',
  'PAYMENT_PROCESSING',
  'RECONCILIATION_REQUIRED',
  'COMPLETED',
  'RETRY_ALLOWED',
]);

const PRE_CREATION_REJECTION_CODES = new Set<string>([
  'VALIDATION_ERROR',
  'CHECKOUT_SINGLE_ITEM_REQUIRED',
  'OFFER_NOT_VALID',
  'OFFER_NOT_FOUND',
  'PRODUCT_NOT_FOUND',
  'PRODUCT_TYPE_NOT_SUPPORTED',
  'MPESA_WHOLE_KES_REQUIRED',
]);

const KEY_RETIRING_PRE_CREATION_CODES = new Set<string>([
  'OFFER_NOT_VALID',
  'OFFER_NOT_FOUND',
  'PRODUCT_NOT_FOUND',
  'PRODUCT_TYPE_NOT_SUPPORTED',
]);

export type CheckoutAttemptState = 'IN_FLIGHT' | 'AMBIGUOUS';

export interface CheckoutAttemptMarker {
  readonly idempotencyKey: string;
  readonly state: CheckoutAttemptState;
  readonly updatedAtIso: string;
}

export interface ValidatedOrderSnapshot {
  readonly order: OrderDto;
  readonly orderId: string;
  readonly userId: string;
  readonly resourceId: string;
  readonly offerId: string;
  readonly item: OrderItemDto;
  readonly totalMinor: string;
  readonly wholeKes: bigint;
  readonly formattedTotal: string;
  readonly status: OrderStatus;
  readonly effectiveRecoveryStatus: OrderRecoveryStatus;
  readonly canRetryPayment: boolean;
  readonly resourceTitle: string;
  readonly resourceSlug: string | null;
  readonly resourceBackHref: string;
}

export type OrderValidationResult =
  | { readonly ok: true; readonly snapshot: ValidatedOrderSnapshot }
  | { readonly ok: false; readonly reason: string };

export type SubmitCheckoutOrderResult =
  | {
      readonly status: 'CREATED';
      readonly snapshot: ValidatedOrderSnapshot;
      readonly recoveryHref: string;
    }
  | {
      readonly status: 'RECOVERED_EXISTING_ORDER';
      readonly snapshot: ValidatedOrderSnapshot;
      readonly recoveryHref: string;
    }
  | {
      readonly status: 'ALREADY_ENTITLED';
      readonly message: string;
    }
  | {
      readonly status: 'REJECTED_PRE_CREATION';
      readonly code: string;
      readonly message: string;
      readonly canReverify: boolean;
    }
  | {
      readonly status: 'IDEMPOTENCY_CONFLICT';
      readonly idempotencyKey: string;
      readonly message: string;
      readonly conflictingOrder?: ValidatedOrderSnapshot;
    }
  | {
      readonly status: 'AMBIGUOUS';
      readonly idempotencyKey: string;
      readonly message: string;
      readonly reason: 'NETWORK_OR_SERVER_ERROR' | 'MALFORMED_RESPONSE' | 'OPEN_ORDER_LOOKUP_PENDING';
    }
  | {
      readonly status: 'UNAUTHENTICATED';
      readonly message: string;
    };

export type ReconcileOrderResult =
  | {
      readonly status: 'RECOVERED';
      readonly snapshot: ValidatedOrderSnapshot;
      readonly recoveryHref: string;
      readonly matchedBy: 'IDEMPOTENCY_KEY' | 'OPEN_ORDER_RESOURCE';
    }
  | {
      readonly status: 'NOT_FOUND_YET';
      readonly idempotencyKey: string;
      readonly message: string;
    }
  | {
      readonly status: 'CONFLICT';
      readonly idempotencyKey: string;
      readonly message: string;
    }
  | {
      readonly status: 'AMBIGUOUS_CHECK_FAILED';
      readonly idempotencyKey: string;
      readonly message: string;
    }
  | {
      readonly status: 'UNAUTHENTICATED';
      readonly message: string;
    };

export type LoadRecoveredOrderResult =
  | {
      readonly status: 'RECOVERED';
      readonly snapshot: ValidatedOrderSnapshot;
    }
  | {
      readonly status: 'ORDER_NOT_FOUND';
      readonly message: string;
    }
  | {
      readonly status: 'ORDER_ACCESS_DENIED';
      readonly message: string;
    }
  | {
      readonly status: 'ORDER_LOAD_ERROR';
      readonly message: string;
      readonly code?: string;
    }
  | {
      readonly status: 'UNAUTHENTICATED';
      readonly message: string;
    };

function resolveStorage(
  explicitStorage?: CheckoutIdempotencyStorage | null,
): CheckoutIdempotencyStorage | null {
  if (explicitStorage !== undefined) {
    return explicitStorage;
  }
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Builds the non-PII sessionStorage key tracking in-flight or ambiguous order submissions
 * scoped strictly by `(userId, resourceId, offerId)`.
 */
export function buildCheckoutAttemptStorageKey(
  scope: CheckoutIdempotencyScope,
): string {
  const userId = normalizeEntityUuid(scope.userId);
  const resourceId = normalizeEntityUuid(scope.resourceId);
  const offerId = normalizeEntityUuid(scope.offerId);

  if (!userId || !resourceId || !offerId) {
    throw new TypeError(
      'Checkout attempt scope requires valid userId, resourceId, and offerId UUIDs.',
    );
  }

  return `${CHECKOUT_ATTEMPT_STORAGE_PREFIX}:${userId}:${resourceId}:${offerId}`;
}

export function readCheckoutAttemptMarker(
  scope: CheckoutIdempotencyScope,
  explicitStorage?: CheckoutIdempotencyStorage | null,
): CheckoutAttemptMarker | null {
  const storageKey = buildCheckoutAttemptStorageKey(scope);
  const storage = resolveStorage(explicitStorage);
  if (!storage) {
    return null;
  }

  try {
    const raw = storage.getItem(storageKey);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }

    const record = parsed as Record<string, unknown>;
    if (
      typeof record.idempotencyKey !== 'string' ||
      (record.state !== 'IN_FLIGHT' && record.state !== 'AMBIGUOUS') ||
      typeof record.updatedAtIso !== 'string'
    ) {
      return null;
    }

    const validatedKey = assertValidIdempotencyKey(record.idempotencyKey);
    if (Number.isNaN(Date.parse(record.updatedAtIso))) {
      return null;
    }

    return {
      idempotencyKey: validatedKey,
      state: record.state,
      updatedAtIso: record.updatedAtIso,
    };
  } catch {
    return null;
  }
}

export function writeCheckoutAttemptMarker(
  scope: CheckoutIdempotencyScope,
  params: { idempotencyKey: string; state: CheckoutAttemptState },
  explicitStorage?: CheckoutIdempotencyStorage | null,
): void {
  const storageKey = buildCheckoutAttemptStorageKey(scope);
  const storage = resolveStorage(explicitStorage);
  if (!storage) {
    return;
  }
  try {
    const validatedKey = assertValidIdempotencyKey(params.idempotencyKey);
    storage.setItem(
      storageKey,
      JSON.stringify({
        idempotencyKey: validatedKey,
        state: params.state,
        updatedAtIso: new Date().toISOString(),
      }),
    );
  } catch {
    // Ignore storage unavailability/quota errors gracefully.
  }
}

export function clearCheckoutAttemptMarker(
  scope: CheckoutIdempotencyScope,
  explicitStorage?: CheckoutIdempotencyStorage | null,
): void {
  const storageKey = buildCheckoutAttemptStorageKey(scope);
  const storage = resolveStorage(explicitStorage);
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(storageKey);
  } catch {
    // Ignore storage removal errors gracefully.
  }
}

function parseStrictNonNegativeBigIntString(raw: unknown): bigint | null {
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

function deriveEffectiveRecoveryStatus(
  status: OrderStatus,
  explicitRecoveryStatus: unknown,
  latestPayment: PaymentDto | null | undefined,
): OrderRecoveryStatus {
  if (
    typeof explicitRecoveryStatus === 'string' &&
    VALID_RECOVERY_STATUSES.has(explicitRecoveryStatus as OrderRecoveryStatus)
  ) {
    return explicitRecoveryStatus as OrderRecoveryStatus;
  }

  if (status === 'COMPLETED' || latestPayment?.status === 'COMPLETED') {
    return 'COMPLETED';
  }
  if (latestPayment?.status === 'RECONCILIATION_REQUIRED') {
    return 'RECONCILIATION_REQUIRED';
  }
  if (latestPayment?.status === 'PROCESSING') {
    return 'PAYMENT_PROCESSING';
  }
  if (latestPayment?.status === 'PENDING') {
    return 'PAYMENT_PENDING_DISPATCH';
  }
  if (latestPayment?.status === 'FAILED' || latestPayment?.status === 'CANCELLED') {
    return 'RETRY_ALLOWED';
  }
  return 'READY_TO_PAY';
}

/**
 * Refinement B: Strict fail-closed validation of `OrderDto` before display or transition.
 * Verifies KES currency, strict non-negative whole-KES integer `totalMinor`, single item
 * with `quantity === 1`, valid resource/offer UUIDs, and arithmetic snapshot consistency.
 */
export function validateOrderDtoShape(
  candidate: unknown,
  options: {
    expectedResourceId?: string;
    expectedOfferId?: string;
    fallbackCountry?: string | null;
    fallbackResourceSlug?: string | null;
  } = {},
): OrderValidationResult {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { ok: false, reason: 'Order payload is not an object.' };
  }

  const order = candidate as Record<string, unknown>;
  const orderId = normalizeEntityUuid(typeof order.id === 'string' ? order.id : null);
  const userId = normalizeEntityUuid(typeof order.userId === 'string' ? order.userId : null);
  if (!orderId || !userId) {
    return { ok: false, reason: 'Order identifiers are invalid or missing.' };
  }

  if (order.currencyCode !== 'KES') {
    return { ok: false, reason: 'Order currency must be KES.' };
  }

  if (typeof order.status !== 'string' || !VALID_ORDER_STATUSES.has(order.status as OrderStatus)) {
    return { ok: false, reason: 'Order status is unrecognized.' };
  }
  const status = order.status as OrderStatus;

  const rawTotalBigInt = parseStrictNonNegativeBigIntString(order.totalMinor);
  const validatedPrice =
    rawTotalBigInt !== null ? parseStrictWholeKesMinor(order.totalMinor) : null;
  if (rawTotalBigInt === null || !validatedPrice) {
    return { ok: false, reason: 'Order totalMinor must be a valid whole-KES integer amount.' };
  }

  if (!Array.isArray(order.items) || order.items.length !== 1) {
    return { ok: false, reason: 'Order must contain exactly one resource line item.' };
  }

  const rawItem = order.items[0];
  if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
    return { ok: false, reason: 'Order item payload is invalid.' };
  }
  const itemObj = rawItem as Record<string, unknown>;

  if (typeof itemObj.quantity !== 'number' || !Number.isInteger(itemObj.quantity) || itemObj.quantity !== 1) {
    return { ok: false, reason: 'Order item quantity must be exactly 1.' };
  }

  const itemResourceId = normalizeEntityUuid(
    typeof itemObj.resourceId === 'string' ? itemObj.resourceId : null,
  );
  const itemOfferId = normalizeEntityUuid(
    typeof itemObj.offerId === 'string' ? itemObj.offerId : null,
  );
  if (!itemResourceId || !itemOfferId) {
    return { ok: false, reason: 'Order item resourceId or offerId is invalid.' };
  }

  if (order.resourceId !== undefined && order.resourceId !== null) {
    const topResourceId = normalizeEntityUuid(
      typeof order.resourceId === 'string' ? order.resourceId : null,
    );
    if (!topResourceId || topResourceId !== itemResourceId) {
      return { ok: false, reason: 'Order resourceId does not match order item resourceId.' };
    }
  }

  if (options.expectedResourceId) {
    const normExpectedRes = normalizeEntityUuid(options.expectedResourceId);
    if (!normExpectedRes || itemResourceId !== normExpectedRes) {
      return { ok: false, reason: 'Order resourceId does not match the expected checkout resource.' };
    }
  }

  if (options.expectedOfferId) {
    const normExpectedOffer = normalizeEntityUuid(options.expectedOfferId);
    if (!normExpectedOffer || itemOfferId !== normExpectedOffer) {
      return { ok: false, reason: 'Order offerId does not match the expected checkout offer.' };
    }
  }

  const unitPriceBigInt = parseStrictNonNegativeBigIntString(itemObj.unitPriceMinor);
  const itemTotalBigInt = parseStrictNonNegativeBigIntString(itemObj.totalMinor);
  if (unitPriceBigInt === null || itemTotalBigInt === null) {
    return { ok: false, reason: 'Order item pricing fields are malformed.' };
  }

  if (unitPriceBigInt * BigInt(itemObj.quantity) !== itemTotalBigInt) {
    return { ok: false, reason: 'Order item unit price and total are inconsistent.' };
  }

  if (itemTotalBigInt !== validatedPrice.minor) {
    return { ok: false, reason: 'Order item total does not match order total.' };
  }

  const latestPayment = order.latestPayment as PaymentDto | null | undefined;
  if (latestPayment !== undefined && latestPayment !== null) {
    if (typeof latestPayment !== 'object' || Array.isArray(latestPayment)) {
      return { ok: false, reason: 'Latest payment summary is malformed.' };
    }
    if (latestPayment.currencyCode !== 'KES') {
      return { ok: false, reason: 'Payment currency must be KES.' };
    }
    const paymentMinor = parseStrictNonNegativeBigIntString(latestPayment.amountMinor);
    if (paymentMinor === null || paymentMinor !== validatedPrice.minor) {
      return { ok: false, reason: 'Latest payment amount does not match order total.' };
    }
  }

  if (
    order.recoveryStatus !== undefined &&
    order.recoveryStatus !== null &&
    (typeof order.recoveryStatus !== 'string' ||
      !VALID_RECOVERY_STATUSES.has(order.recoveryStatus as OrderRecoveryStatus))
  ) {
    return { ok: false, reason: 'Order recoveryStatus is unrecognized.' };
  }

  const effectiveRecoveryStatus = deriveEffectiveRecoveryStatus(
    status,
    order.recoveryStatus,
    latestPayment,
  );

  const canRetryPayment =
    typeof order.canRetryPayment === 'boolean'
      ? order.canRetryPayment
      : status !== 'COMPLETED' &&
        latestPayment?.status !== 'PENDING' &&
        latestPayment?.status !== 'PROCESSING' &&
        latestPayment?.status !== 'RECONCILIATION_REQUIRED';

  const typedItem = rawItem as OrderItemDto;
  const typedOrder = candidate as OrderDto;

  const itemSlug = sanitizeCheckoutResourceSlug(typedItem.resourceSlug);
  const fallbackSlug = sanitizeCheckoutResourceSlug(options.fallbackResourceSlug);
  const resolvedSlug = itemSlug ?? fallbackSlug;
  const safeCountry = sanitizeCheckoutCountryCode(options.fallbackCountry);

  const resourceTitle =
    (typeof typedItem.resourceTitle === 'string' && typedItem.resourceTitle.trim().length > 0
      ? typedItem.resourceTitle.trim()
      : null) ??
    (typeof typedItem.productName === 'string' && typedItem.productName.trim().length > 0
      ? typedItem.productName.trim()
      : null) ??
    'Curriculum Resource';

  const resourceBackHref = buildSafeResourceBackHref({
    resourceSlug: resolvedSlug,
    country: safeCountry,
  });

  return {
    ok: true,
    snapshot: {
      order: typedOrder,
      orderId,
      userId,
      resourceId: itemResourceId,
      offerId: itemOfferId,
      item: typedItem,
      totalMinor: validatedPrice.normalizedMinorString,
      wholeKes: validatedPrice.wholeKes,
      formattedTotal: validatedPrice.formattedPrice,
      status,
      effectiveRecoveryStatus,
      canRetryPayment,
      resourceTitle,
      resourceSlug: resolvedSlug,
      resourceBackHref,
    },
  };
}

/**
 * Refinement C: Conservative idempotency-key retirement policy.
 * Inspects both `status` and `recoveryStatus` (`RETRY_ALLOWED`, `canRetryPayment`).
 * Never retires a key when an existing order remains open or recoverable for payment retry.
 */
export function shouldRetireCheckoutIdempotencyKeyForOrder(order: {
  status: OrderStatus;
  recoveryStatus?: OrderRecoveryStatus | null;
  canRetryPayment?: boolean;
}): boolean {
  if (order.status === 'COMPLETED' || order.recoveryStatus === 'COMPLETED') {
    return true;
  }

  if (order.status === 'PENDING' || order.status === 'PROCESSING') {
    return false;
  }

  if (order.recoveryStatus === 'RETRY_ALLOWED' || order.canRetryPayment === true) {
    return false;
  }

  return order.status === 'FAILED' || order.status === 'CANCELLED';
}

function retireScopeIfSafeForOrder(
  scope: CheckoutIdempotencyScope,
  snapshot: ValidatedOrderSnapshot,
  storage?: CheckoutIdempotencyStorage | null,
): void {
  clearCheckoutAttemptMarker(scope, storage);
  if (
    shouldRetireCheckoutIdempotencyKeyForOrder({
      status: snapshot.status,
      recoveryStatus: snapshot.effectiveRecoveryStatus,
      canRetryPayment: snapshot.canRetryPayment,
    })
  ) {
    clearCheckoutIdempotencyKey(scope, storage);
  }
}

export interface SanitizedOrderStatusSummary {
  readonly tone: 'ok' | 'info' | 'warn' | 'error';
  readonly title: string;
  readonly description: string;
}

/**
 * Maps validated `OrderDto` state and `recoveryStatus` to learner-safe guidance
 * without exposing raw provider references, phone numbers, callback metadata, or stack strings.
 */
export function sanitizeOrderStatusSummary(
  snapshot: ValidatedOrderSnapshot,
): SanitizedOrderStatusSummary {
  if (snapshot.effectiveRecoveryStatus === 'COMPLETED' || snapshot.status === 'COMPLETED') {
    return {
      tone: 'ok',
      title: 'Order completed — resource access active',
      description:
        'Your payment has been verified and access to this curriculum resource is active on your account.',
    };
  }

  if (snapshot.effectiveRecoveryStatus === 'PAYMENT_PENDING_DISPATCH') {
    return {
      tone: 'info',
      title: 'Payment request dispatch is being verified',
      description:
        'An M-Pesa payment reservation already exists for this order. Please wait for verification before starting another payment attempt.',
    };
  }

  if (snapshot.effectiveRecoveryStatus === 'PAYMENT_PROCESSING') {
    return {
      tone: 'info',
      title: 'M-Pesa payment confirmation in progress',
      description:
        'A payment prompt is currently processing for this order. Complete the prompt on your phone or check your order status again shortly.',
    };
  }

  if (snapshot.effectiveRecoveryStatus === 'RECONCILIATION_REQUIRED') {
    return {
      tone: 'warn',
      title: 'Payment verification requires reconciliation',
      description:
        'Your previous payment attempt is undergoing verification. Do not pay again for this resource until verification completes.',
    };
  }

  if (snapshot.effectiveRecoveryStatus === 'RETRY_ALLOWED') {
    return {
      tone: 'warn',
      title: 'Previous payment attempt did not complete',
      description:
        'Your existing order and verified price snapshot are preserved. Payment retry via M-Pesa STK Push will be enabled in the next checkout update.',
    };
  }

  if (snapshot.status === 'FAILED' || snapshot.status === 'CANCELLED') {
    return {
      tone: 'error',
      title: 'This order is no longer active',
      description:
        'This order cannot proceed to payment. Return to the resource page if you would like to start a new checkout.',
    };
  }

  return {
    tone: 'info',
    title: 'Order created and ready for M-Pesa payment',
    description:
      'Your single-resource order and verified KES total are locked on the server. M-Pesa phone confirmation and STK Push initiation will be enabled in the next checkout update — no payment request has been sent yet.',
  };
}

function orderMatchesResource(order: OrderDto, expectedResourceId: string): boolean {
  const normExpected = normalizeEntityUuid(expectedResourceId);
  if (!normExpected) {
    return false;
  }
  if (normalizeEntityUuid(order.resourceId) === normExpected) {
    return true;
  }
  if (Array.isArray(order.items)) {
    return order.items.some((item) => normalizeEntityUuid(item?.resourceId) === normExpected);
  }
  return false;
}

/**
 * Reconciles an uncertain `POST /api/v1/checkout` outcome or `OPEN_ORDER_EXISTS` conflict
 * strictly via read-only `GET /api/v1/me/orders`. Never mutates or rotates idempotency keys
 * when no matching order is returned yet.
 */
export async function reconcileAmbiguousOrderFromMeOrders(params: {
  apiClient: Pick<BrowserApiClient, 'getUserOrders'>;
  scope: CheckoutIdempotencyScope;
  idempotencyKey?: string | null;
  country?: string | null;
  resourceSlug?: string | null;
  signal?: AbortSignal;
  storage?: CheckoutIdempotencyStorage | null;
}): Promise<ReconcileOrderResult> {
  const {
    apiClient,
    scope,
    country,
    resourceSlug,
    signal,
    storage,
  } = params;

  let normalizedKey = '';
  const candidateKey =
    params.idempotencyKey ?? readCheckoutIdempotencyRecord(scope, storage)?.key ?? null;
  if (candidateKey) {
    try {
      normalizedKey = assertValidIdempotencyKey(candidateKey);
    } catch {
      normalizedKey = '';
    }
  }

  let userOrders: OrderDto[];
  try {
    userOrders = await apiClient.getUserOrders(signal);
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) {
      throw err;
    }
    if (isUnauthenticatedError(err)) {
      return {
        status: 'UNAUTHENTICATED',
        message: 'Your session has expired. Please sign in again to check your order status.',
      };
    }
    return {
      status: 'AMBIGUOUS_CHECK_FAILED',
      idempotencyKey: normalizedKey,
      message:
        err instanceof ApiClientError
          ? sanitizeCommerceErrorMessage(err.code, err.message)
          : 'Unable to check your recent orders right now. Please try Check Order Status again.',
    };
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  if (!Array.isArray(userOrders)) {
    return {
      status: 'AMBIGUOUS_CHECK_FAILED',
      idempotencyKey: normalizedKey,
      message: 'Received an unexpected order list response. Please try Check Order Status again.',
    };
  }

  // Pass 1: Exact idempotencyKey match
  if (normalizedKey) {
    const keyMatch = userOrders.find(
      (ord) =>
        typeof ord?.idempotencyKey === 'string' &&
        ord.idempotencyKey.trim().toLowerCase() === normalizedKey,
    );

    if (keyMatch) {
      const validation = validateOrderDtoShape(keyMatch, {
        expectedResourceId: scope.resourceId,
        expectedOfferId: scope.offerId,
        fallbackCountry: country,
        fallbackResourceSlug: resourceSlug,
      });

      if (!validation.ok) {
        return {
          status: 'CONFLICT',
          idempotencyKey: normalizedKey,
          message:
            'Your checkout reference matched an order with different item details. Return to the resource page to start safely.',
        };
      }

      retireScopeIfSafeForOrder(scope, validation.snapshot, storage);
      const recoveryHref = buildCheckoutOrderRecoveryHref({
        orderId: validation.snapshot.orderId,
        resourceSlug: validation.snapshot.resourceSlug ?? resourceSlug,
        country,
      });

      return {
        status: 'RECOVERED',
        snapshot: validation.snapshot,
        recoveryHref,
        matchedBy: 'IDEMPOTENCY_KEY',
      };
    }
  }

  // Pass 2: Open order (PENDING or PROCESSING) matching target resourceId
  const openResourceMatch = userOrders.find(
    (ord) =>
      (ord?.status === 'PENDING' || ord?.status === 'PROCESSING') &&
      orderMatchesResource(ord, scope.resourceId),
  );

  if (openResourceMatch) {
    const validation = validateOrderDtoShape(openResourceMatch, {
      expectedResourceId: scope.resourceId,
      fallbackCountry: country,
      fallbackResourceSlug: resourceSlug,
    });

    if (!validation.ok) {
      return {
        status: 'AMBIGUOUS_CHECK_FAILED',
        idempotencyKey: normalizedKey,
        message: 'Found an existing open order, but its summary could not be verified. Please retry.',
      };
    }

    clearCheckoutAttemptMarker(scope, storage);
    const recoveryHref = buildCheckoutOrderRecoveryHref({
      orderId: validation.snapshot.orderId,
      resourceSlug: validation.snapshot.resourceSlug ?? resourceSlug,
      country,
    });

    return {
      status: 'RECOVERED',
      snapshot: validation.snapshot,
      recoveryHref,
      matchedBy: 'OPEN_ORDER_RESOURCE',
    };
  }

  return {
    status: 'NOT_FOUND_YET',
    idempotencyKey: normalizedKey,
    message:
      'No order record was found yet for this checkout attempt. You can check your order status again or retry order creation using the same reference.',
  };
}

/**
 * Dispatches `POST /api/v1/checkout` using the frozen `BrowserApiClient.createCheckoutOrder`
 * contract, preserving the scoped UUID v4 `idempotencyKey` and classifying every outcome into
 * confirmed creation, confirmed pre-creation rejection, conflict, auth expiry, or ambiguous.
 */
export async function submitCheckoutOrder(params: {
  apiClient: Pick<BrowserApiClient, 'createCheckoutOrder' | 'getUserOrders'>;
  scope: CheckoutIdempotencyScope;
  country?: string | null;
  resourceSlug?: string | null;
  storage?: CheckoutIdempotencyStorage | null;
}): Promise<SubmitCheckoutOrderResult> {
  const { apiClient, scope, country, resourceSlug, storage } = params;
  const record = getOrCreateCheckoutIdempotencyKey(scope, storage);

  writeCheckoutAttemptMarker(
    scope,
    { idempotencyKey: record.key, state: 'IN_FLIGHT' },
    storage,
  );

  let rawOrder: OrderDto;
  try {
    rawOrder = await apiClient.createCheckoutOrder(
      {
        items: [{ offerId: scope.offerId, quantity: 1 }],
        idempotencyKey: record.key,
      },
      record.key,
    );
  } catch (err) {
    if (isUnauthenticatedError(err)) {
      // Preserve scoped idempotencyKey cleanly; remove IN_FLIGHT lock only if auth rejected pre-creation
      clearCheckoutAttemptMarker(scope, storage);
      return {
        status: 'UNAUTHENTICATED',
        message: 'Your session has expired. Please sign in again to continue checkout.',
      };
    }

    if (err instanceof ApiClientError) {
      if (err.code === 'ALREADY_ENTITLED') {
        clearCheckoutAttemptMarker(scope, storage);
        clearCheckoutIdempotencyKey(scope, storage);
        return {
          status: 'ALREADY_ENTITLED',
          message: sanitizeCommerceErrorMessage(err.code, err.message),
        };
      }

      if (err.code === 'OPEN_ORDER_EXISTS') {
        const reconciled = await reconcileAmbiguousOrderFromMeOrders({
          apiClient,
          scope,
          idempotencyKey: record.key,
          country,
          resourceSlug,
          storage,
        });

        if (reconciled.status === 'RECOVERED') {
          return {
            status: 'RECOVERED_EXISTING_ORDER',
            snapshot: reconciled.snapshot,
            recoveryHref: reconciled.recoveryHref,
          };
        }
        if (reconciled.status === 'UNAUTHENTICATED') {
          clearCheckoutAttemptMarker(scope, storage);
          return {
            status: 'UNAUTHENTICATED',
            message: reconciled.message,
          };
        }

        writeCheckoutAttemptMarker(
          scope,
          { idempotencyKey: record.key, state: 'AMBIGUOUS' },
          storage,
        );
        return {
          status: 'AMBIGUOUS',
          idempotencyKey: record.key,
          reason: 'OPEN_ORDER_LOOKUP_PENDING',
          message:
            'An open order already exists for this resource, but we could not load its details yet. Check your order status below.',
        };
      }

      if (err.code === 'IDEMPOTENCY_KEY_CONFLICT') {
        clearCheckoutAttemptMarker(scope, storage);
        const inspection = await reconcileAmbiguousOrderFromMeOrders({
          apiClient,
          scope,
          idempotencyKey: record.key,
          country,
          resourceSlug,
          storage,
        });

        if (inspection.status === 'UNAUTHENTICATED') {
          return {
            status: 'UNAUTHENTICATED',
            message: inspection.message,
          };
        }

        return {
          status: 'IDEMPOTENCY_CONFLICT',
          idempotencyKey: record.key,
          conflictingOrder:
            inspection.status === 'RECOVERED' ? inspection.snapshot : undefined,
          message: sanitizeCommerceErrorMessage(err.code, err.message),
        };
      }

      if (
        PRE_CREATION_REJECTION_CODES.has(err.code) ||
        (err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429)
      ) {
        clearCheckoutAttemptMarker(scope, storage);
        if (KEY_RETIRING_PRE_CREATION_CODES.has(err.code)) {
          clearCheckoutIdempotencyKey(scope, storage);
        }
        return {
          status: 'REJECTED_PRE_CREATION',
          code: err.code,
          message: sanitizeCommerceErrorMessage(err.code, err.message),
          canReverify: err.code === 'OFFER_NOT_VALID',
        };
      }
    }

    // Timeout, network error, 5xx, 408, 429 -> Ambiguous outcome; preserve key & AMBIGUOUS marker
    writeCheckoutAttemptMarker(
      scope,
      { idempotencyKey: record.key, state: 'AMBIGUOUS' },
      storage,
    );

    return {
      status: 'AMBIGUOUS',
      idempotencyKey: record.key,
      reason: 'NETWORK_OR_SERVER_ERROR',
      message:
        'We could not confirm whether your order was created before the connection was interrupted.',
    };
  }

  const validation = validateOrderDtoShape(rawOrder, {
    expectedResourceId: scope.resourceId,
    expectedOfferId: scope.offerId,
    fallbackCountry: country,
    fallbackResourceSlug: resourceSlug,
  });

  if (!validation.ok) {
    writeCheckoutAttemptMarker(
      scope,
      { idempotencyKey: record.key, state: 'AMBIGUOUS' },
      storage,
    );
    return {
      status: 'AMBIGUOUS',
      idempotencyKey: record.key,
      reason: 'MALFORMED_RESPONSE',
      message:
        'We received an incomplete order confirmation from the server. Let us check your order status first.',
    };
  }

  retireScopeIfSafeForOrder(scope, validation.snapshot, storage);
  const recoveryHref = buildCheckoutOrderRecoveryHref({
    orderId: validation.snapshot.orderId,
    resourceSlug: validation.snapshot.resourceSlug ?? resourceSlug,
    country,
  });

  return {
    status: 'CREATED',
    snapshot: validation.snapshot,
    recoveryHref,
  };
}

/**
 * Loads and validates a single existing order by ID (`GET /api/v1/orders/:id`)
 * for `/checkout?orderId=<uuid>` recovery mode.
 */
export async function loadRecoveredOrderById(params: {
  apiClient: Pick<BrowserApiClient, 'getOrderById'>;
  orderId: string;
  country?: string | null;
  resourceSlug?: string | null;
  signal?: AbortSignal;
  storage?: CheckoutIdempotencyStorage | null;
}): Promise<LoadRecoveredOrderResult> {
  const { apiClient, orderId, country, resourceSlug, signal, storage } = params;

  let order: OrderDto;
  try {
    order = await apiClient.getOrderById(orderId, signal);
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) {
      throw err;
    }
    if (isUnauthenticatedError(err)) {
      return {
        status: 'UNAUTHENTICATED',
        message: 'Your session has expired. Please sign in again to resume your order.',
      };
    }
    if (err instanceof ApiClientError) {
      if (err.status === 404 || err.code === 'ORDER_NOT_FOUND') {
        return {
          status: 'ORDER_NOT_FOUND',
          message:
            'This checkout order could not be found. It may no longer exist or the link may be incorrect.',
        };
      }
      if (err.status === 403 || err.code === 'UNAUTHORIZED_COMMERCE_ACCESS') {
        return {
          status: 'ORDER_ACCESS_DENIED',
          message: 'You do not have permission to view or resume this order.',
        };
      }
      return {
        status: 'ORDER_LOAD_ERROR',
        code: err.code,
        message: sanitizeCommerceErrorMessage(err.code, err.message),
      };
    }
    return {
      status: 'ORDER_LOAD_ERROR',
      message: 'Unable to load your order details right now. Please try again.',
    };
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const validation = validateOrderDtoShape(order, {
    fallbackCountry: country,
    fallbackResourceSlug: resourceSlug,
  });

  if (!validation.ok) {
    return {
      status: 'ORDER_LOAD_ERROR',
      message: 'Received an unexpected order summary from the server. Please try again.',
    };
  }

  // Safely retire matching scoped idempotency key only if backend recovery state allows retirement
  retireScopeIfSafeForOrder(
    {
      userId: validation.snapshot.userId,
      resourceId: validation.snapshot.resourceId,
      offerId: validation.snapshot.offerId,
    },
    validation.snapshot,
    storage,
  );

  return {
    status: 'RECOVERED',
    snapshot: validation.snapshot,
  };
}
