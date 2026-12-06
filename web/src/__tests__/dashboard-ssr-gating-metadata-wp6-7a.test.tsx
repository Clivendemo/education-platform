import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockCookiesGet,
  mockCookiesGetAll,
  mockRedirect,
  mockRouterPush,
  mockRouterReplace,
  mockRouterRefresh,
} = vi.hoisted(() => ({
  mockCookiesGet: vi.fn(),
  mockCookiesGetAll: vi.fn(),
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  mockRouterPush: vi.fn(),
  mockRouterReplace: vi.fn(),
  mockRouterRefresh: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: mockCookiesGet,
    getAll: mockCookiesGetAll,
  })),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    replace: mockRouterReplace,
    refresh: mockRouterRefresh,
  }),
  usePathname: () => '/dashboard',
  useSearchParams: () => new URLSearchParams(),
  redirect: mockRedirect,
}));

import LearnerDashboardPage, {
  dynamic as dashboardDynamic,
  metadata as dashboardMetadata,
} from '@/app/(dashboard)/dashboard/page';
import TeacherProfilePage, {
  dynamic as profileDynamic,
  metadata as profileMetadata,
} from '@/app/(dashboard)/dashboard/profile/page';
import TeacherLibraryPage, {
  dynamic as libraryDynamic,
  metadata as libraryMetadata,
} from '@/app/(dashboard)/dashboard/library/page';
import LearnerNotificationsPage, {
  dynamic as notificationsDynamic,
  metadata as notificationsMetadata,
} from '@/app/(dashboard)/dashboard/notifications/page';
import AccountSettingsPage, {
  dynamic as settingsDynamic,
  metadata as settingsMetadata,
} from '@/app/(dashboard)/dashboard/settings/page';
import LearnerOrdersPage, {
  dynamic as ordersDynamic,
  metadata as ordersMetadata,
} from '@/app/(dashboard)/dashboard/orders/page';
import LearnerEntitlementsPage, {
  dynamic as entitlementsDynamic,
  metadata as entitlementsMetadata,
} from '@/app/(dashboard)/dashboard/entitlements/page';
import LearnerOrderDetailPage, {
  dynamic as orderDetailDynamic,
  metadata as orderDetailMetadata,
} from '@/app/(dashboard)/dashboard/orders/[orderId]/page';
import LoginPage, {
  dynamic as loginDynamic,
  metadata as loginMetadata,
} from '@/app/(auth)/login/page';
import RegisterPage, {
  dynamic as registerDynamic,
  metadata as registerMetadata,
} from '@/app/(auth)/register/page';
import type { BrowserApiClient } from '@/lib/api/browser-client';
import type { AuthenticatedUserProfile } from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';
import { getServerAuthenticatedUser, SESSION_COOKIE_NAME } from '@/lib/auth/server-auth';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '../..');
const SAMPLE_ORDER_ID = '44444444-4444-4444-8444-444444444444';
const SECRET_SESSION_TOKEN = 'secret-session-token-must-never-leak-to-dom';

const sampleUser: AuthenticatedUserProfile = {
  id: 'user-ssr-wp67a-1',
  email: 'wanjiku@elimupin.ke',
  displayName: 'Wanjiku Kamau',
  phone: '+254712345678',
  status: 'ACTIVE',
  roles: ['standard_user'],
  permissions: ['resources:download', 'calendar:manage'],
  savedResourceVersionIds: [],
  school: null,
  profileData: {
    curriculum: 'CBC',
    selfDeclaredGrades: ['Grade 8'],
    selfDeclaredSubjects: ['Mathematics'],
    tscNumber: null,
    schoolId: null,
    countyId: null,
    subCountyId: null,
    wardId: null,
    bio: null,
  },
  createdAt: '2026-01-15T08:00:00.000Z',
  updatedAt: '2026-02-01T10:00:00.000Z',
};

describe('Phase 6 WP6-7A: Dashboard SSR Auth Gating, Metadata & Auth Alignment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCookiesGet.mockReturnValue(undefined);
    mockCookiesGetAll.mockReturnValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const dashboardRoutes = [
    {
      label: '/dashboard',
      path: '/dashboard',
      fileRel: 'src/app/(dashboard)/dashboard/page.tsx',
      dynamic: dashboardDynamic,
      metadata: dashboardMetadata,
      activeNavLabel: 'Overview',
      invoke: (searchParams?: Record<string, string | string[] | undefined>) =>
        LearnerDashboardPage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {}),
    },
    {
      label: '/dashboard/profile',
      path: '/dashboard/profile',
      fileRel: 'src/app/(dashboard)/dashboard/profile/page.tsx',
      dynamic: profileDynamic,
      metadata: profileMetadata,
      activeNavLabel: 'Teacher Profile',
      invoke: (searchParams?: Record<string, string | string[] | undefined>) =>
        TeacherProfilePage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {}),
    },
    {
      label: '/dashboard/library',
      path: '/dashboard/library',
      fileRel: 'src/app/(dashboard)/dashboard/library/page.tsx',
      dynamic: libraryDynamic,
      metadata: libraryMetadata,
      activeNavLabel: 'Saved Library',
      invoke: (searchParams?: Record<string, string | string[] | undefined>) =>
        TeacherLibraryPage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {}),
    },
    {
      label: '/dashboard/notifications',
      path: '/dashboard/notifications',
      fileRel: 'src/app/(dashboard)/dashboard/notifications/page.tsx',
      dynamic: notificationsDynamic,
      metadata: notificationsMetadata,
      activeNavLabel: 'Notifications',
      invoke: (searchParams?: Record<string, string | string[] | undefined>) =>
        LearnerNotificationsPage(
          searchParams ? { searchParams: Promise.resolve(searchParams) } : {},
        ),
    },
    {
      label: '/dashboard/settings',
      path: '/dashboard/settings',
      fileRel: 'src/app/(dashboard)/dashboard/settings/page.tsx',
      dynamic: settingsDynamic,
      metadata: settingsMetadata,
      activeNavLabel: 'Settings',
      invoke: (searchParams?: Record<string, string | string[] | undefined>) =>
        AccountSettingsPage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {}),
    },
    {
      label: '/dashboard/orders',
      path: '/dashboard/orders',
      fileRel: 'src/app/(dashboard)/dashboard/orders/page.tsx',
      dynamic: ordersDynamic,
      metadata: ordersMetadata,
      activeNavLabel: 'Orders & Purchases',
      invoke: (searchParams?: Record<string, string | string[] | undefined>) =>
        LearnerOrdersPage(searchParams ? { searchParams: Promise.resolve(searchParams) } : {}),
    },
    {
      label: '/dashboard/entitlements',
      path: '/dashboard/entitlements',
      fileRel: 'src/app/(dashboard)/dashboard/entitlements/page.tsx',
      dynamic: entitlementsDynamic,
      metadata: entitlementsMetadata,
      activeNavLabel: 'Purchased Resources',
      invoke: (searchParams?: Record<string, string | string[] | undefined>) =>
        LearnerEntitlementsPage(
          searchParams ? { searchParams: Promise.resolve(searchParams) } : {},
        ),
    },
    {
      label: `/dashboard/orders/${SAMPLE_ORDER_ID}`,
      path: `/dashboard/orders/${SAMPLE_ORDER_ID}`,
      fileRel: 'src/app/(dashboard)/dashboard/orders/[orderId]/page.tsx',
      dynamic: orderDetailDynamic,
      metadata: orderDetailMetadata,
      activeNavLabel: 'Orders & Purchases',
      invoke: (searchParams?: Record<string, string | string[] | undefined>) =>
        LearnerOrderDetailPage({
          params: Promise.resolve({ orderId: SAMPLE_ORDER_ID }),
          ...(searchParams ? { searchParams: Promise.resolve(searchParams) } : {}),
        }),
    },
  ] as const;

  it.each(dashboardRoutes)(
    'enforces real SSR authentication on $label (missing cookie & 401 session fail closed without upstream leak)',
    async ({ path: routePath, invoke }) => {
      // 1. Missing session_token cookie -> immediate redirect without calling fetch
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);

      const expectedRedirect = `/login?next=${encodeURIComponent(routePath)}`;
      await expect(invoke()).rejects.toThrow(`NEXT_REDIRECT:${expectedRedirect}`);
      expect(mockRedirect).toHaveBeenCalledWith(expectedRedirect);
      expect(fetchSpy).not.toHaveBeenCalled();

      // 2. Cookie present, but Fastify /api/v1/auth/me returns 401 -> fails closed and redirects
      mockRedirect.mockClear();
      mockCookiesGet.mockReturnValue({ name: SESSION_COOKIE_NAME, value: SECRET_SESSION_TOKEN });
      mockCookiesGetAll.mockReturnValue([
        { name: SESSION_COOKIE_NAME, value: SECRET_SESSION_TOKEN },
      ]);
      const rejectedFetch = vi.fn(async () => new Response(null, { status: 401 }));
      vi.stubGlobal('fetch', rejectedFetch);

      await expect(invoke()).rejects.toThrow(`NEXT_REDIRECT:${expectedRedirect}`);
      expect(rejectedFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/me'),
        expect.objectContaining({
          cache: 'no-store',
          headers: expect.objectContaining({
            Cookie: `${SESSION_COOKIE_NAME}=${SECRET_SESSION_TOKEN}`,
          }),
        }),
      );
    },
  );

  it('preserves query parameters in ?next= across server-side redirects for library and order detail routes', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const libraryRedirect = `/login?next=${encodeURIComponent('/dashboard/library?q=fractions&pillar=PAST_PAPERS&page=2')}`;
    await expect(
      TeacherLibraryPage({
        searchParams: Promise.resolve({
          q: 'fractions',
          pillar: 'PAST_PAPERS',
          page: '2',
        }),
      }),
    ).rejects.toThrow(`NEXT_REDIRECT:${libraryRedirect}`);

    const orderRedirect = `/login?next=${encodeURIComponent(`/dashboard/orders/${SAMPLE_ORDER_ID}?tab=receipt`)}`;
    await expect(
      LearnerOrderDetailPage({
        params: Promise.resolve({ orderId: SAMPLE_ORDER_ID }),
        searchParams: Promise.resolve({ tab: 'receipt' }),
      }),
    ).rejects.toThrow(`NEXT_REDIRECT:${orderRedirect}`);
  });

  it.each(dashboardRoutes)(
    'renders $label protected workspace on verified /api/v1/auth/me session without leaking session tokens',
    async ({ activeNavLabel, invoke }) => {
      mockCookiesGet.mockReturnValue({ name: SESSION_COOKIE_NAME, value: SECRET_SESSION_TOKEN });
      mockCookiesGetAll.mockReturnValue([
        { name: SESSION_COOKIE_NAME, value: SECRET_SESSION_TOKEN },
      ]);

      const validFetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        let payload: unknown = { data: [] };

        if (url.includes('/api/v1/auth/me')) {
          payload = { data: { user: sampleUser } };
        } else if (url.includes(`/api/v1/orders/${SAMPLE_ORDER_ID}`)) {
          payload = {
            data: {
              id: SAMPLE_ORDER_ID,
              userId: sampleUser.id,
              currencyCode: 'KES',
              totalMinor: '25000',
              status: 'COMPLETED',
              idempotencyKey: 'idem-ssr-wp67a',
              resourceId: 'res-ssr-1',
              latestPayment: null,
              items: [],
              createdAt: '2026-02-01T10:00:00.000Z',
              updatedAt: '2026-02-01T10:05:00.000Z',
            },
          };
        } else if (url.includes('/api/v1/me/notifications/unread-count')) {
          payload = { data: { unreadCount: 0 } };
        } else if (url.includes('/api/v1/me/notifications')) {
          payload = {
            data: {
              items: [],
              unreadCount: 0,
              pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
            },
          };
        } else if (url.includes('/api/v1/me/notification-preferences')) {
          payload = {
            data: {
              id: 'pref-1',
              userId: sampleUser.id,
              emailEnabled: true,
              marketingEmailEnabled: false,
              inAppEnabled: true,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          };
        } else if (url.includes('/api/v1/library/resources')) {
          payload = {
            data: [],
            pagination: { page: 1, pageSize: 20, total: 0, hasMore: false },
            facets: { totalSaved: 0, pillars: [], subjects: [], grades: [] },
          };
        } else if (url.includes('/api/v1/calendar')) {
          payload = {
            data: {
              calendar: {
                id: 'cal-1',
                name: 'Personal Calendar',
                calendarScope: 'USER',
                academicYear: '2026',
                countryId: 'ke',
                curriculumId: null,
                educationLevelId: null,
                schoolId: null,
                userId: sampleUser.id,
                sessionId: null,
                status: 'ACTIVE',
                expiresAt: null,
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
              officialEvents: [],
              personalEvents: [],
              events: [],
            },
          };
        } else if (url.includes('/api/v1/recommendations')) {
          payload = {
            data: [],
            meta: {
              surface: 'continue-exploring',
              countryId: 'ke',
              limit: 6,
              count: 0,
              mode: 'cold_start',
            },
          };
        }

        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });
      vi.stubGlobal('fetch', validFetch);

      expect(await getServerAuthenticatedUser()).toEqual(sampleUser);

      const pageElement = await invoke();
      expect(pageElement).not.toBeNull();
      expect(mockRedirect).not.toHaveBeenCalled();

      const mockApiClient = {
        request: vi.fn().mockResolvedValue([]),
        requestEnvelope: vi.fn().mockResolvedValue({
          data: [],
          pagination: { page: 1, pageSize: 20, total: 0, hasMore: false },
          facets: { totalSaved: 0, pillars: [], subjects: [], grades: [] },
        }),
        getUserOrders: vi.fn().mockResolvedValue([]),
        getUserEntitlements: vi.fn().mockResolvedValue([]),
        getOrderById: vi.fn().mockRejectedValue(new Error('not-fetched-in-smoke')),
        listNotifications: vi.fn().mockResolvedValue({
          items: [],
          unreadCount: 0,
          pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
        }),
        getNotificationPreferences: vi.fn().mockResolvedValue({
          id: 'pref-1',
          userId: sampleUser.id,
          emailEnabled: true,
          marketingEmailEnabled: false,
          inAppEnabled: true,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        }),
        getPersonalCalendar: vi.fn().mockResolvedValue({
          calendar: {
            id: 'cal-1',
            name: 'Personal Calendar',
            calendarScope: 'USER',
            academicYear: '2026',
            countryId: 'ke',
            curriculumId: null,
            educationLevelId: null,
            schoolId: null,
            userId: sampleUser.id,
            sessionId: null,
            status: 'ACTIVE',
            expiresAt: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
          officialEvents: [],
          personalEvents: [],
          events: [],
        }),
        getContinueExploringRecommendations: vi.fn().mockResolvedValue({
          data: [],
          meta: {
            surface: 'continue-exploring',
            countryId: 'ke',
            limit: 6,
            count: 0,
            mode: 'cold_start',
          },
        }),
      } as unknown as BrowserApiClient;

      const { container } = render(
        <AuthProvider apiClient={mockApiClient} initialUser={sampleUser} skipInitialFetch>
          {pageElement as React.ReactElement}
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('learner-dashboard-nav')).toBeInTheDocument();
      });

      const activeTab = screen.getByRole('link', { name: activeNavLabel });
      expect(activeTab).toHaveAttribute('aria-current', 'page');
      expect(container.innerHTML).not.toContain(SECRET_SESSION_TOKEN);
    },
  );

  it('enforces unique Metadata titles, noindex/nofollow robots, force-dynamic, and non-client module boundaries across all 8 dashboard routes + /login + /register', () => {
    const allRoutes = [
      ...dashboardRoutes.map((r) => ({
        label: r.label,
        fileRel: r.fileRel,
        dynamic: r.dynamic,
        metadata: r.metadata,
      })),
      {
        label: '/login',
        fileRel: 'src/app/(auth)/login/page.tsx',
        dynamic: loginDynamic,
        metadata: loginMetadata,
      },
      {
        label: '/register',
        fileRel: 'src/app/(auth)/register/page.tsx',
        dynamic: registerDynamic,
        metadata: registerMetadata,
      },
    ];

    const seenTitles = new Set<string>();
    for (const route of allRoutes) {
      expect(route.dynamic).toBe('force-dynamic');
      expect(typeof route.metadata.title).toBe('string');
      const title = String(route.metadata.title).trim();
      expect(title.length).toBeGreaterThan(5);
      expect(seenTitles.has(title)).toBe(false);
      seenTitles.add(title);

      expect(typeof route.metadata.description).toBe('string');
      expect(String(route.metadata.description).trim().length).toBeGreaterThan(20);
      expect(route.metadata.robots).toEqual({ index: false, follow: false });

      const source = fs.readFileSync(path.join(WEB_ROOT, route.fileRel), 'utf8');
      expect(source).not.toMatch(/['"]use client['"]/);
    }
  });

  it('keeps /login default (/dashboard) and /register default (/dashboard/profile) distinct while preserving explicit ?next= across SSR pages', async () => {
    const mockApiClient = { request: vi.fn() } as unknown as BrowserApiClient;

    // /login without ?next= -> links to /register; /register without ?next= -> links to /login
    const defaultLoginEl = await LoginPage();
    const { unmount: unmountLogin } = render(
      <AuthProvider apiClient={mockApiClient} initialUser={null} skipInitialFetch>
        {defaultLoginEl}
      </AuthProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Sign in to your account' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create a teacher account' })).toHaveAttribute(
      'href',
      '/register',
    );
    unmountLogin();

    const defaultRegisterEl = await RegisterPage();
    const { unmount: unmountRegister } = render(
      <AuthProvider apiClient={mockApiClient} initialUser={null} skipInitialFetch>
        {defaultRegisterEl}
      </AuthProvider>,
    );
    expect(
      screen.getByRole('heading', { name: 'Create your teacher account' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    unmountRegister();

    // /register with explicit valid ?next=/dashboard/entitlements preserves destination in Sign in link
    const explicitRegisterEl = await RegisterPage({
      searchParams: Promise.resolve({ next: '/dashboard/entitlements' }),
    });
    const { unmount: unmountExplicitReg } = render(
      <AuthProvider apiClient={mockApiClient} initialUser={null} skipInitialFetch>
        {explicitRegisterEl}
      </AuthProvider>,
    );
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/login?next=%2Fdashboard%2Fentitlements',
    );
    unmountExplicitReg();

    // /register with unsafe ?next=//evil.example/steal falls back cleanly without propagating
    const unsafeRegisterEl = await RegisterPage({
      searchParams: Promise.resolve({ next: '//evil.example/steal' }),
    });
    render(
      <AuthProvider apiClient={mockApiClient} initialUser={null} skipInitialFetch>
        {unsafeRegisterEl}
      </AuthProvider>,
    );
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  });
});
