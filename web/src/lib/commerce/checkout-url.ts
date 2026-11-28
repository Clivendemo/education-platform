import { buildCheckoutHref } from '@/lib/api/commerce-format';
import {
  DEFAULT_REDIRECT_FALLBACK,
  validateRedirectDestination,
} from '@/lib/auth/redirect-validator';

/**
 * Matches the backend entity UUID contract across PostgreSQL, `src/routes/api/v1/commerce.ts`,
 * and `src/routes/api/v1/catalogue.ts` (standard 8-4-4-4-12 hexadecimal UUID format).
 *
 * Intentionally does NOT restrict entity IDs to UUID v4 version/variant bits; strict UUID v4
 * enforcement is reserved for `Idempotency-Key` values in `@/lib/api/idempotency`.
 */
const ENTITY_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_RESOURCE_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const SAFE_COUNTRY_CODE_REGEX = /^[a-z]{2}$/i;
const MAX_SLUG_LENGTH = 200;

export type SearchParamsInput =
  | URLSearchParams
  | { get(name: string): string | null }
  | Record<string, string | string[] | undefined>
  | null
  | undefined;

export type CheckoutUrlInvalidReason =
  | 'MISSING_PARAMETERS'
  | 'INVALID_ORDER_ID'
  | 'MISSING_RESOURCE_ID'
  | 'INVALID_RESOURCE_ID'
  | 'MISSING_OFFER_ID'
  | 'INVALID_OFFER_ID';

export type ParsedCheckoutRoute =
  | {
      mode: 'ORDER_RECOVERY';
      orderId: string;
      resourceSlug: string | null;
      country: string | null;
      canonicalPath: string;
      resourceBackHref: string;
    }
  | {
      mode: 'RESOURCE_OFFER';
      resourceId: string;
      offerId: string;
      resourceSlug: string | null;
      country: string | null;
      canonicalPath: string;
      resourceBackHref: string;
    }
  | {
      mode: 'INVALID';
      reason: CheckoutUrlInvalidReason;
      message: string;
      resourceSlug: string | null;
      country: string | null;
      resourceBackHref: string;
    };

function readParam(input: SearchParamsInput, key: string): string | null {
  if (!input) {
    return null;
  }
  if (typeof (input as { get?: unknown }).get === 'function') {
    return (input as { get(name: string): string | null }).get(key);
  }
  const record = input as Record<string, string | string[] | undefined>;
  const raw = record[key];
  if (Array.isArray(raw)) {
    return typeof raw[0] === 'string' ? raw[0] : null;
  }
  return typeof raw === 'string' ? raw : null;
}

export function normalizeEntityUuid(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!ENTITY_UUID_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed.toLowerCase();
}

export function sanitizeCheckoutResourceSlug(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_SLUG_LENGTH ||
    !SAFE_RESOURCE_SLUG_REGEX.test(trimmed)
  ) {
    return null;
  }
  return trimmed.toLowerCase();
}

export function sanitizeCheckoutCountryCode(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!SAFE_COUNTRY_CODE_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed.toLowerCase();
}

export function buildSafeResourceBackHref(params: {
  resourceSlug?: string | null;
  country?: string | null;
}): string {
  const safeCountry = sanitizeCheckoutCountryCode(params.country) ?? 'ke';
  const safeSlug = sanitizeCheckoutResourceSlug(params.resourceSlug);
  const candidate = safeSlug
    ? `/${safeCountry}/resources/${safeSlug}`
    : `/${safeCountry}/resources`;

  return validateRedirectDestination(candidate, '/ke/resources');
}

export function buildCheckoutOrderRecoveryHref(params: {
  orderId: string;
  resourceSlug?: string | null;
  country?: string | null;
}): string {
  const normalizedOrderId = normalizeEntityUuid(params.orderId);
  if (!normalizedOrderId) {
    throw new TypeError('orderId must be a valid UUID.');
  }

  const query = new URLSearchParams();
  query.set('orderId', normalizedOrderId);

  const safeSlug = sanitizeCheckoutResourceSlug(params.resourceSlug);
  const safeCountry = sanitizeCheckoutCountryCode(params.country);
  if (safeSlug) {
    query.set('resourceSlug', safeSlug);
  }
  if (safeCountry) {
    query.set('country', safeCountry);
  }

  return `/checkout?${query.toString()}`;
}

export function parseCheckoutSearchParams(input: SearchParamsInput): ParsedCheckoutRoute {
  const rawOrderId = readParam(input, 'orderId');
  const rawResourceId = readParam(input, 'resourceId');
  const rawOfferId = readParam(input, 'offerId');

  const safeSlug = sanitizeCheckoutResourceSlug(readParam(input, 'resourceSlug'));
  const safeCountry = sanitizeCheckoutCountryCode(readParam(input, 'country'));
  const resourceBackHref = buildSafeResourceBackHref({
    resourceSlug: safeSlug,
    country: safeCountry,
  });

  if (rawOrderId !== null) {
    const orderId = normalizeEntityUuid(rawOrderId);
    if (!orderId) {
      return {
        mode: 'INVALID',
        reason: 'INVALID_ORDER_ID',
        message:
          'This checkout order link has an invalid order reference. Return to the resource page or start a new checkout.',
        resourceSlug: safeSlug,
        country: safeCountry,
        resourceBackHref,
      };
    }

    const canonicalPath = buildCheckoutOrderRecoveryHref({
      orderId,
      resourceSlug: safeSlug,
      country: safeCountry,
    });

    return {
      mode: 'ORDER_RECOVERY',
      orderId,
      resourceSlug: safeSlug,
      country: safeCountry,
      canonicalPath,
      resourceBackHref,
    };
  }

  const hasRawResourceId = rawResourceId !== null && rawResourceId.trim().length > 0;
  const hasRawOfferId = rawOfferId !== null && rawOfferId.trim().length > 0;

  if (!hasRawResourceId && !hasRawOfferId) {
    return {
      mode: 'INVALID',
      reason: 'MISSING_PARAMETERS',
      message:
        'Select a paid curriculum resource first so we can prepare a verified M-Pesa checkout.',
      resourceSlug: safeSlug,
      country: safeCountry,
      resourceBackHref,
    };
  }

  if (!hasRawResourceId) {
    return {
      mode: 'INVALID',
      reason: 'MISSING_RESOURCE_ID',
      message:
        'This checkout link is missing the resource identifier. Please return to the resource page and select Buy with M-Pesa again.',
      resourceSlug: safeSlug,
      country: safeCountry,
      resourceBackHref,
    };
  }

  const resourceId = normalizeEntityUuid(rawResourceId);
  if (!resourceId) {
    return {
      mode: 'INVALID',
      reason: 'INVALID_RESOURCE_ID',
      message:
        'This checkout link contains an invalid resource identifier. Please return to the resource page and try again.',
      resourceSlug: safeSlug,
      country: safeCountry,
      resourceBackHref,
    };
  }

  if (!hasRawOfferId) {
    return {
      mode: 'INVALID',
      reason: 'MISSING_OFFER_ID',
      message:
        'This checkout link is missing pricing offer details. Please return to the resource page to confirm the current price.',
      resourceSlug: safeSlug,
      country: safeCountry,
      resourceBackHref,
    };
  }

  const offerId = normalizeEntityUuid(rawOfferId);
  if (!offerId) {
    return {
      mode: 'INVALID',
      reason: 'INVALID_OFFER_ID',
      message:
        'This checkout link contains an invalid offer identifier. Please return to the resource page and try again.',
      resourceSlug: safeSlug,
      country: safeCountry,
      resourceBackHref,
    };
  }

  const canonicalPath = buildCheckoutHref({
    resourceId,
    offerId,
    resourceSlug: safeSlug,
    countryCode: safeCountry,
  });

  return {
    mode: 'RESOURCE_OFFER',
    resourceId,
    offerId,
    resourceSlug: safeSlug,
    country: safeCountry,
    canonicalPath,
    resourceBackHref,
  };
}

export function resolveSafeCheckoutReturnPath(
  candidate: string | null | undefined,
  fallback: string = DEFAULT_REDIRECT_FALLBACK,
): string {
  return validateRedirectDestination(candidate, fallback);
}

export function buildValidatedCheckoutLoginHref(canonicalCheckoutPath: string): string {
  const safeTarget = validateRedirectDestination(canonicalCheckoutPath, '/checkout');
  const constrainedTarget = safeTarget.startsWith('/checkout') ? safeTarget : '/checkout';
  return `/login?next=${encodeURIComponent(constrainedTarget)}`;
}

export function buildValidatedCheckoutRegisterHref(canonicalCheckoutPath: string): string {
  const safeTarget = validateRedirectDestination(canonicalCheckoutPath, '/checkout');
  const constrainedTarget = safeTarget.startsWith('/checkout') ? safeTarget : '/checkout';
  return `/register?next=${encodeURIComponent(constrainedTarget)}`;
}
