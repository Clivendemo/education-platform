import { describe, it, expect, vi, beforeEach } from 'vitest';
import argon2 from 'argon2';
import {
  CommerceService,
  defaultCommerceService,
} from '../../src/services/commerce/commerce.service.js';
import type { PaymentProvider } from '../../src/services/commerce/payment-provider.interface.js';
import type { MpesaPaymentProvider } from '../../src/services/commerce/mpesa/mpesa-payment-provider.js';
import type { ContributorFinanceService } from '../../src/services/contributor-finance.service.js';
import {
  DefaultAuthService,
  defaultAuthService,
  InvalidCredentialsError,
  AuthError,
} from '../../src/services/auth.service.js';
import {
  DefaultContributorService,
  contributorService as defaultContributorService,
  ApplicationAlreadyReviewedError,
} from '../../src/services/contributor.service.js';
import {
  defaultNotificationService,
  type NotificationService,
  type DispatchNotificationInput,
} from '../../src/services/notification.service.js';
import { InvalidStateTransitionError } from '../../src/services/commerce/commerce.interface.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const RESOURCE_ID = '33333333-3333-4333-8333-333333333333';
const PRODUCT_ID = '55555555-5555-4555-8555-555555555555';
const OFFER_ID = '66666666-6666-4666-8666-666666666666';
const ORDER_ID = '88888888-8888-4888-8888-888888888888';
const ORDER_ITEM_ID = '99999999-9999-4999-8999-999999999999';
const PAYMENT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const APP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CONTRIB_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ROTATED_SESSION_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

interface ScriptedStep {
  kind: 'select' | 'insert' | 'update' | 'execute';
  result?: unknown;
  onCall?: (ctx: { kind: string; payload?: unknown }) => unknown;
}

function createScriptedMockDb(steps: ScriptedStep[]) {
  let index = 0;

  function nextResult(kind: ScriptedStep['kind'], label: string, payload?: unknown): Promise<unknown> {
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
    execute: (arg: unknown) => nextResult('execute', 'execute', arg),
    async transaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      return fn(runner);
    },
  };

  return {
    db: runner as any,
    remainingSteps: () => steps.length - index,
  };
}

function createNotificationSpy(): {
  service: NotificationService;
  dispatched: DispatchNotificationInput[];
  dispatchMock: ReturnType<typeof vi.fn>;
} {
  const dispatched: DispatchNotificationInput[] = [];
  const dispatchMock = vi.fn(async (input: DispatchNotificationInput) => {
    dispatched.push(input);
    return {
      id: `notif-${dispatched.length}`,
      ...input,
      status: 'UNREAD',
      createdAt: new Date(),
    } as any;
  });

  const service = {
    dispatch: dispatchMock,
    dispatchWithTx: vi.fn(),
  } as unknown as NotificationService;

  return { service, dispatched, dispatchMock };
}

function makeOrderRow(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-04-01T12:00:00.000Z');
  return {
    id: ORDER_ID,
    userId: USER_ID,
    currencyCode: 'KES',
    totalMinor: 25000n,
    status: 'PROCESSING',
    idempotencyKey: 'idem-wp6-5a',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makePaymentRow(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-04-01T12:01:00.000Z');
  return {
    id: PAYMENT_ID,
    orderId: ORDER_ID,
    providerCode: 'MPESA',
    providerReference: 'ws_CO_SECRET_CHECKOUT_REQ_123',
    providerMerchantRequestId: 'SECRET_MERCHANT_REQ_999',
    providerTransactionId: null,
    initiatedPhoneHash: 'secret-phone-hash-abc123',
    callbackReceiptCandidate: 'CANDIDATE_UNTRUSTED_RCPT',
    verifiedReceiptNumber: null,
    receiptVerificationSource: null,
    amountMinor: 25000n,
    currencyCode: 'KES',
    status: 'PROCESSING',
    verificationAttempts: 0,
    nextVerificationAt: now,
    verificationLockedAt: null,
    verificationLockedBy: null,
    callbackReceivedAt: null,
    verifiedAt: null,
    requestedAt: now,
    completedAt: null,
    failedAt: null,
    failureReason: null,
    providerPayload: { secretRawPhone: '254712345678', internalDebug: 'top-secret' },
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeOrderItemJoinRow(resourceTitle = 'CBC Grade 8 Mathematics Assessment Pack') {
  const now = new Date('2026-04-01T12:00:00.000Z');
  return {
    item: {
      id: ORDER_ITEM_ID,
      orderId: ORDER_ID,
      productId: PRODUCT_ID,
      offerId: OFFER_ID,
      quantity: 1,
      unitPriceMinor: 25000n,
      totalMinor: 25000n,
      createdAt: now,
    },
    product: {
      id: PRODUCT_ID,
      name: resourceTitle,
      productType: 'RESOURCE',
      resourceId: RESOURCE_ID,
      bundleId: null,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    },
    resourceTitle,
    resourceSlug: 'cbc-grade-8-math-pack',
  };
}

const noopFinance = {
  recordOrderEarnings: vi.fn().mockResolvedValue(undefined),
} as unknown as ContributorFinanceService;

describe('Phase 6 WP6-5A: Backend Notification Emitters', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('Production Singleton Wiring', () => {
    it('wires defaultNotificationService into defaultCommerceService, defaultAuthService, and contributorService', () => {
      expect((defaultCommerceService as any).notificationService).toBe(defaultNotificationService);
      expect((defaultAuthService as any).notificationService).toBe(defaultNotificationService);
      expect((defaultContributorService as any).notificationService).toBe(defaultNotificationService);
    });
  });

  describe('WP6-5A-1: Payment Completion & Entitlement Notifications', () => {
    it('emits TRANSACTIONAL notification after Daraja callback settlement without leaking sensitive payment fields', async () => {
      const orderRow = makeOrderRow({ totalMinor: 25050n });
      const completedOrder = makeOrderRow({ totalMinor: 25050n, status: 'COMPLETED' });
      const processingPayment = makePaymentRow({ amountMinor: 25050n, status: 'PROCESSING' });
      const completedPayment = makePaymentRow({ amountMinor: 25050n, status: 'COMPLETED' });
      const itemJoin = makeOrderItemJoinRow('Grade 7 Integrated Science Notes');

      const mock = createScriptedMockDb([
        // handleMpesaCallback lookup
        { kind: 'select', result: [{ id: PAYMENT_ID, orderId: ORDER_ID }] },
        // Phase 1 tx: lock order -> lock payment -> update payment
        { kind: 'select', result: [orderRow] },
        { kind: 'select', result: [processingPayment] },
        { kind: 'update', result: [processingPayment] },
        // Phase 3 tx: applyDarajaQueryOutcomeInTx (lock order -> lock payment)
        { kind: 'select', result: [orderRow] },
        { kind: 'select', result: [processingPayment] },
        // settleVerifiedPaymentInTx: update payment -> update order -> select items -> retire expired -> insert entitlement
        { kind: 'update', result: [completedPayment] },
        { kind: 'update', result: [completedOrder] },
        { kind: 'select', result: [itemJoin] },
        { kind: 'update', result: [] },
        { kind: 'insert', result: [{ id: 'ent-1' }] },
      ]);

      const mockMpesaProvider = {
        providerCode: 'MPESA',
        parseCallback: vi.fn().mockReturnValue({
          checkoutRequestId: 'ws_CO_SECRET_CHECKOUT_REQ_123',
          merchantRequestId: 'SECRET_MERCHANT_REQ_999',
          mpesaReceiptNumber: 'CANDIDATE_UNTRUSTED_RCPT',
          amountMinor: 25050n,
          sanitizedSummary: { resultCode: '0' },
        }),
        queryTransactionStatus: vi.fn().mockResolvedValue({
          classification: 'TRANSACTION_CONFIRMED_COMPLETED',
          checkoutRequestId: 'ws_CO_SECRET_CHECKOUT_REQ_123',
          merchantRequestId: 'SECRET_MERCHANT_REQ_999',
          responseCode: '0',
          resultCode: '0',
          resultDesc: 'Success',
          httpStatus: 200,
        }),
      } as unknown as MpesaPaymentProvider;

      const notif = createNotificationSpy();
      const service = new CommerceService({
        db: mock.db,
        paymentProvider: mockMpesaProvider as unknown as PaymentProvider,
        contributorFinanceService: noopFinance,
        notificationService: notif.service,
      });

      const res = await service.handleMpesaCallback({ Body: {} });

      expect(res.result?.status).toBe('COMPLETED');
      expect(res.result?.entitlementsGranted).toBe(1);
      expect(mock.remainingSteps()).toBe(0);

      expect(notif.dispatchMock).toHaveBeenCalledTimes(1);
      const event = notif.dispatched[0];
      expect(event.userId).toBe(USER_ID);
      expect(event.category).toBe('TRANSACTIONAL');
      expect(event.notificationType).toBe('MPESA_PAYMENT_COMPLETED');
      expect(event.priority).toBe('HIGH');
      expect(event.channels).toEqual(['IN_APP', 'EMAIL']);
      expect(event.entityType).toBe('ORDER');
      expect(event.entityId).toBe(ORDER_ID);
      expect(event.deduplicationKey).toBe(`commerce:order-completed:${ORDER_ID}`);
      expect(event.message).toContain('KES 250.50');
      expect(event.message).toContain('Grade 7 Integrated Science Notes');

      const serialized = JSON.stringify(event);
      expect(serialized).not.toContain('ws_CO_SECRET_CHECKOUT_REQ_123');
      expect(serialized).not.toContain('SECRET_MERCHANT_REQ_999');
      expect(serialized).not.toContain('CANDIDATE_UNTRUSTED_RCPT');
      expect(serialized).not.toContain('secret-phone-hash-abc123');
      expect(serialized).not.toContain('254712345678');
      expect(serialized).not.toContain('top-secret');
    });

    it('emits notification after reconciliation worker settlement (reconcileMpesaPaymentById)', async () => {
      const orderRow = makeOrderRow({ totalMinor: 20000n });
      const completedOrder = makeOrderRow({ totalMinor: 20000n, status: 'COMPLETED' });
      const processingPayment = makePaymentRow({ amountMinor: 20000n, status: 'PROCESSING' });
      const completedPayment = makePaymentRow({ amountMinor: 20000n, status: 'COMPLETED' });
      const itemJoin = makeOrderItemJoinRow('KCSE Chemistry Past Papers');

      const mock = createScriptedMockDb([
        {
          kind: 'select',
          result: [
            {
              id: PAYMENT_ID,
              orderId: ORDER_ID,
              providerCode: 'MPESA',
              providerReference: 'ws_CO_SECRET_CHECKOUT_REQ_123',
              status: 'PROCESSING',
            },
          ],
        },
        { kind: 'select', result: [orderRow] },
        { kind: 'select', result: [processingPayment] },
        { kind: 'update', result: [completedPayment] },
        { kind: 'update', result: [completedOrder] },
        { kind: 'select', result: [itemJoin] },
        { kind: 'update', result: [] },
        { kind: 'insert', result: [{ id: 'ent-1' }] },
      ]);

      const mockMpesaProvider = {
        providerCode: 'MPESA',
        queryTransactionStatus: vi.fn().mockResolvedValue({
          classification: 'TRANSACTION_CONFIRMED_COMPLETED',
          checkoutRequestId: 'ws_CO_SECRET_CHECKOUT_REQ_123',
          merchantRequestId: 'SECRET_MERCHANT_REQ_999',
          responseCode: '0',
          resultCode: '0',
          resultDesc: 'Success',
          httpStatus: 200,
        }),
      } as unknown as MpesaPaymentProvider;

      const notif = createNotificationSpy();
      const service = new CommerceService({
        db: mock.db,
        paymentProvider: mockMpesaProvider as unknown as PaymentProvider,
        contributorFinanceService: noopFinance,
        notificationService: notif.service,
      });

      const res = await service.reconcileMpesaPaymentById(PAYMENT_ID, 'worker-1');
      expect(res?.status).toBe('COMPLETED');
      expect(mock.remainingSteps()).toBe(0);
      expect(notif.dispatchMock).toHaveBeenCalledTimes(1);
      expect(notif.dispatched[0].deduplicationKey).toBe(`commerce:order-completed:${ORDER_ID}`);
      expect(notif.dispatched[0].message).toContain('KES 200');
      expect(notif.dispatched[0].message).not.toContain('KES 200.00');
    });

    it('emits notification after admin manual reconciliation with COMPLETE_WITH_RECEIPT', async () => {
      const orderRow = makeOrderRow({ totalMinor: 15000n });
      const completedOrder = makeOrderRow({ totalMinor: 15000n, status: 'COMPLETED' });
      const reconPayment = makePaymentRow({
        amountMinor: 15000n,
        status: 'RECONCILIATION_REQUIRED',
      });
      const completedPayment = makePaymentRow({
        amountMinor: 15000n,
        status: 'COMPLETED',
        verifiedReceiptNumber: 'UAH789XYZ1',
        receiptVerificationSource: 'ADMIN_RECONCILED_RECEIPT',
      });
      const itemJoin = makeOrderItemJoinRow('Grade 9 Kiswahili Schemes');

      const mock = createScriptedMockDb([
        { kind: 'select', result: [{ id: PAYMENT_ID, orderId: ORDER_ID }] },
        { kind: 'select', result: [orderRow] },
        { kind: 'select', result: [reconPayment] },
        { kind: 'update', result: [completedPayment] },
        { kind: 'update', result: [completedOrder] },
        { kind: 'select', result: [itemJoin] },
        { kind: 'update', result: [] },
        { kind: 'insert', result: [{ id: 'ent-1' }] },
        // buildEnrichedOrderDto
        { kind: 'select', result: [itemJoin] },
        { kind: 'select', result: [completedPayment] },
      ]);

      const notif = createNotificationSpy();
      const service = new CommerceService({
        db: mock.db,
        contributorFinanceService: noopFinance,
        notificationService: notif.service,
      });

      const res = await service.resolvePaymentReconciliation({
        paymentId: PAYMENT_ID,
        outcome: 'COMPLETE_WITH_RECEIPT',
        verifiedReceiptNumber: 'UAH789XYZ1',
        reason: 'Verified via M-Pesa statement export',
        actorUserId: ADMIN_ID,
      });

      expect(res.payment.status).toBe('COMPLETED');
      expect(res.entitlementsGranted).toBe(1);
      expect(mock.remainingSteps()).toBe(0);
      expect(notif.dispatchMock).toHaveBeenCalledTimes(1);
      expect(notif.dispatched[0].metadata?.verifiedReceiptNumber).toBe('UAH789XYZ1');
      expect(notif.dispatched[0].message).toContain('UAH789XYZ1');
      expect(JSON.stringify(notif.dispatched[0])).not.toContain(ADMIN_ID);
    });

    it('emits notification after non-production payment simulation (processPaymentSuccess) and isolates dispatch errors', async () => {
      const orderRow = makeOrderRow({ totalMinor: 20000n });
      const completedOrder = makeOrderRow({ totalMinor: 20000n, status: 'COMPLETED' });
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
      const itemJoin = makeOrderItemJoinRow('Simulated Resource Title');

      const mock = createScriptedMockDb([
        { kind: 'select', result: [{ id: PAYMENT_ID, orderId: ORDER_ID, providerCode: 'SIMULATION' }] },
        { kind: 'select', result: [orderRow] },
        { kind: 'select', result: [simPayment] },
        { kind: 'update', result: [completedPayment] },
        { kind: 'update', result: [completedOrder] },
        { kind: 'select', result: [itemJoin] },
        { kind: 'update', result: [] },
        { kind: 'insert', result: [{ id: 'ent-1' }] },
        { kind: 'select', result: [itemJoin] },
        { kind: 'select', result: [completedPayment] },
      ]);

      const notif = createNotificationSpy();
      notif.dispatchMock.mockRejectedValueOnce(new Error('Simulated notification DB failure'));
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const service = new CommerceService({
        db: mock.db,
        allowSimulation: true,
        nodeEnv: 'test',
        contributorFinanceService: noopFinance,
        notificationService: notif.service,
      });

      const res = await service.processPaymentSuccess({
        paymentId: PAYMENT_ID,
        providerTransactionId: 'SIM-999',
      });

      expect(res.payment.status).toBe('COMPLETED');
      expect(res.entitlementsGranted).toBe(1);
      expect(mock.remainingSteps()).toBe(0);
      expect(notif.dispatchMock).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it('does NOT emit notification on already-completed retries, failed callbacks, cancelled callbacks, or failed manual reconciliations', async () => {
      // 1. Repeated callback on already-COMPLETED payment
      const completedOrder = makeOrderRow({ status: 'COMPLETED' });
      const completedPayment = makePaymentRow({ status: 'COMPLETED' });
      const repeatCallbackMock = createScriptedMockDb([
        { kind: 'select', result: [{ id: PAYMENT_ID, orderId: ORDER_ID }] },
        { kind: 'select', result: [completedOrder] },
        { kind: 'select', result: [completedPayment] },
      ]);

      const notif = createNotificationSpy();
      const mockMpesaProvider = {
        providerCode: 'MPESA',
        parseCallback: vi.fn().mockReturnValue({
          checkoutRequestId: 'ws_CO_SECRET_CHECKOUT_REQ_123',
          merchantRequestId: 'SECRET_MERCHANT_REQ_999',
          sanitizedSummary: {},
        }),
        queryTransactionStatus: vi.fn().mockResolvedValue({
          classification: 'TRANSACTION_CONFIRMED_FAILED',
          checkoutRequestId: 'ws_CO_SECRET_CHECKOUT_REQ_123',
          merchantRequestId: 'SECRET_MERCHANT_REQ_999',
          responseCode: '0',
          resultCode: '1032',
          resultDesc: 'Request cancelled by user',
          httpStatus: 200,
        }),
      } as unknown as MpesaPaymentProvider;

      const cbService = new CommerceService({
        db: repeatCallbackMock.db,
        paymentProvider: mockMpesaProvider as unknown as PaymentProvider,
        notificationService: notif.service,
      });
      await cbService.handleMpesaCallback({ Body: {} });

      // 2. Repeated simulation processPaymentSuccess on already-COMPLETED payment
      const itemJoin = makeOrderItemJoinRow();
      const repeatSimMock = createScriptedMockDb([
        { kind: 'select', result: [{ id: PAYMENT_ID, orderId: ORDER_ID, providerCode: 'SIMULATION' }] },
        { kind: 'select', result: [completedOrder] },
        { kind: 'select', result: [completedPayment] },
        { kind: 'select', result: [itemJoin] },
        { kind: 'select', result: [completedPayment] },
      ]);
      const simService = new CommerceService({
        db: repeatSimMock.db,
        allowSimulation: true,
        nodeEnv: 'test',
        notificationService: notif.service,
      });
      await simService.processPaymentSuccess({ paymentId: PAYMENT_ID });

      // 3. Daraja worker query returns CANCELLED/FAILED
      const processingOrder = makeOrderRow({ status: 'PROCESSING' });
      const processingPayment = makePaymentRow({ status: 'PROCESSING' });
      const failedOrder = makeOrderRow({ status: 'FAILED' });
      const failedPayment = makePaymentRow({ status: 'FAILED' });
      const failedReconMock = createScriptedMockDb([
        {
          kind: 'select',
          result: [
            {
              id: PAYMENT_ID,
              orderId: ORDER_ID,
              providerCode: 'MPESA',
              providerReference: 'ws_CO_SECRET_CHECKOUT_REQ_123',
              status: 'PROCESSING',
            },
          ],
        },
        { kind: 'select', result: [processingOrder] },
        { kind: 'select', result: [processingPayment] },
        { kind: 'update', result: [failedPayment] },
        { kind: 'select', result: [] },
        { kind: 'update', result: [failedOrder] },
      ]);
      const failedWorkerService = new CommerceService({
        db: failedReconMock.db,
        paymentProvider: mockMpesaProvider as unknown as PaymentProvider,
        notificationService: notif.service,
      });
      await failedWorkerService.reconcileMpesaPaymentById(PAYMENT_ID);

      // 4. Admin manual reconciliation with MARK_FAILED
      const reconPayment = makePaymentRow({ status: 'RECONCILIATION_REQUIRED' });
      const adminFailMock = createScriptedMockDb([
        { kind: 'select', result: [{ id: PAYMENT_ID, orderId: ORDER_ID }] },
        { kind: 'select', result: [processingOrder] },
        { kind: 'select', result: [reconPayment] },
        { kind: 'update', result: [failedPayment] },
        { kind: 'select', result: [] },
        { kind: 'update', result: [failedOrder] },
        { kind: 'select', result: [itemJoin] },
        { kind: 'select', result: [failedPayment] },
      ]);
      const adminFailService = new CommerceService({
        db: adminFailMock.db,
        notificationService: notif.service,
      });
      await adminFailService.resolvePaymentReconciliation({
        paymentId: PAYMENT_ID,
        outcome: 'MARK_FAILED',
        reason: 'Confirmed failed at Safaricom portal',
        actorUserId: ADMIN_ID,
      });

      expect(notif.dispatchMock).not.toHaveBeenCalled();
    });

    it('rejects settlement without notification when already completed in sibling race guard', async () => {
      const completedOrder = makeOrderRow({ status: 'COMPLETED' });
      const reconPayment = makePaymentRow({ status: 'RECONCILIATION_REQUIRED' });
      const mock = createScriptedMockDb([
        { kind: 'select', result: [{ id: PAYMENT_ID, orderId: ORDER_ID }] },
        { kind: 'select', result: [completedOrder] },
        { kind: 'select', result: [reconPayment] },
      ]);
      const notif = createNotificationSpy();
      const service = new CommerceService({
        db: mock.db,
        notificationService: notif.service,
      });

      await expect(
        service.resolvePaymentReconciliation({
          paymentId: PAYMENT_ID,
          outcome: 'COMPLETE_WITH_RECEIPT',
          verifiedReceiptNumber: 'RCPT123',
          reason: 'Testing sibling race block',
          actorUserId: ADMIN_ID,
        }),
      ).rejects.toThrow(InvalidStateTransitionError);

      expect(notif.dispatchMock).not.toHaveBeenCalled();
    });
  });

  describe('WP6-5A-2: Password Change Security Notifications', () => {
    it('emits SECURITY PASSWORD_CHANGED notification after password change commits without exposing secrets', async () => {
      const oldPassword = 'OldSecurePassword123!';
      const newPassword = 'NewSecurePassword456!';
      const oldHash = await argon2.hash(oldPassword, { type: argon2.argon2id });

      const userRow = {
        id: USER_ID,
        email: 'teacher@example.com',
        displayName: 'Teacher One',
        status: 'ACTIVE',
        deletedAt: null,
      };
      const authIdentityRow = {
        id: 'identity-1',
        userId: USER_ID,
        provider: 'LOCAL_PASSWORD',
        passwordHash: oldHash,
        status: 'ACTIVE',
      };

      const mock = createScriptedMockDb([
        { kind: 'select', result: [{ authIdentity: authIdentityRow, user: userRow }] },
        // tx: update passwordHash -> revoke sessions -> insert rotated session
        { kind: 'update', result: [] },
        { kind: 'update', result: [] },
        { kind: 'insert', result: [{ id: ROTATED_SESSION_ID }] },
      ]);

      const notif = createNotificationSpy();
      const authService = new DefaultAuthService(mock.db, notif.service);

      const result = await authService.changePassword({
        userId: USER_ID,
        currentPassword: oldPassword,
        newPassword,
        deviceMetadata: {
          ip: '192.0.2.55',
          userAgent: 'TestAgent/1.0',
          secretDeviceToken: 'sensitive-device-secret',
        },
      });

      expect(result.user.id).toBe(USER_ID);
      expect(result.sessionToken).toBeTruthy();
      expect(mock.remainingSteps()).toBe(0);

      expect(notif.dispatchMock).toHaveBeenCalledTimes(1);
      const event = notif.dispatched[0];
      expect(event.userId).toBe(USER_ID);
      expect(event.category).toBe('SECURITY');
      expect(event.notificationType).toBe('PASSWORD_CHANGED');
      expect(event.priority).toBe('HIGH');
      expect(event.channels).toEqual(['IN_APP', 'EMAIL']);
      expect(event.entityType).toBe('USER');
      expect(event.entityId).toBe(USER_ID);
      expect(event.deduplicationKey).toBe(`security:password-changed:${ROTATED_SESSION_ID}`);

      const serialized = JSON.stringify(event);
      expect(serialized).not.toContain(oldPassword);
      expect(serialized).not.toContain(newPassword);
      expect(serialized).not.toContain(oldHash);
      expect(serialized).not.toContain(result.sessionToken);
      expect(serialized).not.toContain('192.0.2.55');
      expect(serialized).not.toContain('sensitive-device-secret');
    });

    it('keeps password change and session rotation successful even if notification dispatch fails', async () => {
      const oldPassword = 'OldSecurePassword123!';
      const newPassword = 'NewSecurePassword456!';
      const oldHash = await argon2.hash(oldPassword, { type: argon2.argon2id });

      const mock = createScriptedMockDb([
        {
          kind: 'select',
          result: [
            {
              authIdentity: {
                id: 'identity-1',
                userId: USER_ID,
                provider: 'LOCAL_PASSWORD',
                passwordHash: oldHash,
                status: 'ACTIVE',
              },
              user: {
                id: USER_ID,
                email: 'teacher@example.com',
                status: 'ACTIVE',
                deletedAt: null,
              },
            },
          ],
        },
        { kind: 'update', result: [] },
        { kind: 'update', result: [] },
        { kind: 'insert', result: [{ id: ROTATED_SESSION_ID }] },
      ]);

      const notif = createNotificationSpy();
      notif.dispatchMock.mockRejectedValueOnce(new Error('Notification outage'));
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const authService = new DefaultAuthService(mock.db, notif.service);
      const res = await authService.changePassword({
        userId: USER_ID,
        currentPassword: oldPassword,
        newPassword,
      });

      expect(res.sessionToken).toBeTruthy();
      expect(notif.dispatchMock).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it('does NOT emit notification on invalid current password, unchanged password, DB failure, or revokeAllUserSessions()', async () => {
      const currentPassword = 'CorrectPassword123!';
      const hash = await argon2.hash(currentPassword, { type: argon2.argon2id });
      const notif = createNotificationSpy();

      // 1. Invalid current password
      const badPassMock = createScriptedMockDb([
        {
          kind: 'select',
          result: [
            {
              authIdentity: {
                id: 'identity-1',
                userId: USER_ID,
                provider: 'LOCAL_PASSWORD',
                passwordHash: hash,
                status: 'ACTIVE',
              },
              user: { id: USER_ID, status: 'ACTIVE', deletedAt: null },
            },
          ],
        },
      ]);
      await expect(
        new DefaultAuthService(badPassMock.db, notif.service).changePassword({
          userId: USER_ID,
          currentPassword: 'WrongPassword999!',
          newPassword: 'AnotherPassword456!',
        }),
      ).rejects.toThrow(InvalidCredentialsError);

      // 2. Unchanged password
      const samePassMock = createScriptedMockDb([
        {
          kind: 'select',
          result: [
            {
              authIdentity: {
                id: 'identity-1',
                userId: USER_ID,
                provider: 'LOCAL_PASSWORD',
                passwordHash: hash,
                status: 'ACTIVE',
              },
              user: { id: USER_ID, status: 'ACTIVE', deletedAt: null },
            },
          ],
        },
      ]);
      await expect(
        new DefaultAuthService(samePassMock.db, notif.service).changePassword({
          userId: USER_ID,
          currentPassword,
          newPassword: currentPassword,
        }),
      ).rejects.toThrow(AuthError);

      // 3. Transaction rollback on DB error
      const dbFailMock = createScriptedMockDb([
        {
          kind: 'select',
          result: [
            {
              authIdentity: {
                id: 'identity-1',
                userId: USER_ID,
                provider: 'LOCAL_PASSWORD',
                passwordHash: hash,
                status: 'ACTIVE',
              },
              user: { id: USER_ID, status: 'ACTIVE', deletedAt: null },
            },
          ],
        },
        {
          kind: 'update',
          onCall: () => {
            throw new Error('DB deadlock');
          },
        },
      ]);
      await expect(
        new DefaultAuthService(dbFailMock.db, notif.service).changePassword({
          userId: USER_ID,
          currentPassword,
          newPassword: 'AnotherPassword456!',
        }),
      ).rejects.toThrow('DB deadlock');

      // 4. revokeAllUserSessions must not notify as PASSWORD_CHANGED
      const revokeMock = createScriptedMockDb([
        { kind: 'update', result: [{ id: 's1' }, { id: 's2' }] },
      ]);
      const revokedCount = await new DefaultAuthService(
        revokeMock.db,
        notif.service,
      ).revokeAllUserSessions(USER_ID);
      expect(revokedCount).toBe(2);

      expect(notif.dispatchMock).not.toHaveBeenCalled();
    });
  });

  describe('WP6-5A-3: Contributor Application Moderation Notifications', () => {
    const mockRbac = {
      assignRole: vi.fn().mockResolvedValue({}),
      getUserRoles: vi.fn().mockResolvedValue([]),
    } as any;

    beforeEach(() => {
      mockRbac.assignRole.mockClear();
    });

    it('emits CONTRIBUTOR_APPLICATION_APPROVED notification to applicant without leaking adminUserId', async () => {
      const now = new Date('2026-04-01T12:00:00.000Z');
      const appRow = {
        id: APP_ID,
        userId: USER_ID,
        applicationText: 'I teach CBC Grade 6 Math',
        status: 'SUBMITTED',
        reviewNotes: null,
        submittedAt: now,
        reviewedAt: null,
        reviewedBy: null,
      };
      const approvedRow = {
        ...appRow,
        status: 'APPROVED',
        reviewedAt: now,
        reviewedBy: ADMIN_ID,
      };
      const contribRow = {
        id: CONTRIB_ID,
        userId: USER_ID,
        displayName: 'Mwalimu Amina',
        bio: null,
        profileSlug: 'mwalimu-amina',
        status: 'ACTIVE',
        verificationStatus: 'UNVERIFIED',
        createdAt: now,
        updatedAt: now,
      };

      const mock = createScriptedMockDb([
        { kind: 'select', result: [appRow] },
        { kind: 'select', result: [{ id: USER_ID, displayName: 'Mwalimu Amina' }] },
        { kind: 'update', result: [approvedRow] },
        { kind: 'select', result: [] }, // generateUniqueSlug
        { kind: 'select', result: [] }, // existingContributor
        { kind: 'insert', result: [contribRow] },
      ]);

      const notif = createNotificationSpy();
      const service = new DefaultContributorService(mock.db, mockRbac, notif.service);

      const res = await service.reviewApplication(ADMIN_ID, APP_ID, 'APPROVE', 'Welcome aboard!');
      expect(res.application.status).toBe('APPROVED');
      expect(res.contributor?.id).toBe(CONTRIB_ID);
      expect(mockRbac.assignRole).toHaveBeenCalledTimes(1);
      expect(mock.remainingSteps()).toBe(0);

      expect(notif.dispatchMock).toHaveBeenCalledTimes(1);
      const event = notif.dispatched[0];
      expect(event.userId).toBe(USER_ID);
      expect(event.category).toBe('CONTRIBUTOR');
      expect(event.notificationType).toBe('CONTRIBUTOR_APPLICATION_APPROVED');
      expect(event.priority).toBe('NORMAL');
      expect(event.channels).toEqual(['IN_APP', 'EMAIL']);
      expect(event.entityType).toBe('CONTRIBUTOR_APPLICATION');
      expect(event.entityId).toBe(APP_ID);
      expect(event.deduplicationKey).toBe(`contributor:app:${APP_ID}:APPROVE`);
      expect(JSON.stringify(event)).not.toContain(ADMIN_ID);
    });

    it('emits CONTRIBUTOR_APPLICATION_REJECTED notification with bounded, scrubbed feedback and no adminUserId', async () => {
      const now = new Date('2026-04-01T12:00:00.000Z');
      const longNotes = `Please attach CBC teaching samples instead of calling 0712345678. ${'x'.repeat(1200)}`;
      const appRow = {
        id: APP_ID,
        userId: USER_ID,
        applicationText: 'Applying as contributor',
        status: 'UNDER_REVIEW',
        reviewNotes: null,
        submittedAt: now,
        reviewedAt: null,
        reviewedBy: null,
      };
      const rejectedRow = {
        ...appRow,
        status: 'REJECTED',
        reviewNotes: longNotes,
        reviewedAt: now,
        reviewedBy: ADMIN_ID,
      };

      const mock = createScriptedMockDb([
        { kind: 'select', result: [appRow] },
        { kind: 'update', result: [rejectedRow] },
      ]);

      const notif = createNotificationSpy();
      const service = new DefaultContributorService(mock.db, mockRbac, notif.service);

      const res = await service.reviewApplication(ADMIN_ID, APP_ID, 'REJECT', longNotes);
      expect(res.application.status).toBe('REJECTED');
      expect(mock.remainingSteps()).toBe(0);

      expect(notif.dispatchMock).toHaveBeenCalledTimes(1);
      const event = notif.dispatched[0];
      expect(event.userId).toBe(USER_ID);
      expect(event.category).toBe('CONTRIBUTOR');
      expect(event.notificationType).toBe('CONTRIBUTOR_APPLICATION_REJECTED');
      expect(event.priority).toBe('NORMAL');
      expect(event.channels).toEqual(['IN_APP', 'EMAIL']);
      expect(event.entityType).toBe('CONTRIBUTOR_APPLICATION');
      expect(event.entityId).toBe(APP_ID);
      expect(event.deduplicationKey).toBe(`contributor:app:${APP_ID}:REJECT`);

      const reviewNotesMeta = String(event.metadata?.reviewNotes ?? '');
      expect(reviewNotesMeta.length).toBeLessThanOrEqual(1000);
      expect(reviewNotesMeta).not.toContain('0712345678');
      expect(event.message).not.toContain('0712345678');
      expect(JSON.stringify(event)).not.toContain(ADMIN_ID);
    });

    it('prevents duplicate review and duplicate notification when concurrent update affects 0 rows', async () => {
      const now = new Date('2026-04-01T12:00:00.000Z');
      const appRow = {
        id: APP_ID,
        userId: USER_ID,
        applicationText: 'Applying',
        status: 'SUBMITTED',
        reviewNotes: null,
        submittedAt: now,
        reviewedAt: null,
        reviewedBy: null,
      };

      // Concurrent APPROVE loses the conditional UPDATE race -> returns []
      const approveRaceMock = createScriptedMockDb([
        { kind: 'select', result: [appRow] },
        { kind: 'select', result: [{ id: USER_ID, displayName: 'Mwalimu Amina' }] },
        { kind: 'update', result: [] },
      ]);

      // Concurrent REJECT loses the conditional UPDATE race -> returns []
      const rejectRaceMock = createScriptedMockDb([
        { kind: 'select', result: [appRow] },
        { kind: 'update', result: [] },
      ]);

      const notif = createNotificationSpy();

      await expect(
        new DefaultContributorService(approveRaceMock.db, mockRbac, notif.service).reviewApplication(
          ADMIN_ID,
          APP_ID,
          'APPROVE',
        ),
      ).rejects.toThrow(ApplicationAlreadyReviewedError);

      await expect(
        new DefaultContributorService(rejectRaceMock.db, mockRbac, notif.service).reviewApplication(
          ADMIN_ID,
          APP_ID,
          'REJECT',
          'Notes',
        ),
      ).rejects.toThrow(ApplicationAlreadyReviewedError);

      expect(mockRbac.assignRole).not.toHaveBeenCalled();
      expect(notif.dispatchMock).not.toHaveBeenCalled();
    });

    it('completes reviewApplication cleanly if notification dispatch throws', async () => {
      const now = new Date('2026-04-01T12:00:00.000Z');
      const appRow = {
        id: APP_ID,
        userId: USER_ID,
        applicationText: 'Applying',
        status: 'SUBMITTED',
        reviewNotes: null,
        submittedAt: now,
        reviewedAt: null,
        reviewedBy: null,
      };
      const rejectedRow = {
        ...appRow,
        status: 'REJECTED',
        reviewNotes: 'Incomplete details',
        reviewedAt: now,
        reviewedBy: ADMIN_ID,
      };

      const mock = createScriptedMockDb([
        { kind: 'select', result: [appRow] },
        { kind: 'update', result: [rejectedRow] },
      ]);

      const notif = createNotificationSpy();
      notif.dispatchMock.mockRejectedValueOnce(new Error('Notification write failed'));
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const service = new DefaultContributorService(mock.db, mockRbac, notif.service);
      const res = await service.reviewApplication(
        ADMIN_ID,
        APP_ID,
        'REJECT',
        'Incomplete details',
      );

      expect(res.application.status).toBe('REJECTED');
      expect(notif.dispatchMock).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it('does NOT emit notifications from reviewSubmission() or updateContributorStatus() (out of WP6-5A scope)', async () => {
      const now = new Date('2026-04-01T12:00:00.000Z');
      const notif = createNotificationSpy();

      const subMock = createScriptedMockDb([
        { kind: 'select', result: [{ id: 'sub-1', contributorId: CONTRIB_ID, status: 'SUBMITTED' }] },
        {
          kind: 'update',
          result: [
            {
              id: 'sub-1',
              contributorId: CONTRIB_ID,
              title: 'Draft Resource',
              description: null,
              proposedPriceMinor: null,
              proposedCurrencyCode: null,
              status: 'APPROVED',
              resourceId: null,
              submittedAt: now,
              reviewedAt: now,
              reviewedBy: ADMIN_ID,
              createdAt: now,
              updatedAt: now,
            },
          ],
        },
      ]);

      const contribStatusMock = createScriptedMockDb([
        { kind: 'select', result: [{ id: CONTRIB_ID, userId: USER_ID, status: 'ACTIVE' }] },
        {
          kind: 'update',
          result: [
            {
              id: CONTRIB_ID,
              userId: USER_ID,
              displayName: 'Contributor',
              bio: null,
              profileSlug: 'contributor',
              status: 'SUSPENDED',
              verificationStatus: 'UNVERIFIED',
              createdAt: now,
              updatedAt: now,
            },
          ],
        },
      ]);

      await new DefaultContributorService(subMock.db, mockRbac, notif.service).reviewSubmission(
        ADMIN_ID,
        'sub-1',
        'APPROVE',
      );
      await new DefaultContributorService(
        contribStatusMock.db,
        mockRbac,
        notif.service,
      ).updateContributorStatus(ADMIN_ID, CONTRIB_ID, 'SUSPENDED');

      expect(notif.dispatchMock).not.toHaveBeenCalled();
    });
  });
});
