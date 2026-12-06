import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutShell } from '@/components/checkout/checkout-shell';
import { BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type EntitlementDto,
  type InitiatePaymentInput,
  type InitiatePaymentResponseDto,
  type OrderDto,
  type PaymentDto,
} from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';

const mockReplace = vi.fn();
let currentSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: vi.fn(),
    refresh: vi.fn(),
  }),
  useSearchParams: () => currentSearchParams,
}));

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_ID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RESOURCE_ID = '11111111-1111-1111-1111-111111111111';
const PRODUCT_ID = 'aaaaaaaa-1111-1111-1111-111111111111';
const OFFER_ID = '22222222-2222-2222-2222-222222222222';
const ORDER_ID = '44444444-4444-4444-4444-444444444444';
const ORDER_ID_2 = '55555555-5555-4555-8555-555555555555';
const PAYMENT_ID = '66666666-6666-4666-8666-666666666666';

function makeTeacher(overrides: Partial<AuthenticatedUserProfile> = {}): AuthenticatedUserProfile {
  return {
    id: USER_ID,
    email: 'teacher@school.ac.ke',
    phone: '254712345678',
    displayName: 'Mwalimu Amina',
    status: 'ACTIVE',
    roles: ['teacher'],
    permissions: [],
    savedResourceVersionIds: [],
    school: null,
    profileData: {
      curriculum: 'CBC',
      selfDeclaredGrades: [],
      selfDeclaredSubjects: [],
      tscNumber: null,
      schoolId: null,
      countyId: null,
      subCountyId: null,
      wardId: null,
      bio: null,
    },
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

function makePayment(overrides: Partial<PaymentDto> = {}): PaymentDto {
  return {
    id: PAYMENT_ID,
    orderId: ORDER_ID,
    providerCode: 'MPESA',
    providerReference: 'ws_CO_SECRET_REF',
    providerTransactionId: 'TXN_SECRET_999',
    verifiedReceiptNumber: null,
    receiptVerificationSource: null,
    amountMinor: '150000',
    currencyCode: 'KES',
    status: 'PROCESSING',
    verificationAttempts: 1,
    isReconciliationPending: false,
    isRetryableFailure: false,
    requestedAt: '2026-11-24T11:58:00.000Z',
    completedAt: null,
    failedAt: null,
    failureReason: null,
    createdAt: '2026-11-24T11:58:00.000Z',
    updatedAt: '2026-11-24T11:58:00.000Z',
    ...overrides,
  };
}

function makeOrder(overrides: Partial<OrderDto> = {}): OrderDto {
  const totalMinor = overrides.totalMinor ?? '150000';
  const orderId = overrides.id ?? ORDER_ID;
  return {
    id: orderId,
    userId: overrides.userId ?? USER_ID,
    currencyCode: 'KES',
    totalMinor,
    status: 'PENDING',
    idempotencyKey: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    resourceId: RESOURCE_ID,
    latestPayment: null,
    canRetryPayment: true,
    recoveryStatus: 'READY_TO_PAY',
    items: [
      {
        id: '77777777-7777-4777-8777-777777777777',
        orderId,
        productId: PRODUCT_ID,
        productName: 'Grade 10 Physics CBC Revision Kit',
        resourceId: RESOURCE_ID,
        resourceTitle: 'Grade 10 Physics CBC Revision Kit',
        resourceSlug: 'grade-10-physics-kit',
        offerId: OFFER_ID,
        quantity: 1,
        unitPriceMinor: totalMinor,
        totalMinor,
        createdAt: '2026-11-24T11:57:00.000Z',
      },
    ],
    createdAt: '2026-11-24T11:57:00.000Z',
    updatedAt: '2026-11-24T11:57:00.000Z',
    ...overrides,
  };
}

function makeEntitlement(overrides: Partial<EntitlementDto> = {}): EntitlementDto {
  return {
    id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    userId: USER_ID,
    resourceId: RESOURCE_ID,
    sourceOrderId: '33333333-3333-4333-8333-333333333333',
    status: 'ACTIVE',
    startsAt: '2026-11-01T00:00:00.000Z',
    endsAt: '2027-11-01T00:00:00.000Z',
    revokedAt: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

function createStage2CApiMock(params: {
  getOrderByIdResult?:
    | OrderDto
    | Error
    | ((orderId: string, signal?: AbortSignal) => Promise<OrderDto>);
  entitlementsResult?:
    | EntitlementDto[]
    | Error
    | ((signal?: AbortSignal) => Promise<EntitlementDto[]>);
  initiatePaymentResult?:
    | InitiatePaymentResponseDto
    | Error
    | ((
        input: InitiatePaymentInput,
        signal?: AbortSignal,
      ) => Promise<InitiatePaymentResponseDto>);
} = {}) {
  const client = new BrowserApiClient({
    fetchImpl: vi.fn(async () => new Response(JSON.stringify({ data: null }), { status: 401 })),
  });

  const getOrderByIdSpy = vi
    .spyOn(client, 'getOrderById')
    .mockImplementation(async (orderId, signal) => {
      const handler = params.getOrderByIdResult;
      if (typeof handler === 'function') {
        return handler(orderId, signal);
      }
      if (handler instanceof Error) {
        throw handler;
      }
      return handler ?? makeOrder({ id: orderId });
    });

  const getEntitlementsSpy = vi
    .spyOn(client, 'getUserEntitlements')
    .mockImplementation(async (signal) => {
      const handler = params.entitlementsResult;
      if (typeof handler === 'function') {
        return handler(signal);
      }
      if (handler instanceof Error) {
        throw handler;
      }
      return handler ?? [];
    });

  const initiatePaymentSpy = vi
    .spyOn(client, 'initiatePayment')
    .mockImplementation(async (input, signal) => {
      const handler = params.initiatePaymentResult;
      if (typeof handler === 'function') {
        return handler(input, signal);
      }
      if (handler instanceof Error) {
        throw handler;
      }
      return (
        handler ?? {
          payment: makePayment({ status: 'PROCESSING' }),
          order: makeOrder({
            id: input.orderId,
            status: 'PROCESSING',
            recoveryStatus: 'PAYMENT_PROCESSING',
            canRetryPayment: false,
            latestPayment: makePayment({ status: 'PROCESSING' }),
          }),
        }
      );
    });

  const getPaymentByIdSpy = vi.spyOn(client, 'getPaymentById');

  return {
    client,
    getOrderByIdSpy,
    getEntitlementsSpy,
    initiatePaymentSpy,
    getPaymentByIdSpy,
  };
}

function renderCheckout(
  apiClient: BrowserApiClient,
  user: AuthenticatedUserProfile | null = makeTeacher(),
) {
  return render(
    <AuthProvider apiClient={apiClient} initialUser={user} skipInitialFetch>
      <CheckoutShell apiClient={apiClient} />
    </AuthProvider>,
  );
}

describe('Stage 2C Phase 2: M-Pesa Payment Panel, Entitlement Readiness & Bounded Polling', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockReplace.mockReset();
    currentSearchParams = new URLSearchParams(
      `orderId=${ORDER_ID}&resourceSlug=grade-10-physics-kit&country=ke`,
    );
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('Entitlement Readiness Safeguard', () => {
    it('1. while entitlement request is pending (CHECKING), order card remains visible and payment controls are disabled/unavailable', async () => {
      let resolveEntitlements!: (value: EntitlementDto[]) => void;
      const api = createStage2CApiMock({
        getOrderByIdResult: makeOrder({ status: 'PENDING', recoveryStatus: 'READY_TO_PAY' }),
        entitlementsResult: () =>
          new Promise<EntitlementDto[]>((resolve) => {
            resolveEntitlements = resolve;
          }),
      });

      const { container } = renderCheckout(api.client);

      expect(await screen.findByTestId('checkout-order-card')).toBeDefined();
      expect(await screen.findByTestId('checkout-entitlement-checking')).toBeDefined();
      expect(container.querySelector('input[type="tel"]')).toBeNull();
      expect(screen.queryByTestId('checkout-pay-mpesa-btn')).toBeNull();
      expect(api.initiatePaymentSpy).not.toHaveBeenCalled();

      await act(async () => {
        resolveEntitlements([]);
      });

      expect(await screen.findByTestId('checkout-mpesa-phone-input')).toBeDefined();
      expect(api.initiatePaymentSpy).not.toHaveBeenCalled();
    });

    it('2. when entitlement check succeeds with no match, profile prefill requires explicit masked confirmation and never auto-submits or leaks raw MSISDN', async () => {
      const api = createStage2CApiMock({
        getOrderByIdResult: makeOrder({ status: 'PENDING', recoveryStatus: 'READY_TO_PAY' }),
        entitlementsResult: [],
      });

      const { container } = renderCheckout(api.client, makeTeacher({ phone: '254712345678' }));

      const phoneInput = (await screen.findByTestId(
        'checkout-mpesa-phone-input',
      )) as HTMLInputElement;
      expect(phoneInput.value).toBe('0712345678');
      expect(screen.getByTestId('checkout-mpesa-masked-phone').textContent).toBe('2547•••••678');
      expect(container.innerHTML).not.toContain('254712345678');
      expect(container.innerHTML).not.toContain('rounded-full');
      expect(container.innerHTML).not.toContain('border-l-4');
      expect(api.initiatePaymentSpy).not.toHaveBeenCalled();

      // Attempting submit without checking explicit confirmation stays local
      fireEvent.click(screen.getByTestId('checkout-pay-mpesa-btn'));
      expect(api.initiatePaymentSpy).not.toHaveBeenCalled();
      expect(screen.getByRole('alert').textContent).toContain('Confirm your masked M-Pesa number');
    });

    it('3. when entitlement check finds active matching entitlement, lifecycle becomes ALREADY_ENTITLED with download links and no payment form', async () => {
      const api = createStage2CApiMock({
        getOrderByIdResult: makeOrder({ status: 'PENDING', recoveryStatus: 'READY_TO_PAY' }),
        entitlementsResult: [makeEntitlement()],
      });

      renderCheckout(api.client);

      expect(await screen.findByTestId('checkout-order-download-link')).toBeDefined();
      expect(screen.getByTestId('checkout-order-status-badge').textContent).toBe('Access Active');
      expect(screen.queryByTestId('checkout-mpesa-phone-input')).toBeNull();
      expect(screen.queryByTestId('checkout-pay-mpesa-btn')).toBeNull();
      expect(api.initiatePaymentSpy).not.toHaveBeenCalled();
    });

    it('4. when entitlement check fails with non-401 (UNAVAILABLE), payment fails closed, order viewing/refresh remain, and Retry Access Check recovers deliberately', async () => {
      let attempt = 0;
      const api = createStage2CApiMock({
        getOrderByIdResult: makeOrder({ status: 'PENDING', recoveryStatus: 'READY_TO_PAY' }),
        entitlementsResult: async () => {
          attempt += 1;
          if (attempt === 1) {
            throw new ApiClientError({
              status: 503,
              code: 'SERVICE_UNAVAILABLE',
              message: 'Entitlement service unavailable',
            });
          }
          return [];
        },
      });

      renderCheckout(api.client);

      expect(await screen.findByTestId('checkout-entitlement-unavailable')).toBeDefined();
      expect(screen.getByTestId('checkout-order-card')).toBeDefined();
      expect(screen.getByTestId('checkout-order-refresh-btn')).toBeDefined();
      expect(screen.queryByTestId('checkout-mpesa-phone-input')).toBeNull();
      expect(screen.queryByTestId('checkout-pay-mpesa-btn')).toBeNull();
      expect(api.initiatePaymentSpy).not.toHaveBeenCalled();

      // Deliberate manual access retry succeeds cleanly without duplicate calls
      fireEvent.click(screen.getByTestId('checkout-retry-entitlement-btn'));
      expect(await screen.findByTestId('checkout-mpesa-phone-input')).toBeDefined();
      expect(api.getEntitlementsSpy).toHaveBeenCalledTimes(2);
    });

    it('5. when entitlement check returns 401 UNAUTHENTICATED, auth-required view renders and order/phone details are hidden', async () => {
      const api = createStage2CApiMock({
        getOrderByIdResult: makeOrder({ status: 'PENDING', recoveryStatus: 'READY_TO_PAY' }),
        entitlementsResult: async () => {
          throw new ApiClientError({
            status: 401,
            code: 'UNAUTHENTICATED',
            message: 'Session expired',
          });
        },
      });

      renderCheckout(api.client);

      expect(await screen.findByTestId('checkout-auth-required')).toBeDefined();
      expect(screen.queryByTestId('checkout-order-card')).toBeNull();
      expect(screen.queryByTestId('checkout-mpesa-phone-input')).toBeNull();
      expect(mockReplace).toHaveBeenCalledWith(expect.stringContaining('/login?next='));
    });

    it('6. rejects stale entitlement response across order/user scope changes so old scope cannot unlock new scope', async () => {
      let resolveFirstEnt!: (value: EntitlementDto[]) => void;
      let firstEntSignal: AbortSignal | undefined;
      let resolveSecondEnt!: (value: EntitlementDto[]) => void;
      let callCount = 0;

      const api = createStage2CApiMock({
        getOrderByIdResult: async (orderId) =>
          makeOrder({
            id: orderId,
            userId: orderId === ORDER_ID_2 ? USER_ID_B : USER_ID,
            status: 'PENDING',
            recoveryStatus: 'READY_TO_PAY',
          }),
        entitlementsResult: async (signal) => {
          callCount += 1;
          if (callCount === 1) {
            firstEntSignal = signal;
            return new Promise<EntitlementDto[]>((resolve) => {
              resolveFirstEnt = resolve;
            });
          }
          return new Promise<EntitlementDto[]>((resolve) => {
            resolveSecondEnt = resolve;
          });
        },
      });

      const { rerender } = renderCheckout(api.client, makeTeacher({ id: USER_ID }));
      expect(await screen.findByTestId('checkout-entitlement-checking')).toBeDefined();
      expect(firstEntSignal?.aborted).toBe(false);

      // Switch order & user before first entitlement request resolves
      currentSearchParams = new URLSearchParams(`orderId=${ORDER_ID_2}&country=ke`);
      rerender(
        <AuthProvider
          apiClient={api.client}
          initialUser={makeTeacher({ id: USER_ID_B })}
          skipInitialFetch
        >
          <CheckoutShell apiClient={api.client} />
        </AuthProvider>,
      );

      expect(firstEntSignal?.aborted).toBe(true);
      expect(await screen.findByTestId('checkout-entitlement-checking')).toBeDefined();

      // Late resolution of first entitlement call must NOT enable payment on ORDER_ID_2 / USER_ID_B
      await act(async () => {
        resolveFirstEnt([]);
      });
      expect(screen.queryByTestId('checkout-mpesa-phone-input')).toBeNull();
      expect(screen.getByTestId('checkout-entitlement-checking')).toBeDefined();

      // Resolve current scope with active entitlement -> blocks payment cleanly
      await act(async () => {
        resolveSecondEnt([makeEntitlement({ userId: USER_ID_B })]);
      });
      expect(await screen.findByTestId('checkout-order-download-link')).toBeDefined();
      expect(screen.queryByTestId('checkout-mpesa-phone-input')).toBeNull();
    });

    it('7. PAYMENT_PROCESSING polling and visibility remain active even while entitlement check is CHECKING or UNAVAILABLE', async () => {
      const api = createStage2CApiMock({
        getOrderByIdResult: makeOrder({
          status: 'PROCESSING',
          recoveryStatus: 'PAYMENT_PROCESSING',
          canRetryPayment: false,
          latestPayment: makePayment({ status: 'PROCESSING' }),
        }),
        entitlementsResult: async () => {
          throw new ApiClientError({
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            message: 'Entitlement check failed',
          });
        },
      });

      renderCheckout(api.client);

      expect(await screen.findByTestId('checkout-payment-polling-active')).toBeDefined();
      expect(screen.getByTestId('checkout-order-status-badge').textContent).toBe(
        'Payment Processing',
      );
      expect(screen.queryByTestId('checkout-entitlement-unavailable')).toBeNull();
    });
  });

  describe('Phone Validation, Single-Flight Payment Initiation & Response Normalization', () => {
    it('8. validates Kenyan phone formats, normalizes to MSISDN, enforces single-flight click guard, and calls loadRecoveredOrderById once after valid 201', async () => {
      let resolveInitiate!: (val: InitiatePaymentResponseDto) => void;
      let orderCall = 0;

      const processingOrder = makeOrder({
        status: 'PROCESSING',
        recoveryStatus: 'PAYMENT_PROCESSING',
        canRetryPayment: false,
        latestPayment: makePayment({ status: 'PROCESSING' }),
      });

      const api = createStage2CApiMock({
        getOrderByIdResult: async () => {
          orderCall += 1;
          if (orderCall === 1) {
            return makeOrder({ status: 'PENDING', recoveryStatus: 'READY_TO_PAY' });
          }
          return processingOrder;
        },
        entitlementsResult: [],
        initiatePaymentResult: () =>
          new Promise<InitiatePaymentResponseDto>((resolve) => {
            resolveInitiate = resolve;
          }),
      });

      renderCheckout(api.client, makeTeacher({ phone: null }));

      const phoneInput = (await screen.findByTestId(
        'checkout-mpesa-phone-input',
      )) as HTMLInputElement;

      // Flush pending React passive effects before typing into controlled input
      await act(async () => {});

      // Rejects invalid landline
      fireEvent.change(phoneInput, { target: { value: '0201234567' } });
      expect(phoneInput.value).toBe('0201234567');
      fireEvent.click(screen.getByTestId('checkout-pay-mpesa-btn'));
      expect((await screen.findByRole('alert')).textContent).toContain('valid Kenyan M-Pesa');
      expect(api.initiatePaymentSpy).not.toHaveBeenCalled();

      // Accepts formatted +254 mobile number + explicit confirmation
      fireEvent.change(phoneInput, { target: { value: '+254 (712) 345-678' } });
      expect(screen.getByTestId('checkout-mpesa-masked-phone').textContent).toBe('2547•••••678');
      fireEvent.click(screen.getByTestId('checkout-mpesa-confirm-checkbox'));

      const payBtn = screen.getByTestId('checkout-pay-mpesa-btn') as HTMLButtonElement;
      fireEvent.click(payBtn);
      fireEvent.click(payBtn);
      fireEvent.click(payBtn);

      expect(api.initiatePaymentSpy).toHaveBeenCalledTimes(1);
      expect(api.initiatePaymentSpy).toHaveBeenCalledWith(
        {
          orderId: ORDER_ID,
          providerCode: 'MPESA',
          phoneNumber: '254712345678',
        },
        expect.any(AbortSignal),
      );
      expect(payBtn.disabled).toBe(true);
      expect(payBtn.getAttribute('aria-busy')).toBe('true');

      await act(async () => {
        resolveInitiate({
          payment: makePayment({ status: 'PROCESSING' }),
          order: processingOrder,
        });
      });

      expect(await screen.findByTestId('checkout-payment-polling-active')).toBeDefined();
      expect(screen.getByTestId('checkout-order-status-badge').textContent).toBe(
        'Payment Processing',
      );
      expect(api.getOrderByIdSpy).toHaveBeenCalledTimes(2);
      expect(api.getPaymentByIdSpy).not.toHaveBeenCalled();
    });

    it('9. fails closed on malformed 201 initiation response, reconciles via GET /orders/:id, and preserves validated fallback on transient GET /orders/:id error', async () => {
      // 9A: Malformed 201 (fractional totalMinor) triggers read-only GET /orders/:id reconciliation
      let orderCall = 0;
      const malformedApi = createStage2CApiMock({
        getOrderByIdResult: async () => {
          orderCall += 1;
          if (orderCall === 1) {
            return makeOrder({ status: 'PENDING', recoveryStatus: 'READY_TO_PAY' });
          }
          return makeOrder({
            status: 'PROCESSING',
            recoveryStatus: 'PAYMENT_PROCESSING',
            canRetryPayment: false,
            latestPayment: makePayment({ status: 'PROCESSING' }),
          });
        },
        entitlementsResult: [],
        initiatePaymentResult: {
          payment: makePayment({ status: 'PROCESSING' }),
          order: makeOrder({ totalMinor: '150.50' }),
        },
      });

      const r1 = renderCheckout(malformedApi.client);
      await screen.findByTestId('checkout-mpesa-phone-input');
      fireEvent.click(screen.getByTestId('checkout-mpesa-confirm-checkbox'));
      fireEvent.click(screen.getByTestId('checkout-pay-mpesa-btn'));

      expect(await screen.findByTestId('checkout-payment-polling-active')).toBeDefined();
      expect(malformedApi.initiatePaymentSpy).toHaveBeenCalledTimes(1);
      expect(malformedApi.getOrderByIdSpy).toHaveBeenCalledTimes(2);
      r1.unmount();

      // 9B: Valid 201 followed by transient 503 on GET /orders/:id falls back safely to validated snapshot
      let orderCall2 = 0;
      const fallbackApi = createStage2CApiMock({
        getOrderByIdResult: async () => {
          orderCall2 += 1;
          if (orderCall2 === 1) {
            return makeOrder({ status: 'PENDING', recoveryStatus: 'READY_TO_PAY' });
          }
          throw new ApiClientError({
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            message: 'Temporary outage',
          });
        },
        entitlementsResult: [],
      });

      renderCheckout(fallbackApi.client);
      await screen.findByTestId('checkout-mpesa-phone-input');
      fireEvent.click(screen.getByTestId('checkout-mpesa-confirm-checkbox'));
      fireEvent.click(screen.getByTestId('checkout-pay-mpesa-btn'));

      expect(await screen.findByTestId('checkout-payment-polling-active')).toBeDefined();
      expect(fallbackApi.initiatePaymentSpy).toHaveBeenCalledTimes(1);
    });

    it('10. handles 409 ORDER_PAYMENT_IN_PROGRESS, 409 ALREADY_ENTITLED, and network failures without auto-resubmitting POST /payments', async () => {
      // 10A: 409 ORDER_PAYMENT_IN_PROGRESS reconciles to PAYMENT_PROCESSING
      let callA = 0;
      const conflictApi = createStage2CApiMock({
        getOrderByIdResult: async () => {
          callA += 1;
          if (callA === 1) {
            return makeOrder({ status: 'PENDING', recoveryStatus: 'READY_TO_PAY' });
          }
          return makeOrder({
            status: 'PROCESSING',
            recoveryStatus: 'PAYMENT_PROCESSING',
            canRetryPayment: false,
            latestPayment: makePayment({ status: 'PROCESSING' }),
          });
        },
        entitlementsResult: [],
        initiatePaymentResult: async () => {
          throw new ApiClientError({
            status: 409,
            code: 'ORDER_PAYMENT_IN_PROGRESS',
            message: 'RAW_CONFLICT_254712345678',
          });
        },
      });

      const rA = renderCheckout(conflictApi.client);
      await screen.findByTestId('checkout-mpesa-phone-input');
      fireEvent.click(screen.getByTestId('checkout-mpesa-confirm-checkbox'));
      fireEvent.click(screen.getByTestId('checkout-pay-mpesa-btn'));

      expect(await screen.findByTestId('checkout-payment-polling-active')).toBeDefined();
      expect(conflictApi.initiatePaymentSpy).toHaveBeenCalledTimes(1);
      expect(conflictApi.getOrderByIdSpy).toHaveBeenCalledTimes(2);
      rA.unmount();

      // 10B: 409 ALREADY_ENTITLED refreshes entitlements and switches to ALREADY_ENTITLED
      let entCall = 0;
      const entitledApi = createStage2CApiMock({
        getOrderByIdResult: makeOrder({ status: 'PENDING', recoveryStatus: 'READY_TO_PAY' }),
        entitlementsResult: async () => {
          entCall += 1;
          return entCall === 1 ? [] : [makeEntitlement()];
        },
        initiatePaymentResult: async () => {
          throw new ApiClientError({
            status: 409,
            code: 'ALREADY_ENTITLED',
            message: 'Already owns entitlement',
          });
        },
      });

      const rB = renderCheckout(entitledApi.client);
      await screen.findByTestId('checkout-mpesa-phone-input');
      fireEvent.click(screen.getByTestId('checkout-mpesa-confirm-checkbox'));
      fireEvent.click(screen.getByTestId('checkout-pay-mpesa-btn'));

      expect(await screen.findByTestId('checkout-order-download-link')).toBeDefined();
      expect(entitledApi.initiatePaymentSpy).toHaveBeenCalledTimes(1);
      expect(entitledApi.getEntitlementsSpy).toHaveBeenCalledTimes(2);
      rB.unmount();

      // 10C: Network error keeps sanitized error and reconciles via GET /orders/:id without re-POSTing
      const networkApi = createStage2CApiMock({
        getOrderByIdResult: makeOrder({ status: 'PENDING', recoveryStatus: 'READY_TO_PAY' }),
        entitlementsResult: [],
        initiatePaymentResult: async () => {
          throw new TypeError('Failed to fetch');
        },
      });

      renderCheckout(networkApi.client);
      await screen.findByTestId('checkout-mpesa-phone-input');
      fireEvent.click(screen.getByTestId('checkout-mpesa-confirm-checkbox'));
      fireEvent.click(screen.getByTestId('checkout-pay-mpesa-btn'));

      expect(await screen.findByTestId('checkout-payment-error')).toBeDefined();
      expect(networkApi.initiatePaymentSpy).toHaveBeenCalledTimes(1);
      expect(networkApi.getOrderByIdSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('Mandatory Payment Safety Rules & Bounded 180s Polling', () => {
    it('11. CANCELLED order or payment is strictly terminal even with contradictory backend retry flags', async () => {
      const cancelledPaymentApi = createStage2CApiMock({
        getOrderByIdResult: makeOrder({
          status: 'PROCESSING',
          recoveryStatus: 'RETRY_ALLOWED',
          canRetryPayment: true,
          latestPayment: makePayment({
            status: 'CANCELLED',
            isRetryableFailure: true,
            failureReason: 'Request cancelled by user 254712345678',
          }),
        }),
        entitlementsResult: [],
      });

      const { container } = renderCheckout(cancelledPaymentApi.client);

      expect(await screen.findByTestId('checkout-order-card')).toBeDefined();
      expect(screen.getByTestId('checkout-order-status-badge').textContent).toBe('Cancelled');
      expect(container.querySelector('input[type="tel"]')).toBeNull();
      expect(screen.queryByTestId('checkout-pay-mpesa-btn')).toBeNull();
      expect(screen.queryByTestId('checkout-order-refresh-btn')).toBeNull();
      expect(screen.getByTestId('checkout-order-return-link')).toBeDefined();
      expect(cancelledPaymentApi.initiatePaymentSpy).not.toHaveBeenCalled();
    });

    it('12. PAYMENT_PENDING_DISPATCH and RECONCILIATION_REQUIRED remain visible, block initiation, and make no self-recovery claims', async () => {
      const pendingApi = createStage2CApiMock({
        getOrderByIdResult: makeOrder({
          status: 'PROCESSING',
          recoveryStatus: 'PAYMENT_PENDING_DISPATCH',
          canRetryPayment: false,
          latestPayment: makePayment({ status: 'PENDING', isReconciliationPending: false }),
        }),
        entitlementsResult: [],
      });

      const r1 = renderCheckout(pendingApi.client);
      expect(await screen.findByTestId('checkout-payment-blocked-notice')).toBeDefined();
      expect(screen.getByTestId('checkout-order-status-badge').textContent).toBe(
        'Verification Pending',
      );
      expect(screen.queryByTestId('checkout-mpesa-phone-input')).toBeNull();
      expect(screen.queryByTestId('checkout-pay-mpesa-btn')).toBeNull();
      expect(screen.getByTestId('checkout-order-refresh-btn')).toBeDefined();
      r1.unmount();

      const reconApi = createStage2CApiMock({
        getOrderByIdResult: makeOrder({
          status: 'PROCESSING',
          recoveryStatus: 'RECONCILIATION_REQUIRED',
          canRetryPayment: false,
          latestPayment: makePayment({
            status: 'RECONCILIATION_REQUIRED',
            isReconciliationPending: true,
          }),
        }),
        entitlementsResult: [],
      });

      renderCheckout(reconApi.client);
      expect(await screen.findByTestId('checkout-payment-blocked-notice')).toBeDefined();
      expect(screen.getByTestId('checkout-order-status-badge').textContent).toBe(
        'Under Verification',
      );
      expect(screen.queryByTestId('checkout-mpesa-phone-input')).toBeNull();
      expect(reconApi.initiatePaymentSpy).not.toHaveBeenCalled();
    });

    it('13. executes bounded polling (4s < 60s, 8s >= 60s, 15s on 429), stops strictly at 180s, and renders verified receipt only on consistent COMPLETED', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date('2026-11-24T12:00:00.000Z'));

      let pollCount = 0;
      const rateLimitApi = createStage2CApiMock({
        getOrderByIdResult: async () => {
          pollCount += 1;
          if (pollCount === 3) {
            throw new ApiClientError({
              status: 429,
              code: 'RATE_LIMITED',
              message: 'Too many requests',
            });
          }
          return makeOrder({
            status: 'PROCESSING',
            recoveryStatus: 'PAYMENT_PROCESSING',
            canRetryPayment: false,
            latestPayment: makePayment({ status: 'PROCESSING' }),
          });
        },
        entitlementsResult: [],
      });

      const view = renderCheckout(rateLimitApi.client);
      await waitFor(() => {
        expect(screen.getByTestId('checkout-payment-polling-active')).toBeDefined();
      });
      expect(rateLimitApi.getOrderByIdSpy).toHaveBeenCalledTimes(1);

      // 4s -> poll 2
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4_000);
      });
      expect(rateLimitApi.getOrderByIdSpy).toHaveBeenCalledTimes(2);

      // +4s -> poll 3 (triggers 429 RATE_LIMITED -> 15s backoff)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4_000);
      });
      expect(rateLimitApi.getOrderByIdSpy).toHaveBeenCalledTimes(3);

      // At +14s (< 15s), no extra poll yet
      await act(async () => {
        await vi.advanceTimersByTimeAsync(14_000);
      });
      expect(rateLimitApi.getOrderByIdSpy).toHaveBeenCalledTimes(3);

      // At +1s (15s elapsed since 429), poll 4 fires
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
      });
      expect(rateLimitApi.getOrderByIdSpy).toHaveBeenCalledTimes(4);

      // Advance past 180s window -> stops strictly and shows timeout notice
      await act(async () => {
        await vi.advanceTimersByTimeAsync(170_000);
      });
      expect(screen.getByTestId('checkout-payment-polling-timeout')).toBeDefined();
      const countAtTimeout = rateLimitApi.getOrderByIdSpy.mock.calls.length;

      // No further polls after 180s timeout
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(rateLimitApi.getOrderByIdSpy).toHaveBeenCalledTimes(countAtTimeout);
      view.unmount();

      // Transition from PROCESSING -> COMPLETED triggers single entitlement sync and displays verified receipt
      let settlePoll = 0;
      const completedApi = createStage2CApiMock({
        getOrderByIdResult: async () => {
          settlePoll += 1;
          if (settlePoll === 1) {
            return makeOrder({
              status: 'PROCESSING',
              recoveryStatus: 'PAYMENT_PROCESSING',
              canRetryPayment: false,
              latestPayment: makePayment({ status: 'PROCESSING' }),
            });
          }
          return makeOrder({
            status: 'COMPLETED',
            recoveryStatus: 'COMPLETED',
            canRetryPayment: false,
            latestPayment: makePayment({
              status: 'COMPLETED',
              completedAt: '2026-11-24T12:00:04.000Z',
              verifiedReceiptNumber: 'UA99887766',
              receiptVerificationSource: 'PROVIDER_VERIFIED_RECEIPT',
            }),
          });
        },
        entitlementsResult: [],
      });

      const completedView = renderCheckout(completedApi.client);
      await waitFor(() => {
        expect(screen.getByTestId('checkout-payment-polling-active')).toBeDefined();
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(4_000);
      });

      await waitFor(() => {
        expect(screen.getByTestId('checkout-order-status-badge').textContent).toBe('Completed');
      });
      expect(screen.getByTestId('checkout-order-verified-receipt').textContent).toBe('UA99887766');
      expect(screen.getByTestId('checkout-order-download-link')).toBeDefined();
      // Initial entitlement check + 1 post-completion sync = 2 calls total (no duplicates)
      expect(completedApi.getEntitlementsSpy).toHaveBeenCalledTimes(2);
      completedView.unmount();

      // Confirm unmount cleans up timers (zero further polls)
      const countAfterUnmount = completedApi.getOrderByIdSpy.mock.calls.length;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000);
      });
      expect(completedApi.getOrderByIdSpy).toHaveBeenCalledTimes(countAfterUnmount);
    });
  });
});
