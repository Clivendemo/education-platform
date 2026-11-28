import type { BrowserApiClient } from '@/lib/api/browser-client';
import {
  buildCheckoutHref,
  formatKesFromMinor,
  isEntitlementCurrentlyActive,
  parseWholeKesFromMinor,
  sanitizeCommerceErrorMessage,
} from '@/lib/api/commerce-format';
import {
  ApiClientError,
  type CatalogueResourceDetailDto,
  type EntitlementDto,
  type OfferDto,
  type ProductDto,
} from '@/lib/api/types';
import {
  buildSafeResourceBackHref,
  normalizeEntityUuid,
} from '@/lib/commerce/checkout-url';

const STRICT_UNSIGNED_INT_REGEX = /^\d+$/;

export type CheckoutVerificationResult =
  | {
      status: 'VERIFIED_READY_FOR_CHECKOUT';
      resource: CatalogueResourceDetailDto;
      product: ProductDto;
      offer: OfferDto;
      priceMinor: string;
      wholeKes: bigint;
      formattedPrice: string;
      resourceBackHref: string;
      verifiedAtMs: number;
    }
  | {
      status: 'ALREADY_ENTITLED';
      resource: CatalogueResourceDetailDto;
      entitlement: EntitlementDto;
      resourceBackHref: string;
      verifiedAtMs: number;
    }
  | {
      status: 'RESOURCE_IS_FREE';
      resource: CatalogueResourceDetailDto;
      resourceBackHref: string;
    }
  | {
      status: 'RESOURCE_NOT_FOUND';
      message: string;
      resourceBackHref: string;
    }
  | {
      status: 'PRODUCT_OR_OFFER_UNAVAILABLE';
      message: string;
      resource?: CatalogueResourceDetailDto;
      resourceBackHref: string;
    }
  | {
      status: 'OFFER_MISMATCH';
      message: string;
      resource: CatalogueResourceDetailDto;
      requestedOfferId: string;
      currentOfferId: string | null;
      updatedCheckoutHref: string | null;
      resourceBackHref: string;
    }
  | {
      status: 'CONTEXT_LOAD_ERROR';
      message: string;
      code?: string;
      resourceBackHref: string;
    }
  | {
      status: 'UNAUTHENTICATED';
      message: string;
    };

export interface ValidatedWholeKesPrice {
  minor: bigint;
  wholeKes: bigint;
  formattedPrice: string;
  normalizedMinorString: string;
}

/**
 * Validates raw minor-unit monetary input strictly BEFORE calling `BigInt()`,
 * guaranteeing malformed, negative, fractional, non-integer, or sub-KES-1 inputs
 * fail closed without throwing uncaught exceptions.
 */
export function parseStrictWholeKesMinor(raw: unknown): ValidatedWholeKesPrice | null {
  let rawString: string;
  if (typeof raw === 'bigint') {
    if (raw < BigInt(0)) {
      return null;
    }
    rawString = raw.toString();
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!STRICT_UNSIGNED_INT_REGEX.test(trimmed)) {
      return null;
    }
    rawString = trimmed;
  } else {
    return null;
  }

  let minor: bigint;
  try {
    minor = BigInt(rawString);
  } catch {
    return null;
  }

  const wholeKes = parseWholeKesFromMinor(minor);
  if (wholeKes === null) {
    return null;
  }

  const formattedPrice = formatKesFromMinor(minor);
  if (!formattedPrice) {
    return null;
  }

  return {
    minor,
    wholeKes,
    formattedPrice,
    normalizedMinorString: minor.toString(),
  };
}

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const maybeError = error as { name?: unknown; code?: unknown };
  return (
    maybeError.name === 'AbortError' ||
    maybeError.code === 'ABORT_ERR' ||
    (typeof DOMException !== 'undefined' &&
      error instanceof DOMException &&
      error.name === 'AbortError')
  );
}

export function isUnauthenticatedError(error: unknown): boolean {
  return (
    error instanceof ApiClientError &&
    (error.status === 401 || error.code === 'UNAUTHENTICATED')
  );
}

export function isResourceNotFoundError(error: unknown): boolean {
  return (
    error instanceof ApiClientError &&
    (error.status === 404 || error.code === 'RESOURCE_NOT_FOUND')
  );
}

function parseOfferTimestampMs(iso: string | null): number | null {
  if (iso === null) {
    return null;
  }
  if (typeof iso !== 'string' || iso.trim().length === 0) {
    return Number.NaN;
  }
  return Date.parse(iso);
}

function isValidEntitlementShape(candidate: unknown): candidate is EntitlementDto {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return false;
  }
  const record = candidate as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    typeof record.resourceId === 'string' &&
    (record.status === 'ACTIVE' ||
      record.status === 'EXPIRED' ||
      record.status === 'REVOKED') &&
    typeof record.startsAt === 'string' &&
    (record.endsAt === null || typeof record.endsAt === 'string') &&
    (record.revokedAt === null || typeof record.revokedAt === 'string')
  );
}

export type StepACatalogueValidation =
  | {
      ok: true;
      resource: CatalogueResourceDetailDto;
      normalizedResourceId: string;
      normalizedProductId: string;
      normalizedOfferId: string;
      cataloguePrice: ValidatedWholeKesPrice;
      resourceBackHref: string;
    }
  | {
      ok: false;
      result: Exclude<
        CheckoutVerificationResult,
        | { status: 'VERIFIED_READY_FOR_CHECKOUT' }
        | { status: 'ALREADY_ENTITLED' }
        | { status: 'UNAUTHENTICATED' }
        | { status: 'RESOURCE_NOT_FOUND' }
        | { status: 'CONTEXT_LOAD_ERROR' }
      >;
    };

/**
 * Pure Step A verification of loaded catalogue resource metadata before
 * issuing parallel `/products/:id` and `/me/entitlements` reads.
 */
export function validateCatalogueResourceForCheckout(params: {
  resource: CatalogueResourceDetailDto | null | undefined;
  requestedResourceId: string;
  requestedOfferId: string;
  fallbackResourceBackHref: string;
}): StepACatalogueValidation {
  const { resource, requestedResourceId, requestedOfferId, fallbackResourceBackHref } = params;
  const expectedResourceId = normalizeEntityUuid(requestedResourceId);
  const expectedOfferId = normalizeEntityUuid(requestedOfferId);

  if (!resource || typeof resource !== 'object' || !expectedResourceId || !expectedOfferId) {
    return {
      ok: false,
      result: {
        status: 'PRODUCT_OR_OFFER_UNAVAILABLE',
        message: 'This resource pricing record is incomplete or unavailable.',
        resourceBackHref: fallbackResourceBackHref,
      },
    };
  }

  const authoritativeBackHref = buildSafeResourceBackHref({
    resourceSlug: resource.slug,
    country: resource.country?.urlPrefix,
  });

  const normalizedResourceId = normalizeEntityUuid(resource.id);
  if (!normalizedResourceId || normalizedResourceId !== expectedResourceId) {
    return {
      ok: false,
      result: {
        status: 'PRODUCT_OR_OFFER_UNAVAILABLE',
        message: 'The loaded resource does not match the requested checkout resource.',
        resource,
        resourceBackHref: authoritativeBackHref,
      },
    };
  }

  const commerce = resource.commerce;
  if (!commerce) {
    return {
      ok: false,
      result: {
        status: 'PRODUCT_OR_OFFER_UNAVAILABLE',
        message: 'Pricing information for this resource is currently unavailable.',
        resource,
        resourceBackHref: authoritativeBackHref,
      },
    };
  }

  if (commerce.pricingStatus === 'FREE') {
    if (resource.qualityLabel === 'PREMIUM') {
      return {
        ok: false,
        result: {
          status: 'PRODUCT_OR_OFFER_UNAVAILABLE',
          message: 'This premium resource cannot currently be verified for paid checkout.',
          resource,
          resourceBackHref: authoritativeBackHref,
        },
      };
    }

    return {
      ok: false,
      result: {
        status: 'RESOURCE_IS_FREE',
        resource,
        resourceBackHref: authoritativeBackHref,
      },
    };
  }

  if (commerce.pricingStatus !== 'PAID_AVAILABLE') {
    return {
      ok: false,
      result: {
        status: 'PRODUCT_OR_OFFER_UNAVAILABLE',
        message: 'This paid resource is not currently available for M-Pesa checkout.',
        resource,
        resourceBackHref: authoritativeBackHref,
      },
    };
  }

  const normalizedProductId = normalizeEntityUuid(commerce.productId);
  const normalizedCatalogueOfferId = normalizeEntityUuid(commerce.offerId);
  const cataloguePrice =
    commerce.currencyCode === 'KES' ? parseStrictWholeKesMinor(commerce.priceMinor) : null;

  if (!normalizedProductId || !normalizedCatalogueOfferId || !cataloguePrice) {
    return {
      ok: false,
      result: {
        status: 'PRODUCT_OR_OFFER_UNAVAILABLE',
        message: 'This resource does not have a valid whole-KES M-Pesa offer.',
        resource,
        resourceBackHref: authoritativeBackHref,
      },
    };
  }

  if (normalizedCatalogueOfferId !== expectedOfferId) {
    const updatedCheckoutHref = buildCheckoutHref({
      resourceId: normalizedResourceId,
      offerId: normalizedCatalogueOfferId,
      resourceSlug: resource.slug,
      countryCode: resource.country?.urlPrefix,
    });

    return {
      ok: false,
      result: {
        status: 'OFFER_MISMATCH',
        message:
          'The pricing offer in this checkout link no longer matches the current offer for this resource.',
        resource,
        requestedOfferId: expectedOfferId,
        currentOfferId: normalizedCatalogueOfferId,
        updatedCheckoutHref,
        resourceBackHref: authoritativeBackHref,
      },
    };
  }

  return {
    ok: true,
    resource,
    normalizedResourceId,
    normalizedProductId,
    normalizedOfferId: normalizedCatalogueOfferId,
    cataloguePrice,
    resourceBackHref: authoritativeBackHref,
  };
}

/**
 * Pure Step C evaluation across verified catalogue resource, fetched `ProductDto`,
 * `OfferDto` list, minor-unit price equality, and advisory `EntitlementDto[]`.
 */
export function evaluateProductOfferAndEntitlements(params: {
  stepA: Extract<StepACatalogueValidation, { ok: true }>;
  product: ProductDto | null | undefined;
  entitlements: unknown;
  verifiedAtMs: number;
}): CheckoutVerificationResult {
  const { stepA, product, entitlements, verifiedAtMs } = params;
  const {
    resource,
    normalizedResourceId,
    normalizedProductId,
    normalizedOfferId,
    cataloguePrice,
    resourceBackHref,
  } = stepA;

  // Conservative entitlement validation: never interpret malformed response as empty list
  if (!Array.isArray(entitlements)) {
    return {
      status: 'CONTEXT_LOAD_ERROR',
      message: 'Unable to verify existing resource entitlements. Please retry.',
      resourceBackHref,
    };
  }

  const parsedEntitlements: EntitlementDto[] = [];
  for (const item of entitlements) {
    if (!isValidEntitlementShape(item)) {
      return {
        status: 'CONTEXT_LOAD_ERROR',
        message: 'Received an unexpected entitlement response. Please retry.',
        resourceBackHref,
      };
    }
    parsedEntitlements.push(item);
  }

  // Advisory active-entitlement check using single capture timestamp
  const matchingActiveEntitlement = parsedEntitlements.find((ent) => {
    const entResourceId = normalizeEntityUuid(ent.resourceId);
    return (
      entResourceId === normalizedResourceId &&
      isEntitlementCurrentlyActive(ent, verifiedAtMs)
    );
  });

  if (matchingActiveEntitlement) {
    return {
      status: 'ALREADY_ENTITLED',
      resource,
      entitlement: matchingActiveEntitlement,
      resourceBackHref,
      verifiedAtMs,
    };
  }

  if (!product || typeof product !== 'object') {
    return {
      status: 'PRODUCT_OR_OFFER_UNAVAILABLE',
      message: 'This product record is currently unavailable.',
      resource,
      resourceBackHref,
    };
  }

  const actualProductId = normalizeEntityUuid(product.id);
  const productResourceId = normalizeEntityUuid(product.resourceId);
  if (
    !actualProductId ||
    actualProductId !== normalizedProductId ||
    product.status !== 'ACTIVE' ||
    product.productType !== 'RESOURCE' ||
    productResourceId !== normalizedResourceId
  ) {
    return {
      status: 'PRODUCT_OR_OFFER_UNAVAILABLE',
      message: 'This resource product is inactive or no longer eligible for single-resource checkout.',
      resource,
      resourceBackHref,
    };
  }

  const offers = Array.isArray(product.activeOffers) ? product.activeOffers : [];
  const matchingOffer = offers.find(
    (offer) => normalizeEntityUuid(offer?.id) === normalizedOfferId,
  );

  if (!matchingOffer) {
    return {
      status: 'PRODUCT_OR_OFFER_UNAVAILABLE',
      message: 'The selected pricing offer is no longer active.',
      resource,
      resourceBackHref,
    };
  }

  const offerProductId = normalizeEntityUuid(matchingOffer.productId);
  if (
    offerProductId !== actualProductId ||
    matchingOffer.commercialStatus !== 'ACTIVE' ||
    matchingOffer.currencyCode !== 'KES'
  ) {
    return {
      status: 'PRODUCT_OR_OFFER_UNAVAILABLE',
      message: 'This pricing offer is not currently active for KES M-Pesa checkout.',
      resource,
      resourceBackHref,
    };
  }

  const startsAtMs = parseOfferTimestampMs(matchingOffer.startsAt);
  if (startsAtMs !== null && (Number.isNaN(startsAtMs) || startsAtMs > verifiedAtMs)) {
    return {
      status: 'PRODUCT_OR_OFFER_UNAVAILABLE',
      message: 'This pricing offer is not active yet.',
      resource,
      resourceBackHref,
    };
  }

  const endsAtMs = parseOfferTimestampMs(matchingOffer.endsAt);
  if (endsAtMs !== null && (Number.isNaN(endsAtMs) || endsAtMs <= verifiedAtMs)) {
    return {
      status: 'PRODUCT_OR_OFFER_UNAVAILABLE',
      message: 'This pricing offer has expired.',
      resource,
      resourceBackHref,
    };
  }

  const offerPrice = parseStrictWholeKesMinor(matchingOffer.priceMinor);
  if (!offerPrice || offerPrice.minor !== cataloguePrice.minor) {
    return {
      status: 'PRODUCT_OR_OFFER_UNAVAILABLE',
      message:
        'Offer pricing could not be matched consistently with the resource listing. Please return to the resource page.',
      resource,
      resourceBackHref,
    };
  }

  return {
    status: 'VERIFIED_READY_FOR_CHECKOUT',
    resource,
    product,
    offer: matchingOffer,
    priceMinor: offerPrice.normalizedMinorString,
    wholeKes: offerPrice.wholeKes,
    formattedPrice: offerPrice.formattedPrice,
    resourceBackHref,
    verifiedAtMs,
  };
}

/**
 * Executes the Stage 2B.2 read-only verification pipeline:
 * Step A (`GET /catalogue/resources/:id`) -> Step B (`getProductById` + `getUserEntitlements` via Promise.allSettled)
 * -> Step C (product/offer/KES-price/entitlement cross-verification).
 *
 * Strictly read-only: never invokes `createCheckoutOrder`, `initiatePayment`, `/orders/:id`, or `/me/orders`.
 */
export async function runCheckoutVerification(params: {
  apiClient: Pick<BrowserApiClient, 'request' | 'getProductById' | 'getUserEntitlements'>;
  resourceId: string;
  offerId: string;
  country?: string | null;
  fallbackResourceBackHref: string;
  signal?: AbortSignal;
  nowMs?: number;
}): Promise<CheckoutVerificationResult> {
  const {
    apiClient,
    resourceId,
    offerId,
    country,
    fallbackResourceBackHref,
    signal,
    nowMs,
  } = params;

  const verifiedAtMs = typeof nowMs === 'number' ? nowMs : Date.now();
  const countryQuery = country ? `?country=${encodeURIComponent(country)}` : '';
  const resourcePath = `/catalogue/resources/${encodeURIComponent(resourceId)}${countryQuery}`;

  let resource: CatalogueResourceDetailDto;
  try {
    resource = await apiClient.request<CatalogueResourceDetailDto>(resourcePath, {
      method: 'GET',
      signal,
    });
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) {
      throw err;
    }
    if (isUnauthenticatedError(err)) {
      return {
        status: 'UNAUTHENTICATED',
        message: 'Sign in required to verify checkout.',
      };
    }
    if (isResourceNotFoundError(err)) {
      return {
        status: 'RESOURCE_NOT_FOUND',
        message: 'This curriculum resource could not be found or is no longer published.',
        resourceBackHref: fallbackResourceBackHref,
      };
    }
    return {
      status: 'CONTEXT_LOAD_ERROR',
      code: err instanceof ApiClientError ? err.code : undefined,
      message:
        err instanceof ApiClientError
          ? sanitizeCommerceErrorMessage(err.code, err.message)
          : 'Unable to load resource checkout details right now. Please try again.',
      resourceBackHref: fallbackResourceBackHref,
    };
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const stepA = validateCatalogueResourceForCheckout({
    resource,
    requestedResourceId: resourceId,
    requestedOfferId: offerId,
    fallbackResourceBackHref,
  });

  if (!stepA.ok) {
    return stepA.result;
  }

  const [productResult, entitlementsResult] = await Promise.allSettled([
    apiClient.getProductById(stepA.normalizedProductId, signal),
    apiClient.getUserEntitlements(signal),
  ]);

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  if (
    (productResult.status === 'rejected' && isAbortError(productResult.reason)) ||
    (entitlementsResult.status === 'rejected' && isAbortError(entitlementsResult.reason))
  ) {
    const abortReason =
      productResult.status === 'rejected' && isAbortError(productResult.reason)
        ? productResult.reason
        : (entitlementsResult as PromiseRejectedResult).reason;
    throw abortReason;
  }

  // Correction 1: Deterministic 401/UNAUTHENTICATED priority across parallel reads
  const productUnauth =
    productResult.status === 'rejected' && isUnauthenticatedError(productResult.reason);
  const entitlementsUnauth =
    entitlementsResult.status === 'rejected' && isUnauthenticatedError(entitlementsResult.reason);

  if (productUnauth || entitlementsUnauth) {
    return {
      status: 'UNAUTHENTICATED',
      message: 'Your session has expired. Please sign in again to continue checkout.',
    };
  }

  if (productResult.status === 'rejected') {
    const reason = productResult.reason;
    return {
      status: 'CONTEXT_LOAD_ERROR',
      code: reason instanceof ApiClientError ? reason.code : undefined,
      message:
        reason instanceof ApiClientError
          ? sanitizeCommerceErrorMessage(reason.code, reason.message)
          : 'Unable to verify product offer availability right now. Please try again.',
      resourceBackHref: stepA.resourceBackHref,
    };
  }

  if (entitlementsResult.status === 'rejected') {
    const reason = entitlementsResult.reason;
    return {
      status: 'CONTEXT_LOAD_ERROR',
      code: reason instanceof ApiClientError ? reason.code : undefined,
      message:
        reason instanceof ApiClientError
          ? sanitizeCommerceErrorMessage(reason.code, reason.message)
          : 'Unable to verify your existing resource entitlements right now. Please try again.',
      resourceBackHref: stepA.resourceBackHref,
    };
  }

  return evaluateProductOfferAndEntitlements({
    stepA,
    product: productResult.value,
    entitlements: entitlementsResult.value,
    verifiedAtMs,
  });
}
