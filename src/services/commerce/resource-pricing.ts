import { and, desc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schemas from '../../db/schemas.js';
import { offers, products } from '../../db/schema/commerce.js';
import { minorToExactWholeKesInt } from './money.util.js';

export type CommercePricingDb = Pick<NodePgDatabase<typeof schemas>, 'select'>;

export const MIN_PURCHASABLE_MPESA_MINOR = 100n;

export type ResourcePricingStatus = 'FREE' | 'PAID_AVAILABLE' | 'PAID_UNAVAILABLE';

/**
 * Public, cache-safe pricing projection for published catalogue/search resources.
 * Contains strictly public offer metadata (never user-specific entitlement or order state).
 */
export interface ResourceCommerceSummary {
  isPaid: boolean;
  isPurchasable: boolean;
  pricingStatus: ResourcePricingStatus;
  currencyCode: 'KES' | null;
  priceMinor: string | null;
  productId: string | null;
  offerId: string | null;
}

export interface EligibleOfferCandidate {
  offerId: string;
  productId: string;
  resourceId: string;
  productStatus: string;
  productType: string;
  commercialStatus: string;
  currencyCode: string;
  priceMinor: bigint;
  startsAt: Date | null;
  endsAt: Date | null;
  offerCreatedAt: Date;
}

export const FREE_RESOURCE_COMMERCE_SUMMARY: Readonly<ResourceCommerceSummary> = Object.freeze({
  isPaid: false,
  isPurchasable: false,
  pricingStatus: 'FREE',
  currencyCode: null,
  priceMinor: null,
  productId: null,
  offerId: null,
});

/**
 * Validates that an offer price satisfies Daraja STK Push exact whole-KES bounds (>= KES 1.00, % 100n === 0n).
 */
export function isWholeKesPurchasablePriceMinor(priceMinor: bigint): boolean {
  try {
    minorToExactWholeKesInt(priceMinor);
    return true;
  } catch {
    return false;
  }
}

export function isOfferEligibleForPurchase(
  candidate: EligibleOfferCandidate,
  now: Date = new Date(),
): boolean {
  if (candidate.productStatus !== 'ACTIVE' || candidate.productType !== 'RESOURCE') {
    return false;
  }
  if (candidate.commercialStatus !== 'ACTIVE' || candidate.currencyCode !== 'KES') {
    return false;
  }
  if (candidate.startsAt !== null && candidate.startsAt > now) {
    return false;
  }
  if (candidate.endsAt !== null && candidate.endsAt <= now) {
    return false;
  }
  return isWholeKesPurchasablePriceMinor(candidate.priceMinor);
}

/**
 * Deterministic canonical tie-breaker matching SQL `ORDER BY offers.created_at DESC, offers.id DESC`.
 */
export function comparePurchasableOffersDesc(
  a: Pick<EligibleOfferCandidate, 'offerCreatedAt' | 'offerId'>,
  b: Pick<EligibleOfferCandidate, 'offerCreatedAt' | 'offerId'>,
): number {
  const timeDiff = b.offerCreatedAt.getTime() - a.offerCreatedAt.getTime();
  if (timeDiff !== 0) {
    return timeDiff;
  }
  if (a.offerId === b.offerId) {
    return 0;
  }
  return b.offerId > a.offerId ? 1 : -1;
}

export function selectLatestEligibleOffer<T extends EligibleOfferCandidate>(
  candidates: readonly T[],
  now: Date = new Date(),
): T | null {
  const eligible = candidates.filter((c) => isOfferEligibleForPurchase(c, now));
  if (eligible.length === 0) {
    return null;
  }
  eligible.sort(comparePurchasableOffersDesc);
  return eligible[0] ?? null;
}

function buildEligibleOfferWhereClause(now: Date) {
  return and(
    eq(products.productType, 'RESOURCE'),
    eq(products.status, 'ACTIVE'),
    eq(offers.commercialStatus, 'ACTIVE'),
    eq(offers.currencyCode, 'KES'),
    or(isNull(offers.startsAt), lte(offers.startsAt, now)),
    or(isNull(offers.endsAt), gt(offers.endsAt, now)),
    sql`${offers.priceMinor} >= 100 AND (${offers.priceMinor} % 100) = 0`,
  );
}

/**
 * Resolves the single authoritative active purchasable offer for a resource,
 * ordered deterministically by `offers.created_at DESC, offers.id DESC`.
 */
export async function selectAuthoritativeOfferForResource(
  db: CommercePricingDb,
  resourceId: string,
  now: Date = new Date(),
): Promise<EligibleOfferCandidate | null> {
  const rows = await db
    .select({
      offerId: offers.id,
      productId: products.id,
      resourceId: products.resourceId,
      productStatus: products.status,
      productType: products.productType,
      commercialStatus: offers.commercialStatus,
      currencyCode: offers.currencyCode,
      priceMinor: offers.priceMinor,
      startsAt: offers.startsAt,
      endsAt: offers.endsAt,
      offerCreatedAt: offers.createdAt,
    })
    .from(offers)
    .innerJoin(products, eq(offers.productId, products.id))
    .where(and(eq(products.resourceId, resourceId), buildEligibleOfferWhereClause(now)))
    .orderBy(desc(offers.createdAt), desc(offers.id))
    .limit(1);

  const row = rows[0];
  if (!row || !row.resourceId) {
    return null;
  }

  const candidate: EligibleOfferCandidate = {
    offerId: row.offerId,
    productId: row.productId,
    resourceId: row.resourceId,
    productStatus: row.productStatus,
    productType: row.productType,
    commercialStatus: row.commercialStatus,
    currencyCode: row.currencyCode,
    priceMinor: row.priceMinor,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    offerCreatedAt: row.offerCreatedAt,
  };

  return isOfferEligibleForPurchase(candidate, now) ? candidate : null;
}

/**
 * Batch-resolves public, cache-safe `ResourceCommerceSummary` objects for catalogue and search pages.
 * Shares the exact same offer eligibility predicate and `offers.created_at DESC, offers.id DESC`
 * tie-breaking order used during checkout (`CommerceService.createOrder`).
 */
export async function fetchResourceCommerceSummaries(
  db: CommercePricingDb,
  resourceIds: readonly string[],
  now: Date = new Date(),
): Promise<Map<string, ResourceCommerceSummary>> {
  const result = new Map<string, ResourceCommerceSummary>();
  const uniqueIds = Array.from(new Set(resourceIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return result;
  }

  for (const id of uniqueIds) {
    result.set(id, { ...FREE_RESOURCE_COMMERCE_SUMMARY });
  }

  const activeProducts = await db
    .select({
      id: products.id,
      resourceId: products.resourceId,
      status: products.status,
      productType: products.productType,
      createdAt: products.createdAt,
    })
    .from(products)
    .where(
      and(
        eq(products.productType, 'RESOURCE'),
        eq(products.status, 'ACTIVE'),
        inArray(products.resourceId, uniqueIds),
      ),
    )
    .orderBy(desc(products.createdAt), desc(products.id));

  if (activeProducts.length === 0) {
    return result;
  }

  const productIdsByResource = new Map<string, string[]>();
  for (const p of activeProducts) {
    if (!p.resourceId) continue;
    const list = productIdsByResource.get(p.resourceId) ?? [];
    list.push(p.id);
    productIdsByResource.set(p.resourceId, list);
  }

  const offerRows = await db
    .select({
      offerId: offers.id,
      productId: products.id,
      resourceId: products.resourceId,
      productStatus: products.status,
      productType: products.productType,
      commercialStatus: offers.commercialStatus,
      currencyCode: offers.currencyCode,
      priceMinor: offers.priceMinor,
      startsAt: offers.startsAt,
      endsAt: offers.endsAt,
      offerCreatedAt: offers.createdAt,
    })
    .from(offers)
    .innerJoin(products, eq(offers.productId, products.id))
    .where(and(inArray(products.resourceId, uniqueIds), buildEligibleOfferWhereClause(now)))
    .orderBy(desc(offers.createdAt), desc(offers.id));

  const candidatesByResource = new Map<string, EligibleOfferCandidate[]>();
  for (const row of offerRows) {
    if (!row.resourceId) continue;
    const list = candidatesByResource.get(row.resourceId) ?? [];
    list.push({
      offerId: row.offerId,
      productId: row.productId,
      resourceId: row.resourceId,
      productStatus: row.productStatus,
      productType: row.productType,
      commercialStatus: row.commercialStatus,
      currencyCode: row.currencyCode,
      priceMinor: row.priceMinor,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      offerCreatedAt: row.offerCreatedAt,
    });
    candidatesByResource.set(row.resourceId, list);
  }

  for (const resourceId of uniqueIds) {
    const prodIds = productIdsByResource.get(resourceId);
    if (!prodIds || prodIds.length === 0) {
      continue;
    }

    const candidates = candidatesByResource.get(resourceId) ?? [];
    const selected = selectLatestEligibleOffer(candidates, now);

    if (selected) {
      result.set(resourceId, {
        isPaid: true,
        isPurchasable: true,
        pricingStatus: 'PAID_AVAILABLE',
        currencyCode: 'KES',
        priceMinor: selected.priceMinor.toString(),
        productId: selected.productId,
        offerId: selected.offerId,
      });
    } else {
      result.set(resourceId, {
        isPaid: true,
        isPurchasable: false,
        pricingStatus: 'PAID_UNAVAILABLE',
        currencyCode: null,
        priceMinor: null,
        productId: prodIds[0] ?? null,
        offerId: null,
      });
    }
  }

  return result;
}
