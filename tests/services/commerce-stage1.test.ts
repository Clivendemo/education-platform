import crypto from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import {
  MIN_PURCHASABLE_MPESA_MINOR,
  FREE_RESOURCE_COMMERCE_SUMMARY,
  isWholeKesPurchasablePriceMinor,
  isOfferEligibleForPurchase,
  comparePurchasableOffersDesc,
  selectLatestEligibleOffer,
  selectAuthoritativeOfferForResource,
  fetchResourceCommerceSummaries,
  type EligibleOfferCandidate,
} from '../../src/services/commerce/resource-pricing.js';
import {
  CommerceService,
  computeCheckoutAdvisoryLockKeys,
  canonicalCheckoutItemsMatch,
  classifyDispatchFailure,
} from '../../src/services/commerce/commerce.service.js';
import {
  SingleItemCheckoutError,
  IdempotencyKeyConflictError,
  OpenOrderExistsError,
  AlreadyEntitledError,
  OfferNotValidError,
  OrderPaymentInProgressError,
  InvalidStateTransitionError,
  MpesaPhoneValidationError,
  MpesaProviderError,
} from '../../src/services/commerce/commerce.interface.js';
import { MpesaAmountPrecisionError } from '../../src/services/commerce/money.util.js';
import type { PaymentProvider } from '../../src/services/commerce/payment-provider.interface.js';
import type { ContributorFinanceService } from '../../src/services/contributor-finance.service.js';
import { SESSION_COOKIE_NAME, type AuthService } from '../../src/services/auth.service.js';
import type { RbacService } from '../../src/services/rbac.service.js';
import { mintCsrfToken } from '../../src/routes/middleware/csrf-guard.js';
import { buildApp } from '../../src/app.js';

const USER_1 = '11111111-1111-4111-8111-111111111111';
const ADMIN_1 = '22222222-2222-4222-8222-222222222222';
const RESOURCE_1 = '33333333-3333-4333-8333-333333333333';
const RESOURCE_2 = '44444444-4444-4444-8444-444444444444';
const PRODUCT_1 = '55555555-5555-4555-8555-555555555555';
const OFFER_1 = '66666666-6666-4666-8666-666666666666';
const OFFER_2 = '77777777-7777-4777-8777-777777777777';
const ORDER_1 = '88888888-8888-4888-8888-888888888888';
const ORDER_ITEM_1 = '99999999-9999-4999-8999-999999999999';
const PAYMENT_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeCandidate(overrides: Partial<EligibleOfferCandidate> = {}): EligibleOfferCandidate {
  return {
    offerId: OFFER_1,
    productId: PRODUCT_1,
    resourceId: RESOURCE_1,
    productStatus: 'ACTIVE',
    productType: 'RESOURCE',
    commercialStatus: 'ACTIVE',
    currencyCode: 'KES',
    priceMinor: 20000n,
    startsAt: null,
    endsAt: null,
    offerCreatedAt: new Date('2026-03-01T10:00:00.000Z'),
    ...overrides,
  };
}

interface MockStep {
  kind: 'select' | 'insert' | 'update' | 'execute';
  result?: unknown;
  onCall?: (ctx: { kind: string; payload?: unknown }) => unknown;
}

function createScriptedMockDb(steps: MockStep[]) {
  const operations: string[] = [];
  let index = 0;

  function nextResult(kind: MockStep['kind'], label: string, payload?: unknown): Promise<unknown> {
    operations.push(label);
    const step = steps[index++];
    if (!step) {
      throw new Error(`Unexpected mock DB ${label} (${kind}) at step ${index - 1}`);
    }
    if (step.kind !== kind) {
      throw new Error(
        `Mock DB step ${index - 1} expected kind=${step.kind} but received kind=${kind} (${label})`,
      );
    }
    if (step.onCall) {
      return Promise.resolve(step.onCall({ kind, payload }));
    }
    return Promise.resolve(step.result ?? []);
  }

  function createQueryBuilder(kind: 'select' | 'insert' | 'update', labelParts: string[]) {
    let payload: unknown;
    let settledPromise: Promise<unknown> | null = null;

    const resolveNow = () => {
      if (!settledPromise) {
        settledPromise = nextResult(kind, labelParts.join('.'), payload);
      }
      return settledPromise;
    };

    const builder: Record<string, any> = {
      from() {
        labelParts.push('from');
        return builder;
      },
      innerJoin() {
        labelParts.push('innerJoin');
        return builder;
      },
      leftJoin() {
        labelParts.push('leftJoin');
        return builder;
      },
      where() {
        labelParts.push('where');
        return builder;
      },
      orderBy() {
        labelParts.push('orderBy');
        return builder;
      },
      for(mode: string) {
        labelParts.push(`for(${mode})`);
        return builder;
      },
      limit(n: number) {
        labelParts.push(`limit(${n})`);
        return builder;
      },
      set(values: unknown) {
        labelParts.push('set');
        payload = values;
        return builder;
      },
      values(values: unknown) {
        labelParts.push('values');
        payload = values;
        return builder;
      },
      onConflictDoNothing() {
        labelParts.push('onConflictDoNothing');
        return builder;
      },
      returning() {
        labelParts.push('returning');
        return builder;
      },
      then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
        return resolveNow().then(onFulfilled, onRejected);
      },
    };

    return builder;
  }

  const runner: Record<string, any> = {
    select: () => createQueryBuilder('select', ['select']),
    insert: () => createQueryBuilder('insert', ['insert']),
    update: () => createQueryBuilder('update', ['update']),
    execute: (arg: unknown) => {
      const label = 'execute';
      return nextResult('execute', label, arg);
    },
    async transaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      operations.push('tx.begin');
      try {
        const res = await fn(runner);
        operations.push('tx.commit');
        return res;
      } catch (err) {
        operations.push('tx.rollback');
        throw err;
      }
    },
  };

  return {
    db: runner as any,
    operations,
    remainingSteps: () => steps.length - index,
  };
}

function makeOrderRow(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-04-01T12:00:00.000Z');
  return {
    id: ORDER_1,
    userId: USER_1,
    currencyCode: 'KES',
    totalMinor: 20000n,
    status: 'PENDING',
    idempotencyKey: 'idem-1',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeOfferRow(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-03-01T10:00:00.000Z');
  return {
    id: OFFER_1,
    productId: PRODUCT_1,
    currencyCode: 'KES',
    priceMinor: 20000n,
    commercialStatus: 'ACTIVE',
    startsAt: null,
    endsAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeProductRow(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-03-01T10:00:00.000Z');
  return {
    id: PRODUCT_1,
    name: 'CBC Grade 10 Math Paper',
    productType: 'RESOURCE',
    resourceId: RESOURCE_1,
    bundleId: null,
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makePaymentRow(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-04-01T12:01:00.000Z');
  return {
    id: PAYMENT_1,
    orderId: ORDER_1,
    providerCode: 'MPESA',
    providerReference: null,
    providerMerchantRequestId: null,
    providerTransactionId: null,
    initiatedPhoneHash: null,
    callbackReceiptCandidate: null,
    verifiedReceiptNumber: null,
    receiptVerificationSource: null,
    amountMinor: 20000n,
    currencyCode: 'KES',
    status: 'PENDING',
    verificationAttempts: 0,
    nextVerificationAt: null,
    verificationLockedAt: null,
    verificationLockedBy: null,
    callbackReceivedAt: null,
    verifiedAt: null,
    requestedAt: now,
    completedAt: null,
    failedAt: null,
    failureReason: null,
    providerPayload: { reservationPhase: 'RESERVED_BEFORE_DISPATCH' },
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeOrderItemJoinRow(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-04-01T12:00:00.000Z');
  return {
    item: {
      id: ORDER_ITEM_1,
      orderId: ORDER_1,
      productId: PRODUCT_1,
      offerId: OFFER_1,
      quantity: 1,
      unitPriceMinor: 20000n,
      totalMinor: 20000n,
      createdAt: now,
    },
    product: makeProductRow(),
    resourceTitle: 'Grade 10 Math Revision',
    resourceSlug: 'grade-10-math-revision',
    ...overrides,
  };
}

describe('Sequence Item 8 — Stage 1 Mocked Unit & Contract Suite', () => {
  describe('1. Resource Pricing Projection (resource-pricing.ts)', () => {
    it('validates whole-KES purchasable amounts (>= 100 minor, divisible by 100)', () => {
      expect(MIN_PURCHASABLE_MPESA_MINOR).toBe(100n);
      expect(isWholeKesPurchasablePriceMinor(100n)).toBe(true);
      expect(isWholeKesPurchasablePriceMinor(20000n)).toBe(true);
      expect(isWholeKesPurchasablePriceMinor(0n)).toBe(false);
      expect(isWholeKesPurchasablePriceMinor(-100n)).toBe(false);
      expect(isWholeKesPurchasablePriceMinor(1999n)).toBe(false);
      expect(isWholeKesPurchasablePriceMinor(150n)).toBe(false);
    });

    it('breaks offer ties deterministically by created_at DESC then offerId DESC', () => {
      const now = new Date('2026-04-01T12:00:00.000Z');
      const older = makeCandidate({
        offerId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
        priceMinor: 10000n,
        offerCreatedAt: new Date('2026-03-01T10:00:00.000Z'),
      });
      const sameTimeLowerId = makeCandidate({
        offerId: '11111111-1111-4111-8111-111111111111',
        priceMinor: 20000n,
        offerCreatedAt: new Date('2026-04-01T10:00:00.000Z'),
      });
      const sameTimeHigherId = makeCandidate({
        offerId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        priceMinor: 25000n,
        offerCreatedAt: new Date('2026-04-01T10:00:00.000Z'),
      });
      const fractionalInvalid = makeCandidate({
        offerId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
        priceMinor: 1999n,
        offerCreatedAt: new Date('2026-04-01T11:00:00.000Z'),
      });

      expect(isOfferEligibleForPurchase(fractionalInvalid, now)).toBe(false);
      expect(comparePurchasableOffersDesc(sameTimeHigherId, sameTimeLowerId)).toBeLessThan(0);

      const selected = selectLatestEligibleOffer(
        [older, sameTimeLowerId, fractionalInvalid, sameTimeHigherId],
        now,
      );
      expect(selected?.offerId).toBe(sameTimeHigherId.offerId);
      expect(selected?.priceMinor).toBe(25000n);
    });

    it('batch-projects FREE, PAID_AVAILABLE, and PAID_UNAVAILABLE summaries cleanly without user data', async () => {
      const r3 = '55555555-6666-4777-8888-999999999999';
      const now = new Date('2026-04-01T12:00:00.000Z');

      const mock = createScriptedMockDb([
        {
          kind: 'select',
          result: [
            {
              id: PRODUCT_1,
              resourceId: RESOURCE_1,
              status: 'ACTIVE',
              productType: 'RESOURCE',
              createdAt: now,
            },
            {
              id: 'prod-unavail',
              resourceId: r3,
              status: 'ACTIVE',
              productType: 'RESOURCE',
              createdAt: now,
            },
          ],
        },
        {
          kind: 'select',
          result: [
            makeCandidate({
              offerId: OFFER_2,
              productId: PRODUCT_1,
              resourceId: RESOURCE_1,
              priceMinor: 35000n,
              offerCreatedAt: new Date('2026-04-01T09:00:00.000Z'),
            }),
            makeCandidate({
              offerId: OFFER_1,
              productId: PRODUCT_1,
              resourceId: RESOURCE_1,
              priceMinor: 20000n,
              offerCreatedAt: new Date('2026-03-01T09:00:00.000Z'),
            }),
            // Fractional KES offer for r3 should leave r3 as PAID_UNAVAILABLE
            makeCandidate({
              offerId: 'offer-frac',
              productId: 'prod-unavail',
              resourceId: r3,
              priceMinor: 1999n,
              offerCreatedAt: new Date('2026-04-01T09:00:00.000Z'),
            }),
          ],
        },
      ]);

      const map = await fetchResourceCommerceSummaries(
        mock.db,
        [RESOURCE_1, RESOURCE_2, RESOURCE_1, r3],
        now,
      );

      expect(map.get(RESOURCE_1)).toEqual({
        isPaid: true,
        isPurchasable: true,
        pricingStatus: 'PAID_AVAILABLE',
        currencyCode: 'KES',
        priceMinor: '35000',
        productId: PRODUCT_1,
        offerId: OFFER_2,
      });
      expect(map.get(RESOURCE_2)).toEqual(FREE_RESOURCE_COMMERCE_SUMMARY);
      expect(map.get(r3)).toEqual({
        isPaid: true,
        isPurchasable: false,
        pricingStatus: 'PAID_UNAVAILABLE',
        currencyCode: null,
        priceMinor: null,
        productId: 'prod-unavail',
        offerId: null,
      });
      expect(mock.remainingSteps()).toBe(0);
    });

    it('selectAuthoritativeOfferForResource returns null when no eligible whole-KES offer exists', async () => {
      const mock = createScriptedMockDb([{ kind: 'select', result: [] }]);
      const offer = await selectAuthoritativeOfferForResource(mock.db, RESOURCE_1);
      expect(offer).toBeNull();
    });
  });

  describe('2. Advisory Lock Keys & Canonical Helpers', () => {
    it('produces deterministic signed 32-bit lock keys with domain separation and UUID normalization', () => {
      const [u1, r1] = computeCheckoutAdvisoryLockKeys(
        `  ${USER_1.toUpperCase()} `,
        RESOURCE_1.toUpperCase(),
      );
      const [u2, r2] = computeCheckoutAdvisoryLockKeys(USER_1, RESOURCE_1);
      const [swapped1, swapped2] = computeCheckoutAdvisoryLockKeys(RESOURCE_1, USER_1);
      const [sameInput1, sameInput2] = computeCheckoutAdvisoryLockKeys(USER_1, USER_1);

      expect(u1).toBe(u2);
      expect(r1).toBe(r2);
      expect(Number.isInteger(u1) && u1 >= -2147483648 && u1 <= 2147483647).toBe(true);
      expect(Number.isInteger(r1) && r1 >= -2147483648 && r1 <= 2147483647).toBe(true);
      expect(u1).not.toBe(swapped1);
      expect(r1).not.toBe(swapped2);
      expect(sameInput1).not.toBe(sameInput2);
    });

    it('matches canonical checkout items ignoring UUID casing and defaulted quantity=1', () => {
      expect(
        canonicalCheckoutItemsMatch(
          [{ offerId: OFFER_1.toUpperCase(), quantity: 1 }],
          [{ offerId: OFFER_1 }],
        ),
      ).toBe(true);
      expect(
        canonicalCheckoutItemsMatch(
          [{ offerId: OFFER_1, quantity: 1 }],
          [{ offerId: OFFER_2, quantity: 1 }],
        ),
      ).toBe(false);
    });

    it('classifies dispatch failures conservatively without inferring rejection from HTTP status codes', () => {
      expect(classifyDispatchFailure(new MpesaPhoneValidationError())).toBe('PRE_INVOCATION_FAILURE');
      expect(classifyDispatchFailure(new MpesaAmountPrecisionError())).toBe('PRE_INVOCATION_FAILURE');
      expect(
        classifyDispatchFailure(
          Object.assign(new MpesaProviderError('Explicit rejection'), {
            safaricomRejectionConfirmed: true,
            safaricomResponseCode: '400.002.02',
          }),
        ),
      ).toBe('EXPLICIT_PROVIDER_REJECTION');
      expect(
        classifyDispatchFailure(new MpesaProviderError('Daraja returned HTTP 400 Bad Request')),
      ).toBe('UNCERTAIN_DISPATCH');
      expect(classifyDispatchFailure(new Error('ETIMEDOUT socket hang up'))).toBe(
        'UNCERTAIN_DISPATCH',
      );
    });
  });

  describe('3. CommerceService.createOrder (10-Step Concurrency & Idempotency Flow)', () => {
    const noopFinance = {
      recordOrderEarnings: vi.fn().mockResolvedValue(undefined),
    } as unknown as ContributorFinanceService;

    it('rejects empty items, multiple items, and quantity !== 1 before touching DB', async () => {
      const mock = createScriptedMockDb([]);
      const service = new CommerceService({
        db: mock.db,
        contributorFinanceService: noopFinance,
      });

      await expect(service.createOrder(USER_1, { items: [] })).rejects.toThrow(OfferNotValidError);
      await expect(
        service.createOrder(USER_1, {
          items: [
            { offerId: OFFER_1, quantity: 1 },
            { offerId: OFFER_2, quantity: 1 },
          ],
        }),
      ).rejects.toThrow(SingleItemCheckoutError);
      await expect(
        service.createOrder(USER_1, { items: [{ offerId: OFFER_1, quantity: 2 }] }),
      ).rejects.toThrow(SingleItemCheckoutError);
      expect(mock.operations).toEqual([]);
    });

    it('returns original enriched order on pre-lock idempotency hit and throws 409 on payload mismatch', async () => {
      const orderRow = makeOrderRow();
      const itemJoin = makeOrderItemJoinRow();
      const hitMock = createScriptedMockDb([
        { kind: 'select', result: [orderRow] },
        { kind: 'select', result: [itemJoin] },
        { kind: 'select', result: [itemJoin] },
        { kind: 'select', result: [] },
      ]);

      const service = new CommerceService({
        db: hitMock.db,
        contributorFinanceService: noopFinance,
      });

      const returned = await service.createOrder(USER_1, {
        items: [{ offerId: OFFER_1, quantity: 1 }],
        idempotencyKey: 'idem-1',
      });
      expect(returned.id).toBe(ORDER_1);
      expect(returned.recoveryStatus).toBe('READY_TO_PAY');
      expect(returned.canRetryPayment).toBe(true);
      expect(returned.resourceId).toBe(RESOURCE_1);
      expect(hitMock.operations).not.toContain('tx.begin');

      const conflictMock = createScriptedMockDb([
        { kind: 'select', result: [orderRow] },
        { kind: 'select', result: [itemJoin] },
      ]);
      const conflictService = new CommerceService({
        db: conflictMock.db,
        contributorFinanceService: noopFinance,
      });

      await expect(
        conflictService.createOrder(USER_1, {
          items: [{ offerId: OFFER_2, quantity: 1 }],
          idempotencyKey: 'idem-1',
        }),
      ).rejects.toThrow(IdempotencyKeyConflictError);
    });

    it('acquires advisory lock, rechecks idempotency in-tx, retires expired entitlements, checks active & open orders, and creates snapshot', async () => {
      const orderRow = makeOrderRow();
      const offerRow = makeOfferRow();
      const productRow = makeProductRow();
      const itemJoin = makeOrderItemJoinRow();

      const mock = createScriptedMockDb([
        // Pre-lock idempotency miss
        { kind: 'select', result: [] },
        // Resolve offer + product before tx
        { kind: 'select', result: [offerRow] },
        { kind: 'select', result: [productRow] },
        // Inside tx:
        // Step 5: pg_advisory_xact_lock
        { kind: 'execute', result: { rows: [] } },
        // Step 6: in-tx idempotency recheck miss
        { kind: 'select', result: [] },
        // Step 7: retire expired ACTIVE non-revoked entitlements, then check active entitlement
        { kind: 'update', result: [] },
        { kind: 'select', result: [] },
        // Step 8: check open order
        { kind: 'select', result: [] },
        // Step 9: txOffer, txProduct, selectAuthoritativeOfferForResource
        { kind: 'select', result: [offerRow] },
        { kind: 'select', result: [productRow] },
        { kind: 'select', result: [makeCandidate()] },
        // Step 10: insert order + insert orderItem
        { kind: 'insert', result: [orderRow] },
        { kind: 'insert', result: [] },
        // Post-tx buildEnrichedOrderDto: getOrderItems + payments
        { kind: 'select', result: [itemJoin] },
        { kind: 'select', result: [] },
      ]);

      const service = new CommerceService({
        db: mock.db,
        contributorFinanceService: noopFinance,
      });

      const created = await service.createOrder(USER_1, {
        items: [{ offerId: OFFER_1, quantity: 1 }],
        idempotencyKey: 'idem-1',
      });

      expect(created.id).toBe(ORDER_1);
      expect(created.totalMinor).toBe('20000');
      expect(created.items?.[0]?.resourceSlug).toBe('grade-10-math-revision');
      expect(mock.remainingSteps()).toBe(0);

      const lockIdx = mock.operations.indexOf('execute');
      const txBeginIdx = mock.operations.indexOf('tx.begin');
      const insertIdx = mock.operations.indexOf('insert.values.returning');
      expect(txBeginIdx).toBeGreaterThan(-1);
      expect(lockIdx).toBe(txBeginIdx + 1);
      expect(insertIdx).toBeGreaterThan(lockIdx);
    });

    it('handles in-tx idempotency race match, AlreadyEntitledError, OpenOrderExistsError, and superseded offer error', async () => {
      const orderRow = makeOrderRow();
      const offerRow = makeOfferRow();
      const productRow = makeProductRow();
      const itemJoin = makeOrderItemJoinRow();

      // 1. In-tx idempotency hit after acquiring advisory lock
      const inTxHitMock = createScriptedMockDb([
        { kind: 'select', result: [] }, // pre-lock miss
        { kind: 'select', result: [offerRow] },
        { kind: 'select', result: [productRow] },
        { kind: 'execute', result: { rows: [] } },
        { kind: 'select', result: [orderRow] }, // in-tx hit
        { kind: 'select', result: [itemJoin] },
        { kind: 'select', result: [itemJoin] }, // buildEnrichedOrderDto
        { kind: 'select', result: [] },
      ]);
      const inTxService = new CommerceService({
        db: inTxHitMock.db,
        contributorFinanceService: noopFinance,
      });
      const res = await inTxService.createOrder(USER_1, {
        items: [{ offerId: OFFER_1, quantity: 1 }],
        idempotencyKey: 'idem-1',
      });
      expect(res.id).toBe(ORDER_1);

      // 2. Active entitlement -> 409 ALREADY_ENTITLED
      const entitledMock = createScriptedMockDb([
        { kind: 'select', result: [offerRow] },
        { kind: 'select', result: [productRow] },
        { kind: 'execute', result: { rows: [] } },
        { kind: 'update', result: [] },
        { kind: 'select', result: [{ id: 'ent-1' }] },
      ]);
      await expect(
        new CommerceService({
          db: entitledMock.db,
          contributorFinanceService: noopFinance,
        }).createOrder(USER_1, { items: [{ offerId: OFFER_1 }] }),
      ).rejects.toThrow(AlreadyEntitledError);

      // 3. Existing open order -> 409 OPEN_ORDER_EXISTS
      const openOrderMock = createScriptedMockDb([
        { kind: 'select', result: [offerRow] },
        { kind: 'select', result: [productRow] },
        { kind: 'execute', result: { rows: [] } },
        { kind: 'update', result: [] },
        { kind: 'select', result: [] },
        { kind: 'select', result: [{ id: 'open-order-1' }] },
      ]);
      await expect(
        new CommerceService({
          db: openOrderMock.db,
          contributorFinanceService: noopFinance,
        }).createOrder(USER_1, { items: [{ offerId: OFFER_1 }] }),
      ).rejects.toThrow(OpenOrderExistsError);

      // 4. Superseded offer -> OfferNotValidError
      const supersededMock = createScriptedMockDb([
        { kind: 'select', result: [offerRow] },
        { kind: 'select', result: [productRow] },
        { kind: 'execute', result: { rows: [] } },
        { kind: 'update', result: [] },
        { kind: 'select', result: [] },
        { kind: 'select', result: [] },
        { kind: 'select', result: [offerRow] },
        { kind: 'select', result: [productRow] },
        { kind: 'select', result: [makeCandidate({ offerId: OFFER_2 })] },
      ]);
      await expect(
        new CommerceService({
          db: supersededMock.db,
          contributorFinanceService: noopFinance,
        }).createOrder(USER_1, { items: [{ offerId: OFFER_1 }] }),
      ).rejects.toThrow(OfferNotValidError);
    });
  });

  describe('4. CommerceService.initiatePayment (Two-Phase Reservation & Fail-Closed Handling)', () => {
    const noopFinance = {
      recordOrderEarnings: vi.fn().mockResolvedValue(undefined),
    } as unknown as ContributorFinanceService;

    it('reserves PENDING in Phase A, dispatches outside DB lock preserving order totalMinor, transitions to PROCESSING, and redacts providerReference', async () => {
      const orderRow = makeOrderRow({ totalMinor: 20000n, status: 'PENDING' });
      const processingOrder = makeOrderRow({ totalMinor: 20000n, status: 'PROCESSING' });
      const pendingPayment = makePaymentRow({ status: 'PENDING', providerReference: null });
      const processingPayment = makePaymentRow({
        status: 'PROCESSING',
        providerReference: 'ws_CO_SECRET_123',
        providerMerchantRequestId: 'MR-SECRET-123',
        initiatedPhoneHash: 'hash-secret',
        providerPayload: { secretInternal: true },
      });
      const itemJoin = makeOrderItemJoinRow();

      const mock = createScriptedMockDb([
        // Phase A tx
        { kind: 'select', result: [orderRow] },
        { kind: 'select', result: [] },
        { kind: 'update', result: [] },
        { kind: 'insert', result: [pendingPayment] },
        // Phase C tx
        { kind: 'select', result: [processingOrder] },
        { kind: 'select', result: [pendingPayment] },
        { kind: 'update', result: [processingOrder] },
        { kind: 'update', result: [processingPayment] },
        // buildEnrichedOrderDto
        { kind: 'select', result: [itemJoin] },
        { kind: 'select', result: [processingPayment] },
      ]);

      const mockProvider: PaymentProvider = {
        providerCode: 'MPESA',
        createPayment: vi.fn(async (input) => {
          // Assert Phase A tx committed BEFORE external provider call runs
          expect(mock.operations).toContain('tx.commit');
          expect(input.amountMinor).toBe(20000n);
          return {
            providerCode: 'MPESA',
            providerReference: 'ws_CO_SECRET_123',
            providerMerchantRequestId: 'MR-SECRET-123',
            initiatedPhoneHash: 'hash-secret',
            status: 'PROCESSING',
            payload: { secretInternal: true },
          } as any;
        }),
        verifyPayment: vi.fn(),
      };

      const service = new CommerceService({
        db: mock.db,
        paymentProvider: mockProvider,
        contributorFinanceService: noopFinance,
      });

      const res = await service.initiatePayment(USER_1, ORDER_1, 'MPESA', {
        phoneNumber: '0712345678',
      });

      expect(res.payment.status).toBe('PROCESSING');
      expect(res.payment.providerReference).toBeNull();
      expect((res.payment as any).providerMerchantRequestId).toBeUndefined();
      expect((res.payment as any).initiatedPhoneHash).toBeUndefined();
      expect((res.payment as any).callbackReceiptCandidate).toBeUndefined();
      expect((res.payment as any).providerPayload).toBeUndefined();
      expect(res.order.recoveryStatus).toBe('PAYMENT_PROCESSING');
      expect(res.order.canRetryPayment).toBe(false);
      expect(res.order.latestPayment?.providerReference).toBeNull();
      expect(mock.remainingSteps()).toBe(0);
    });

    it('marks reservation FAILED on proven pre-invocation error and on explicit Safaricom rejection', async () => {
      const orderRow = makeOrderRow({ status: 'PENDING' });
      const processingOrder = makeOrderRow({ status: 'PROCESSING' });
      const pendingPayment = makePaymentRow({ status: 'PENDING' });

      for (const thrown of [
        new MpesaPhoneValidationError('Invalid Kenyan mobile number'),
        Object.assign(new MpesaProviderError('Explicitly rejected by Safaricom'), {
          dispatchFailureKind: 'EXPLICIT_PROVIDER_REJECTION',
        }),
      ]) {
        let paymentUpdateSet: Record<string, unknown> | undefined;
        let orderUpdateSet: Record<string, unknown> | undefined;

        const mock = createScriptedMockDb([
          // Phase A tx
          { kind: 'select', result: [orderRow] },
          { kind: 'select', result: [] },
          { kind: 'update', result: [] },
          { kind: 'insert', result: [pendingPayment] },
          // Phase B failure cleanup tx
          { kind: 'select', result: [processingOrder] },
          { kind: 'select', result: [pendingPayment] },
          {
            kind: 'update',
            onCall: ({ payload }) => {
              paymentUpdateSet = payload as Record<string, unknown>;
              return [];
            },
          },
          { kind: 'select', result: [] },
          {
            kind: 'update',
            onCall: ({ payload }) => {
              orderUpdateSet = payload as Record<string, unknown>;
              return [];
            },
          },
        ]);

        const provider: PaymentProvider = {
          providerCode: 'MPESA',
          createPayment: vi.fn().mockRejectedValue(thrown),
          verifyPayment: vi.fn(),
        };

        const service = new CommerceService({
          db: mock.db,
          paymentProvider: provider,
          contributorFinanceService: noopFinance,
        });

        await expect(service.initiatePayment(USER_1, ORDER_1, 'MPESA')).rejects.toThrow(
          thrown.message,
        );
        expect(paymentUpdateSet?.status).toBe('FAILED');
        expect(orderUpdateSet?.status).toBe('FAILED');
        expect(mock.remainingSteps()).toBe(0);
      }
    });

    it('leaves PENDING reservation fail-closed on uncertain dispatch timeout and blocks concurrent retry with 409', async () => {
      const orderRow = makeOrderRow({ status: 'PENDING' });
      const processingOrder = makeOrderRow({ status: 'PROCESSING' });
      const pendingPayment = makePaymentRow({ status: 'PENDING', providerReference: null });

      const mock = createScriptedMockDb([
        // Attempt 1: Phase A tx succeeds, Phase B times out -> NO cleanup tx
        { kind: 'select', result: [orderRow] },
        { kind: 'select', result: [] },
        { kind: 'update', result: [] },
        { kind: 'insert', result: [pendingPayment] },
        // Attempt 2: Phase A sees active PENDING sibling -> throws 409
        { kind: 'select', result: [processingOrder] },
        { kind: 'select', result: [{ id: PAYMENT_1 }] },
      ]);

      const provider: PaymentProvider = {
        providerCode: 'MPESA',
        createPayment: vi.fn().mockRejectedValue(new MpesaProviderError('HTTP 504 Gateway Timeout')),
        verifyPayment: vi.fn(),
      };

      const service = new CommerceService({
        db: mock.db,
        paymentProvider: provider,
        contributorFinanceService: noopFinance,
      });

      await expect(service.initiatePayment(USER_1, ORDER_1, 'MPESA')).rejects.toThrow(
        MpesaProviderError,
      );
      await expect(service.initiatePayment(USER_1, ORDER_1, 'MPESA')).rejects.toThrow(
        OrderPaymentInProgressError,
      );
      expect(mock.remainingSteps()).toBe(0);
    });
  });

  describe('5. Settlement Entitlement Retirement & Stranded PENDING Safeguards', () => {
    it('retires expired ACTIVE non-revoked entitlements inside settleVerifiedPaymentInTx before inserting replacement grant', async () => {
      const orderRow = makeOrderRow({ status: 'PROCESSING' });
      const completedOrder = makeOrderRow({ status: 'COMPLETED' });
      const simPayment = makePaymentRow({
        providerCode: 'SIMULATION',
        status: 'PENDING',
        amountMinor: 20000n,
      });
      const completedPayment = makePaymentRow({
        providerCode: 'SIMULATION',
        status: 'COMPLETED',
        amountMinor: 20000n,
      });
      const itemJoin = makeOrderItemJoinRow();

      let retiredEntitlementSet: Record<string, unknown> | undefined;
      const financeSpy = {
        recordOrderEarnings: vi.fn().mockResolvedValue(undefined),
      } as unknown as ContributorFinanceService;

      const mock = createScriptedMockDb([
        // lookupPayment
        {
          kind: 'select',
          result: [{ id: PAYMENT_1, orderId: ORDER_1, providerCode: 'SIMULATION' }],
        },
        // tx: lock order -> lock payment
        { kind: 'select', result: [orderRow] },
        { kind: 'select', result: [simPayment] },
        // settleVerifiedPaymentInTx: update payment -> update order -> select orderItems
        { kind: 'update', result: [completedPayment] },
        { kind: 'update', result: [completedOrder] },
        { kind: 'select', result: [{ item: itemJoin.item, product: itemJoin.product }] },
        // Retire expired ACTIVE non-revoked entitlements -> insert replacement ACTIVE entitlement
        {
          kind: 'update',
          onCall: ({ payload }) => {
            retiredEntitlementSet = payload as Record<string, unknown>;
            return [];
          },
        },
        { kind: 'insert', result: [{ id: 'new-ent-1' }] },
        // buildEnrichedOrderDto
        { kind: 'select', result: [itemJoin] },
        { kind: 'select', result: [completedPayment] },
      ]);

      const service = new CommerceService({
        db: mock.db,
        allowSimulation: true,
        nodeEnv: 'test',
        contributorFinanceService: financeSpy,
      });

      const res = await service.processPaymentSuccess({
        paymentId: PAYMENT_1,
        providerTransactionId: 'SIM-123',
      });

      expect(retiredEntitlementSet?.status).toBe('EXPIRED');
      expect(res.entitlementsGranted).toBe(1);
      expect(res.order.recoveryStatus).toBe('COMPLETED');
      expect(res.payment.providerReference).toBeNull();
      expect(mock.remainingSteps()).toBe(0);
    });

    it('keeps stranded PENDING reservations excluded from manual resolve and requeue without providerReference', async () => {
      const orderRow = makeOrderRow({ status: 'PROCESSING' });
      const strandedPending = makePaymentRow({
        providerCode: 'MPESA',
        status: 'PENDING',
        providerReference: null,
      });

      // resolvePaymentReconciliation rejects PENDING
      const resolveMock = createScriptedMockDb([
        { kind: 'select', result: [{ id: PAYMENT_1, orderId: ORDER_1 }] },
        { kind: 'select', result: [orderRow] },
        { kind: 'select', result: [strandedPending] },
      ]);
      const resolveService = new CommerceService({ db: resolveMock.db });
      await expect(
        resolveService.resolvePaymentReconciliation({
          paymentId: PAYMENT_1,
          outcome: 'MARK_FAILED',
          reason: 'Attempting manual override on stranded reservation',
          actorUserId: ADMIN_1,
        }),
      ).rejects.toThrow(InvalidStateTransitionError);

      // requeuePaymentVerification rejects when providerReference is null
      const requeueMock = createScriptedMockDb([
        { kind: 'select', result: [{ id: PAYMENT_1, orderId: ORDER_1 }] },
        { kind: 'select', result: [orderRow] },
        { kind: 'select', result: [strandedPending] },
      ]);
      const requeueService = new CommerceService({ db: requeueMock.db });
      await expect(requeueService.requeuePaymentVerification(PAYMENT_1)).rejects.toThrow(
        InvalidStateTransitionError,
      );
    });
  });

  describe('6. Commerce Route Contracts (buildApp mocked injection)', () => {
    const csrfSecret = 'stage1-test-csrf-secret-key-at-least-32-chars';
    const sessionToken = 'stage1-test-session-token';
    const subjectBinding = `auth:${crypto.createHash('sha256').update(sessionToken).digest('hex')}`;

    function authHeaders() {
      const csrfToken = mintCsrfToken(subjectBinding, csrfSecret);
      return {
        cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
        origin: 'http://localhost:3000',
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
      };
    }

    it('enforces single-item quantity === 1 validation and 409 error mappings on POST /api/v1/checkout', async () => {
      const mockCommerceService = {
        isSimulationEnabled: () => false,
        createOrder: vi
          .fn()
          .mockRejectedValueOnce(new IdempotencyKeyConflictError())
          .mockRejectedValueOnce(new OpenOrderExistsError())
          .mockRejectedValueOnce(new AlreadyEntitledError()),
      } as unknown as CommerceService;

      const mockAuthService = {
        validateSession: vi.fn().mockResolvedValue({
          user: { id: USER_1, email: 'learner@test.ke', status: 'ACTIVE' },
          session: { id: 'sess-1', userId: USER_1 },
        }),
      } as unknown as AuthService;

      const app = buildApp({
        corsAllowedOriginsOverride: ['http://localhost:3000'],
        csrfSecretOverride: csrfSecret,
        services: {
          commerceService: mockCommerceService,
          authService: mockAuthService,
        },
      });

      const qtyTwoRes = await app.inject({
        method: 'POST',
        url: '/api/v1/checkout',
        headers: authHeaders(),
        payload: { items: [{ offerId: OFFER_1, quantity: 2 }] },
      });
      expect(qtyTwoRes.statusCode).toBe(400);
      expect(qtyTwoRes.json().error.code).toBe('VALIDATION_ERROR');

      const multiItemRes = await app.inject({
        method: 'POST',
        url: '/api/v1/checkout',
        headers: authHeaders(),
        payload: {
          items: [
            { offerId: OFFER_1, quantity: 1 },
            { offerId: OFFER_2, quantity: 1 },
          ],
        },
      });
      expect(multiItemRes.statusCode).toBe(400);
      expect(multiItemRes.json().error.code).toBe('VALIDATION_ERROR');

      for (const expectedCode of [
        'IDEMPOTENCY_KEY_CONFLICT',
        'OPEN_ORDER_EXISTS',
        'ALREADY_ENTITLED',
      ]) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/checkout',
          headers: authHeaders(),
          payload: { items: [{ offerId: OFFER_1, quantity: 1 }] },
        });
        expect(res.statusCode).toBe(409);
        expect(res.json().error.code).toBe(expectedCode);
      }

      await app.close();
    });

    it('excludes PENDING from reconciliation-queue status query parameter', async () => {
      const mockCommerceService = {
        isSimulationEnabled: () => false,
        listReconciliationQueue: vi.fn().mockResolvedValue([]),
      } as unknown as CommerceService;

      const mockAuthService = {
        validateSession: vi.fn().mockResolvedValue({
          user: { id: ADMIN_1, email: 'admin@test.ke', status: 'ACTIVE' },
          session: { id: 'sess-admin', userId: ADMIN_1 },
        }),
      } as unknown as AuthService;

      const mockRbacService = {
        hasPermission: vi.fn().mockResolvedValue(true),
        getUserRoles: vi.fn().mockResolvedValue([
          { roleSlug: 'system_admin', scopeType: null, scopeId: null },
        ]),
      } as unknown as RbacService;

      const app = buildApp({
        corsAllowedOriginsOverride: ['http://localhost:3000'],
        csrfSecretOverride: csrfSecret,
        services: {
          commerceService: mockCommerceService,
          authService: mockAuthService,
          rbacService: mockRbacService,
        },
      });

      const pendingRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/commerce/payments/reconciliation-queue?status=PENDING',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
      });
      expect(pendingRes.statusCode).toBe(400);
      expect(pendingRes.json().error.code).toBe('VALIDATION_ERROR');

      const validRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/commerce/payments/reconciliation-queue?status=RECONCILIATION_REQUIRED',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
      });
      expect(validRes.statusCode).toBe(200);
      expect(validRes.json().data).toEqual([]);

      await app.close();
    });
  });
});
