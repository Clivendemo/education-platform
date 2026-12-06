import crypto from 'node:crypto';
import { eq, and, sql, isNull, isNotNull, gt, lte, or, inArray, desc, asc } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { db as defaultDb } from '../../db/index.js';
import * as schemas from '../../db/schemas.js';
import {
  products,
  offers,
  orders,
  orderItems,
  payments,
  entitlements,
} from '../../db/schema/commerce.js';
import { resources } from '../../db/schema/resource.js';
import type { PaymentProvider } from './payment-provider.interface.js';
import { SimulationPaymentProvider } from './simulation-payment-provider.js';
import {
  MpesaPaymentProvider,
  type MpesaInitiationResult,
} from './mpesa/mpesa-payment-provider.js';
import type {
  DarajaStkQueryResult,
  NormalizedMpesaCallback,
} from './mpesa/mpesa.types.js';
import {
  type ContributorFinanceService,
  defaultContributorFinanceService,
} from '../contributor-finance.service.js';
import { env } from '../../config/env.js';
import {
  defaultNotificationService,
  type NotificationService,
} from '../notification.service.js';
import { scrubSensitiveString } from '../../utils/log-redactor.js';
import {
  isWholeKesPurchasablePriceMinor,
  selectAuthoritativeOfferForResource,
} from './resource-pricing.js';
import { MpesaAmountPrecisionError } from './money.util.js';
import {
  type ProductDto,
  type OfferDto,
  type OrderDto,
  type OrderItemDto,
  type OrderRecoveryStatus,
  type PaymentDto,
  type AdminPaymentDto,
  type EntitlementDto,
  type CreateOrderInput,
  type CreateOrderItemInput,
  type ReceiptVerificationSource,
  type ResolveReconciliationInput,
  ProductNotFoundError,
  OfferNotFoundError,
  OfferNotValidError,
  ProductTypeNotSupportedError,
  OrderNotFoundError,
  PaymentNotFoundError,
  UnauthorizedCommerceAccessError,
  InvalidStateTransitionError,
  OrderPaymentInProgressError,
  SimulationDisabledError,
  PaymentAmountMismatchError,
  DuplicatePaymentReferenceError,
  PaymentProviderNotFoundError,
  MpesaPhoneValidationError,
  SingleItemCheckoutError,
  IdempotencyKeyConflictError,
  OpenOrderExistsError,
  AlreadyEntitledError,
} from './commerce.interface.js';

export type ProviderDispatchFailureKind =
  | 'PRE_INVOCATION_FAILURE'
  | 'EXPLICIT_PROVIDER_REJECTION'
  | 'UNCERTAIN_DISPATCH';

/**
 * Derives two deterministic signed 32-bit advisory lock keys for `pg_advisory_xact_lock`
 * using domain-separated SHA-256 hashes over normalized user and resource UUIDs.
 */
export function computeCheckoutAdvisoryLockKeys(
  userId: string,
  resourceId: string,
): [number, number] {
  const normUser = userId.trim().toLowerCase();
  const normResource = resourceId.trim().toLowerCase();
  const userHash = crypto
    .createHash('sha256')
    .update(`elimupin:commerce:checkout:user:${normUser}`)
    .digest()
    .readInt32BE(0);
  const resourceHash = crypto
    .createHash('sha256')
    .update(`elimupin:commerce:checkout:resource:${normResource}`)
    .digest()
    .readInt32BE(0);
  return [userHash, resourceHash];
}

export function canonicalCheckoutItemsMatch(
  existingItems: ReadonlyArray<{ offerId: string; quantity: number }>,
  inputItems: ReadonlyArray<CreateOrderItemInput>,
): boolean {
  if (existingItems.length !== inputItems.length) {
    return false;
  }
  for (let i = 0; i < existingItems.length; i++) {
    const existing = existingItems[i];
    const incoming = inputItems[i];
    const incomingQty = incoming.quantity ?? 1;
    if (
      existing.offerId.toLowerCase() !== incoming.offerId.trim().toLowerCase() ||
      existing.quantity !== incomingQty
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Classifies STK initiation failures strictly from actual provider execution evidence.
 * Never infers definite Safaricom rejection from broad HTTP status codes alone.
 */
export function classifyDispatchFailure(error: unknown): ProviderDispatchFailureKind {
  if (
    error instanceof MpesaPhoneValidationError ||
    error instanceof MpesaAmountPrecisionError
  ) {
    return 'PRE_INVOCATION_FAILURE';
  }

  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    if (record.dispatchFailureKind === 'PRE_INVOCATION_FAILURE') {
      return 'PRE_INVOCATION_FAILURE';
    }
    if (
      record.dispatchFailureKind === 'EXPLICIT_PROVIDER_REJECTION' ||
      (record.safaricomRejectionConfirmed === true &&
        typeof record.safaricomResponseCode === 'string' &&
        record.safaricomResponseCode !== '0')
    ) {
      return 'EXPLICIT_PROVIDER_REJECTION';
    }
  }

  return 'UNCERTAIN_DISPATCH';
}

export const INITIAL_MPESA_VERIFICATION_DELAY_MS = 45_000;
export const MAX_MPESA_VERIFICATION_ATTEMPTS = 10;

export function computeNextMpesaVerificationAt(
  attemptsCompleted: number,
  now: Date = new Date(),
): Date {
  // Deterministic bounded exponential backoff: 15s, 30s, 60s, 120s, 240s, capped at 300s
  const baseSec = Math.min(300, 15 * Math.pow(2, Math.max(0, attemptsCompleted - 1)));
  return new Date(now.getTime() + baseSec * 1000);
}

export interface CommerceServiceOptions {
  db?: NodePgDatabase<typeof schemas>;
  paymentProvider?: PaymentProvider;
  paymentProviders?: Map<string, PaymentProvider> | Record<string, PaymentProvider>;
  contributorFinanceService?: ContributorFinanceService;
  notificationService?: NotificationService;
  allowSimulation?: boolean;
  nodeEnv?: 'development' | 'test' | 'production';
}

export class CommerceService {
  private readonly db: NodePgDatabase<typeof schemas>;
  private readonly contributorFinanceService: ContributorFinanceService;
  private readonly notificationService: NotificationService;
  private readonly providers: Map<string, PaymentProvider> = new Map();
  private readonly simulationEnabled: boolean;
  private readonly effectiveNodeEnv: 'development' | 'test' | 'production';
  private readonly defaultProviderCode: string;

  constructor(options: CommerceServiceOptions = {}) {
    this.db = options.db ?? defaultDb;
    this.contributorFinanceService =
      options.contributorFinanceService ?? defaultContributorFinanceService;
    this.notificationService =
      options.notificationService ?? defaultNotificationService;
    this.effectiveNodeEnv = options.nodeEnv ?? env.NODE_ENV;

    // W1-AC-03: Simulation is strictly banned in production regardless of options
    if (this.effectiveNodeEnv === 'production') {
      if (
        options.allowSimulation === true ||
        options.paymentProvider?.providerCode.toUpperCase() === 'SIMULATION'
      ) {
        throw new SimulationDisabledError(
          'SimulationPaymentProvider cannot be enabled or registered in production.',
        );
      }
      this.simulationEnabled = false;
    } else {
      const explicitSimProvider =
        options.paymentProvider?.providerCode.toUpperCase() === 'SIMULATION';
      this.simulationEnabled =
        options.allowSimulation ?? (explicitSimProvider ? true : env.ALLOW_PAYMENT_SIMULATION);
    }

    this.defaultProviderCode = options.paymentProvider
      ? options.paymentProvider.providerCode.toUpperCase()
      : 'MPESA';

    if (options.paymentProvider) {
      if (
        this.effectiveNodeEnv === 'production' &&
        options.paymentProvider.providerCode.toUpperCase() === 'SIMULATION'
      ) {
        throw new SimulationDisabledError(
          'SimulationPaymentProvider cannot be registered in production.',
        );
      }
      this.registerProvider(options.paymentProvider);
    } else if (this.simulationEnabled) {
      this.registerProvider(new SimulationPaymentProvider());
    }

    // Register additional providers if provided in options
    if (options.paymentProviders) {
      const entries =
        options.paymentProviders instanceof Map
          ? Array.from(options.paymentProviders.entries())
          : Object.entries(options.paymentProviders);

      for (const [code, p] of entries) {
        if (
          this.effectiveNodeEnv === 'production' &&
          (code.toUpperCase() === 'SIMULATION' ||
            p.providerCode.toUpperCase() === 'SIMULATION')
        ) {
          throw new SimulationDisabledError(
            'SimulationPaymentProvider cannot be registered in production.',
          );
        }
        this.providers.set(code.toUpperCase(), p);
      }
    }

    // Auto-register M-Pesa provider if configured and not overridden
    if (
      !this.providers.has('MPESA') &&
      env.MPESA_CONSUMER_KEY &&
      env.MPESA_CONSUMER_SECRET
    ) {
      try {
        this.registerProvider(
          new MpesaPaymentProvider({
            config: {
              environment: env.MPESA_ENVIRONMENT,
              consumerKey: env.MPESA_CONSUMER_KEY,
              consumerSecret: env.MPESA_CONSUMER_SECRET,
              shortcode: env.MPESA_SHORTCODE || '174379',
              passkey: env.MPESA_PASSKEY || '',
              callbackUrl: env.MPESA_CALLBACK_URL || '',
            },
          }),
        );
      } catch {
        // Ignored if configuration is incomplete
      }
    }
  }

  isSimulationEnabled(): boolean {
    return this.simulationEnabled && this.effectiveNodeEnv !== 'production';
  }

  /**
   * Registers a payment provider.
   */
  registerProvider(provider: PaymentProvider): void {
    const code = provider.providerCode.toUpperCase();
    if (this.effectiveNodeEnv === 'production' && code === 'SIMULATION') {
      throw new SimulationDisabledError(
        'SimulationPaymentProvider cannot be registered in production.',
      );
    }
    this.providers.set(code, provider);
  }

  /**
   * Retrieves a registered payment provider by its code.
   */
  getPaymentProvider(providerCode: string): PaymentProvider {
    const code = providerCode.toUpperCase();
    if (code === 'SIMULATION' && !this.isSimulationEnabled()) {
      throw new SimulationDisabledError('Payment simulation provider is disabled');
    }
    const provider = this.providers.get(code);
    if (!provider) {
      throw new PaymentProviderNotFoundError(
        `Payment provider "${providerCode}" is not registered or supported`,
      );
    }
    return provider;
  }

  /**
   * Creates a product representing a purchasable offering.
   */
  async createProduct(input: {
    name: string;
    productType: 'RESOURCE' | 'BUNDLE';
    resourceId?: string | null;
    bundleId?: string | null;
    status?: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
  }): Promise<ProductDto> {
    if (input.productType === 'RESOURCE' && !input.resourceId) {
      throw new ProductTypeNotSupportedError('Resource product requires resourceId');
    }

    const [created] = await this.db
      .insert(products)
      .values({
        name: input.name,
        productType: input.productType,
        resourceId: input.resourceId ?? null,
        bundleId: input.bundleId ?? null,
        status: input.status ?? 'ACTIVE',
      })
      .returning();

    return this.mapProduct(created);
  }

  /**
   * Creates an offer attached to a product in KES minor units.
   */
  async createOffer(input: {
    productId: string;
    priceMinor: bigint;
    currencyCode?: 'KES';
    commercialStatus?: 'ACTIVE' | 'INACTIVE';
    startsAt?: Date | null;
    endsAt?: Date | null;
  }): Promise<OfferDto> {
    const [p] = await this.db
      .select()
      .from(products)
      .where(eq(products.id, input.productId))
      .limit(1);

    if (!p) {
      throw new ProductNotFoundError();
    }

    const [created] = await this.db
      .insert(offers)
      .values({
        productId: input.productId,
        priceMinor: input.priceMinor,
        currencyCode: input.currencyCode ?? 'KES',
        commercialStatus: input.commercialStatus ?? 'ACTIVE',
        startsAt: input.startsAt ?? null,
        endsAt: input.endsAt ?? null,
      })
      .returning();

    return this.mapOffer(created);
  }

  /**
   * Retrieves active products that have currently valid offers.
   */
  async getActiveProducts(): Promise<ProductDto[]> {
    const now = new Date();

    const activeProductRows = await this.db
      .select()
      .from(products)
      .where(eq(products.status, 'ACTIVE'));

    if (activeProductRows.length === 0) {
      return [];
    }

    const productIds = activeProductRows.map((p) => p.id);

    const activeOffers = await this.db
      .select()
      .from(offers)
      .where(
        and(
          inArray(offers.productId, productIds),
          eq(offers.commercialStatus, 'ACTIVE'),
          or(isNull(offers.startsAt), lte(offers.startsAt, now)),
          or(isNull(offers.endsAt), gt(offers.endsAt, now)),
        ),
      );

    const offersByProduct = new Map<string, typeof activeOffers>();
    for (const off of activeOffers) {
      const list = offersByProduct.get(off.productId) || [];
      list.push(off);
      offersByProduct.set(off.productId, list);
    }

    return activeProductRows.map((p) => ({
      ...this.mapProduct(p),
      activeOffers: (offersByProduct.get(p.id) || []).map((o) => this.mapOffer(o)),
    }));
  }

  /**
   * Retrieves a single product with its active offers.
   */
  async getProductById(productId: string): Promise<ProductDto> {
    const [p] = await this.db
      .select()
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);

    if (!p) {
      throw new ProductNotFoundError();
    }

    const now = new Date();
    const activeOffers = await this.db
      .select()
      .from(offers)
      .where(
        and(
          eq(offers.productId, p.id),
          eq(offers.commercialStatus, 'ACTIVE'),
          or(isNull(offers.startsAt), lte(offers.startsAt, now)),
          or(isNull(offers.endsAt), gt(offers.endsAt, now)),
        ),
      );

    return {
      ...this.mapProduct(p),
      activeOffers: activeOffers.map((o) => this.mapOffer(o)),
    };
  }

  /**
   * Creates an order belonging to an authenticated user following strict 10-step Stage 1 guarantees:
   * 1. Validate request structure (single item, quantity === 1).
   * 2. Lookup `(userId, idempotencyKey)` before lock.
   * 3. Compare canonical checkout payload.
   * 4. Return original order or throw `IDEMPOTENCY_KEY_CONFLICT` (`409`).
   * 5. Acquire transaction-scoped advisory lock (`pg_advisory_xact_lock`) keyed by `(userId, resourceId)`.
   * 6. Recheck idempotency `(userId, idempotencyKey)` inside the transaction.
   * 7. Retire expired `ACTIVE` non-revoked entitlements and reject active entitlement (`ALREADY_ENTITLED`, `409`).
   * 8. Reject existing open order (`OPEN_ORDER_EXISTS`, `409`).
   * 9. Verify offer eligibility & deterministic `offers.created_at DESC, offers.id DESC` selection.
   * 10. Create order + item snapshot and return enriched learner-safe OrderDto.
   */
  async createOrder(
    userId: string,
    input: CreateOrderInput,
  ): Promise<OrderDto> {
    // Step 1: Validate request structure (single-resource, quantity === 1)
    if (!input.items || input.items.length === 0) {
      throw new OfferNotValidError('Order must contain at least one item');
    }
    if (input.items.length !== 1) {
      throw new SingleItemCheckoutError(
        'Checkout supports exactly one resource item per order',
      );
    }

    const singleItem = input.items[0];
    const normalizedQty = singleItem.quantity ?? 1;
    if (!Number.isInteger(normalizedQty) || normalizedQty !== 1) {
      throw new SingleItemCheckoutError(
        'Checkout supports quantity equal to 1 per resource order',
      );
    }

    const normalizedIdempotencyKey =
      typeof input.idempotencyKey === 'string' && input.idempotencyKey.trim().length > 0
        ? input.idempotencyKey.trim()
        : undefined;

    // Steps 2-4: Pre-lock idempotency lookup + canonical payload verification
    if (normalizedIdempotencyKey) {
      const [existingOrder] = await this.db
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.userId, userId),
            eq(orders.idempotencyKey, normalizedIdempotencyKey),
          ),
        )
        .limit(1);

      if (existingOrder) {
        const existingItems = await this.getOrderItems(existingOrder.id);
        if (!canonicalCheckoutItemsMatch(existingItems, [{ offerId: singleItem.offerId, quantity: 1 }])) {
          throw new IdempotencyKeyConflictError();
        }
        return this.buildEnrichedOrderDto(existingOrder);
      }
    }

    // Resolve target resourceId before transaction-scoped advisory lock
    const [offerRow] = await this.db
      .select()
      .from(offers)
      .where(eq(offers.id, singleItem.offerId))
      .limit(1);

    if (!offerRow) {
      throw new OfferNotFoundError(`Offer ${singleItem.offerId} not found`);
    }

    const [productRow] = await this.db
      .select()
      .from(products)
      .where(eq(products.id, offerRow.productId))
      .limit(1);

    if (!productRow) {
      throw new ProductNotFoundError(`Product for offer ${offerRow.id} is unavailable`);
    }

    if (productRow.productType === 'BUNDLE' || !productRow.resourceId) {
      throw new ProductTypeNotSupportedError(
        'Bundle checkout is not supported in Prompt 18 foundation',
      );
    }

    const targetResourceId = productRow.resourceId;
    const [lockKeyUser, lockKeyResource] = computeCheckoutAdvisoryLockKeys(
      userId,
      targetResourceId,
    );

    try {
      const txResult = await this.db.transaction(async (tx) => {
        // Step 5: Acquire transaction-scoped advisory lock for (userId, resourceId)
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(${lockKeyUser}::integer, ${lockKeyResource}::integer)`,
        );

        // Step 6: Recheck idempotency inside transaction after acquiring lock
        if (normalizedIdempotencyKey) {
          const [lockedExistingOrder] = await tx
            .select()
            .from(orders)
            .where(
              and(
                eq(orders.userId, userId),
                eq(orders.idempotencyKey, normalizedIdempotencyKey),
              ),
            )
            .limit(1);

          if (lockedExistingOrder) {
            const lockedExistingItems = await this.getOrderItems(lockedExistingOrder.id, tx);
            if (
              !canonicalCheckoutItemsMatch(lockedExistingItems, [
                { offerId: singleItem.offerId, quantity: 1 },
              ])
            ) {
              throw new IdempotencyKeyConflictError();
            }
            return { order: lockedExistingOrder };
          }
        }

        const now = new Date();

        // Step 7: Retire expired ACTIVE non-revoked entitlements, then check active entitlement
        await tx
          .update(entitlements)
          .set({
            status: 'EXPIRED',
            updatedAt: now,
          })
          .where(
            and(
              eq(entitlements.userId, userId),
              eq(entitlements.resourceId, targetResourceId),
              eq(entitlements.status, 'ACTIVE'),
              isNull(entitlements.revokedAt),
              isNotNull(entitlements.endsAt),
              lte(entitlements.endsAt, now),
            ),
          );

        const [activeEntitlement] = await tx
          .select({ id: entitlements.id })
          .from(entitlements)
          .where(
            and(
              eq(entitlements.userId, userId),
              eq(entitlements.resourceId, targetResourceId),
              eq(entitlements.status, 'ACTIVE'),
              isNull(entitlements.revokedAt),
              or(isNull(entitlements.endsAt), gt(entitlements.endsAt, now)),
            ),
          )
          .limit(1);

        if (activeEntitlement) {
          throw new AlreadyEntitledError();
        }

        // Step 8: Check for existing open order for (userId, resourceId)
        const [existingOpenOrder] = await tx
          .select({ id: orders.id })
          .from(orders)
          .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
          .innerJoin(products, eq(orderItems.productId, products.id))
          .where(
            and(
              eq(orders.userId, userId),
              eq(products.resourceId, targetResourceId),
              inArray(orders.status, ['PENDING', 'PROCESSING']),
            ),
          )
          .limit(1);

        if (existingOpenOrder) {
          throw new OpenOrderExistsError();
        }

        // Step 9: Check offer & product eligibility inside transaction with deterministic selection
        const [txOffer] = await tx
          .select()
          .from(offers)
          .where(eq(offers.id, singleItem.offerId))
          .limit(1);

        if (!txOffer) {
          throw new OfferNotFoundError(`Offer ${singleItem.offerId} not found`);
        }

        const [txProduct] = await tx
          .select()
          .from(products)
          .where(eq(products.id, txOffer.productId))
          .limit(1);

        if (!txProduct || txProduct.status !== 'ACTIVE') {
          throw new ProductNotFoundError(
            `Product for offer ${txOffer.id} is unavailable`,
          );
        }

        if (txProduct.productType !== 'RESOURCE' || txProduct.resourceId !== targetResourceId) {
          throw new ProductTypeNotSupportedError(
            'Bundle checkout is not supported in Prompt 18 foundation',
          );
        }

        const isStatusActive = txOffer.commercialStatus === 'ACTIVE';
        const isStarted = !txOffer.startsAt || txOffer.startsAt <= now;
        const isNotEnded = !txOffer.endsAt || txOffer.endsAt > now;

        if (!isStatusActive || !isStarted || !isNotEnded || txOffer.currencyCode !== 'KES') {
          throw new OfferNotValidError(
            `Offer ${txOffer.id} is expired, inactive, or invalid currency`,
          );
        }

        if (!isWholeKesPurchasablePriceMinor(txOffer.priceMinor)) {
          throw new MpesaAmountPrecisionError();
        }

        const authoritativeOffer = await selectAuthoritativeOfferForResource(
          tx,
          targetResourceId,
          now,
        );
        if (!authoritativeOffer || authoritativeOffer.offerId !== txOffer.id) {
          throw new OfferNotValidError(
            `Offer ${txOffer.id} is no longer the current active offer for this resource`,
          );
        }

        // Step 10: Create order + order item snapshot
        const unitPriceMinor = txOffer.priceMinor;
        const [inserted] = await tx
          .insert(orders)
          .values({
            userId,
            currencyCode: 'KES',
            totalMinor: unitPriceMinor,
            status: 'PENDING',
            idempotencyKey: normalizedIdempotencyKey ?? null,
          })
          .returning();

        await tx.insert(orderItems).values({
          orderId: inserted.id,
          productId: txProduct.id,
          offerId: txOffer.id,
          quantity: 1,
          unitPriceMinor,
          totalMinor: unitPriceMinor,
        });

        return { order: inserted };
      });

      return this.buildEnrichedOrderDto(txResult.order);
    } catch (err: any) {
      const isUniqueViolation =
        err?.code === '23505' ||
        err?.cause?.code === '23505' ||
        err?.cause?.cause?.code === '23505';
      if (isUniqueViolation && normalizedIdempotencyKey) {
        const [existingOrder] = await this.db
          .select()
          .from(orders)
          .where(
            and(
              eq(orders.userId, userId),
              eq(orders.idempotencyKey, normalizedIdempotencyKey),
            ),
          )
          .limit(1);
        if (existingOrder) {
          const existingItems = await this.getOrderItems(existingOrder.id);
          if (
            !canonicalCheckoutItemsMatch(existingItems, [
              { offerId: singleItem.offerId, quantity: 1 },
            ])
          ) {
            throw new IdempotencyKeyConflictError();
          }
          return this.buildEnrichedOrderDto(existingOrder);
        }
      }
      throw err;
    }
  }

  /**
   * Retrieves all orders belonging to an authenticated user (isolated).
   */
  async getUserOrders(userId: string): Promise<OrderDto[]> {
    const userOrders = await this.db
      .select()
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(sql`${orders.createdAt} DESC`);

    const result: OrderDto[] = [];
    for (const ord of userOrders) {
      result.push(await this.buildEnrichedOrderDto(ord));
    }

    return result;
  }

  /**
   * Retrieves a single order by ID, enforcing user ownership.
   */
  async getOrderById(userId: string, orderId: string): Promise<OrderDto> {
    const [ord] = await this.db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);

    if (!ord) {
      throw new OrderNotFoundError();
    }

    if (ord.userId !== userId) {
      throw new UnauthorizedCommerceAccessError('Cannot access another user order');
    }

    return this.buildEnrichedOrderDto(ord);
  }

  /**
   * Two-phase payment initiation with fail-closed PENDING reservation:
   * - Phase A (short DB tx, `orders` -> `payments` `FOR UPDATE`): reserves a `PENDING` payment slot (`providerReference = null`).
   * - Phase B (OUTSIDE DB locks): dispatches request to provider using preserved `lockedOrder.totalMinor`.
   * - Phase C (short DB tx, `orders` -> `payments` `FOR UPDATE`):
   *   - Accepted dispatch -> updates reserved slot `PENDING -> PROCESSING` (or `PENDING` for SIMULATION with `providerReference`).
   *   - Proven pre-invocation failure / trustworthy explicit rejection -> updates reserved slot to `FAILED`.
   *   - Uncertain dispatch (gateway error, timeout, malformed response, untyped provider error) -> leaves reservation `PENDING` fail-closed.
   */
  async initiatePayment(
    userId: string,
    orderId: string,
    providerCode?: string,
    metadata?: Record<string, unknown>,
  ): Promise<{ payment: PaymentDto; order: OrderDto }> {
    const normalizedProviderCode = (providerCode ?? this.defaultProviderCode).toUpperCase();
    const provider = this.getPaymentProvider(normalizedProviderCode);
    const nowPhaseA = new Date();

    // Phase A: Transactional PENDING reservation (`orders` FOR UPDATE -> `payments` FOR UPDATE)
    const { reservedPayment, orderTotalMinor } = await this.db.transaction(async (tx) => {
      const [lockedOrder] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for('update')
        .limit(1);

      if (!lockedOrder) {
        throw new OrderNotFoundError();
      }

      if (lockedOrder.userId !== userId) {
        throw new UnauthorizedCommerceAccessError();
      }

      if (lockedOrder.status === 'COMPLETED') {
        throw new InvalidStateTransitionError('Order is already completed');
      }

      const activeSiblings = await tx
        .select({ id: payments.id })
        .from(payments)
        .where(
          and(
            eq(payments.orderId, lockedOrder.id),
            inArray(payments.status, ['PENDING', 'PROCESSING', 'RECONCILIATION_REQUIRED']),
          ),
        )
        .for('update');

      if (activeSiblings.length > 0) {
        throw new OrderPaymentInProgressError();
      }

      await tx
        .update(orders)
        .set({
          status: 'PROCESSING',
          updatedAt: nowPhaseA,
        })
        .where(eq(orders.id, lockedOrder.id));

      const [insertedReservation] = await tx
        .insert(payments)
        .values({
          orderId: lockedOrder.id,
          providerCode: normalizedProviderCode,
          providerReference: null,
          amountMinor: lockedOrder.totalMinor,
          currencyCode: 'KES',
          status: 'PENDING',
          requestedAt: nowPhaseA,
          providerPayload: {
            reservationPhase: 'RESERVED_BEFORE_DISPATCH',
            reservedAt: nowPhaseA.toISOString(),
          },
        })
        .returning();

      return {
        reservedPayment: insertedReservation,
        orderTotalMinor: lockedOrder.totalMinor,
      };
    });

    // Phase B: External provider dispatch OUTSIDE DB locks using historical order snapshot total
    let initResult;
    try {
      initResult = await provider.createPayment({
        orderId,
        amountMinor: orderTotalMinor,
        currencyCode: 'KES',
        userId,
        metadata,
      });
    } catch (dispatchError: unknown) {
      const failureKind = classifyDispatchFailure(dispatchError);

      if (
        failureKind === 'PRE_INVOCATION_FAILURE' ||
        failureKind === 'EXPLICIT_PROVIDER_REJECTION'
      ) {
        const nowFail = new Date();
        const errMessage =
          dispatchError instanceof Error
            ? dispatchError.message.slice(0, 500)
            : 'Payment initiation failed before dispatch completion';
        const reasonPrefix =
          failureKind === 'PRE_INVOCATION_FAILURE'
            ? '[FAILED_PRE_DISPATCH]'
            : '[PROVIDER_REJECTED]';

        await this.db.transaction(async (tx) => {
          const [lockedOrder] = await tx
            .select()
            .from(orders)
            .where(eq(orders.id, orderId))
            .for('update')
            .limit(1);

          const [lockedPayment] = await tx
            .select()
            .from(payments)
            .where(eq(payments.id, reservedPayment.id))
            .for('update')
            .limit(1);

          if (lockedPayment && lockedPayment.status === 'PENDING') {
            const existingPayload =
              lockedPayment.providerPayload &&
              typeof lockedPayment.providerPayload === 'object'
                ? (lockedPayment.providerPayload as Record<string, unknown>)
                : {};

            await tx
              .update(payments)
              .set({
                status: 'FAILED',
                failedAt: nowFail,
                failureReason: `${reasonPrefix} ${errMessage}`,
                providerPayload: {
                  ...existingPayload,
                  dispatchFailureKind: failureKind,
                  failedAt: nowFail.toISOString(),
                },
                updatedAt: nowFail,
              })
              .where(eq(payments.id, lockedPayment.id));
          }

          if (lockedOrder && lockedOrder.status !== 'COMPLETED') {
            const remainingActive = await tx
              .select({ id: payments.id })
              .from(payments)
              .where(
                and(
                  eq(payments.orderId, lockedOrder.id),
                  inArray(payments.status, [
                    'PENDING',
                    'PROCESSING',
                    'RECONCILIATION_REQUIRED',
                  ]),
                ),
              );

            if (remainingActive.length === 0) {
              await tx
                .update(orders)
                .set({
                  status: 'FAILED',
                  updatedAt: nowFail,
                })
                .where(eq(orders.id, lockedOrder.id));
            }
          }
        });
      }
      // On UNCERTAIN_DISPATCH: intentionally leave reserved PENDING payment untouched & fail-closed
      throw dispatchError;
    }

    // Phase C: Persist accepted provider dispatch result inside short DB transaction
    const mpesaMeta = initResult as Partial<MpesaInitiationResult>;
    const effectiveProviderCode = initResult.providerCode || normalizedProviderCode;
    const isMpesa = effectiveProviderCode === 'MPESA';
    const nowPhaseC = new Date();

    try {
      const { paymentRecord, updatedOrderRow } = await this.db.transaction(async (tx) => {
        const [lockedOrder] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, orderId))
          .for('update')
          .limit(1);

        if (!lockedOrder) {
          throw new OrderNotFoundError();
        }

        const [lockedPayment] = await tx
          .select()
          .from(payments)
          .where(eq(payments.id, reservedPayment.id))
          .for('update')
          .limit(1);

        if (!lockedPayment) {
          throw new PaymentNotFoundError();
        }

        const [updatedOrd] = await tx
          .update(orders)
          .set({
            status: lockedOrder.status === 'COMPLETED' ? 'COMPLETED' : 'PROCESSING',
            updatedAt: nowPhaseC,
          })
          .where(eq(orders.id, lockedOrder.id))
          .returning();

        const [updatedPayment] = await tx
          .update(payments)
          .set({
            providerCode: effectiveProviderCode,
            providerReference: initResult.providerReference,
            providerMerchantRequestId: mpesaMeta.providerMerchantRequestId ?? null,
            providerTransactionId: initResult.providerTransactionId ?? null,
            initiatedPhoneHash: mpesaMeta.initiatedPhoneHash ?? null,
            status: isMpesa ? 'PROCESSING' : 'PENDING',
            nextVerificationAt: isMpesa
              ? new Date(nowPhaseC.getTime() + INITIAL_MPESA_VERIFICATION_DELAY_MS)
              : null,
            providerPayload: initResult.payload ?? null,
            updatedAt: nowPhaseC,
          })
          .where(eq(payments.id, lockedPayment.id))
          .returning();

        return { paymentRecord: updatedPayment, updatedOrderRow: updatedOrd };
      });

      const enrichedOrder = await this.buildEnrichedOrderDto(updatedOrderRow);
      return {
        payment: this.mapPayment(paymentRecord),
        order: enrichedOrder,
      };
    } catch (err: any) {
      const isUniqueViolation =
        err?.code === '23505' ||
        err?.cause?.code === '23505' ||
        err?.cause?.cause?.code === '23505';
      if (isUniqueViolation) {
        throw new DuplicatePaymentReferenceError(
          'Duplicate payment provider reference already recorded',
        );
      }
      throw err;
    }
  }

  /**
   * Processes confirmed simulated/non-M-Pesa payment success (strictly forbidden for SIMULATION in production).
   * Enforces canonical `orders` -> `payments` `FOR UPDATE` lock ordering (`W1-AC-07`).
   */
  async processPaymentSuccess(input: {
    paymentId: string;
    providerTransactionId?: string;
    payload?: Record<string, unknown>;
  }): Promise<{ payment: PaymentDto; order: OrderDto; entitlementsGranted: number }> {
    const [lookupPayment] = await this.db
      .select({
        id: payments.id,
        orderId: payments.orderId,
        providerCode: payments.providerCode,
      })
      .from(payments)
      .where(eq(payments.id, input.paymentId))
      .limit(1);

    if (!lookupPayment) {
      throw new PaymentNotFoundError();
    }

    if (
      lookupPayment.providerCode === 'SIMULATION' &&
      !this.isSimulationEnabled()
    ) {
      throw new SimulationDisabledError(
        'Simulated payment settlement is disabled.',
      );
    }

    const settled = await this.db.transaction(async (tx) => {
      // 1. Lock order FIRST (`W1-AC-07`)
      const [lockedOrder] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, lookupPayment.orderId))
        .for('update')
        .limit(1);

      if (!lockedOrder) {
        throw new OrderNotFoundError();
      }

      // 2. Lock payment SECOND (`W1-AC-07`)
      const [lockedPayment] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, lookupPayment.id))
        .for('update')
        .limit(1);

      if (!lockedPayment) {
        throw new PaymentNotFoundError();
      }

      if (lockedPayment.status === 'COMPLETED' || lockedOrder.status === 'COMPLETED') {
        return {
          payment: lockedPayment,
          order: lockedOrder,
          entitlementsGranted: 0,
          newlySettled: false as const,
          resourceTitle: null as string | null,
        };
      }

      if (
        lockedPayment.amountMinor !== lockedOrder.totalMinor ||
        lockedPayment.currencyCode !== 'KES' ||
        lockedOrder.currencyCode !== 'KES'
      ) {
        await tx
          .update(payments)
          .set({
            status: 'FAILED',
            failedAt: new Date(),
            failureReason: 'Payment amount or currency mismatch with order total',
            updatedAt: new Date(),
          })
          .where(eq(payments.id, lockedPayment.id));

        throw new PaymentAmountMismatchError();
      }

      return this.settleVerifiedPaymentInTx(tx, lockedOrder, lockedPayment, {
        providerTransactionId:
          input.providerTransactionId ?? lockedPayment.providerTransactionId ?? null,
        verifiedReceiptNumber: null,
        receiptVerificationSource: null,
        providerPayload: input.payload ?? (lockedPayment.providerPayload as Record<string, unknown> | null),
      });
    });

    if (settled.newlySettled) {
      await this.emitPaymentCompletedNotification({
        order: settled.order,
        payment: settled.payment,
        resourceTitle: settled.resourceTitle,
      });
    }

    const enrichedOrder = await this.buildEnrichedOrderDto(settled.order);
    return {
      payment: this.mapPayment(settled.payment),
      order: enrichedOrder,
      entitlementsGranted: settled.entitlementsGranted,
    };
  }

  /**
   * 3-Phase Lock-Free M-Pesa Callback Wake-Up & Server-Side Verification (`W1-AC-05`, `W1-AC-07`).
   *
   * - Callback is treated strictly as an UNTRUSTED wake-up hint:
   *   - Never marks a payment `COMPLETED`, `FAILED`, or `CANCELLED` from callback payload alone.
   *   - Never writes `verified_receipt_number` from callback metadata (`callback_receipt_candidate` only).
   * - Phase 1 (short DB tx, lock `orders` -> `payments`): records candidate metadata & `next_verification_at = now`.
   * - Phase 2 (ZERO DB locks held): queries Safaricom Daraja `stkpushquery/v1/query`.
   * - Phase 3 (short DB tx, lock `orders` -> `payments`): applies authoritative Daraja query outcome.
   */
  async handleMpesaCallback(
    payload: unknown,
    rawBodyString?: string,
  ): Promise<{
    ack: { ResultCode: number; ResultDesc: string };
    result?: { paymentId: string; status: string; entitlementsGranted: number };
  }> {
    const mpesaProvider = this.getPaymentProvider('MPESA') as MpesaPaymentProvider;
    const callback = mpesaProvider.parseCallback(payload, rawBodyString);

    // Non-locking index lookup to locate orderId + paymentId
    const [lookup] = await this.db
      .select({
        id: payments.id,
        orderId: payments.orderId,
      })
      .from(payments)
      .where(
        and(
          eq(payments.providerCode, 'MPESA'),
          eq(payments.providerReference, callback.checkoutRequestId),
        ),
      )
      .limit(1);

    if (!lookup) {
      return {
        ack: { ResultCode: 0, ResultDesc: 'Accepted' },
      };
    }

    const now = new Date();

    // Phase 1: Record untrusted wake-up metadata under strict `orders` -> `payments` lock order
    const phase1 = await this.db.transaction(async (tx) => {
      const [lockedOrder] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, lookup.orderId))
        .for('update')
        .limit(1);

      const [lockedPayment] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, lookup.id))
        .for('update')
        .limit(1);

      if (!lockedOrder || !lockedPayment) {
        return { shouldQuery: false as const, status: 'UNKNOWN' };
      }

      if (
        lockedPayment.status === 'COMPLETED' ||
        lockedPayment.status === 'FAILED' ||
        lockedPayment.status === 'CANCELLED' ||
        lockedPayment.status === 'RECONCILIATION_REQUIRED'
      ) {
        return {
          shouldQuery: false as const,
          paymentId: lockedPayment.id,
          status: lockedPayment.status,
        };
      }

      // If MerchantRequestID mismatches, NEVER fail the payment from an untrusted callback;
      // simply wake up immediate server-side Daraja verification.
      const merchantMatches =
        !lockedPayment.providerMerchantRequestId ||
        lockedPayment.providerMerchantRequestId === callback.merchantRequestId;

      const existingPayload =
        lockedPayment.providerPayload && typeof lockedPayment.providerPayload === 'object'
          ? (lockedPayment.providerPayload as Record<string, unknown>)
          : {};

      const mergedPayload: Record<string, unknown> = {
        ...existingPayload,
        lastCallbackHint: merchantMatches
          ? callback.sanitizedSummary
          : {
              ignoredMerchantMismatch: true,
              receivedAt: now.toISOString(),
            },
      };

      await tx
        .update(payments)
        .set({
          callbackReceivedAt: lockedPayment.callbackReceivedAt ?? now,
          callbackReceiptCandidate:
            merchantMatches && callback.mpesaReceiptNumber
              ? lockedPayment.callbackReceiptCandidate ?? callback.mpesaReceiptNumber
              : lockedPayment.callbackReceiptCandidate,
          nextVerificationAt: now,
          updatedAt: now,
          providerPayload: mergedPayload,
        })
        .where(eq(payments.id, lockedPayment.id));

      return {
        shouldQuery: true as const,
        paymentId: lockedPayment.id,
        orderId: lockedOrder.id,
        merchantMatches,
      };
    });

    if (!phase1.shouldQuery) {
      if ('paymentId' in phase1 && phase1.paymentId) {
        return {
          ack: { ResultCode: 0, ResultDesc: 'Accepted' },
          result: {
            paymentId: phase1.paymentId,
            status: phase1.status,
            entitlementsGranted: 0,
          },
        };
      }
      return {
        ack: { ResultCode: 0, ResultDesc: 'Accepted' },
      };
    }

    // Phase 2: Authoritative server-to-server Daraja query OUTSIDE any DB lock
    const queryResult = await mpesaProvider.queryTransactionStatus(
      callback.checkoutRequestId,
    );

    // Phase 3: Apply authoritative Daraja outcome under strict `orders` -> `payments` lock order
    const outcome = await this.db.transaction(async (tx) =>
      this.applyDarajaQueryOutcomeInTx(tx, phase1.orderId, phase1.paymentId, queryResult, {
        callbackHint: phase1.merchantMatches ? callback : undefined,
      }),
    );

    if (outcome.newlySettled && outcome.settledOrder && outcome.settledPayment) {
      await this.emitPaymentCompletedNotification({
        order: outcome.settledOrder,
        payment: outcome.settledPayment,
        resourceTitle: outcome.resourceTitle ?? null,
      });
    }

    return {
      ack: { ResultCode: 0, ResultDesc: 'Accepted' },
      result: {
        paymentId: phase1.paymentId,
        status: outcome.status,
        entitlementsGranted: outcome.entitlementsGranted,
      },
    };
  }

  /**
   * Executes one server-side reconciliation attempt for an M-Pesa payment by ID
   * (invoked by `MpesaReconciliationWorker`, holding ZERO DB locks during Daraja HTTP call).
   */
  async reconcileMpesaPaymentById(
    paymentId: string,
    workerId?: string,
  ): Promise<{ paymentId: string; status: string; entitlementsGranted: number } | null> {
    const [lookup] = await this.db
      .select({
        id: payments.id,
        orderId: payments.orderId,
        providerCode: payments.providerCode,
        providerReference: payments.providerReference,
        status: payments.status,
      })
      .from(payments)
      .where(eq(payments.id, paymentId))
      .limit(1);

    if (
      !lookup ||
      lookup.providerCode !== 'MPESA' ||
      !lookup.providerReference ||
      (lookup.status !== 'PENDING' && lookup.status !== 'PROCESSING')
    ) {
      return null;
    }

    const mpesaProvider = this.getPaymentProvider('MPESA') as MpesaPaymentProvider;
    const queryResult = await mpesaProvider.queryTransactionStatus(
      lookup.providerReference,
    );

    const outcome = await this.db.transaction(async (tx) =>
      this.applyDarajaQueryOutcomeInTx(tx, lookup.orderId, lookup.id, queryResult, {
        workerId,
      }),
    );

    if (outcome.newlySettled && outcome.settledOrder && outcome.settledPayment) {
      await this.emitPaymentCompletedNotification({
        order: outcome.settledOrder,
        payment: outcome.settledPayment,
        resourceTitle: outcome.resourceTitle ?? null,
      });
    }

    return {
      paymentId: lookup.id,
      status: outcome.status,
      entitlementsGranted: outcome.entitlementsGranted,
    };
  }

  /**
   * Admin endpoint helper: lists payments requiring manual reconciliation (`W1-AC-06`).
   */
  async listReconciliationQueue(options?: {
    status?: 'RECONCILIATION_REQUIRED' | 'PROCESSING' | 'FAILED';
    limit?: number;
  }): Promise<AdminPaymentDto[]> {
    const targetStatus = options?.status ?? 'RECONCILIATION_REQUIRED';
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);

    const rows = await this.db
      .select()
      .from(payments)
      .where(eq(payments.status, targetStatus))
      .orderBy(desc(payments.updatedAt))
      .limit(limit);

    return rows.map((pm) => this.mapAdminPayment(pm));
  }

  /**
   * Admin endpoint helper: resets bounded verification attempts and requeues a payment (`W1-AC-06`).
   */
  async requeuePaymentVerification(paymentId: string): Promise<AdminPaymentDto> {
    const [lookup] = await this.db
      .select({ id: payments.id, orderId: payments.orderId })
      .from(payments)
      .where(eq(payments.id, paymentId))
      .limit(1);

    if (!lookup) {
      throw new PaymentNotFoundError();
    }

    const now = new Date();

    const updated = await this.db.transaction(async (tx) => {
      // Lock order FIRST, payment SECOND (`W1-AC-07`)
      const [lockedOrder] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, lookup.orderId))
        .for('update')
        .limit(1);

      if (!lockedOrder) {
        throw new OrderNotFoundError();
      }

      const [lockedPayment] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, lookup.id))
        .for('update')
        .limit(1);

      if (!lockedPayment) {
        throw new PaymentNotFoundError();
      }

      if (lockedPayment.providerCode !== 'MPESA') {
        throw new InvalidStateTransitionError('Only MPESA payments can be requeued for Daraja verification');
      }

      if (!lockedPayment.providerReference) {
        throw new InvalidStateTransitionError(
          'Cannot requeue a payment reservation without a providerReference',
        );
      }

      if (lockedPayment.status === 'COMPLETED') {
        throw new InvalidStateTransitionError('Cannot requeue an already COMPLETED payment');
      }

      if (lockedOrder.status !== 'COMPLETED' && lockedOrder.status !== 'PROCESSING') {
        await tx
          .update(orders)
          .set({ status: 'PROCESSING', updatedAt: now })
          .where(eq(orders.id, lockedOrder.id));
      }

      const [requeued] = await tx
        .update(payments)
        .set({
          status: 'PROCESSING',
          verificationAttempts: 0,
          nextVerificationAt: now,
          verificationLockedAt: null,
          verificationLockedBy: null,
          updatedAt: now,
        })
        .where(eq(payments.id, lockedPayment.id))
        .returning();

      return requeued;
    });

    return this.mapAdminPayment(updated);
  }

  /**
   * Admin endpoint helper: manually resolves a `RECONCILIATION_REQUIRED` payment (`W1-AC-06`).
   * Enforces `ADMIN_RECONCILED_RECEIPT` provenance and `uq_payments_verified_receipt` uniqueness.
   */
  async resolvePaymentReconciliation(
    input: ResolveReconciliationInput,
  ): Promise<{ payment: AdminPaymentDto; order: OrderDto; entitlementsGranted: number }> {
    const trimmedReason = input.reason?.trim() || '';
    if (trimmedReason.length < 5) {
      throw new InvalidStateTransitionError(
        'A descriptive reconciliation reason (at least 5 characters) is required.',
      );
    }

    const [lookup] = await this.db
      .select({ id: payments.id, orderId: payments.orderId })
      .from(payments)
      .where(eq(payments.id, input.paymentId))
      .limit(1);

    if (!lookup) {
      throw new PaymentNotFoundError();
    }

    try {
      const resolved = await this.db.transaction(async (tx) => {
        // Lock order FIRST, payment SECOND (`W1-AC-07`)
        const [lockedOrder] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, lookup.orderId))
          .for('update')
          .limit(1);

        if (!lockedOrder) {
          throw new OrderNotFoundError();
        }

        const [lockedPayment] = await tx
          .select()
          .from(payments)
          .where(eq(payments.id, lookup.id))
          .for('update')
          .limit(1);

        if (!lockedPayment) {
          throw new PaymentNotFoundError();
        }

        if (lockedPayment.status !== 'RECONCILIATION_REQUIRED') {
          throw new InvalidStateTransitionError(
            `Only RECONCILIATION_REQUIRED payments can be manually resolved (current: ${lockedPayment.status}).`,
          );
        }

        const now = new Date();
        const existingPayload =
          lockedPayment.providerPayload && typeof lockedPayment.providerPayload === 'object'
            ? (lockedPayment.providerPayload as Record<string, unknown>)
            : {};

        const adminResolutionPayload: Record<string, unknown> = {
          ...existingPayload,
          adminReconciliation: {
            actorUserId: input.actorUserId,
            outcome: input.outcome,
            reason: trimmedReason,
            resolvedAt: now.toISOString(),
          },
        };

        if (input.outcome === 'COMPLETE_WITH_RECEIPT') {
          const cleanReceipt = input.verifiedReceiptNumber?.trim() || '';
          if (cleanReceipt.length === 0 || cleanReceipt.length > 100) {
            throw new InvalidStateTransitionError(
              'A non-empty verifiedReceiptNumber is required when outcome is COMPLETE_WITH_RECEIPT.',
            );
          }

          if (lockedOrder.status === 'COMPLETED') {
            throw new InvalidStateTransitionError(
              'Order is already COMPLETED by a sibling payment; refund or mark duplicate payment instead.',
            );
          }

          return this.settleVerifiedPaymentInTx(tx, lockedOrder, lockedPayment, {
            providerTransactionId: cleanReceipt,
            verifiedReceiptNumber: cleanReceipt,
            receiptVerificationSource: 'ADMIN_RECONCILED_RECEIPT',
            verifiedAt: now,
            providerPayload: adminResolutionPayload,
          });
        }

        const targetStatus = input.outcome === 'MARK_CANCELLED' ? 'CANCELLED' : 'FAILED';
        const [updatedPayment] = await tx
          .update(payments)
          .set({
            status: targetStatus,
            failedAt: now,
            failureReason: `[ADMIN_RECONCILED] ${trimmedReason}`,
            nextVerificationAt: null,
            verificationLockedAt: null,
            verificationLockedBy: null,
            providerPayload: adminResolutionPayload,
            updatedAt: now,
          })
          .where(eq(payments.id, lockedPayment.id))
          .returning();

        let finalOrder = lockedOrder;
        if (lockedOrder.status !== 'COMPLETED') {
          const remainingActive = await tx
            .select({ id: payments.id })
            .from(payments)
            .where(
              and(
                eq(payments.orderId, lockedOrder.id),
                inArray(payments.status, ['PENDING', 'PROCESSING', 'RECONCILIATION_REQUIRED']),
              ),
            );
          if (remainingActive.length === 0) {
            const [ordUpdated] = await tx
              .update(orders)
              .set({ status: targetStatus, updatedAt: now })
              .where(eq(orders.id, lockedOrder.id))
              .returning();
            finalOrder = ordUpdated;
          }
        }

        return {
          payment: updatedPayment,
          order: finalOrder,
          entitlementsGranted: 0,
          newlySettled: false as const,
          resourceTitle: null as string | null,
        };
      });

      if (resolved.newlySettled) {
        await this.emitPaymentCompletedNotification({
          order: resolved.order,
          payment: resolved.payment,
          resourceTitle: resolved.resourceTitle,
        });
      }

      const enrichedOrder = await this.buildEnrichedOrderDto(resolved.order);
      return {
        payment: this.mapAdminPayment(resolved.payment),
        order: enrichedOrder,
        entitlementsGranted: resolved.entitlementsGranted,
      };
    } catch (err: any) {
      const isUniqueViolation =
        err?.code === '23505' ||
        err?.cause?.code === '23505' ||
        err?.cause?.cause?.code === '23505';
      if (isUniqueViolation) {
        throw new DuplicatePaymentReferenceError(
          'The provided verifiedReceiptNumber is already linked to another payment.',
        );
      }
      throw err;
    }
  }

  /**
   * Retrieves a payment record by ID, verifying user ownership of the parent order.
   * Returns redacted learner `PaymentDto` (`W1-AC-03`).
   */
  async getPaymentById(userId: string, paymentId: string): Promise<PaymentDto> {
    const [pm] = await this.db
      .select()
      .from(payments)
      .where(eq(payments.id, paymentId))
      .limit(1);

    if (!pm) {
      throw new PaymentNotFoundError();
    }

    await this.getOrderById(userId, pm.orderId);

    return this.mapPayment(pm);
  }

  /**
   * Retrieves active entitlements for an authenticated user.
   */
  async getUserEntitlements(userId: string): Promise<EntitlementDto[]> {
    const userEntitlements = await this.db
      .select()
      .from(entitlements)
      .where(
        and(
          eq(entitlements.userId, userId),
          eq(entitlements.status, 'ACTIVE'),
        ),
      );

    return userEntitlements.map((e) => this.mapEntitlement(e));
  }

  /**
   * Authoritatively checks if a user is entitled to access a resource.
   */
  async hasEntitlement(userId: string, resourceId: string): Promise<boolean> {
    const now = new Date();

    const [ent] = await this.db
      .select()
      .from(entitlements)
      .where(
        and(
          eq(entitlements.userId, userId),
          eq(entitlements.resourceId, resourceId),
          eq(entitlements.status, 'ACTIVE'),
          lte(entitlements.startsAt, now),
          or(isNull(entitlements.endsAt), gt(entitlements.endsAt, now)),
          isNull(entitlements.revokedAt),
        ),
      )
      .limit(1);

    return !!ent;
  }

  /**
   * Applies an authoritative Daraja `stkpushquery` classification inside a transaction.
   * Enforces canonical `orders` -> `payments` `FOR UPDATE` lock ordering (`W1-AC-07`).
   */
  private async applyDarajaQueryOutcomeInTx(
    tx: Parameters<Parameters<NodePgDatabase<typeof schemas>['transaction']>[0]>[0],
    orderId: string,
    paymentId: string,
    queryResult: DarajaStkQueryResult,
    context?: {
      callbackHint?: NormalizedMpesaCallback;
      workerId?: string;
    },
  ): Promise<{
    status: string;
    entitlementsGranted: number;
    newlySettled: boolean;
    settledOrder?: typeof orders.$inferSelect;
    settledPayment?: typeof payments.$inferSelect;
    resourceTitle?: string | null;
  }> {
    // 1. Lock order FIRST (`W1-AC-07`)
    const [lockedOrder] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .for('update')
      .limit(1);

    // 2. Lock payment SECOND (`W1-AC-07`)
    const [lockedPayment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.id, paymentId))
      .for('update')
      .limit(1);

    if (!lockedOrder || !lockedPayment) {
      return { status: 'UNKNOWN', entitlementsGranted: 0, newlySettled: false };
    }

    // Idempotency if already settled or terminal
    if (
      lockedPayment.status === 'COMPLETED' ||
      lockedPayment.status === 'FAILED' ||
      lockedPayment.status === 'CANCELLED' ||
      lockedPayment.status === 'RECONCILIATION_REQUIRED'
    ) {
      return { status: lockedPayment.status, entitlementsGranted: 0, newlySettled: false };
    }

    const now = new Date();
    const existingPayload =
      lockedPayment.providerPayload && typeof lockedPayment.providerPayload === 'object'
        ? (lockedPayment.providerPayload as Record<string, unknown>)
        : {};

    const callbackAmountAnomaly =
      context?.callbackHint?.amountMinor !== undefined &&
      context.callbackHint.amountMinor !== null &&
      context.callbackHint.amountMinor !== lockedPayment.amountMinor;

    const updatedPayload: Record<string, unknown> = {
      ...existingPayload,
      ...(callbackAmountAnomaly
        ? {
            callbackAmountAnomaly: {
              claimedMinor: context!.callbackHint!.amountMinor!.toString(),
              expectedMinor: lockedPayment.amountMinor.toString(),
              recordedAt: now.toISOString(),
            },
          }
        : {}),
      lastDarajaQuery: {
        classification: queryResult.classification,
        responseCode: queryResult.responseCode,
        resultCode: queryResult.resultCode,
        resultDesc: queryResult.resultDesc.slice(0, 250),
        httpStatus: queryResult.httpStatus,
        queriedAt: now.toISOString(),
        workerId: context?.workerId ?? 'inline',
      },
    };

    if (queryResult.classification === 'TRANSACTION_CONFIRMED_COMPLETED') {
      // Verify order & payment monetary invariants
      if (
        lockedPayment.amountMinor !== lockedOrder.totalMinor ||
        lockedPayment.currencyCode !== 'KES' ||
        lockedOrder.currencyCode !== 'KES'
      ) {
        await tx
          .update(payments)
          .set({
            status: 'RECONCILIATION_REQUIRED',
            verifiedAt: now,
            failureReason: `Order/payment amount mismatch detected during verified settlement: payment=${lockedPayment.amountMinor}, order=${lockedOrder.totalMinor}`,
            nextVerificationAt: null,
            verificationLockedAt: null,
            verificationLockedBy: null,
            providerPayload: updatedPayload,
            updatedAt: now,
          })
          .where(eq(payments.id, lockedPayment.id));
        return { status: 'RECONCILIATION_REQUIRED', entitlementsGranted: 0, newlySettled: false };
      }

      // W1-AC-07: Sibling race protection — if another payment attempt ALREADY completed this order,
      // never duplicate entitlements or contributor earnings; park for financial reconciliation/refund.
      if (lockedOrder.status === 'COMPLETED') {
        await tx
          .update(payments)
          .set({
            status: 'RECONCILIATION_REQUIRED',
            verifiedAt: now,
            failureReason: 'DUPLICATE_PAID_ATTEMPT_ON_COMPLETED_ORDER',
            nextVerificationAt: null,
            verificationLockedAt: null,
            verificationLockedBy: null,
            providerPayload: updatedPayload,
            updatedAt: now,
          })
          .where(eq(payments.id, lockedPayment.id));
        return { status: 'RECONCILIATION_REQUIRED', entitlementsGranted: 0, newlySettled: false };
      }

      // Note (`W1-AC-04`, `W1-AC-07`): Daraja `stkpushquery` does NOT return `MpesaReceiptNumber`.
      // Untrusted callback receipts remain strictly in `callback_receipt_candidate`;
      // `verified_receipt_number` and `receipt_verification_source` remain NULL unless verified
      // by a signed provider receipt channel or admin reconciliation.
      const settled = await this.settleVerifiedPaymentInTx(
        tx,
        lockedOrder,
        lockedPayment,
        {
          providerTransactionId: lockedPayment.providerTransactionId ?? null,
          verifiedReceiptNumber: null,
          receiptVerificationSource: null,
          verifiedAt: now,
          providerPayload: updatedPayload,
        },
      );

      return {
        status: 'COMPLETED',
        entitlementsGranted: settled.entitlementsGranted,
        newlySettled: settled.newlySettled,
        settledOrder: settled.order,
        settledPayment: settled.payment,
        resourceTitle: settled.resourceTitle,
      };
    }

    if (
      queryResult.classification === 'TRANSACTION_CONFIRMED_CANCELLED' ||
      queryResult.classification === 'TRANSACTION_CONFIRMED_FAILED'
    ) {
      const terminalStatus =
        queryResult.classification === 'TRANSACTION_CONFIRMED_CANCELLED'
          ? 'CANCELLED'
          : 'FAILED';

      await tx
        .update(payments)
        .set({
          status: terminalStatus,
          verifiedAt: now,
          failedAt: now,
          failureReason:
            queryResult.resultDesc ||
            (terminalStatus === 'CANCELLED'
              ? 'M-Pesa transaction cancelled by user'
              : 'M-Pesa transaction failed'),
          nextVerificationAt: null,
          verificationLockedAt: null,
          verificationLockedBy: null,
          providerPayload: updatedPayload,
          updatedAt: now,
        })
        .where(eq(payments.id, lockedPayment.id));

      if (lockedOrder.status !== 'COMPLETED') {
        const activeSiblings = await tx
          .select({ id: payments.id })
          .from(payments)
          .where(
            and(
              eq(payments.orderId, lockedOrder.id),
              inArray(payments.status, [
                'PENDING',
                'PROCESSING',
                'RECONCILIATION_REQUIRED',
              ]),
            ),
          );

        if (activeSiblings.length === 0) {
          await tx
            .update(orders)
            .set({
              status: terminalStatus,
              updatedAt: now,
            })
            .where(eq(orders.id, lockedOrder.id));
        }
      }

      return { status: terminalStatus, entitlementsGranted: 0, newlySettled: false };
    }

    // Retryable inconclusive / transport error (`W1-AC-05`, `W1-AC-06`)
    const attempts = lockedPayment.verificationAttempts + 1;
    if (attempts >= MAX_MPESA_VERIFICATION_ATTEMPTS) {
      await tx
        .update(payments)
        .set({
          status: 'RECONCILIATION_REQUIRED',
          verificationAttempts: attempts,
          nextVerificationAt: null,
          verificationLockedAt: null,
          verificationLockedBy: null,
          failureReason: `MAX_VERIFICATION_ATTEMPTS_EXCEEDED (${attempts}): ${queryResult.resultDesc}`,
          providerPayload: updatedPayload,
          updatedAt: now,
        })
        .where(eq(payments.id, lockedPayment.id));

      return { status: 'RECONCILIATION_REQUIRED', entitlementsGranted: 0, newlySettled: false };
    }

    await tx
      .update(payments)
      .set({
        status: 'PROCESSING',
        verificationAttempts: attempts,
        nextVerificationAt: computeNextMpesaVerificationAt(attempts, now),
        verificationLockedAt: null,
        verificationLockedBy: null,
        providerPayload: updatedPayload,
        updatedAt: now,
      })
      .where(eq(payments.id, lockedPayment.id));

    return { status: 'PROCESSING', entitlementsGranted: 0, newlySettled: false };
  }

  /**
   * Unified transactional settlement engine (`W1-AC-07`):
   * Assumes caller has ALREADY locked `lockedOrder` (`FOR UPDATE`) FIRST and `lockedPayment` (`FOR UPDATE`) SECOND.
   * Atomically marks payment + order `COMPLETED`, grants `commerce.entitlements` idempotently,
   * and records `community.contributor_earnings` idempotently.
   */
  private async settleVerifiedPaymentInTx(
    tx: Parameters<Parameters<NodePgDatabase<typeof schemas>['transaction']>[0]>[0],
    lockedOrder: typeof orders.$inferSelect,
    lockedPayment: typeof payments.$inferSelect,
    opts: {
      providerTransactionId: string | null;
      verifiedReceiptNumber: string | null;
      receiptVerificationSource: ReceiptVerificationSource | null;
      verifiedAt?: Date;
      providerPayload?: Record<string, unknown> | null;
    },
  ): Promise<{
    payment: typeof payments.$inferSelect;
    order: typeof orders.$inferSelect;
    entitlementsGranted: number;
    newlySettled: true;
    resourceTitle: string | null;
  }> {
    const now = opts.verifiedAt ?? new Date();

    const [updatedPayment] = await tx
      .update(payments)
      .set({
        status: 'COMPLETED',
        verifiedAt: opts.verifiedAt ?? lockedPayment.verifiedAt ?? now,
        completedAt: now,
        providerTransactionId: opts.providerTransactionId,
        verifiedReceiptNumber: opts.verifiedReceiptNumber,
        receiptVerificationSource: opts.receiptVerificationSource,
        nextVerificationAt: null,
        verificationLockedAt: null,
        verificationLockedBy: null,
        failureReason: null,
        providerPayload: opts.providerPayload ?? lockedPayment.providerPayload,
        updatedAt: now,
      })
      .where(eq(payments.id, lockedPayment.id))
      .returning();

    const [updatedOrder] = await tx
      .update(orders)
      .set({
        status: 'COMPLETED',
        updatedAt: now,
      })
      .where(eq(orders.id, lockedOrder.id))
      .returning();

    const items = await tx
      .select({
        item: orderItems,
        product: products,
        resourceTitle: resources.title,
      })
      .from(orderItems)
      .innerJoin(products, eq(orderItems.productId, products.id))
      .leftJoin(resources, eq(products.resourceId, resources.id))
      .where(eq(orderItems.orderId, lockedOrder.id));

    let entitlementsGranted = 0;
    let primaryResourceTitle: string | null = null;

    for (const { product, resourceTitle } of items) {
      if (!primaryResourceTitle) {
        const candidateTitle = resourceTitle?.trim() || product.name?.trim() || null;
        if (candidateTitle) {
          primaryResourceTitle = candidateTitle;
        }
      }

      if (product.productType === 'RESOURCE' && product.resourceId) {
        // Retire any remaining expired ACTIVE non-revoked entitlements before replacement grant
        await tx
          .update(entitlements)
          .set({
            status: 'EXPIRED',
            updatedAt: now,
          })
          .where(
            and(
              eq(entitlements.userId, lockedOrder.userId),
              eq(entitlements.resourceId, product.resourceId),
              eq(entitlements.status, 'ACTIVE'),
              isNull(entitlements.revokedAt),
              isNotNull(entitlements.endsAt),
              lte(entitlements.endsAt, now),
            ),
          );

        const insertedEntitlement = await tx
          .insert(entitlements)
          .values({
            userId: lockedOrder.userId,
            resourceId: product.resourceId,
            sourceOrderId: lockedOrder.id,
            status: 'ACTIVE',
            startsAt: now,
          })
          .onConflictDoNothing()
          .returning({ id: entitlements.id });

        if (insertedEntitlement.length > 0) {
          entitlementsGranted++;
        }
      }
    }

    await this.contributorFinanceService.recordOrderEarnings(tx, lockedOrder.id, now);

    return {
      payment: updatedPayment,
      order: updatedOrder,
      entitlementsGranted,
      newlySettled: true,
      resourceTitle: primaryResourceTitle,
    };
  }

  private formatKesAmount(amountMinor: bigint): string {
    const abs = amountMinor < 0n ? -amountMinor : amountMinor;
    const whole = abs / 100n;
    const cents = abs % 100n;
    const prefix = amountMinor < 0n ? '-' : '';
    return cents === 0n
      ? `${prefix}KES ${whole.toString()}`
      : `${prefix}KES ${whole.toString()}.${cents.toString().padStart(2, '0')}`;
  }

  private async emitPaymentCompletedNotification(params: {
    order: typeof orders.$inferSelect;
    payment: typeof payments.$inferSelect;
    resourceTitle?: string | null;
  }): Promise<void> {
    try {
      const formattedAmount = this.formatKesAmount(params.order.totalMinor);
      const cleanTitle = params.resourceTitle?.trim()
        ? scrubSensitiveString(params.resourceTitle.trim()).slice(0, 140)
        : null;
      const receiptSuffix = params.payment.verifiedReceiptNumber
        ? ` Receipt ${scrubSensitiveString(params.payment.verifiedReceiptNumber)}.`
        : '';
      const message = cleanTitle
        ? `Your ${formattedAmount} payment for "${cleanTitle}" is confirmed and access has been unlocked.${receiptSuffix}`
        : `Your ${formattedAmount} payment is confirmed and your resource access has been unlocked.${receiptSuffix}`;

      await this.notificationService.dispatch({
        userId: params.order.userId,
        category: 'TRANSACTIONAL',
        notificationType: 'MPESA_PAYMENT_COMPLETED',
        priority: 'HIGH',
        channels: ['IN_APP', 'EMAIL'],
        entityType: 'ORDER',
        entityId: params.order.id,
        deduplicationKey: `commerce:order-completed:${params.order.id}`,
        title: 'Payment confirmed & resource unlocked',
        message,
        metadata: {
          orderId: params.order.id,
          paymentId: params.payment.id,
          providerCode: params.payment.providerCode,
          amountMinor: params.order.totalMinor.toString(),
          currencyCode: params.order.currencyCode,
          ...(cleanTitle ? { resourceTitle: cleanTitle } : {}),
          ...(params.payment.verifiedReceiptNumber
            ? { verifiedReceiptNumber: params.payment.verifiedReceiptNumber }
            : {}),
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? scrubSensitiveString(err.message) : 'Unknown error';
      console.warn(
        `[CommerceService] Failed to dispatch payment completion notification for order ${params.order.id}: ${msg}`,
      );
    }
  }

  /**
   * Internal mapper helpers
   */
  private async getOrderItems(
    orderId: string,
    queryDb: Pick<NodePgDatabase<typeof schemas>, 'select'> = this.db,
  ): Promise<OrderItemDto[]> {
    const rows = await queryDb
      .select({
        item: orderItems,
        product: products,
        resourceTitle: resources.title,
        resourceSlug: resources.slug,
      })
      .from(orderItems)
      .innerJoin(products, eq(orderItems.productId, products.id))
      .leftJoin(resources, eq(products.resourceId, resources.id))
      .where(eq(orderItems.orderId, orderId))
      .orderBy(asc(orderItems.createdAt), asc(orderItems.id));

    return rows.map(({ item, product, resourceTitle, resourceSlug }) => ({
      id: item.id,
      orderId: item.orderId,
      productId: item.productId,
      productName: product.name,
      resourceId: product.resourceId ?? null,
      resourceTitle: resourceTitle ?? null,
      resourceSlug: resourceSlug ?? null,
      offerId: item.offerId,
      quantity: item.quantity,
      unitPriceMinor: item.unitPriceMinor.toString(),
      totalMinor: item.totalMinor.toString(),
      createdAt: item.createdAt,
    }));
  }

  private async buildEnrichedOrderDto(
    ord: typeof orders.$inferSelect,
    queryDb: Pick<NodePgDatabase<typeof schemas>, 'select'> = this.db,
  ): Promise<OrderDto> {
    const items = await this.getOrderItems(ord.id, queryDb);
    const orderPayments = await queryDb
      .select()
      .from(payments)
      .where(eq(payments.orderId, ord.id))
      .orderBy(desc(payments.requestedAt), desc(payments.createdAt), desc(payments.id));

    const latestPaymentRow = orderPayments[0] ?? null;
    const latestPayment = latestPaymentRow ? this.mapPayment(latestPaymentRow) : null;
    const hasActivePayment = orderPayments.some((p) =>
      p.status === 'PENDING' ||
      p.status === 'PROCESSING' ||
      p.status === 'RECONCILIATION_REQUIRED',
    );
    const resourceId = items.find((i) => i.resourceId)?.resourceId ?? null;
    const canRetryPayment = ord.status !== 'COMPLETED' && !hasActivePayment;

    let recoveryStatus: OrderRecoveryStatus = 'READY_TO_PAY';
    if (ord.status === 'COMPLETED' || latestPayment?.status === 'COMPLETED') {
      recoveryStatus = 'COMPLETED';
    } else if (
      orderPayments.some((p) => p.status === 'RECONCILIATION_REQUIRED') ||
      latestPayment?.status === 'RECONCILIATION_REQUIRED'
    ) {
      recoveryStatus = 'RECONCILIATION_REQUIRED';
    } else if (latestPayment?.status === 'PROCESSING') {
      recoveryStatus = 'PAYMENT_PROCESSING';
    } else if (latestPayment?.status === 'PENDING') {
      recoveryStatus = 'PAYMENT_PENDING_DISPATCH';
    } else if (
      latestPayment &&
      (latestPayment.status === 'FAILED' || latestPayment.status === 'CANCELLED')
    ) {
      recoveryStatus = 'RETRY_ALLOWED';
    }

    return {
      ...this.mapOrder(ord),
      resourceId,
      latestPayment,
      canRetryPayment,
      recoveryStatus,
      items,
    };
  }

  private mapProduct(p: typeof products.$inferSelect): ProductDto {
    return {
      id: p.id,
      name: p.name,
      productType: p.productType as any,
      resourceId: p.resourceId,
      bundleId: p.bundleId,
      status: p.status as any,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  }

  private mapOffer(o: typeof offers.$inferSelect): OfferDto {
    return {
      id: o.id,
      productId: o.productId,
      currencyCode: 'KES',
      priceMinor: o.priceMinor.toString(),
      commercialStatus: o.commercialStatus as any,
      startsAt: o.startsAt,
      endsAt: o.endsAt,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
    };
  }

  private mapOrder(ord: typeof orders.$inferSelect): OrderDto {
    return {
      id: ord.id,
      userId: ord.userId,
      currencyCode: 'KES',
      totalMinor: ord.totalMinor.toString(),
      status: ord.status as any,
      idempotencyKey: ord.idempotencyKey,
      createdAt: ord.createdAt,
      updatedAt: ord.updatedAt,
    };
  }

  /**
   * Redacts internal `providerReference` (e.g., `CheckoutRequestID`) on all learner DTOs (`W1-AC-03`).
   */
  private mapPayment(pm: typeof payments.$inferSelect): PaymentDto {
    return {
      id: pm.id,
      orderId: pm.orderId,
      providerCode: pm.providerCode,
      providerReference: null,
      providerTransactionId: pm.providerTransactionId,
      verifiedReceiptNumber: pm.verifiedReceiptNumber ?? null,
      receiptVerificationSource:
        (pm.receiptVerificationSource as ReceiptVerificationSource | null) ?? null,
      amountMinor: pm.amountMinor.toString(),
      currencyCode: 'KES',
      status: pm.status as any,
      verificationAttempts: pm.verificationAttempts ?? 0,
      isReconciliationPending:
        pm.status === 'RECONCILIATION_REQUIRED' ||
        (pm.providerCode === 'MPESA' && pm.status === 'PENDING'),
      isRetryableFailure: pm.status === 'FAILED' || pm.status === 'CANCELLED',
      requestedAt: pm.requestedAt,
      completedAt: pm.completedAt,
      failedAt: pm.failedAt,
      failureReason: pm.failureReason,
      createdAt: pm.createdAt,
      updatedAt: pm.updatedAt,
    };
  }

  private mapAdminPayment(pm: typeof payments.$inferSelect): AdminPaymentDto {
    return {
      id: pm.id,
      orderId: pm.orderId,
      providerCode: pm.providerCode,
      providerReference: pm.providerReference,
      providerMerchantRequestId: pm.providerMerchantRequestId ?? null,
      providerTransactionId: pm.providerTransactionId,
      initiatedPhoneHash: pm.initiatedPhoneHash ?? null,
      callbackReceiptCandidate: pm.callbackReceiptCandidate ?? null,
      verifiedReceiptNumber: pm.verifiedReceiptNumber ?? null,
      receiptVerificationSource:
        (pm.receiptVerificationSource as ReceiptVerificationSource | null) ?? null,
      amountMinor: pm.amountMinor.toString(),
      currencyCode: 'KES',
      status: pm.status as any,
      requestedAt: pm.requestedAt,
      callbackReceivedAt: pm.callbackReceivedAt ?? null,
      verifiedAt: pm.verifiedAt ?? null,
      completedAt: pm.completedAt,
      failedAt: pm.failedAt,
      failureReason: pm.failureReason,
      verificationAttempts: pm.verificationAttempts ?? 0,
      nextVerificationAt: pm.nextVerificationAt ?? null,
      verificationLockedAt: pm.verificationLockedAt ?? null,
      verificationLockedBy: pm.verificationLockedBy ?? null,
      createdAt: pm.createdAt,
      updatedAt: pm.updatedAt,
    };
  }

  private mapEntitlement(ent: typeof entitlements.$inferSelect): EntitlementDto {
    return {
      id: ent.id,
      userId: ent.userId,
      resourceId: ent.resourceId,
      sourceOrderId: ent.sourceOrderId,
      status: ent.status as any,
      startsAt: ent.startsAt,
      endsAt: ent.endsAt,
      revokedAt: ent.revokedAt,
      createdAt: ent.createdAt,
      updatedAt: ent.updatedAt,
    };
  }
}

export const defaultCommerceService = new CommerceService();
