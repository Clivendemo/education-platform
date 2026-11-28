import {
  assertValidIdempotencyKey,
  createIdempotencyKey,
} from '@/lib/api/idempotency';
import { normalizeEntityUuid } from './checkout-url';

export const CHECKOUT_IDEMPOTENCY_STORAGE_PREFIX = 'elimupin:checkout:idem:v1';

export interface CheckoutIdempotencyScope {
  userId: string;
  resourceId: string;
  offerId: string;
}

export interface CheckoutIdempotencyRecord {
  readonly key: string;
  readonly createdAtIso: string;
}

export type CheckoutIdempotencyStorage = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem'
>;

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
 * Builds the scoped sessionStorage key for a single authenticated user, resource, and offer.
 * Stores zero phone numbers, emails, payment details, or other PII.
 */
export function buildCheckoutIdempotencyStorageKey(
  scope: CheckoutIdempotencyScope,
): string {
  const userId = normalizeEntityUuid(scope.userId);
  const resourceId = normalizeEntityUuid(scope.resourceId);
  const offerId = normalizeEntityUuid(scope.offerId);

  if (!userId || !resourceId || !offerId) {
    throw new TypeError(
      'Checkout idempotency scope requires valid userId, resourceId, and offerId UUIDs.',
    );
  }

  return `${CHECKOUT_IDEMPOTENCY_STORAGE_PREFIX}:${userId}:${resourceId}:${offerId}`;
}

function parseStoredRecord(raw: string | null): CheckoutIdempotencyRecord | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }

    const candidate = parsed as Record<string, unknown>;
    if (typeof candidate.key !== 'string' || typeof candidate.createdAtIso !== 'string') {
      return null;
    }

    const validatedKey = assertValidIdempotencyKey(candidate.key);
    const parsedDate = Date.parse(candidate.createdAtIso);
    if (Number.isNaN(parsedDate)) {
      return null;
    }

    return {
      key: validatedKey,
      createdAtIso: candidate.createdAtIso,
    };
  } catch {
    return null;
  }
}

export function readCheckoutIdempotencyRecord(
  scope: CheckoutIdempotencyScope,
  explicitStorage?: CheckoutIdempotencyStorage | null,
): CheckoutIdempotencyRecord | null {
  const storageKey = buildCheckoutIdempotencyStorageKey(scope);
  const storage = resolveStorage(explicitStorage);
  if (!storage) {
    return null;
  }

  try {
    return parseStoredRecord(storage.getItem(storageKey));
  } catch {
    return null;
  }
}

function persistRecord(
  storage: CheckoutIdempotencyStorage | null,
  storageKey: string,
  record: CheckoutIdempotencyRecord,
): void {
  if (!storage) {
    return;
  }
  try {
    // Only non-PII UUID v4 idempotency key and timestamp are written.
    storage.setItem(
      storageKey,
      JSON.stringify({
        key: record.key,
        createdAtIso: record.createdAtIso,
      }),
    );
  } catch {
    // Fail gracefully if browser storage is blocked or full.
  }
}

/**
 * Retrieves an existing UUID v4 idempotency record for `(userId, resourceId, offerId)`,
 * or generates and persists a new UUID v4 record when none exists.
 */
export function getOrCreateCheckoutIdempotencyKey(
  scope: CheckoutIdempotencyScope,
  explicitStorage?: CheckoutIdempotencyStorage | null,
): CheckoutIdempotencyRecord {
  const storageKey = buildCheckoutIdempotencyStorageKey(scope);
  const storage = resolveStorage(explicitStorage);

  const existing = readCheckoutIdempotencyRecord(scope, storage);
  if (existing) {
    return existing;
  }

  const freshRecord: CheckoutIdempotencyRecord = {
    key: createIdempotencyKey(),
    createdAtIso: new Date().toISOString(),
  };

  persistRecord(storage, storageKey, freshRecord);
  return freshRecord;
}

/**
 * Clears the stored idempotency record for `(userId, resourceId, offerId)`.
 * Must only be used after an order attempt has reached a confirmed terminal resolution.
 */
export function clearCheckoutIdempotencyKey(
  scope: CheckoutIdempotencyScope,
  explicitStorage?: CheckoutIdempotencyStorage | null,
): void {
  const storageKey = buildCheckoutIdempotencyStorageKey(scope);
  const storage = resolveStorage(explicitStorage);
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(storageKey);
  } catch {
    // Ignore storage removal errors cleanly.
  }
}
