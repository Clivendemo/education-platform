import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutShell } from '@/components/checkout/checkout-shell';
import { BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type CatalogueResourceDetailDto,
  type EntitlementDto,
  type OfferDto,
  type ProductDto,
} from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';
import {
  parseStrictWholeKesMinor,
  runCheckoutVerification,
  validateCatalogueResourceForCheckout,
} from '@/lib/commerce/checkout-verification';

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
const OFFER_ID_NEW = '33333333-3333-3333-3333-333333333333';
const ORDER_ID = '44444444-4444-4444-4444-444444444444';

const FIXED_NOW_ISO = '2026-11-23T12:00:00.000Z';
const FIXED_NOW_MS = Date.parse(FIXED_NOW_ISO);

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

function makeEntitlement(overrides: Partial<EntitlementDto> = {}): EntitlementDto {
  return {
    id: 'ent-1',
    userId: USER_ID,
    resourceId: RESOURCE_ID,
    sourceOrderId: ORDER_ID,
    status: 'ACTIVE',
    startsAt: '2026-11-10T00:00:00.000Z',
    endsAt: '2026-12-31T23:59:59.000Z',
    revokedAt: null,
    createdAt: '2026-11-10T00:00:00.000Z',
    updatedAt: '2026-11-10T00:00:00.000Z',
    ...overrides,
  };
}

function createApiClientMock(params: {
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
  authMeBehavior?: 'unauthenticated' | 'active';
} = {}) {
  const client = new BrowserApiClient({
    fetchImpl: vi.fn(async () => new Response(JSON.stringify({ data: null }), { status: 401 })),
  });

  const calledUrls: string[] = [];

  const requestSpy = vi.spyOn(client, 'request').mockImplementation(async (path, options) => {
    calledUrls.push(`${options?.method ?? 'GET'} ${path}`);

    if (path === '/auth/me') {
      if (params.authMeBehavior === 'active') {
        return { user: mockTeacher } as never;
      }
      throw new ApiClientError({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: 'Session expired.',
      });
    }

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

    throw new Error(`Unexpected request path in Stage 2B.2: ${options?.method ?? 'GET'} ${path}`);
  });

  const getProductSpy = vi
    .spyOn(client, 'getProductById')
    .mockImplementation(async (productId, signal) => {
      calledUrls.push(`GET /products/${productId}`);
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
      calledUrls.push('GET /me/entitlements');
      const handler = params.entitlementsResult;
      if (typeof handler === 'function') {
        return handler(signal);
      }
      if (handler instanceof Error) {
        throw handler;
      }
      return handler ?? [];
    });

  const createOrderSpy = vi.spyOn(client, 'createCheckoutOrder');
  const initiatePaymentSpy = vi.spyOn(client, 'initiatePayment');
  const getOrderByIdSpy = vi.spyOn(client, 'getOrderById');
  const getUserOrdersSpy = vi.spyOn(client, 'getUserOrders');

  const assertZeroProhibitedCalls = () => {
    expect(createOrderSpy).not.toHaveBeenCalled();
    expect(initiatePaymentSpy).not.toHaveBeenCalled();
    expect(getOrderByIdSpy).not.toHaveBeenCalled();
    expect(getUserOrdersSpy).not.toHaveBeenCalled();
    for (const entry of calledUrls) {
      expect(entry).not.toMatch(/\/checkout\b/i);
      expect(entry).not.toMatch(/\/payments\b/i);
      expect(entry).not.toMatch(/\/orders\b/i);
      expect(entry).not.toMatch(/\/me\/orders\b/i);
    }
  };

  return {
    client,
    calledUrls,
    requestSpy,
    getProductSpy,
    getEntitlementsSpy,
    assertZeroProhibitedCalls,
  };
}

function renderCheckoutShell(apiClient: BrowserApiClient, user: AuthenticatedUserProfile | null = mockTeacher) {
  return render(
    <AuthProvider apiClient={apiClient} initialUser={user} skipInitialFetch>
      <CheckoutShell apiClient={apiClient} />
    </AuthProvider>,
  );
}

describe('Stage 2B.2: Product Verification & Advisory Entitlement Gate', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockReplace.mockReset();
    currentSearchParams = new URLSearchParams(
      `resourceId=${RESOURCE_ID}&offerId=${OFFER_ID}&resourceSlug=grade-10-physics-kit&country=ke`,
    );
    window.sessionStorage.clear();
  });

  describe('Happy path, summary card & entitlement gating', () => {
    it('1 & 2. verifies valid paid resource, active RESOURCE product, matching offer, and exact whole-KES total without prohibited calls', async () => {
      const api = createApiClientMock({
        resourceResult: makeResourceDetail(),
        productResult: makeProduct(),
        entitlementsResult: [],
      });

      const { container } = renderCheckoutShell(api.client);

      expect(await screen.findByTestId('checkout-verified-ready')).toBeDefined();
      const summaryCard = screen.getByTestId('checkout-summary-card');
      expect(summaryCard.textContent).toContain('Grade 10 Physics CBC Revision Kit');
      expect(summaryCard.textContent).toContain('CBC Curriculum');
      expect(summaryCard.textContent).toContain('Grade 10');
      expect(summaryCard.textContent).toContain('Physics');
      expect(summaryCard.textContent).toContain('Notes & Revision');
      expect(summaryCard.textContent).toContain('M-Pesa');

      const totalEl = screen.getByTestId('checkout-summary-total');
      expect(totalEl.textContent).toBe('KES 1,500');
      expect(totalEl.className).toContain('font-mono-tabular');

      expect(container.innerHTML).not.toContain('rounded-full');
      expect(container.innerHTML).not.toContain('border-l-4');
      api.assertZeroProhibitedCalls();
    });

    it('3. detects active entitlement for the resource and renders ALREADY_ENTITLED with download link', async () => {
      const api = createApiClientMock({
        resourceResult: makeResourceDetail(),
        productResult: makeProduct(),
        entitlementsResult: [makeEntitlement()],
      });

      renderCheckoutShell(api.client);

      const entitledCard = await screen.findByTestId('checkout-already-entitled');
      expect(entitledCard.textContent).toContain('already own active access');
      expect(screen.queryByTestId('checkout-summary-card')).toBeNull();

      const downloadLink = screen.getByTestId('checkout-entitled-download-link');
      expect(downloadLink.getAttribute('href')).toBe('/ke/resources/grade-10-physics-kit');
      api.assertZeroProhibitedCalls();
    });

    it('4. allows checkout when existing entitlements are expired, revoked, or for a different resource', async () => {
      const result = await runCheckoutVerification({
        apiClient: createApiClientMock({
          resourceResult: makeResourceDetail(),
          productResult: makeProduct(),
          entitlementsResult: [
            makeEntitlement({
              id: 'ent-expired',
              status: 'ACTIVE',
              endsAt: '2026-11-23T11:59:59.000Z',
            }),
            makeEntitlement({
              id: 'ent-revoked',
              status: 'REVOKED',
              revokedAt: '2026-11-20T00:00:00.000Z',
              endsAt: null,
            }),
            makeEntitlement({
              id: 'ent-other-resource',
              resourceId: RESOURCE_ID_B,
              endsAt: null,
            }),
          ],
        }).client,
        resourceId: RESOURCE_ID,
        offerId: OFFER_ID,
        country: 'ke',
        fallbackResourceBackHref: '/ke/resources/grade-10-physics-kit',
        nowMs: FIXED_NOW_MS,
      });

      expect(result.status).toBe('VERIFIED_READY_FOR_CHECKOUT');
    });
  });

  describe('Error handling, deterministic 401 priority & retry', () => {
    it('5. returns retryable CONTEXT_LOAD_ERROR when /me/entitlements fails (never treats error as unentitled)', async () => {
      const api = createApiClientMock({
        resourceResult: makeResourceDetail(),
        productResult: makeProduct(),
        entitlementsResult: new ApiClientError({
          status: 503,
          code: 'SERVICE_UNAVAILABLE',
          message: 'Entitlement service unavailable',
        }),
      });

      renderCheckoutShell(api.client);

      expect(await screen.findByTestId('checkout-context-load-error')).toBeDefined();
      expect(screen.getByTestId('checkout-retry-verification-btn')).toBeDefined();
      expect(screen.queryByTestId('checkout-verified-ready')).toBeNull();
      api.assertZeroProhibitedCalls();
    });

    it('6. returns retryable CONTEXT_LOAD_ERROR when /products/:id fails', async () => {
      const api = createApiClientMock({
        resourceResult: makeResourceDetail(),
        productResult: new ApiClientError({
          status: 500,
          code: 'INTERNAL_ERROR',
          message: 'Product lookup failed',
        }),
        entitlementsResult: [],
      });

      renderCheckoutShell(api.client);

      expect(await screen.findByTestId('checkout-context-load-error')).toBeDefined();
      expect(screen.getByTestId('checkout-retry-verification-btn')).toBeDefined();
      api.assertZeroProhibitedCalls();
    });

    it('7. gives deterministic priority to 401/UNAUTHENTICATED over ordinary 500 failures regardless of Promise settlement order', async () => {
      // Case A: product rejects first with 500, entitlements rejects later with 401
      const apiCaseA = createApiClientMock({
        productResult: async () => {
          throw new ApiClientError({
            status: 500,
            code: 'INTERNAL_ERROR',
            message: 'Product lookup failed',
          });
        },
        entitlementsResult: async () => {
          await new Promise((r) => setTimeout(r, 10));
          throw new ApiClientError({
            status: 401,
            code: 'UNAUTHENTICATED',
            message: 'Session expired',
          });
        },
      });

      const resA = await runCheckoutVerification({
        apiClient: apiCaseA.client,
        resourceId: RESOURCE_ID,
        offerId: OFFER_ID,
        fallbackResourceBackHref: '/ke/resources',
      });
      expect(resA.status).toBe('UNAUTHENTICATED');

      // Case B: entitlements rejects first with 502, product rejects later with 401
      const apiCaseB = createApiClientMock({
        entitlementsResult: async () => {
          throw new ApiClientError({
            status: 502,
            code: 'BAD_GATEWAY',
            message: 'Gateway error',
          });
        },
        productResult: async () => {
          await new Promise((r) => setTimeout(r, 10));
          throw new ApiClientError({
            status: 401,
            code: 'UNAUTHENTICATED',
            message: 'Session expired',
          });
        },
      });

      const resB = await runCheckoutVerification({
        apiClient: apiCaseB.client,
        resourceId: RESOURCE_ID,
        offerId: OFFER_ID,
        fallbackResourceBackHref: '/ke/resources',
      });
      expect(resB.status).toBe('UNAUTHENTICATED');
    });

    it('8. redirects via validated login route when catalogue resource request returns 401', async () => {
      const api = createApiClientMock({
        resourceResult: new ApiClientError({
          status: 401,
          code: 'UNAUTHENTICATED',
          message: 'Auth required',
        }),
      });

      renderCheckoutShell(api.client);

      const expectedNext = encodeURIComponent(
        `/checkout?resourceId=${RESOURCE_ID}&offerId=${OFFER_ID}&resourceSlug=grade-10-physics-kit&country=ke`,
      );
      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith(`/login?next=${expectedNext}`);
      });
      expect(screen.getByTestId('checkout-auth-required')).toBeDefined();
      expect(api.getProductSpy).not.toHaveBeenCalled();
      expect(api.getEntitlementsSpy).not.toHaveBeenCalled();
      api.assertZeroProhibitedCalls();
    });

    it('9. redirects via validated login route when either parallel request returns 401', async () => {
      const api = createApiClientMock({
        productResult: makeProduct(),
        entitlementsResult: new ApiClientError({
          status: 401,
          code: 'UNAUTHENTICATED',
          message: 'Session expired',
        }),
      });

      renderCheckoutShell(api.client);

      const expectedNext = encodeURIComponent(
        `/checkout?resourceId=${RESOURCE_ID}&offerId=${OFFER_ID}&resourceSlug=grade-10-physics-kit&country=ke`,
      );
      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith(`/login?next=${expectedNext}`);
      });
      expect(screen.getByTestId('checkout-auth-required')).toBeDefined();
      api.assertZeroProhibitedCalls();
    });

    it('10. Retry reruns read-only verification and transitions cleanly to VERIFIED_READY_FOR_CHECKOUT', async () => {
      let entitlementAttempts = 0;
      const api = createApiClientMock({
        entitlementsResult: async () => {
          entitlementAttempts += 1;
          if (entitlementAttempts === 1) {
            throw new ApiClientError({
              status: 503,
              code: 'TEMP_UNAVAILABLE',
              message: 'Temporary issue',
            });
          }
          return [];
        },
      });

      renderCheckoutShell(api.client);

      const retryBtn = await screen.findByTestId('checkout-retry-verification-btn');
      fireEvent.click(retryBtn);

      expect(await screen.findByTestId('checkout-verified-ready')).toBeDefined();
      expect(entitlementAttempts).toBe(2);
      api.assertZeroProhibitedCalls();
    });
  });

  describe('Fail-closed product, offer & monetary validations', () => {
    it('11-15. fails closed on inactive product, non-RESOURCE bundle product, resource mismatch, missing/inactive/expired/future offer', async () => {
      const cases: Array<{ label: string; product: ProductDto }> = [
        {
          label: 'inactive product',
          product: makeProduct({ status: 'INACTIVE' }),
        },
        {
          label: 'bundle productType',
          product: makeProduct({ productType: 'BUNDLE', resourceId: null, bundleId: 'b-1' }),
        },
        {
          label: 'product resourceId mismatch',
          product: makeProduct({ resourceId: RESOURCE_ID_B }),
        },
        {
          label: 'missing activeOffers',
          product: makeProduct({ activeOffers: [] }),
        },
        {
          label: 'offer productId mismatch',
          product: makeProduct({ activeOffers: [makeOffer({ productId: '99999999-9999-9999-9999-999999999999' })] }),
        },
        {
          label: 'inactive commercialStatus',
          product: makeProduct({ activeOffers: [makeOffer({ commercialStatus: 'INACTIVE' })] }),
        },
        {
          label: 'expired offer',
          product: makeProduct({ activeOffers: [makeOffer({ endsAt: FIXED_NOW_ISO })] }),
        },
        {
          label: 'not-yet-active offer',
          product: makeProduct({ activeOffers: [makeOffer({ startsAt: '2026-12-01T00:00:00.000Z' })] }),
        },
      ];

      for (const testCase of cases) {
        const api = createApiClientMock({
          resourceResult: makeResourceDetail(),
          productResult: testCase.product,
          entitlementsResult: [],
        });

        const res = await runCheckoutVerification({
          apiClient: api.client,
          resourceId: RESOURCE_ID,
          offerId: OFFER_ID,
          fallbackResourceBackHref: '/ke/resources',
          nowMs: FIXED_NOW_MS,
        });
        expect(res.status, testCase.label).toBe('PRODUCT_OR_OFFER_UNAVAILABLE');
      }
    });

    it('16-19. fails closed on non-KES currency, sub-KES-1, fractional minor units, price mismatch, and malformed prices without throwing', async () => {
      // Non-KES currency on catalogue and offer
      const nonKes = validateCatalogueResourceForCheckout({
        resource: makeResourceDetail({
          commerce: {
            isPaid: true,
            isPurchasable: true,
            pricingStatus: 'PAID_AVAILABLE',
            currencyCode: 'USD' as 'KES',
            priceMinor: '150000',
            productId: PRODUCT_ID,
            offerId: OFFER_ID,
          },
        }),
        requestedResourceId: RESOURCE_ID,
        requestedOfferId: OFFER_ID,
        fallbackResourceBackHref: '/ke/resources',
      });
      expect(nonKes.ok).toBe(false);
      if (!nonKes.ok) {
        expect(nonKes.result.status).toBe('PRODUCT_OR_OFFER_UNAVAILABLE');
      }

      // Malformed, negative, sub-KES-1, fractional inputs never throw
      const badValues: unknown[] = [
        '50',
        '0',
        '150',
        '100.50',
        '-100',
        '1e2',
        'abc',
        '',
        '0x64',
        null,
        undefined,
        {},
        NaN,
        Infinity,
      ];
      for (const bad of badValues) {
        expect(() => parseStrictWholeKesMinor(bad)).not.toThrow();
        expect(parseStrictWholeKesMinor(bad)).toBeNull();
      }

      // Catalogue vs offer price mismatch
      const mismatchApi = createApiClientMock({
        resourceResult: makeResourceDetail(),
        productResult: makeProduct({
          activeOffers: [makeOffer({ priceMinor: '200000' })],
        }),
        entitlementsResult: [],
      });
      const mismatchRes = await runCheckoutVerification({
        apiClient: mismatchApi.client,
        resourceId: RESOURCE_ID,
        offerId: OFFER_ID,
        fallbackResourceBackHref: '/ke/resources',
        nowMs: FIXED_NOW_MS,
      });
      expect(mismatchRes.status).toBe('PRODUCT_OR_OFFER_UNAVAILABLE');
    });

    it('20-22. handles FREE resource, 404 resource, and OFFER_MISMATCH (no silent swap)', async () => {
      // 20. FREE resource
      const freeApi = createApiClientMock({
        resourceResult: makeResourceDetail({
          qualityLabel: 'STANDARD',
          commerce: {
            isPaid: false,
            isPurchasable: false,
            pricingStatus: 'FREE',
            currencyCode: null,
            priceMinor: null,
            productId: null,
            offerId: null,
          },
        }),
      });
      const freeRender = renderCheckoutShell(freeApi.client);
      expect(await screen.findByTestId('checkout-resource-free')).toBeDefined();
      expect(screen.getByTestId('checkout-free-return-link').getAttribute('href')).toBe(
        '/ke/resources/grade-10-physics-kit',
      );
      expect(freeApi.getProductSpy).not.toHaveBeenCalled();
      freeApi.assertZeroProhibitedCalls();
      freeRender.unmount();

      // 21. 404 resource
      const notFoundApi = createApiClientMock({
        resourceResult: new ApiClientError({
          status: 404,
          code: 'RESOURCE_NOT_FOUND',
          message: 'Not found',
        }),
      });
      const notFoundRender = renderCheckoutShell(notFoundApi.client);
      expect(await screen.findByTestId('checkout-resource-not-found')).toBeDefined();
      notFoundRender.unmount();

      // 22. OFFER_MISMATCH
      const mismatchApi = createApiClientMock({
        resourceResult: makeResourceDetail({
          commerce: {
            isPaid: true,
            isPurchasable: true,
            pricingStatus: 'PAID_AVAILABLE',
            currencyCode: 'KES',
            priceMinor: '150000',
            productId: PRODUCT_ID,
            offerId: OFFER_ID_NEW,
          },
        }),
      });
      const mismatchRender = renderCheckoutShell(mismatchApi.client);
      expect(await screen.findByTestId('checkout-offer-mismatch')).toBeDefined();
      expect(screen.queryByTestId('checkout-summary-card')).toBeNull();
      expect(screen.getByTestId('checkout-mismatch-reload-link').getAttribute('href')).toBe(
        `/checkout?resourceId=${RESOURCE_ID}&offerId=${OFFER_ID_NEW}&resourceSlug=grade-10-physics-kit&country=ke`,
      );
      expect(mismatchApi.getProductSpy).not.toHaveBeenCalled();
      mismatchRender.unmount();
    });
  });

  describe('Correction 5: Request cancellation & stale-response protection', () => {
    it('24. aborts stale route request and ignores late stale responses after route change', async () => {
      let resolveOldRoute!: (val: CatalogueResourceDetailDto) => void;
      let oldSignal: AbortSignal | undefined;

      const api = createApiClientMock({
        resourceResult: async (path, signal) => {
          if (path.includes(RESOURCE_ID)) {
            oldSignal = signal;
            return new Promise<CatalogueResourceDetailDto>((resolve) => {
              resolveOldRoute = resolve;
            });
          }
          return makeResourceDetail({
            id: RESOURCE_ID_B,
            title: 'New Route Resource',
            slug: 'new-route-resource',
          });
        },
        productResult: async () =>
          makeProduct({
            id: PRODUCT_ID,
            resourceId: RESOURCE_ID_B,
            name: 'New Route Resource',
          }),
        entitlementsResult: [],
      });

      const view = renderCheckoutShell(api.client);

      await waitFor(() => {
        expect(oldSignal).toBeDefined();
        expect(oldSignal?.aborted).toBe(false);
      });

      // Navigate to a different resource before first request settles
      currentSearchParams = new URLSearchParams(
        `resourceId=${RESOURCE_ID_B}&offerId=${OFFER_ID}&resourceSlug=new-route-resource&country=ke`,
      );
      view.rerender(
        <AuthProvider apiClient={api.client} initialUser={mockTeacher} skipInitialFetch>
          <CheckoutShell apiClient={api.client} />
        </AuthProvider>,
      );

      expect(oldSignal?.aborted).toBe(true);
      expect(await screen.findByTestId('checkout-verified-ready')).toBeDefined();
      expect(screen.getByTestId('checkout-summary-card').textContent).toContain('New Route Resource');

      // Late resolution of old aborted request must not overwrite new result
      await act(async () => {
        resolveOldRoute(
          makeResourceDetail({
            id: RESOURCE_ID,
            title: 'Stale Overwrite Attempt',
          }),
        );
      });

      expect(screen.getByTestId('checkout-summary-card').textContent).toContain('New Route Resource');
      expect(screen.getByTestId('checkout-summary-card').textContent).not.toContain(
        'Stale Overwrite Attempt',
      );
      api.assertZeroProhibitedCalls();
    });

    it('25. aborts in-flight verification on unmount and ignores late completion', async () => {
      let capturedSignal: AbortSignal | undefined;
      let resolvePending!: (val: CatalogueResourceDetailDto) => void;

      const api = createApiClientMock({
        resourceResult: async (_path, signal) => {
          capturedSignal = signal;
          return new Promise<CatalogueResourceDetailDto>((resolve) => {
            resolvePending = resolve;
          });
        },
      });

      const view = renderCheckoutShell(api.client);
      await waitFor(() => {
        expect(capturedSignal).toBeDefined();
      });

      view.unmount();
      expect(capturedSignal?.aborted).toBe(true);

      await act(async () => {
        resolvePending(makeResourceDetail());
      });

      expect(mockReplace).not.toHaveBeenCalled();
      api.assertZeroProhibitedCalls();
    });

    it('26. prevents duplicate verification attempts on repeated synchronous Retry clicks', async () => {
      let attemptCount = 0;
      const api = createApiClientMock({
        entitlementsResult: async () => {
          attemptCount += 1;
          if (attemptCount === 1) {
            throw new ApiClientError({
              status: 503,
              code: 'UNAVAILABLE',
              message: 'Temporary error',
            });
          }
          return [];
        },
      });

      renderCheckoutShell(api.client);
      const retryBtn = await screen.findByTestId('checkout-retry-verification-btn');

      fireEvent.click(retryBtn);
      fireEvent.click(retryBtn);
      fireEvent.click(retryBtn);

      expect(await screen.findByTestId('checkout-verified-ready')).toBeDefined();
      expect(attemptCount).toBe(2);
      api.assertZeroProhibitedCalls();
    });

    it('27. ignores intentional AbortError rejections without rendering CONTEXT_LOAD_ERROR', async () => {
      let callCount = 0;
      const api = createApiClientMock({
        resourceResult: async (_path, signal) => {
          callCount += 1;
          if (callCount === 1) {
            return new Promise<CatalogueResourceDetailDto>((_resolve, reject) => {
              signal?.addEventListener('abort', () => {
                reject(new DOMException('Aborted', 'AbortError'));
              });
            });
          }
          return makeResourceDetail({
            id: RESOURCE_ID_B,
            title: 'Second Attempt Success',
          });
        },
        productResult: makeProduct({ resourceId: RESOURCE_ID_B }),
        entitlementsResult: [],
      });

      const view = renderCheckoutShell(api.client);
      await waitFor(() => {
        expect(callCount).toBe(1);
      });

      currentSearchParams = new URLSearchParams(
        `resourceId=${RESOURCE_ID_B}&offerId=${OFFER_ID}&country=ke`,
      );
      view.rerender(
        <AuthProvider apiClient={api.client} initialUser={mockTeacher} skipInitialFetch>
          <CheckoutShell apiClient={api.client} />
        </AuthProvider>,
      );

      expect(await screen.findByTestId('checkout-verified-ready')).toBeDefined();
      expect(screen.queryByTestId('checkout-context-load-error')).toBeNull();
      api.assertZeroProhibitedCalls();
    });
  });
});
