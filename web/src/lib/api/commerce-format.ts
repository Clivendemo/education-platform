import type {
  EntitlementDto,
  ResourceCommerceSummaryDto,
} from './types';

export const MIN_PURCHASABLE_MPESA_MINOR = BigInt(100);

const UNSIGNED_INTEGER_REGEX = /^\d+$/;

export type ResolvedResourcePricingKind =
  | 'FREE'
  | 'PAID_AVAILABLE'
  | 'PAID_UNAVAILABLE'
  | 'UNAVAILABLE';

export interface ResolvedResourcePricingDisplay {
  kind: ResolvedResourcePricingKind;
  formattedPrice: string | null;
  checkoutHref: string | null;
  isFree: boolean;
  isPaid: boolean;
  canPurchase: boolean;
  label: string | null;
}

/**
 * Parses a whole-KES minor-unit amount (`string` or `bigint`) using pure `bigint` math.
 * Returns whole KES (`bigint`, e.g. `100` -> `1n`, `150000` -> `1500n`) or `null` for:
 * - negative or zero values
 * - values under 100 minor units (`50` -> `null`)
 * - non-whole-KES fractional minor units (`150` -> `null`)
 * - decimal, empty, or non-integer inputs
 */
export function parseWholeKesFromMinor(
  priceMinor: string | bigint | null | undefined,
): bigint | null {
  let minor: bigint;

  if (typeof priceMinor === 'bigint') {
    minor = priceMinor;
  } else if (typeof priceMinor === 'string') {
    const trimmed = priceMinor.trim();
    if (!UNSIGNED_INTEGER_REGEX.test(trimmed)) {
      return null;
    }
    try {
      minor = BigInt(trimmed);
    } catch {
      return null;
    }
  } else {
    return null;
  }

  if (minor < MIN_PURCHASABLE_MPESA_MINOR || minor % MIN_PURCHASABLE_MPESA_MINOR !== BigInt(0)) {
    return null;
  }

  return minor / MIN_PURCHASABLE_MPESA_MINOR;
}

/**
 * Groups digits of a non-negative `bigint` using thousands separators without
 * converting to IEEE-754 `Number`.
 */
export function formatWholeKesBigInt(wholeKes: bigint): string {
  if (wholeKes < BigInt(0)) {
    throw new RangeError('KES display amount cannot be negative.');
  }
  const grouped = wholeKes.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `KES ${grouped}`;
}

/**
 * Formats a Stage 1 `priceMinor` / `totalMinor` serialized `bigint` string into `"KES X"`
 * (e.g. `"100"` -> `"KES 1"`, `"150000"` -> `"KES 1,500"`), returning `null` if invalid.
 */
export function formatKesFromMinor(
  priceMinor: string | bigint | null | undefined,
): string | null {
  const wholeKes = parseWholeKesFromMinor(priceMinor);
  if (wholeKes === null) {
    return null;
  }
  return formatWholeKesBigInt(wholeKes);
}

/**
 * Builds a canonical relative checkout URL for a purchasable resource offer.
 */
export function buildCheckoutHref(params: {
  resourceId: string;
  offerId: string;
  resourceSlug?: string | null;
  countryCode?: string | null;
}): string {
  const query = new URLSearchParams();
  query.set('resourceId', params.resourceId);
  query.set('offerId', params.offerId);
  if (params.resourceSlug && params.resourceSlug.trim().length > 0) {
    query.set('resourceSlug', params.resourceSlug.trim());
  }
  if (params.countryCode && params.countryCode.trim().length > 0) {
    query.set('country', params.countryCode.trim().toLowerCase());
  }
  return `/checkout?${query.toString()}`;
}

/**
 * Resolves public, user-agnostic pricing display for a catalogue/discovery resource.
 *
 * Fail-closed rules:
 * - Missing `commerce` metadata NEVER falsely advertises a resource as `"Free"`.
 * - A `'PREMIUM'` resource with missing `commerce` or `FREE` projection is treated conservatively
 *   as `'PAID_UNAVAILABLE'` with no checkout link.
 * - `'PAID_AVAILABLE'` requires valid `'KES'` currency, non-empty `offerId`, and valid whole-KES `priceMinor`.
 */
export function resolveResourcePricingDisplay(params: {
  resourceId: string;
  resourceSlug?: string | null;
  countryCode?: string | null;
  commerce?: ResourceCommerceSummaryDto | null;
  qualityLabel?: string | null;
}): ResolvedResourcePricingDisplay {
  const { resourceId, resourceSlug, countryCode, commerce, qualityLabel } = params;
  const isPremiumQuality = qualityLabel === 'PREMIUM';

  if (!commerce) {
    if (isPremiumQuality) {
      return {
        kind: 'PAID_UNAVAILABLE',
        formattedPrice: null,
        checkoutHref: null,
        isFree: false,
        isPaid: true,
        canPurchase: false,
        label: 'Purchase unavailable',
      };
    }
    return {
      kind: 'UNAVAILABLE',
      formattedPrice: null,
      checkoutHref: null,
      isFree: false,
      isPaid: false,
      canPurchase: false,
      label: null,
    };
  }

  if (commerce.pricingStatus === 'PAID_AVAILABLE') {
    const cleanOfferId =
      typeof commerce.offerId === 'string' && commerce.offerId.trim().length > 0
        ? commerce.offerId.trim()
        : null;
    const formattedPrice =
      commerce.currencyCode === 'KES' ? formatKesFromMinor(commerce.priceMinor) : null;

    if (cleanOfferId && formattedPrice) {
      return {
        kind: 'PAID_AVAILABLE',
        formattedPrice,
        checkoutHref: buildCheckoutHref({
          resourceId,
          offerId: cleanOfferId,
          resourceSlug,
          countryCode,
        }),
        isFree: false,
        isPaid: true,
        canPurchase: true,
        label: formattedPrice,
      };
    }

    return {
      kind: 'PAID_UNAVAILABLE',
      formattedPrice: null,
      checkoutHref: null,
      isFree: false,
      isPaid: true,
      canPurchase: false,
      label: 'Purchase unavailable',
    };
  }

  if (commerce.pricingStatus === 'PAID_UNAVAILABLE' || isPremiumQuality) {
    return {
      kind: 'PAID_UNAVAILABLE',
      formattedPrice: null,
      checkoutHref: null,
      isFree: false,
      isPaid: true,
      canPurchase: false,
      label: 'Purchase unavailable',
    };
  }

  if (commerce.pricingStatus === 'FREE') {
    return {
      kind: 'FREE',
      formattedPrice: null,
      checkoutHref: null,
      isFree: true,
      isPaid: false,
      canPurchase: false,
      label: 'Free',
    };
  }

  return {
    kind: 'UNAVAILABLE',
    formattedPrice: null,
    checkoutHref: null,
    isFree: false,
    isPaid: false,
    canPurchase: false,
    label: null,
  };
}

/**
 * Advisory UI-only helper for checking whether an `EntitlementDto` from `GET /me/entitlements`
 * is currently within its active non-revoked window.
 *
 * IMPORTANT: Never use this to authorize downloads or bypass server checkout guards.
 * Backend authorization remains the sole source of truth.
 */
export function isEntitlementCurrentlyActive(
  entitlement: EntitlementDto | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!entitlement) {
    return false;
  }
  if (entitlement.status !== 'ACTIVE' || entitlement.revokedAt !== null) {
    return false;
  }

  const startsAtMs = Date.parse(entitlement.startsAt);
  if (Number.isNaN(startsAtMs) || startsAtMs > nowMs) {
    return false;
  }

  if (entitlement.endsAt !== null) {
    const endsAtMs = Date.parse(entitlement.endsAt);
    if (Number.isNaN(endsAtMs) || endsAtMs <= nowMs) {
      return false;
    }
  }

  return true;
}

const LEARNER_SAFE_COMMERCE_ERROR_MESSAGES: Record<string, string> = {
  ALREADY_ENTITLED: 'You already own active access to this resource.',
  OPEN_ORDER_EXISTS: 'An active order already exists for this resource.',
  ORDER_PAYMENT_IN_PROGRESS:
    'A payment verification or M-Pesa dispatch is already in progress for this order.',
  IDEMPOTENCY_KEY_CONFLICT:
    'This checkout request conflicts with an earlier attempt. Please review and try again.',
  IDEMPOTENCY_ALREADY_CLAIMED:
    'Your checkout request is already being processed. Please wait a moment.',
  OFFER_NOT_FOUND: 'This resource offer could not be found.',
  OFFER_NOT_VALID: 'This offer is no longer active. Please refresh the resource page.',
  PRODUCT_NOT_FOUND: 'This paid resource is currently unavailable.',
  PRODUCT_TYPE_NOT_SUPPORTED: 'Only individual resource purchases are supported.',
  MPESA_PHONE_INVALID:
    'Enter a valid Kenyan M-Pesa mobile number (for example 0712345678, 0112345678, or 254712345678).',
  MPESA_WHOLE_KES_REQUIRED: 'M-Pesa requires a whole-KES amount of at least KES 1.',
  MPESA_PROVIDER_ERROR:
    'We could not confirm dispatch with M-Pesa yet. Check your order status before retrying.',
  ORDER_NOT_FOUND: 'Order could not be found.',
  PAYMENT_NOT_FOUND: 'Payment record could not be found.',
  UNAUTHORIZED_COMMERCE_ACCESS: 'You do not have permission to access this order.',
  INVALID_STATE_TRANSITION: 'This order cannot accept another payment in its current state.',
  PREMIUM_RESOURCE_LOCKED:
    'Purchase or an active entitlement is required to download this resource.',
};

/**
 * Returns learner-readable guidance for commerce error codes without exposing
 * internal stack traces, raw provider payloads, or internal identifiers.
 */
export function sanitizeCommerceErrorMessage(
  code: string | undefined | null,
  fallbackMessage?: string,
): string {
  if (code && code in LEARNER_SAFE_COMMERCE_ERROR_MESSAGES) {
    return LEARNER_SAFE_COMMERCE_ERROR_MESSAGES[code];
  }
  if (fallbackMessage && fallbackMessage.trim().length > 0) {
    return fallbackMessage.trim();
  }
  return 'Unable to process this commerce request right now. Please try again.';
}
