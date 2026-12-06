import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { mockPush, mockReplace, mockRedirect, mockGetServerAuthenticatedUser } =
  vi.hoisted(() => ({
    mockPush: vi.fn(),
    mockReplace: vi.fn(),
    mockRedirect: vi.fn((url: string) => {
      throw new Error(`NEXT_REDIRECT:${url}`);
    }),
    mockGetServerAuthenticatedUser: vi.fn(),
  }));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: vi.fn(),
    getAll: vi.fn(() => []),
  })),
}));
vi.mock('@/lib/auth/server-auth', () => ({
  getServerAuthenticatedUser: mockGetServerAuthenticatedUser,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    refresh: vi.fn(),
  }),
  usePathname: () => '/dashboard',
  useSearchParams: () => new URLSearchParams(),
  redirect: mockRedirect,
}));

import LearnerDashboardPage from '@/app/(dashboard)/dashboard/page';
import LearnerEntitlementsPage from '@/app/(dashboard)/dashboard/entitlements/page';
import LearnerOrderDetailPage from '@/app/(dashboard)/dashboard/orders/[orderId]/page';
import LearnerOrdersPage from '@/app/(dashboard)/dashboard/orders/page';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { LearnerDashboardShell } from '@/components/dashboard/learner-dashboard-shell';
import { LearnerEntitlementsShell } from '@/components/dashboard/learner-entitlements-shell';
import { LearnerOrderDetailShell } from '@/components/dashboard/learner-order-detail-shell';
import { LearnerOrdersShell } from '@/components/dashboard/learner-orders-shell';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type CatalogueResourceDetailDto,
  type EntitlementDto,
  type OrderDto,
  type PaymentDto,
} from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';
import { ThemeProvider } from '@/providers/theme-provider';

const SRC_ROOT = path.resolve(__dirname, '..');

const USER_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RESOURCE_1_ID = '11111111-1111-4111-8111-111111111111';
const RESOURCE_2_ID = '22222222-2222-4222-8222-222222222222';
const OFFER_1_ID = '33333333-3333-4333-8333-333333333333';
const ORDER_1_ID = '44444444-4444-4444-8444-444444444444';
const ORDER_2_ID = '55555555-5555-4555-8555-555555555555';
const ORDER_3_ID = '66666666-6666-4666-8666-666666666666';
const ORDER_4_ID = '77777777-7777-4777-8777-777777777777';
const ORDER_5_ID = '88888888-8888-4888-8888-888888888888';
const ENTITLEMENT_1_ID = '99999999-9999-4999-8999-999999999999';
const ENTITLEMENT_2_ID = 'aaaaaaaa-1111-4111-8111-111111111111';
const ENTITLEMENT_3_ID = 'bbbbbbbb-2222-4222-8222-222222222222';

function makeUser(overrides: Partial<AuthenticatedUserProfile> = {}): AuthenticatedUserProfile {
  return {
    id: USER_A_ID,
    email: 'amina@elimupin.ke',
    displayName: 'Amina Otieno',
    phone: '+254712345678',
    status: 'ACTIVE',
    roles: ['standard_user'],
    permissions: ['resources:download'],
    savedResourceVersionIds: ['pv-1', 'pv-2'],
    school: {
      id: 'sch-1',
      name: 'Moi Girls Nairobi',
      code: 'MGN001',
      schoolType: 'SECONDARY',
      countyId: 'cnty-nairobi',
    },
    profileData: {
      curriculum: 'CBC',
      selfDeclaredGrades: ['Grade 10'],
      selfDeclaredSubjects: ['Physics', 'Mathematics'],
      tscNumber: null,
      schoolId: 'sch-1',
      countyId: 'cnty-nairobi',
      subCountyId: null,
      wardId: null,
      bio: null,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makePayment(overrides: Partial<PaymentDto> = {}): PaymentDto {
  return {
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    orderId: ORDER_1_ID,
    providerCode: 'MPESA',
    providerReference: 'SENSITIVE_PROVIDER_REF_999',
    providerTransactionId: 'SENSITIVE_TXN_ID_888',
    verifiedReceiptNumber: 'UAB1234567',
    receiptVerificationSource: 'PROVIDER_VERIFIED_RECEIPT',
    amountMinor: '50000',
    currencyCode: 'KES',
    status: 'COMPLETED',
    verificationAttempts: 1,
    isReconciliationPending: false,
    isRetryableFailure: false,
    requestedAt: '2026-11-20T10:00:00.000Z',
    completedAt: '2026-11-20T10:01:00.000Z',
    failedAt: null,
    failureReason: 'INTERNAL_DEBUG_FAILURE_REASON',
    createdAt: '2026-11-20T10:00:00.000Z',
    updatedAt: '2026-11-20T10:01:00.000Z',
    ...overrides,
  };
}

function makeOrder(overrides: Partial<OrderDto> = {}): OrderDto {
  const id = overrides.id ?? ORDER_1_ID;
  const totalMinor = overrides.totalMinor ?? '50000';
  const resourceId = overrides.resourceId === undefined ? RESOURCE_1_ID : overrides.resourceId;
  return {
    id,
    userId: overrides.userId ?? USER_A_ID,
    currencyCode: 'KES',
    totalMinor,
    status: 'COMPLETED',
    idempotencyKey: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    resourceId,
    latestPayment:
      overrides.latestPayment === undefined
        ? makePayment({ orderId: id, amountMinor: totalMinor })
        : overrides.latestPayment,
    canRetryPayment: false,
    recoveryStatus: 'COMPLETED',
    items: [
      {
        id: `item-${id}`,
        orderId: id,
        productId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        productName: 'Grade 10 Physics CBC Revision Kit',
        resourceId,
        resourceTitle: 'Grade 10 Physics CBC Revision Kit',
        resourceSlug: 'grade-10-physics-kit',
        offerId: OFFER_1_ID,
        quantity: 1,
        unitPriceMinor: totalMinor,
        totalMinor,
        createdAt: '2026-11-20T10:00:00.000Z',
      },
    ],
    createdAt: '2026-11-20T10:00:00.000Z',
    updatedAt: '2026-11-20T10:01:00.000Z',
    ...overrides,
  };
}

function makeEntitlement(overrides: Partial<EntitlementDto> = {}): EntitlementDto {
  return {
    id: ENTITLEMENT_1_ID,
    userId: USER_A_ID,
    resourceId: RESOURCE_1_ID,
    sourceOrderId: ORDER_1_ID,
    status: 'ACTIVE',
    startsAt: '2026-11-20T10:01:00.000Z',
    endsAt: null,
    revokedAt: null,
    createdAt: '2026-11-20T10:01:00.000Z',
    updatedAt: '2026-11-20T10:01:00.000Z',
    ...overrides,
  };
}

function makeResourceDetail(
  overrides: Partial<CatalogueResourceDetailDto> = {},
): CatalogueResourceDetailDto {
  return {
    id: RESOURCE_1_ID,
    title: 'Grade 10 Physics CBC Revision Kit',
    slug: 'grade-10-physics-kit',
    description: 'Comprehensive revision papers and marking schemes.',
    qualityLabel: 'PREMIUM',
    quality: {
      label: 'PREMIUM',
      displayMark: '⭐',
      isVerified: true,
      verifiedAt: '2026-10-01T00:00:00.000Z',
    },
    sourceName: null,
    sourceReference: null,
    resourceType: {
      id: 'rt-past',
      code: 'PAST_PAPERS',
      name: 'Past Papers',
      slug: 'past-papers',
      pillar: 'PAST_PAPERS',
    },
    country: {
      id: 'c-ke',
      name: 'Kenya',
      isoCode: 'KE',
      urlPrefix: 'ke',
    },
    curriculum: { id: 'cur-cbc', code: 'CBC', name: 'CBC' },
    curriculumVersion: null,
    educationLevel: null,
    grade: { id: 'g-10', code: 'GRADE_10', name: 'Grade 10' },
    pathway: null,
    subject: { id: 'sub-phys', code: 'PHYS', name: 'Physics' },
    topic: null,
    school: null,
    academicYear: 2026,
    term: 3,
    publishedVersion: {
      id: 'pv-1',
      versionNumber: 1,
      versionLabel: 'v1.0',
      title: 'Grade 10 Physics CBC Revision Kit',
      publishedAt: '2026-10-01T00:00:00.000Z',
    },
    fileCount: 1,
    primaryFile: {
      id: 'file-primary-1',
      originalFilename: 'grade-10-physics-kit.pdf',
      fileExtension: 'pdf',
      fileType: 'MAIN_DOCUMENT',
      mimeType: 'application/pdf',
      fileSizeBytes: 512000,
    },
    files: [
      {
        id: 'file-primary-1',
        originalFilename: 'grade-10-physics-kit.pdf',
        fileExtension: 'pdf',
        fileType: 'MAIN_DOCUMENT',
        mimeType: 'application/pdf',
        fileSizeBytes: 512000,
        isPrimary: true,
        sequenceOrder: 1,
      },
    ],
    commerce: {
      isPaid: true,
      isPurchasable: true,
      pricingStatus: 'PAID_AVAILABLE',
      currencyCode: 'KES',
      priceMinor: '50000',
      productId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      offerId: OFFER_1_ID,
    },
    ...overrides,
  };
}

describe('Learner Dashboard, Orders & Entitlements Stage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Protected Route Redirects', () => {
    it('redirects unauthenticated users server-side from /dashboard, /dashboard/orders, /dashboard/orders/[orderId], and /dashboard/entitlements', async () => {
      mockGetServerAuthenticatedUser.mockResolvedValue(null);

      await expect(LearnerDashboardPage()).rejects.toThrow(
        'NEXT_REDIRECT:/login?next=%2Fdashboard',
      );
      expect(mockRedirect).toHaveBeenCalledWith('/login?next=%2Fdashboard');

      mockRedirect.mockClear();
      await expect(LearnerOrdersPage()).rejects.toThrow(
        'NEXT_REDIRECT:/login?next=%2Fdashboard%2Forders',
      );
      expect(mockRedirect).toHaveBeenCalledWith('/login?next=%2Fdashboard%2Forders');

      mockRedirect.mockClear();
      await expect(LearnerEntitlementsPage()).rejects.toThrow(
        'NEXT_REDIRECT:/login?next=%2Fdashboard%2Fentitlements',
      );
      expect(mockRedirect).toHaveBeenCalledWith('/login?next=%2Fdashboard%2Fentitlements');

      mockRedirect.mockClear();
      const expectedOrderNext = `/login?next=${encodeURIComponent(`/dashboard/orders/${ORDER_1_ID}`)}`;
      await expect(
        LearnerOrderDetailPage({
          params: Promise.resolve({ orderId: ORDER_1_ID }),
        }),
      ).rejects.toThrow(`NEXT_REDIRECT:${expectedOrderNext}`);
      expect(mockRedirect).toHaveBeenCalledWith(expectedOrderNext);
    });
  });

  describe('LearnerDashboardShell: Summary, Error, Empty, Privacy & User Switch Isolation', () => {
    it('renders loading then populated summary without ever exposing user.phone', async () => {
      let resolveOrders!: (val: OrderDto[]) => void;
      const pendingOrders = new Promise<OrderDto[]>((resolve) => {
        resolveOrders = resolve;
      });

      const mockApiClient = {
        getUserOrders: vi.fn().mockReturnValue(pendingOrders),
        getUserEntitlements: vi.fn().mockResolvedValue([makeEntitlement()]),
        request: vi.fn().mockResolvedValue(makeResourceDetail()),
        requestEnvelope: vi.fn().mockResolvedValue({
          data: [],
          pagination: { page: 1, pageSize: 1, total: 5, hasMore: true },
        }),
      };

      const { container } = render(
        <AuthProvider
          apiClient={mockApiClient as unknown as BrowserApiClient}
          initialUser={makeUser()}
          skipInitialFetch
        >
          <LearnerDashboardShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      expect(screen.getByTestId('dashboard-orders-loading')).toBeInTheDocument();

      resolveOrders([makeOrder()]);

      await waitFor(() => {
        expect(screen.getByTestId('dashboard-orders-list')).toBeInTheDocument();
        expect(screen.getByTestId('dashboard-entitlements-list')).toBeInTheDocument();
      });

      expect(screen.getByTestId('dashboard-entitlements-count')).toHaveTextContent('1');
      expect(screen.getByTestId('dashboard-orders-count')).toHaveTextContent('1');
      expect(screen.getByTestId('dashboard-saved-count')).toHaveTextContent('5');
      expect(screen.getByText(/Welcome back, Amina Otieno/i)).toBeInTheDocument();

      // Sensitive phone number must NEVER appear in the dashboard DOM
      expect(container.textContent).not.toContain('254712345678');
      expect(container.textContent).not.toContain('+254712345678');
      expect(container.textContent).not.toContain('SENSITIVE_PROVIDER_REF_999');
    });

    it('renders empty states cleanly when learner has zero orders and zero entitlements', async () => {
      const mockApiClient = {
        getUserOrders: vi.fn().mockResolvedValue([]),
        getUserEntitlements: vi.fn().mockResolvedValue([]),
        request: vi.fn(),
        requestEnvelope: vi.fn().mockResolvedValue({
          data: [],
          pagination: { page: 1, pageSize: 1, total: 0, hasMore: false },
        }),
      };

      render(
        <AuthProvider
          apiClient={mockApiClient as unknown as BrowserApiClient}
          initialUser={makeUser({ savedResourceVersionIds: [] })}
          skipInitialFetch
        >
          <LearnerDashboardShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('dashboard-entitlements-empty')).toBeInTheDocument();
        expect(screen.getByTestId('dashboard-orders-empty')).toBeInTheDocument();
      });
    });

    it('fails safely with Retry on API failure and does not fabricate zero counts', async () => {
      const getUserOrders = vi
        .fn()
        .mockRejectedValueOnce(new Error('Network down'))
        .mockResolvedValueOnce([makeOrder()]);
      const getUserEntitlements = vi
        .fn()
        .mockRejectedValueOnce(new Error('Network down'))
        .mockResolvedValueOnce([]);

      const mockApiClient = {
        getUserOrders,
        getUserEntitlements,
        request: vi.fn(),
      };

      render(
        <AuthProvider
          apiClient={mockApiClient as unknown as BrowserApiClient}
          initialUser={makeUser()}
          skipInitialFetch
        >
          <LearnerDashboardShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('dashboard-entitlements-error')).toBeInTheDocument();
        expect(screen.getByTestId('dashboard-orders-error')).toBeInTheDocument();
      });

      expect(screen.getByTestId('dashboard-entitlements-count')).toHaveTextContent('Unavailable');
      expect(screen.getByTestId('dashboard-orders-count')).toHaveTextContent('Unavailable');

      const retryButtons = screen.getAllByRole('button', { name: 'Retry' });
      await userEvent.click(retryButtons[0]);

      await waitFor(() => {
        expect(screen.getByTestId('dashboard-orders-list')).toBeInTheDocument();
        expect(screen.getByTestId('dashboard-entitlements-empty')).toBeInTheDocument();
      });
    });

    it('clears User A data immediately on user switch/logout and drops late User A responses', async () => {
      let resolveUserAOrders!: (val: OrderDto[]) => void;
      const userAOrdersPromise = new Promise<OrderDto[]>((resolve) => {
        resolveUserAOrders = resolve;
      });

      const getUserOrders = vi
        .fn()
        .mockReturnValueOnce(userAOrdersPromise)
        .mockResolvedValueOnce([
          makeOrder({
            id: ORDER_2_ID,
            userId: USER_B_ID,
            items: [
              {
                id: 'item-b',
                orderId: ORDER_2_ID,
                productId: 'prod-b',
                productName: 'User B Biology Pack',
                resourceId: RESOURCE_2_ID,
                resourceTitle: 'User B Biology Pack',
                resourceSlug: 'user-b-biology-pack',
                offerId: OFFER_1_ID,
                quantity: 1,
                unitPriceMinor: '30000',
                totalMinor: '30000',
                createdAt: '2026-11-21T10:00:00.000Z',
              },
            ],
            totalMinor: '30000',
            latestPayment: makePayment({
              orderId: ORDER_2_ID,
              amountMinor: '30000',
              verifiedReceiptNumber: 'UBB9999999',
            }),
          }),
        ]);

      const mockApiClient = {
        getUserOrders,
        getUserEntitlements: vi.fn().mockResolvedValue([]),
        request: vi.fn(),
      };

      const { rerender } = render(
        <AuthProvider
          key="user-a"
          apiClient={mockApiClient as unknown as BrowserApiClient}
          initialUser={makeUser({ id: USER_A_ID, displayName: 'User One' })}
          skipInitialFetch
        >
          <LearnerDashboardShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      // Switch to User B before User A's request resolves
      rerender(
        <AuthProvider
          key="user-b"
          apiClient={mockApiClient as unknown as BrowserApiClient}
          initialUser={makeUser({ id: USER_B_ID, displayName: 'User Two', email: 'two@elimupin.ke' })}
          skipInitialFetch
        >
          <LearnerDashboardShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('User B Biology Pack')).toBeInTheDocument();
      });

      // Now resolve User A's stale request — must be ignored!
      await act(async () => {
        resolveUserAOrders([makeOrder({ id: ORDER_1_ID, userId: USER_A_ID })]);
      });

      expect(screen.queryByText('Grade 10 Physics CBC Revision Kit')).not.toBeInTheDocument();
      expect(screen.getByText('User B Biology Pack')).toBeInTheDocument();
    });
  });

  describe('LearnerOrdersShell & LearnerOrderDetailShell: Lifecycle, Safety & Filtering', () => {
    it('displays separated Order and Payment statuses, verified receipt only when consistent, and blocks retry on CANCELLED, PENDING_DISPATCH, and RECONCILIATION_REQUIRED', async () => {
      const completedOrder = makeOrder({
        id: ORDER_1_ID,
        status: 'COMPLETED',
        recoveryStatus: 'COMPLETED',
        latestPayment: makePayment({
          orderId: ORDER_1_ID,
          status: 'COMPLETED',
          verifiedReceiptNumber: 'UAB1234567',
          receiptVerificationSource: 'PROVIDER_VERIFIED_RECEIPT',
        }),
      });

      // Even if backend emits canRetryPayment: true on CANCELLED, UI must NEVER show Retry!
      const cancelledOrder = makeOrder({
        id: ORDER_2_ID,
        status: 'CANCELLED',
        canRetryPayment: true,
        recoveryStatus: 'RETRY_ALLOWED',
        latestPayment: makePayment({
          orderId: ORDER_2_ID,
          status: 'CANCELLED',
          verifiedReceiptNumber: null,
          receiptVerificationSource: null,
        }),
      });

      const pendingDispatchOrder = makeOrder({
        id: ORDER_3_ID,
        status: 'PROCESSING',
        canRetryPayment: false,
        recoveryStatus: 'PAYMENT_PENDING_DISPATCH',
        latestPayment: makePayment({
          orderId: ORDER_3_ID,
          status: 'PENDING',
          verifiedReceiptNumber: null,
          receiptVerificationSource: null,
        }),
      });

      const reconciliationOrder = makeOrder({
        id: ORDER_4_ID,
        status: 'PROCESSING',
        canRetryPayment: false,
        recoveryStatus: 'RECONCILIATION_REQUIRED',
        latestPayment: makePayment({
          orderId: ORDER_4_ID,
          status: 'RECONCILIATION_REQUIRED',
          isReconciliationPending: true,
          verifiedReceiptNumber: null,
          receiptVerificationSource: null,
        }),
      });

      const failedRetryableOrder = makeOrder({
        id: ORDER_5_ID,
        status: 'FAILED',
        canRetryPayment: true,
        recoveryStatus: 'RETRY_ALLOWED',
        latestPayment: makePayment({
          orderId: ORDER_5_ID,
          status: 'FAILED',
          isRetryableFailure: true,
          verifiedReceiptNumber: null,
          receiptVerificationSource: null,
        }),
      });

      const mockApiClient = {
        getUserOrders: vi
          .fn()
          .mockResolvedValue([
            completedOrder,
            cancelledOrder,
            pendingDispatchOrder,
            reconciliationOrder,
            failedRetryableOrder,
          ]),
        getUserEntitlements: vi.fn().mockResolvedValue([]),
      };

      const { container } = render(
        <AuthProvider
          apiClient={mockApiClient as unknown as BrowserApiClient}
          initialUser={makeUser()}
          skipInitialFetch
        >
          <LearnerOrdersShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('orders-list')).toBeInTheDocument();
      });

      // Sensitive internals never rendered
      expect(container.textContent).not.toContain('SENSITIVE_PROVIDER_REF_999');
      expect(container.textContent).not.toContain('SENSITIVE_TXN_ID_888');
      expect(container.textContent).not.toContain('INTERNAL_DEBUG_FAILURE_REASON');

      // Dual status checks
      expect(screen.getByTestId(`order-status-${ORDER_1_ID}`)).toHaveTextContent(
        'Order Status: Completed',
      );
      expect(screen.getByTestId(`payment-status-${ORDER_1_ID}`)).toHaveTextContent(
        'Payment Status: Payment Confirmed',
      );
      expect(screen.getByTestId(`verified-receipt-${ORDER_1_ID}`)).toHaveTextContent(
        'UAB1234567',
      );

      // COMPLETED order WITHOUT matching entitlement in /me/entitlements warns clearly and does NOT claim unlocked access
      expect(
        screen.getByTestId(`order-missing-entitlement-warning-${ORDER_1_ID}`),
      ).toBeInTheDocument();

      // CANCELLED must NEVER expose checkout/retry link
      expect(
        screen.queryByTestId(`order-recovery-link-${ORDER_2_ID}`),
      ).not.toBeInTheDocument();

      // PAYMENT_PENDING_DISPATCH and RECONCILIATION_REQUIRED must NEVER expose unsupported retry/checkout CTA
      expect(
        screen.queryByTestId(`order-recovery-link-${ORDER_3_ID}`),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId(`order-recovery-link-${ORDER_4_ID}`),
      ).not.toBeInTheDocument();

      // True retryable FAILED order links cleanly to /checkout?orderId=...
      const retryLink = screen.getByTestId(`order-recovery-link-${ORDER_5_ID}`);
      expect(retryLink).toHaveTextContent('Retry Payment');
      expect(retryLink).toHaveAttribute(
        'href',
        `/checkout?orderId=${ORDER_5_ID}&resourceSlug=grade-10-physics-kit&country=ke`,
      );

      // Filtering works cleanly
      await userEvent.click(screen.getByRole('button', { name: /Cancelled \/ Closed/i }));
      expect(screen.getByTestId(`order-card-${ORDER_2_ID}`)).toBeInTheDocument();
      expect(screen.queryByTestId(`order-card-${ORDER_1_ID}`)).not.toBeInTheDocument();
    });

    it('loads single order detail safely and handles 403/404 and COMPLETED-without-entitlement separation', async () => {
      const completedWithoutEntitlement = makeOrder({
        id: ORDER_1_ID,
        status: 'COMPLETED',
        latestPayment: makePayment({ orderId: ORDER_1_ID, status: 'COMPLETED' }),
      });

      const getOrderById = vi
        .fn()
        .mockResolvedValueOnce(completedWithoutEntitlement)
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 403,
            code: 'UNAUTHORIZED_COMMERCE_ACCESS',
            message: 'Forbidden',
          }),
        );

      const mockApiClient = {
        getOrderById,
        getUserEntitlements: vi.fn().mockResolvedValue([]),
      };

      const { rerender } = render(
        <AuthProvider
          apiClient={mockApiClient as unknown as BrowserApiClient}
          initialUser={makeUser()}
          skipInitialFetch
        >
          <LearnerOrderDetailShell orderId={ORDER_1_ID} apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('detail-order-status')).toHaveTextContent('Completed');
      });

      expect(screen.getByTestId('detail-verified-receipt')).toHaveTextContent('UAB1234567');
      expect(screen.getByTestId('detail-entitlement-verification')).toHaveTextContent(
        'No active entitlement is currently active on your account',
      );

      rerender(
        <AuthProvider
          apiClient={mockApiClient as unknown as BrowserApiClient}
          initialUser={makeUser()}
          skipInitialFetch
        >
          <LearnerOrderDetailShell orderId={ORDER_2_ID} apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('order-detail-error')).toHaveTextContent('Access denied');
      });
    });
  });

  describe('LearnerEntitlementsShell: Authoritative Access, Expiry/Revocation, Catalogue Fail-Closed & Download Handling', () => {
    it('renders active entitlement download button, separates expired/revoked without download buttons, and handles unavailable catalogue resource safely', async () => {
      const activeEntitlement = makeEntitlement({
        id: ENTITLEMENT_1_ID,
        resourceId: RESOURCE_1_ID,
        status: 'ACTIVE',
        endsAt: '2027-01-01T00:00:00.000Z',
      });
      const activeUnavailableResource = makeEntitlement({
        id: ENTITLEMENT_2_ID,
        resourceId: RESOURCE_2_ID,
        status: 'ACTIVE',
        endsAt: null,
      });
      const expiredEntitlement = makeEntitlement({
        id: ENTITLEMENT_3_ID,
        resourceId: RESOURCE_1_ID,
        status: 'EXPIRED',
        endsAt: '2026-01-01T00:00:00.000Z',
      });

      const requestMock = vi.fn().mockImplementation(async (path: string, opts?: { method?: string }) => {
        if (path === `/catalogue/resources/${RESOURCE_1_ID}` && opts?.method === 'GET') {
          return makeResourceDetail();
        }
        if (path === `/catalogue/resources/${RESOURCE_2_ID}` && opts?.method === 'GET') {
          throw new ApiClientError({
            status: 404,
            code: 'RESOURCE_NOT_FOUND',
            message: 'Not found',
          });
        }
        if (path === `/resources/${RESOURCE_1_ID}/download` && opts?.method === 'POST') {
          throw new ApiClientError({
            status: 403,
            code: 'PREMIUM_RESOURCE_LOCKED',
            message: 'Entitlement missing or expired.',
          });
        }
        return {};
      });

      const mockApiClient = {
        getUserEntitlements: vi
          .fn()
          .mockResolvedValue([activeEntitlement, activeUnavailableResource, expiredEntitlement]),
        request: requestMock,
      };

      render(
        <AuthProvider
          apiClient={mockApiClient as unknown as BrowserApiClient}
          initialUser={makeUser()}
          skipInitialFetch
        >
          <LearnerEntitlementsShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('entitlements-active-list')).toBeInTheDocument();
      });

      expect(screen.getByTestId('entitlements-active-count')).toHaveTextContent('2');

      // Active resolved card has DownloadButton and canonical resource link
      const activeCard = screen.getByTestId(`entitlement-card-${ENTITLEMENT_1_ID}`);
      expect(within(activeCard).getByRole('button', { name: /Download grade-10-physics-kit.pdf/i })).toBeInTheDocument();
      expect(within(activeCard).getByRole('link', { name: 'Open Resource Page' })).toHaveAttribute(
        'href',
        '/ke/resources/grade-10-physics-kit',
      );

      // Unavailable catalogue resource fails closed: notice shown, NO DownloadButton
      const unavailableCard = screen.getByTestId(`entitlement-card-${ENTITLEMENT_2_ID}`);
      expect(
        within(unavailableCard).getByTestId(`entitlement-unavailable-${ENTITLEMENT_2_ID}`),
      ).toBeInTheDocument();
      expect(within(unavailableCard).queryByRole('button', { name: /Download/i })).not.toBeInTheDocument();

      // Expired card renders in inactive section with NO DownloadButton
      const inactiveCard = screen.getByTestId(`entitlement-inactive-card-${ENTITLEMENT_3_ID}`);
      expect(inactiveCard).toHaveTextContent('Expired');
      expect(within(inactiveCard).queryByRole('button', { name: /Download/i })).not.toBeInTheDocument();

      // Clicking download when backend returns 403 fails closed cleanly
      await userEvent.click(
        within(activeCard).getByRole('button', { name: /Download grade-10-physics-kit.pdf/i }),
      );
      await waitFor(() => {
        expect(within(activeCard).getByTestId('premium-locked-notice')).toBeInTheDocument();
      });
    });

    it('never grants entitlement access when getUserEntitlements is empty even if user has completed orders', async () => {
      const mockApiClient = {
        getUserEntitlements: vi.fn().mockResolvedValue([]),
        request: vi.fn(),
      };

      render(
        <AuthProvider
          apiClient={mockApiClient as unknown as BrowserApiClient}
          initialUser={makeUser()}
          skipInitialFetch
        >
          <LearnerEntitlementsShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('entitlements-empty-state')).toBeInTheDocument();
      });
      expect(screen.queryByRole('button', { name: /Download/i })).not.toBeInTheDocument();
    });

    it('redirects to /login on 401 session expiry from getUserEntitlements', async () => {
      const requestMock = vi.fn().mockRejectedValue(
        new ApiClientError({
          status: 401,
          code: 'UNAUTHENTICATED',
          message: 'Expired',
        }),
      );
      const mockApiClient = {
        getUserEntitlements: vi.fn().mockRejectedValue(
          new ApiClientError({
            status: 401,
            code: 'UNAUTHENTICATED',
            message: 'Expired',
          }),
        ),
        request: requestMock,
      };

      render(
        <AuthProvider
          apiClient={mockApiClient as unknown as BrowserApiClient}
          initialUser={makeUser()}
          skipInitialFetch
        >
          <LearnerEntitlementsShell apiClient={mockApiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith('/login?next=%2Fdashboard%2Fentitlements');
      });
    });
  });

  describe('Navigation Integration & Design Constitution Compliance', () => {
    it('exposes authenticated dashboard, orders, and entitlements links cleanly and hides them for guests', async () => {
      const mockApiClient = { request: vi.fn() } as unknown as BrowserApiClient;

      const { rerender } = render(
        <ThemeProvider>
          <AuthProvider
            key="guest-nav"
            apiClient={mockApiClient}
            initialUser={null}
            skipInitialFetch
          >
            <SiteHeader />
            <SiteFooter />
          </AuthProvider>
        </ThemeProvider>,
      );

      expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Orders & Purchases' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Purchased Resources' })).not.toBeInTheDocument();

      rerender(
        <ThemeProvider>
          <AuthProvider
            key="authed-nav"
            apiClient={mockApiClient}
            initialUser={makeUser()}
            skipInitialFetch
          >
            <SiteHeader />
            <SiteFooter />
            <LearnerDashboardNav activeSection="orders" />
          </AuthProvider>
        </ThemeProvider>,
      );

      // Dashboard sub-nav active link
      const subNav = screen.getByTestId('learner-dashboard-nav');
      const ordersTab = within(subNav).getByRole('link', { name: 'Orders & Purchases' });
      expect(ordersTab).toHaveAttribute('aria-current', 'page');
      expect(ordersTab.className).toContain('min-h-11');

      // Account menu dropdown includes new links
      await userEvent.click(
        screen.getByRole('button', { name: /Account menu for Amina Otieno/i }),
      );
      expect(screen.getByRole('menuitem', { name: 'Dashboard' })).toHaveAttribute(
        'href',
        '/dashboard',
      );
      expect(screen.getByRole('menuitem', { name: 'Orders & Purchases' })).toHaveAttribute(
        'href',
        '/dashboard/orders',
      );
      expect(screen.getByRole('menuitem', { name: 'Purchased Resources' })).toHaveAttribute(
        'href',
        '/dashboard/entitlements',
      );
    });

    it('complies with Design Constitution: min-h-11 touch targets, zero rounded-full, zero border-l-[248], zero raster images, zero undefined CSS vars', () => {
      const stageFiles = [
        path.join(SRC_ROOT, 'lib/learner/learner-commerce.ts'),
        path.join(SRC_ROOT, 'components/dashboard/learner-dashboard-nav.tsx'),
        path.join(SRC_ROOT, 'components/dashboard/learner-dashboard-shell.tsx'),
        path.join(SRC_ROOT, 'components/dashboard/learner-orders-shell.tsx'),
        path.join(SRC_ROOT, 'components/dashboard/learner-order-detail-shell.tsx'),
        path.join(SRC_ROOT, 'components/dashboard/learner-entitlements-shell.tsx'),
        path.join(SRC_ROOT, 'app/(dashboard)/dashboard/page.tsx'),
        path.join(SRC_ROOT, 'app/(dashboard)/dashboard/orders/page.tsx'),
        path.join(SRC_ROOT, 'app/(dashboard)/dashboard/orders/[orderId]/page.tsx'),
        path.join(SRC_ROOT, 'app/(dashboard)/dashboard/entitlements/page.tsx'),
      ];

      for (const filePath of stageFiles) {
        const content = fs.readFileSync(filePath, 'utf8');
        expect(content).not.toMatch(/\brounded-full\b/);
        expect(content).not.toMatch(/\bborder-l-[248]\b/);
        expect(content).not.toMatch(/\.(?:png|jpe?g|webp|avif|gif|bmp|ico)\b/i);
        expect(content).not.toMatch(/--primary(?:-foreground|-hover)?\b/);
        expect(content).not.toContain('--bg-surface-hover');
      }
    });
  });
});
