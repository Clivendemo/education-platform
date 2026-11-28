import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutShell } from '@/components/checkout/checkout-shell';
import { BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type CatalogueResourceDetailDto,
  type CheckoutOrderInput,
  type EntitlementDto,
  type OfferDto,
  type OrderDto,
  type PaymentDto,
  type ProductDto,
} from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';
import {
  getOrCreateCheckoutIdempotencyKey,
  readCheckoutIdempotencyRecord,
} from '@/lib/commerce/checkout-idempotency';
import {
  readCheckoutAttemptMarker,
  shouldRetireCheckoutIdempotencyKeyForOrder,
  validateOrderDtoShape,
  writeCheckoutAttemptMarker,
} from '@/lib/commerce/checkout-order';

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
const RESOURCE_ID = '11111111-1111-1111-1111-111111111111';
const RESOURCE_ID_B = '11111111-1111-1111-1111-111111111112';
const PRODUCT_ID = 'aaaaaaaa-1111-1111-1111-111111111111';
const OFFER_ID = '22222222-2222-2222-2222-222222222222';
const OFFER_ID_B = '22222222-2222-2222-2222-222222222223';
const ORDER_ID = '44444444-4444-4444-4444-444444444444';
const ORDER_ID_2 = '55555555-5555-4555-8555-555555555555';
const PAYMENT_ID = '66666666-6666-4666-8666-666666666666';

const mockTeacher: AuthenticatedUserProfile = {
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
};

function makeResourceDetail(
  overrides: Partial<CatalogueResourceDetailDto> = {},
): CatalogueResourceDetailDto {
  return {
    id: RESOURCE_ID,
    title: 'Grade 10 Physics CBC Revision Kit',
    slug: 'grade-10-physics-kit',
    description: 'Full worked examples and CBC practical schemes.',
    qualityLabel: 'PREMIUM',
    quality: {
      label: 'PREMIUM',
      displayMark: '⭐',
      isVerified: true,
      verifiedAt: '2026-11-01T08:00:00.000Z',
    },
    sourceName: null,
    sourceReference: null,
    resourceType: {
      id: 'rt-1',
      code: 'NOTES_REVISION',
      name: 'Notes & Revision',
      slug: 'notes-revision',
      pillar: 'NOTES_REVISION',
    },
    country: {
      id: 'ke-1',
      name: 'Kenya',
      isoCode: 'KE',
      urlPrefix: 'ke',
    },
    curriculum: { id: 'curr-1', code: 'CBC', name: 'CBC Curriculum' },
    curriculumVersion: null,
    educationLevel: null,
    grade: { id: 'g-10', code: 'GRADE_10', name: 'Grade 10' },
    pathway: null,
    subject: { id: 'subj-phy', code: 'PHY', name: 'Physics' },
    topic: null,
    school: null,
    academicYear: 2026,
    term: 1,
    publishedVersion: {
      id: 'pv-1',
      versionNumber: 1,
      versionLabel: 'v1.0',
      title: 'Grade 10 Physics CBC Revision Kit',
      publishedAt: '2026-11-01T08:00:00.000Z',
    },
    fileCount: 1,
    primaryFile: {
      id: 'file-1',
      originalFilename: 'physics-kit.pdf',
      fileExtension: 'pdf',
      fileType: 'MAIN_DOCUMENT',
      mimeType: 'application/pdf',
      fileSizeBytes: 204800,
    },
    files: [
      {
        id: 'file-1',
        originalFilename: 'physics-kit.pdf',
        fileExtension: 'pdf',
        fileType: 'MAIN_DOCUMENT',
        mimeType: 'application/pdf',
        fileSizeBytes: 204800,
        isPrimary: true,
        sequenceOrder: 1,
      },
    ],
    commerce: {
      isPaid: true,
      isPurchasable: true,
      pricingStatus: 'PAID_AVAILABLE',
      currencyCode: 'KES',
      priceMinor: '150000',
      productId: PRODUCT_ID,
      offerId: OFFER_ID,
    },
    ...overrides,
  };
}

function makeOffer(overrides: Partial<OfferDto> = {}): OfferDto {
  return {
    id: OFFER_ID,
    productId: PRODUCT_ID,
    currencyCode: 'KES',
    priceMinor: '150000',
    commercialStatus: 'ACTIVE',
    startsAt: '2026-11-01T00:00:00.000Z',
    endsAt: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeProduct(overrides: Partial<ProductDto> = {}): ProductDto {
  return {
    id: PRODUCT_ID,
    name: 'Grade 10 Physics CBC Revision Kit',
    productType: 'RESOURCE',
    resourceId: RESOURCE_ID,
    bundleId: null,
    status: 'ACTIVE',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    activeOffers: [makeOffer()],
    ...overrides,
  };
}

function makePayment(overrides: Partial<PaymentDto> = {}): PaymentDto {
  return {
    id: PAYMENT_ID,
    orderId: ORDER_ID,
    providerCode: 'MPESA_DARAJA',
    providerReference: 'ws_CO_SECRET_PROVIDER_REF_999',
    providerTransactionId: 'TXN_SECRET_888',
    verifiedReceiptNumber: 'RECEIPT_SECRET_QWE123',
    receiptVerificationSource: 'PROVIDER_VERIFIED_RECEIPT',
    amountMinor: '150000',
    currencyCode: 'KES',
    status: 'FAILED',
    requestedAt: '2026-11-23T10:00:00.000Z',
    completedAt: null,
    failedAt: '2026-11-23T10:01:00.000Z',
    failureReason: 'RAW_DARAJA_1032_CANCELLED_BY_254712345678',
    createdAt: '2026-11-23T10:00:00.000Z',
    updatedAt: '2026-11-23T10:01:00.000Z',
    ...overrides,
  };
}

function makeOrder(overrides: Partial<OrderDto> = {}): OrderDto {
  const totalMinor = overrides.totalMinor ?? '150000';
  return {
    id: ORDER_ID,
    userId: USER_ID,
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
        orderId: overrides.id ?? ORDER_ID,
        productId: PRODUCT_ID,
        productName: 'Grade 10 Physics CBC Revision Kit',
        resourceId: RESOURCE_ID,
        resourceTitle: 'Grade 10 Physics CBC Revision Kit',
        resourceSlug: 'grade-10-physics-kit',
        offerId: OFFER_ID,
        quantity: 1,
        unitPriceMinor: totalMinor,
        totalMinor,
        createdAt: '2026-11-23T10:00:00.000Z',
      },
    ],
    createdAt: '2026-11-23T10:00:00.000Z',
    updatedAt: '2026-11-23T10:00:00.000Z',
    ...overrides,
  };
}

function createStage2B3ApiMock(params: {
  resourceResult?:
    | CatalogueResourceDetailDto
    | Error
    | ((path: string, signal?: AbortSignal) => Promise<CatalogueResourceDetailDto>);
  productResult?:
    | ProductDto
    | Error
    | ((productId: string, signal?: AbortSignal) => Promise<ProductDto>);
  entitlementsResult?:
    | EntitlementDto[]
    | Error
    | ((signal?: AbortSignal) => Promise<EntitlementDto[]>);
  createOrderResult?:
    | OrderDto
    | Error
    | ((input: CheckoutOrderInput, explicitKey?: string) => Promise<OrderDto>);
  getOrderByIdResult?:
    | OrderDto
    | Error
    | ((orderId: string, signal?: AbortSignal) => Promise<OrderDto>);
  getUserOrdersResult?:
    | OrderDto[]
    | Error
    | ((signal?: AbortSignal) => Promise<OrderDto[]>);
} = {}) {
  const client = new BrowserApiClient({
    fetchImpl: vi.fn(async () => new Response(JSON.stringify({ data: null }), { status: 401 })),
  });

  const requestSpy = vi.spyOn(client, 'request').mockImplementation(async (path, options) => {
    if (path.startsWith('/catalogue/resources/')) {
      const handler = params.resourceResult;
      if (typeof handler === 'function') {
        return (await handler(path, options?.signal)) as never;
      }
      if (handler instanceof Error) {
        throw handler;
      }
      return (handler ?? makeResourceDetail()) as never;
    }

    throw new Error(`Unexpected request path: ${options?.method ?? 'GET'} ${path}`);
  });

  const getProductSpy = vi
    .spyOn(client, 'getProductById')
    .mockImplementation(async (productId, signal) => {
      const handler = params.productResult;
      if (typeof handler === 'function') {
        return handler(productId, signal);
      }
      if (handler instanceof Error) {
        throw handler;
      }
      return handler ?? makeProduct();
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

  const createOrderSpy = vi
    .spyOn(client, 'createCheckoutOrder')
    .mockImplementation(async (input, explicitIdempotencyKey) => {
      const handler = params.createOrderResult;
      if (typeof handler === 'function') {
        return handler(input, explicitIdempotencyKey);
      }
      if (handler instanceof Error) {
        throw handler;
      }
      return (
        handler ??
        makeOrder({
          idempotencyKey: explicitIdempotencyKey ?? input.idempotencyKey ?? null,
        })
      );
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

  const getUserOrdersSpy = vi
    .spyOn(client, 'getUserOrders')
    .mockImplementation(async (signal) => {
      const handler = params.getUserOrdersResult;
      if (typeof handler === 'function') {
        return handler(signal);
      }
      if (handler instanceof Error) {
        throw handler;
      }
      return handler ?? [];
    });

  const initiatePaymentSpy = vi.spyOn(client, 'initiatePayment');

  return {
    client,
    requestSpy,
    getProductSpy,
    getEntitlementsSpy,
    createOrderSpy,
    getOrderByIdSpy,
    getUserOrdersSpy,
    initiatePaymentSpy,
  };
}

function renderCheckoutShell(
  apiClient: BrowserApiClient,
  user: AuthenticatedUserProfile | null = mockTeacher,
) {
  return render(
    <AuthProvider apiClient={apiClient} initialUser={user} skipInitialFetch>
      <CheckoutShell apiClient={apiClient} />
    </AuthProvider>,
  );
}

describe('Stage 2B.3: Checkout Order Creation & Recovery', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockReplace.mockReset();
    currentSearchParams = new URLSearchParams(
      `resourceId=${RESOURCE_ID}&offerId=${OFFER_ID}&resourceSlug=grade-10-physics-kit&country=ke`,
    );
    window.sessionStorage.clear();
  });

  it('1. creates order (201), preserves historical snapshot order.totalMinor, canonicalizes URL to ?orderId=, and prevents duplicate POST or Stage 2C calls', async () => {
    const scope = { userId: USER_ID, resourceId: RESOURCE_ID, offerId: OFFER_ID };
    const createdHistoricalOrder = makeOrder({
      id: ORDER_ID,
      totalMinor: '120000',
      items: [
        {
          id: '77777777-7777-4777-8777-777777777777',
          orderId: ORDER_ID,
          productId: PRODUCT_ID,
          resourceId: RESOURCE_ID,
          resourceTitle: 'Grade 10 Physics CBC Revision Kit',
          resourceSlug: 'grade-10-physics-kit',
          offerId: OFFER_ID,
          quantity: 1,
          unitPriceMinor: '120000',
          totalMinor: '120000',
          createdAt: '2026-11-23T10:00:00.000Z',
        },
      ],
    });

    const api = createStage2B3ApiMock({
      createOrderResult: async (input, explicitKey) => ({
        ...createdHistoricalOrder,
        idempotencyKey: explicitKey ?? input.idempotencyKey ?? null,
      }),
    });

    mockReplace.mockImplementation((targetHref: string) => {
      const queryIndex = targetHref.indexOf('?');
      if (queryIndex !== -1) {
        currentSearchParams = new URLSearchParams(targetHref.slice(queryIndex + 1));
      }
    });

    const { container, rerender } = renderCheckoutShell(api.client);
    expect(await screen.findByTestId('checkout-verified-ready')).toBeDefined();

    // Catalogue price is KES 1,500 before order creation
    expect(screen.getByTestId('checkout-summary-total').textContent).toBe('KES 1,500');
    // Zero payment inputs / Stage 2C calls
    expect(container.querySelector('input[type="tel"]')).toBeNull();
    expect(api.getUserOrdersSpy).not.toHaveBeenCalled();

    const preKey = readCheckoutIdempotencyRecord(scope)?.key;
    expect(preKey).toBeTruthy();

    fireEvent.click(screen.getByTestId('checkout-create-order-btn'));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        `/checkout?orderId=${ORDER_ID}&resourceSlug=grade-10-physics-kit&country=ke`,
      );
    });

    // Simulate Next.js URL update following router.replace
    rerender(
      <AuthProvider apiClient={api.client} initialUser={mockTeacher} skipInitialFetch>
        <CheckoutShell apiClient={api.client} />
      </AuthProvider>,
    );

    expect(await screen.findByTestId('checkout-order-recovery-ready')).toBeDefined();
    // Historical snapshot price (KES 1,200) must be shown instead of current catalogue KES 1,500
    expect(screen.getByTestId('checkout-order-total').textContent).toBe('KES 1,200');
    expect(screen.getByTestId('checkout-order-id').textContent).toBe(ORDER_ID);
    expect(screen.getByTestId('checkout-order-status-badge').textContent).toBe(
      'Ready for M-Pesa Payment',
    );

    // Exact frozen createCheckoutOrder contract used with identical header/body key
    expect(api.createOrderSpy).toHaveBeenCalledTimes(1);
    expect(api.createOrderSpy).toHaveBeenCalledWith(
      {
        items: [{ offerId: OFFER_ID, quantity: 1 }],
        idempotencyKey: preKey,
      },
      preKey,
    );

    // Decision 2: Preserved snapshot avoids extra GET /orders/:id and never repeats POST /checkout
    expect(api.getOrderByIdSpy).not.toHaveBeenCalled();
    expect(api.initiatePaymentSpy).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(container.querySelector('input[type="tel"]')).not.toBeNull();
    });
    expect(api.initiatePaymentSpy).not.toHaveBeenCalled();

    // Refinement C: Key is NOT retired while order is still PENDING / READY_TO_PAY
    expect(readCheckoutIdempotencyRecord(scope)?.key).toBe(preKey);
    expect(readCheckoutAttemptMarker(scope)).toBeNull();
  });

  it('2. guards against rapid double/triple clicks on Confirm & Create Order', async () => {
    let resolveCreate!: (order: OrderDto) => void;
    const api = createStage2B3ApiMock({
      createOrderResult: () =>
        new Promise<OrderDto>((resolve) => {
          resolveCreate = resolve;
        }),
    });

    renderCheckoutShell(api.client);
    const createBtn = (await screen.findByTestId(
      'checkout-create-order-btn',
    )) as HTMLButtonElement;

    fireEvent.click(createBtn);
    fireEvent.click(createBtn);
    fireEvent.click(createBtn);

    expect(api.createOrderSpy).toHaveBeenCalledTimes(1);
    expect(createBtn.disabled).toBe(true);
    expect(createBtn.getAttribute('aria-busy')).toBe('true');

    await act(async () => {
      resolveCreate(makeOrder());
    });

    expect(await screen.findByTestId('checkout-order-created')).toBeDefined();
    expect(api.createOrderSpy).toHaveBeenCalledTimes(1);
  });

  it('3. handles ambiguous 503/network outcome: preserves key, runs ONE GET /me/orders reconciliation, recovers if found', async () => {
    const scope = { userId: USER_ID, resourceId: RESOURCE_ID, offerId: OFFER_ID };
    let capturedKey = '';

    const api = createStage2B3ApiMock({
      createOrderResult: async (_input, explicitKey) => {
        capturedKey = explicitKey ?? '';
        throw new ApiClientError({
          status: 503,
          code: 'SERVICE_UNAVAILABLE',
          message: 'Upstream temporary outage',
        });
      },
      getUserOrdersResult: async () => [
        makeOrder({
          id: ORDER_ID,
          idempotencyKey: capturedKey,
          status: 'PENDING',
          recoveryStatus: 'READY_TO_PAY',
        }),
      ],
    });

    renderCheckoutShell(api.client);
    const createBtn = await screen.findByTestId('checkout-create-order-btn');
    fireEvent.click(createBtn);

    expect(await screen.findByTestId('checkout-order-created')).toBeDefined();
    expect(screen.getByTestId('checkout-order-id').textContent).toBe(ORDER_ID);
    expect(api.createOrderSpy).toHaveBeenCalledTimes(1);
    expect(api.getUserOrdersSpy).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith(
      `/checkout?orderId=${ORDER_ID}&resourceSlug=grade-10-physics-kit&country=ke`,
    );
    expect(readCheckoutIdempotencyRecord(scope)?.key).toBe(capturedKey);
    expect(readCheckoutAttemptMarker(scope)).toBeNull();
  });

  it('4. stays in AMBIGUOUS when GET /me/orders finds nothing yet, supports manual Check Order Status and explicit Retry (same key)', async () => {
    const scope = { userId: USER_ID, resourceId: RESOURCE_ID, offerId: OFFER_ID };
    const sentKeys: Array<string | undefined> = [];
    let attemptNumber = 0;

    const api = createStage2B3ApiMock({
      createOrderResult: async (input, explicitKey) => {
        attemptNumber += 1;
        sentKeys.push(explicitKey);
        if (attemptNumber === 1) {
          throw new TypeError('Failed to fetch');
        }
        return makeOrder({
          id: ORDER_ID,
          idempotencyKey: explicitKey ?? input.idempotencyKey ?? null,
        });
      },
      getUserOrdersResult: async () => [],
    });

    renderCheckoutShell(api.client);
    fireEvent.click(await screen.findByTestId('checkout-create-order-btn'));

    // Lands in AMBIGUOUS after 1 automatic GET /me/orders
    expect(await screen.findByTestId('checkout-order-ambiguous')).toBeDefined();
    expect(api.createOrderSpy).toHaveBeenCalledTimes(1);
    expect(api.getUserOrdersSpy).toHaveBeenCalledTimes(1);
    expect(readCheckoutAttemptMarker(scope)?.state).toBe('AMBIGUOUS');

    // Clicking primary "Check Order Status" runs read-only GET /me/orders without re-POSTing
    fireEvent.click(screen.getByTestId('checkout-check-order-status-btn'));
    expect(await screen.findByTestId('checkout-order-ambiguous')).toBeDefined();
    expect(api.getUserOrdersSpy).toHaveBeenCalledTimes(2);
    expect(api.createOrderSpy).toHaveBeenCalledTimes(1);

    // Clicking secondary "Retry Order Creation (Same Reference)" reuses exact same key
    fireEvent.click(screen.getByTestId('checkout-retry-same-key-btn'));
    expect(await screen.findByTestId('checkout-order-created')).toBeDefined();
    expect(api.createOrderSpy).toHaveBeenCalledTimes(2);
    expect(sentKeys).toHaveLength(2);
    expect(sentKeys[0]).toBe(sentKeys[1]);
    expect(readCheckoutAttemptMarker(scope)).toBeNull();
  });

  it('5. treats malformed 201 order payload as AMBIGUOUS and reconciles read-only via GET /me/orders', async () => {
    let capturedKey = '';
    const api = createStage2B3ApiMock({
      createOrderResult: async (_input, explicitKey) => {
        capturedKey = explicitKey ?? '';
        // Invalid fractional totalMinor fails Refinement B validation
        return makeOrder({ totalMinor: '150.50' });
      },
      getUserOrdersResult: async () => [
        makeOrder({
          id: ORDER_ID,
          idempotencyKey: capturedKey,
          totalMinor: '150000',
        }),
      ],
    });

    renderCheckoutShell(api.client);
    fireEvent.click(await screen.findByTestId('checkout-create-order-btn'));

    expect(await screen.findByTestId('checkout-order-created')).toBeDefined();
    expect(api.createOrderSpy).toHaveBeenCalledTimes(1);
    expect(api.getUserOrdersSpy).toHaveBeenCalledTimes(1);
  });

  it('6. auto-reconciles interrupted submission on reload when IN_FLIGHT/AMBIGUOUS marker exists in sessionStorage', async () => {
    const scope = { userId: USER_ID, resourceId: RESOURCE_ID, offerId: OFFER_ID };
    const keyRecord = getOrCreateCheckoutIdempotencyKey(scope);
    writeCheckoutAttemptMarker(scope, {
      idempotencyKey: keyRecord.key,
      state: 'IN_FLIGHT',
    });

    const api = createStage2B3ApiMock({
      getUserOrdersResult: async () => [
        makeOrder({
          id: ORDER_ID,
          idempotencyKey: keyRecord.key,
        }),
      ],
    });

    renderCheckoutShell(api.client);

    expect(await screen.findByTestId('checkout-order-created')).toBeDefined();
    expect(api.getUserOrdersSpy).toHaveBeenCalledTimes(1);
    expect(api.createOrderSpy).not.toHaveBeenCalled();
    expect(readCheckoutAttemptMarker(scope)).toBeNull();
  });

  it('7. recovers open order on 409 OPEN_ORDER_EXISTS via GET /me/orders', async () => {
    const api = createStage2B3ApiMock({
      createOrderResult: async () => {
        throw new ApiClientError({
          status: 409,
          code: 'OPEN_ORDER_EXISTS',
          message: 'An open order already exists for this resource.',
        });
      },
      getUserOrdersResult: async () => [
        makeOrder({
          id: ORDER_ID_2,
          idempotencyKey: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff',
          status: 'PROCESSING',
          recoveryStatus: 'PAYMENT_PROCESSING',
        }),
      ],
    });

    renderCheckoutShell(api.client);
    fireEvent.click(await screen.findByTestId('checkout-create-order-btn'));

    expect(await screen.findByTestId('checkout-order-created')).toBeDefined();
    expect(screen.getByTestId('checkout-order-id').textContent).toBe(ORDER_ID_2);
    expect(screen.getByTestId('checkout-order-status-badge').textContent).toBe(
      'Payment Processing',
    );
    expect(api.getUserOrdersSpy).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith(
      `/checkout?orderId=${ORDER_ID_2}&resourceSlug=grade-10-physics-kit&country=ke`,
    );
  });

  it('8. handles 409 IDEMPOTENCY_KEY_CONFLICT fail-closed without rotating key and handles 409 ALREADY_ENTITLED & pre-creation rejections', async () => {
    // 8A: IDEMPOTENCY_KEY_CONFLICT with matching conflicting order found on inspection
    const scope = { userId: USER_ID, resourceId: RESOURCE_ID, offerId: OFFER_ID };
    let capturedKey = '';
    const conflictApi = createStage2B3ApiMock({
      createOrderResult: async (_input, explicitKey) => {
        capturedKey = explicitKey ?? '';
        throw new ApiClientError({
          status: 409,
          code: 'IDEMPOTENCY_KEY_CONFLICT',
          message: 'Idempotency key was reused with different payload.',
        });
      },
      getUserOrdersResult: async () => [
        makeOrder({
          id: ORDER_ID,
          idempotencyKey: capturedKey,
        }),
      ],
    });

    const r1 = renderCheckoutShell(conflictApi.client);
    fireEvent.click(await screen.findByTestId('checkout-create-order-btn'));
    expect(await screen.findByTestId('checkout-order-conflict')).toBeDefined();
    expect(screen.getByTestId('checkout-conflict-existing-order-link').getAttribute('href')).toBe(
      `/checkout?orderId=${ORDER_ID}&resourceSlug=grade-10-physics-kit&country=ke`,
    );
    expect(conflictApi.createOrderSpy).toHaveBeenCalledTimes(1);
    expect(readCheckoutIdempotencyRecord(scope)?.key).toBe(capturedKey);
    r1.unmount();

    // 8B: 409 ALREADY_ENTITLED retires key and shows download link
    window.sessionStorage.clear();
    const entitledApi = createStage2B3ApiMock({
      createOrderResult: async () => {
        throw new ApiClientError({
          status: 409,
          code: 'ALREADY_ENTITLED',
          message: 'Active entitlement already exists.',
        });
      },
    });
    const r2 = renderCheckoutShell(entitledApi.client);
    fireEvent.click(await screen.findByTestId('checkout-create-order-btn'));
    expect(await screen.findByTestId('checkout-already-entitled')).toBeDefined();
    expect(screen.getByTestId('checkout-entitled-download-link').getAttribute('href')).toBe(
      '/ke/resources/grade-10-physics-kit',
    );
    expect(readCheckoutIdempotencyRecord(scope)).toBeNull();
    r2.unmount();

    // 8C: 400 OFFER_NOT_VALID shows REJECTED with Re-verify CTA and retires key without GET /me/orders
    window.sessionStorage.clear();
    const invalidOfferApi = createStage2B3ApiMock({
      createOrderResult: async () => {
        throw new ApiClientError({
          status: 400,
          code: 'OFFER_NOT_VALID',
          message: 'Offer is inactive.',
        });
      },
    });
    renderCheckoutShell(invalidOfferApi.client);
    fireEvent.click(await screen.findByTestId('checkout-create-order-btn'));
    expect(await screen.findByTestId('checkout-order-rejected')).toBeDefined();
    expect(screen.getByTestId('checkout-reverify-offer-btn')).toBeDefined();
    expect(invalidOfferApi.getUserOrdersSpy).not.toHaveBeenCalled();
    expect(readCheckoutIdempotencyRecord(scope)).toBeNull();
  });

  it('9. supports direct ?orderId=<uuid> ORDER_RECOVERY across all statuses, Refinement C key retirement, and Refresh Order Status', async () => {
    const scope = { userId: USER_ID, resourceId: RESOURCE_ID, offerId: OFFER_ID };
    currentSearchParams = new URLSearchParams(
      `orderId=${ORDER_ID}&resourceSlug=grade-10-physics-kit&country=ke`,
    );

    // Pre-seed scoped idempotency key to verify Refinement C retirement rules
    const keyBefore = getOrCreateCheckoutIdempotencyKey(scope).key;

    let refreshCall = 0;
    const recoveryApi = createStage2B3ApiMock({
      getOrderByIdResult: async () => {
        refreshCall += 1;
        if (refreshCall === 1) {
          return makeOrder({
            id: ORDER_ID,
            status: 'FAILED',
            recoveryStatus: 'RETRY_ALLOWED',
            canRetryPayment: true,
            totalMinor: '120000',
            latestPayment: makePayment({ amountMinor: '120000', status: 'FAILED' }),
            items: [
              {
                id: '77777777-7777-4777-8777-777777777777',
                orderId: ORDER_ID,
                productId: PRODUCT_ID,
                resourceId: RESOURCE_ID,
                resourceTitle: 'Grade 10 Physics CBC Revision Kit',
                resourceSlug: 'grade-10-physics-kit',
                offerId: OFFER_ID,
                quantity: 1,
                unitPriceMinor: '120000',
                totalMinor: '120000',
                createdAt: '2026-11-23T10:00:00.000Z',
              },
            ],
          });
        }
        return makeOrder({
          id: ORDER_ID,
          status: 'COMPLETED',
          recoveryStatus: 'COMPLETED',
          canRetryPayment: false,
          totalMinor: '120000',
          latestPayment: makePayment({
            amountMinor: '120000',
            status: 'COMPLETED',
            completedAt: '2026-11-23T10:05:00.000Z',
            failureReason: null,
          }),
          items: [
            {
              id: '77777777-7777-4777-8777-777777777777',
              orderId: ORDER_ID,
              productId: PRODUCT_ID,
              resourceId: RESOURCE_ID,
              resourceTitle: 'Grade 10 Physics CBC Revision Kit',
              resourceSlug: 'grade-10-physics-kit',
              offerId: OFFER_ID,
              quantity: 1,
              unitPriceMinor: '120000',
              totalMinor: '120000',
              createdAt: '2026-11-23T10:00:00.000Z',
            },
          ],
        });
      },
    });

    const { container } = renderCheckoutShell(recoveryApi.client);

    // 9A: RETRY_ALLOWED -> preserves key, displays Payment Retry Available + Refresh button
    expect(await screen.findByTestId('checkout-order-recovery-ready')).toBeDefined();
    expect(screen.getByTestId('checkout-order-status-badge').textContent).toBe(
      'Payment Retry Available',
    );
    expect(screen.getByTestId('checkout-order-total').textContent).toBe('KES 1,200');
    expect(readCheckoutIdempotencyRecord(scope)?.key).toBe(keyBefore);

    // Redaction & visual rules check: no raw provider refs, receipts, phone, raw failureReason, pills, or accent stripes
    const html = container.innerHTML;
    expect(html).not.toContain('ws_CO_SECRET_PROVIDER_REF_999');
    expect(html).not.toContain('TXN_SECRET_888');
    expect(html).not.toContain('RECEIPT_SECRET_QWE123');
    expect(html).not.toContain('RAW_DARAJA_1032_CANCELLED_BY_254712345678');
    expect(html).not.toContain('254712345678');
    expect(html).not.toContain('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
    expect(html).not.toContain('rounded-full');
    expect(html).not.toContain('border-l-4');

    // 9B: Click Refresh Order Status -> transitions to COMPLETED and retires idempotency key
    fireEvent.click(screen.getByTestId('checkout-order-refresh-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('checkout-order-status-badge').textContent).toBe('Completed');
    });
    expect(screen.getByTestId('checkout-order-download-link').getAttribute('href')).toBe(
      '/ke/resources/grade-10-physics-kit',
    );
    expect(readCheckoutIdempotencyRecord(scope)).toBeNull();
    expect(recoveryApi.getOrderByIdSpy).toHaveBeenCalledTimes(2);
    expect(recoveryApi.createOrderSpy).not.toHaveBeenCalled();
  });

  it('10. handles ORDER_RECOVERY PAYMENT_PENDING_DISPATCH, RECONCILIATION_REQUIRED, terminal FAILED/CANCELLED retirement, 404 ORDER_NOT_FOUND, and 403 UNAUTHORIZED_COMMERCE_ACCESS', async () => {
    expect(
      shouldRetireCheckoutIdempotencyKeyForOrder({
        status: 'PENDING',
        recoveryStatus: 'READY_TO_PAY',
      }),
    ).toBe(false);
    expect(
      shouldRetireCheckoutIdempotencyKeyForOrder({
        status: 'PROCESSING',
        recoveryStatus: 'PAYMENT_PROCESSING',
      }),
    ).toBe(false);
    expect(
      shouldRetireCheckoutIdempotencyKeyForOrder({
        status: 'FAILED',
        recoveryStatus: 'RETRY_ALLOWED',
        canRetryPayment: true,
      }),
    ).toBe(false);
    expect(
      shouldRetireCheckoutIdempotencyKeyForOrder({
        status: 'FAILED',
        canRetryPayment: false,
      }),
    ).toBe(true);
    expect(
      shouldRetireCheckoutIdempotencyKeyForOrder({
        status: 'CANCELLED',
        canRetryPayment: false,
      }),
    ).toBe(true);
    expect(
      shouldRetireCheckoutIdempotencyKeyForOrder({
        status: 'COMPLETED',
        recoveryStatus: 'COMPLETED',
      }),
    ).toBe(true);

    const scope = { userId: USER_ID, resourceId: RESOURCE_ID, offerId: OFFER_ID };
    currentSearchParams = new URLSearchParams(`orderId=${ORDER_ID}&country=ke`);

    // 10A: PAYMENT_PENDING_DISPATCH keeps key and shows Verification Pending
    const keyPendingDispatch = getOrCreateCheckoutIdempotencyKey(scope).key;
    const pendingDispatchApi = createStage2B3ApiMock({
      getOrderByIdResult: makeOrder({
        id: ORDER_ID,
        status: 'PROCESSING',
        recoveryStatus: 'PAYMENT_PENDING_DISPATCH',
        canRetryPayment: false,
        latestPayment: makePayment({ status: 'PENDING', failureReason: null }),
      }),
    });
    const rDispatch = renderCheckoutShell(pendingDispatchApi.client);
    expect(await screen.findByTestId('checkout-order-status-badge')).toBeDefined();
    expect(screen.getByTestId('checkout-order-status-badge').textContent).toBe(
      'Verification Pending',
    );
    expect(readCheckoutIdempotencyRecord(scope)?.key).toBe(keyPendingDispatch);
    rDispatch.unmount();

    // 10B: RECONCILIATION_REQUIRED keeps key and shows Under Verification
    const reconApi = createStage2B3ApiMock({
      getOrderByIdResult: makeOrder({
        id: ORDER_ID,
        status: 'PROCESSING',
        recoveryStatus: 'RECONCILIATION_REQUIRED',
        canRetryPayment: false,
        latestPayment: makePayment({ status: 'RECONCILIATION_REQUIRED', failureReason: null }),
      }),
    });
    const rRecon = renderCheckoutShell(reconApi.client);
    expect(await screen.findByTestId('checkout-order-status-badge')).toBeDefined();
    expect(screen.getByTestId('checkout-order-status-badge').textContent).toBe(
      'Under Verification',
    );
    expect(readCheckoutIdempotencyRecord(scope)?.key).toBe(keyPendingDispatch);
    rRecon.unmount();

    // 10C: Non-retryable terminal FAILED retires key and hides refresh button
    const terminalFailedApi = createStage2B3ApiMock({
      getOrderByIdResult: makeOrder({
        id: ORDER_ID,
        status: 'FAILED',
        recoveryStatus: undefined,
        canRetryPayment: false,
        latestPayment: null,
      }),
    });
    const rTerminalFailed = renderCheckoutShell(terminalFailedApi.client);
    expect(await screen.findByTestId('checkout-order-status-badge')).toBeDefined();
    expect(screen.getByTestId('checkout-order-status-badge').textContent).toBe('Closed');
    expect(screen.queryByTestId('checkout-order-refresh-btn')).toBeNull();
    expect(readCheckoutIdempotencyRecord(scope)).toBeNull();
    rTerminalFailed.unmount();

    // 10D: 404 ORDER_NOT_FOUND
    const notFoundApi = createStage2B3ApiMock({
      getOrderByIdResult: new ApiClientError({
        status: 404,
        code: 'ORDER_NOT_FOUND',
        message: 'Order not found',
      }),
    });
    const r404 = renderCheckoutShell(notFoundApi.client);
    expect(await screen.findByTestId('checkout-order-not-found')).toBeDefined();
    r404.unmount();

    // 10E: 403 UNAUTHORIZED_COMMERCE_ACCESS
    const deniedApi = createStage2B3ApiMock({
      getOrderByIdResult: new ApiClientError({
        status: 403,
        code: 'UNAUTHORIZED_COMMERCE_ACCESS',
        message: 'Forbidden',
      }),
    });
    const r403 = renderCheckoutShell(deniedApi.client);
    expect(await screen.findByTestId('checkout-order-access-denied')).toBeDefined();
    r403.unmount();
  });

  it('11. handles 401 UNAUTHENTICATED cleanly on POST /checkout, GET /me/orders, and GET /orders/:id while preserving scoped idempotency key', async () => {
    const scope = { userId: USER_ID, resourceId: RESOURCE_ID, offerId: OFFER_ID };
    const unauthErr = new ApiClientError({
      status: 401,
      code: 'UNAUTHENTICATED',
      message: 'Session expired.',
    });

    // 11A: 401 on POST /checkout
    const postUnauthApi = createStage2B3ApiMock({
      createOrderResult: async () => {
        throw unauthErr;
      },
    });
    const r1 = renderCheckoutShell(postUnauthApi.client);
    fireEvent.click(await screen.findByTestId('checkout-create-order-btn'));
    expect(await screen.findByTestId('checkout-auth-required')).toBeDefined();
    const preservedKey = readCheckoutIdempotencyRecord(scope)?.key;
    expect(preservedKey).toBeTruthy();
    expect(mockReplace).toHaveBeenCalledWith(
      expect.stringContaining('/login?next='),
    );
    r1.unmount();

    // 11B: 401 on GET /me/orders reconciliation after 503 POST /checkout
    mockReplace.mockReset();
    const meOrdersUnauthApi = createStage2B3ApiMock({
      createOrderResult: async () => {
        throw new ApiClientError({
          status: 503,
          code: 'SERVICE_UNAVAILABLE',
          message: 'Upstream temporary outage',
        });
      },
      getUserOrdersResult: async () => {
        throw unauthErr;
      },
    });
    const r2 = renderCheckoutShell(meOrdersUnauthApi.client);
    fireEvent.click(await screen.findByTestId('checkout-create-order-btn'));
    expect(await screen.findByTestId('checkout-auth-required')).toBeDefined();
    expect(readCheckoutIdempotencyRecord(scope)?.key).toBe(preservedKey);
    expect(mockReplace).toHaveBeenCalledWith(
      expect.stringContaining('/login?next='),
    );
    r2.unmount();

    // 11C: 401 on GET /orders/:id
    mockReplace.mockReset();
    currentSearchParams = new URLSearchParams(`orderId=${ORDER_ID}&country=ke`);
    const recoveryUnauthApi = createStage2B3ApiMock({
      getOrderByIdResult: async () => {
        throw unauthErr;
      },
    });
    renderCheckoutShell(recoveryUnauthApi.client);
    expect(await screen.findByTestId('checkout-auth-required')).toBeDefined();
    expect(mockReplace).toHaveBeenCalledWith(
      expect.stringContaining('/login?next='),
    );
  });

  it('12. Refinement B fails closed on malformed OrderDto payloads and aborts/fences stale requests on unmount/route switch', async () => {
    // 12A: Strict OrderDto validation failures
    expect(validateOrderDtoShape(makeOrder({ currencyCode: 'USD' as 'KES' })).ok).toBe(false);
    expect(validateOrderDtoShape(makeOrder({ totalMinor: '150.00' })).ok).toBe(false);
    expect(validateOrderDtoShape(makeOrder({ totalMinor: '-100' })).ok).toBe(false);
    expect(validateOrderDtoShape(makeOrder({ items: [] })).ok).toBe(false);
    expect(
      validateOrderDtoShape(
        makeOrder({
          items: [
            {
              id: '77777777-7777-4777-8777-777777777777',
              orderId: ORDER_ID,
              productId: PRODUCT_ID,
              resourceId: RESOURCE_ID,
              offerId: OFFER_ID,
              quantity: 2,
              unitPriceMinor: '150000',
              totalMinor: '300000',
              createdAt: '2026-11-23T10:00:00.000Z',
            },
          ],
          totalMinor: '300000',
        }),
      ).ok,
    ).toBe(false);
    expect(
      validateOrderDtoShape(
        makeOrder({
          latestPayment: makePayment({ amountMinor: '140000' }),
        }),
      ).ok,
    ).toBe(false);

    // 12B: Stale ORDER_RECOVERY abort and late settlement ignored after route switch
    currentSearchParams = new URLSearchParams(`orderId=${ORDER_ID}&country=ke`);
    let resolveFirstRecovery!: (val: OrderDto) => void;
    let firstSignal: AbortSignal | undefined;

    const api = createStage2B3ApiMock({
      getOrderByIdResult: async (orderId, signal) => {
        if (orderId === ORDER_ID) {
          firstSignal = signal;
          return new Promise<OrderDto>((resolve) => {
            resolveFirstRecovery = resolve;
          });
        }
        return makeOrder({
          id: ORDER_ID_2,
          resourceId: RESOURCE_ID_B,
          totalMinor: '250000',
          items: [
            {
              id: '88888888-8888-4888-8888-888888888888',
              orderId: ORDER_ID_2,
              productId: PRODUCT_ID,
              resourceId: RESOURCE_ID_B,
              resourceTitle: 'Updated Chemistry Kit',
              resourceSlug: 'updated-chemistry-kit',
              offerId: OFFER_ID_B,
              quantity: 1,
              unitPriceMinor: '250000',
              totalMinor: '250000',
              createdAt: '2026-11-23T10:00:00.000Z',
            },
          ],
        });
      },
    });

    const { rerender } = renderCheckoutShell(api.client);
    await waitFor(() => {
      expect(api.getOrderByIdSpy).toHaveBeenCalledWith(ORDER_ID, expect.any(AbortSignal));
    });
    expect(firstSignal?.aborted).toBe(false);

    // Switch route to ORDER_ID_2 before ORDER_ID resolves
    currentSearchParams = new URLSearchParams(`orderId=${ORDER_ID_2}&country=ke`);
    rerender(
      <AuthProvider apiClient={api.client} initialUser={mockTeacher} skipInitialFetch>
        <CheckoutShell apiClient={api.client} />
      </AuthProvider>,
    );

    expect(firstSignal?.aborted).toBe(true);
    expect(await screen.findByTestId('checkout-order-id')).toBeDefined();
    expect(screen.getByTestId('checkout-order-id').textContent).toBe(ORDER_ID_2);
    expect(screen.getByTestId('checkout-order-total').textContent).toBe('KES 2,500');

    // Late settlement of first request must not overwrite ORDER_ID_2
    await act(async () => {
      resolveFirstRecovery(makeOrder({ id: ORDER_ID, totalMinor: '150000' }));
    });
    expect(screen.getByTestId('checkout-order-id').textContent).toBe(ORDER_ID_2);
  });
});
