import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const {
  mockPush,
  mockReplace,
  mockRefresh,
  mockRedirect,
  mockGetServerAuthenticatedUser,
} = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockReplace: vi.fn(),
  mockRefresh: vi.fn(),
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  mockGetServerAuthenticatedUser: vi.fn(),
}));
let mockSearchParamsValue = new URLSearchParams('');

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
    refresh: mockRefresh,
  }),
  usePathname: () => '/login',
  useSearchParams: () => mockSearchParamsValue,
  redirect: mockRedirect,
}));

import LoginPage from '@/app/(auth)/login/page';
import LearnerDashboardPage from '@/app/(dashboard)/dashboard/page';
import TeacherProfilePage from '@/app/(dashboard)/dashboard/profile/page';
import LearnerNotificationsPage from '@/app/(dashboard)/dashboard/notifications/page';
import AccountSettingsPage from '@/app/(dashboard)/dashboard/settings/page';
import LearnerOrdersPage from '@/app/(dashboard)/dashboard/orders/page';
import LearnerEntitlementsPage from '@/app/(dashboard)/dashboard/entitlements/page';
import TeacherLibraryPage from '@/app/(dashboard)/dashboard/library/page';
import {
  DEFAULT_LOGIN_REDIRECT,
  LoginForm,
  resolvePostLoginDestination,
} from '@/components/auth/login-form';
import type { BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
} from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';

function makeTeacherUser(overrides: Partial<AuthenticatedUserProfile> = {}): AuthenticatedUserProfile {
  return {
    id: 'u-wp64-teacher-1',
    email: 'mwalimu.omondi@elimupin.ke',
    displayName: 'Grace Omondi',
    phone: null,
    status: 'ACTIVE',
    roles: ['standard_user'],
    permissions: ['resources:download', 'calendar:manage'],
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
    createdAt: '2026-01-10T08:00:00.000Z',
    updatedAt: '2026-01-10T08:00:00.000Z',
    ...overrides,
  };
}

function createAuthApiMock(user: AuthenticatedUserProfile | null = makeTeacherUser()) {
  const requestMock = vi.fn().mockImplementation(async (apiPath: string) => {
    if (apiPath === '/auth/login') {
      return { user };
    }
    if (apiPath === '/auth/me') {
      if (!user) {
        throw new ApiClientError({
          status: 401,
          code: 'UNAUTHENTICATED',
          message: 'Authentication required.',
        });
      }
      return { user };
    }
    if (apiPath === '/calendar/session/transfer') {
      return { transferredCalendarId: 'cal-wp64', eventCount: 0 };
    }
    if (apiPath.startsWith('/geography/')) {
      return [];
    }
    return {};
  });

  return {
    requestMock,
    apiClient: {
      request: requestMock,
      requestEnvelope: vi.fn().mockResolvedValue({
        data: [],
        pagination: { page: 1, pageSize: 4, total: 0, hasMore: false },
      }),
      getUserOrders: vi.fn().mockResolvedValue([]),
      getUserEntitlements: vi.fn().mockResolvedValue([]),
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
          userId: user?.id ?? null,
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
      listNotifications: vi.fn().mockResolvedValue({
        items: [],
        unreadCount: 0,
        pagination: { page: 1, limit: 3, total: 0, totalPages: 1 },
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
    } as unknown as BrowserApiClient,
  };
}

describe('Phase 6 WP6-4: Login Redirect and Dashboard Route Consistency', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParamsValue = new URLSearchParams('');
  });

  it('1. redirects to /dashboard by default after successful login when no explicit next destination is supplied', async () => {
    expect(DEFAULT_LOGIN_REDIRECT).toBe('/dashboard');
    expect(resolvePostLoginDestination(null)).toBe('/dashboard');
    expect(resolvePostLoginDestination(undefined)).toBe('/dashboard');
    expect(resolvePostLoginDestination('')).toBe('/dashboard');

    const { apiClient } = createAuthApiMock();
    const loginElement = await LoginPage();

    render(
      <AuthProvider apiClient={apiClient} initialUser={null} skipInitialFetch>
        {loginElement}
      </AuthProvider>,
    );

    await userEvent.type(screen.getByLabelText(/Email address/i), 'mwalimu.omondi@elimupin.ke');
    await userEvent.type(screen.getByLabelText(/Password/i), 'SecurePass123!');
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/dashboard');
      expect(mockRefresh).toHaveBeenCalled();
    });
    expect(mockPush).not.toHaveBeenCalledWith('/dashboard/profile');
    expect(screen.getByRole('link', { name: 'Create a teacher account' })).toHaveAttribute(
      'href',
      '/register',
    );
  });

  it('2. honors valid explicit next destinations including /dashboard/profile, library, and checkout query/hash params', async () => {
    const { apiClient } = createAuthApiMock();
    const libraryLoginElement = await LoginPage({
      searchParams: Promise.resolve({ next: '/dashboard/library?page=2' }),
    });

    const { unmount } = render(
      <AuthProvider apiClient={apiClient} initialUser={null} skipInitialFetch>
        {libraryLoginElement}
      </AuthProvider>,
    );

    expect(screen.getByRole('link', { name: 'Create a teacher account' })).toHaveAttribute(
      'href',
      '/register?next=%2Fdashboard%2Flibrary%3Fpage%3D2',
    );

    await userEvent.type(screen.getByLabelText(/Email address/i), 'mwalimu.omondi@elimupin.ke');
    await userEvent.type(screen.getByLabelText(/Password/i), 'SecurePass123!');
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/dashboard/library?page=2');
    });

    unmount();
    vi.clearAllMocks();

    const profileLoginElement = await LoginPage({
      searchParams: Promise.resolve({ next: '/dashboard/profile' }),
    });

    render(
      <AuthProvider apiClient={apiClient} initialUser={null} skipInitialFetch>
        {profileLoginElement}
      </AuthProvider>,
    );

    expect(screen.getByRole('link', { name: 'Create a teacher account' })).toHaveAttribute(
      'href',
      '/register?next=%2Fdashboard%2Fprofile',
    );

    await userEvent.type(screen.getByLabelText(/Email address/i), 'mwalimu.omondi@elimupin.ke');
    await userEvent.type(screen.getByLabelText(/Password/i), 'SecurePass123!');
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/dashboard/profile');
    });
  });

  it('3 & 4. rejects unsafe external, scheme, traversal, loop, and protocol-relative destinations back to /dashboard', async () => {
    const unsafeInputs = [
      'https://evil.example/steal',
      'http://evil.example/landing',
      'javascript:alert(1)',
      '//evil.example/phish',
      '/%2f%2fevil.example',
      '/%5cevil.example',
      '/a/..//evil.example',
      '/login',
      '/register',
      '/api/v1/auth/me',
    ];

    for (const unsafeTarget of unsafeInputs) {
      expect(resolvePostLoginDestination(unsafeTarget)).toBe('/dashboard');
    }

    const { apiClient } = createAuthApiMock();
    const unsafeLoginElement = await LoginPage({
      searchParams: Promise.resolve({ next: '//evil.example/phish' }),
    });

    render(
      <AuthProvider apiClient={apiClient} initialUser={null} skipInitialFetch>
        {unsafeLoginElement}
      </AuthProvider>,
    );

    // Must not propagate unsafe target or fallback into register ?next=
    expect(screen.getByRole('link', { name: 'Create a teacher account' })).toHaveAttribute(
      'href',
      '/register',
    );

    await userEvent.type(screen.getByLabelText(/Email address/i), 'mwalimu.omondi@elimupin.ke');
    await userEvent.type(screen.getByLabelText(/Password/i), 'SecurePass123!');
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/dashboard');
    });
    expect(mockPush).not.toHaveBeenCalledWith('//evil.example/phish');
  });

  it('5. supports country-prefixed explicit destinations via LoginPage and LoginForm', async () => {
    const { apiClient } = createAuthApiMock();
    const countryLoginElement = await LoginPage({
      searchParams: Promise.resolve({
        next: '/ke/resources/grade-10-algebra-notes#feedback',
      }),
    });

    render(
      <AuthProvider apiClient={apiClient} initialUser={null} skipInitialFetch>
        {countryLoginElement}
      </AuthProvider>,
    );

    await userEvent.type(screen.getByLabelText(/Email address/i), 'mwalimu.omondi@elimupin.ke');
    await userEvent.type(screen.getByLabelText(/Password/i), 'SecurePass123!');
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/ke/resources/grade-10-algebra-notes#feedback');
    });
  });

  it('6. preserves login validation, loading indicator, and API error handling without redirecting on failure', async () => {
    let rejectPendingLogin!: (err: unknown) => void;
    const deferredLogin = new Promise((_, reject) => {
      rejectPendingLogin = reject;
    });

    const requestMock = vi.fn().mockImplementation(async (apiPath: string) => {
      if (apiPath === '/auth/login') {
        return deferredLogin;
      }
      return {};
    });
    const apiClient = { request: requestMock } as unknown as BrowserApiClient;

    render(
      <AuthProvider apiClient={apiClient} initialUser={null} skipInitialFetch>
        <LoginForm />
      </AuthProvider>,
    );

    // Empty fields show validation message without calling API
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Please enter both your email address and password/i,
    );
    expect(requestMock).not.toHaveBeenCalled();

    // Pending login shows disabled loading state
    await userEvent.type(screen.getByLabelText(/Email address/i), 'mwalimu.omondi@elimupin.ke');
    await userEvent.type(screen.getByLabelText(/Password/i), 'WrongPassword!');
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    const loadingBtn = await screen.findByRole('button', { name: 'Signing in...' });
    expect(loadingBtn).toBeDisabled();

    // Failed login displays error message and stays on login page
    rejectPendingLogin(
      new ApiClientError({
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Invalid email or password.');
      expect(screen.getByRole('button', { name: 'Sign In' })).toBeEnabled();
    });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('7. allows authenticated users (even with empty optional profile fields) to access /dashboard and /dashboard/profile directly without forced profile redirect', async () => {
    const minimalUser = makeTeacherUser(); // empty grades, subjects, school, tscNumber
    const { apiClient } = createAuthApiMock(minimalUser);
    mockGetServerAuthenticatedUser.mockResolvedValue(minimalUser);

    const dashboardElement = await LearnerDashboardPage();
    const { unmount } = render(
      <AuthProvider apiClient={apiClient} initialUser={minimalUser} skipInitialFetch>
        {dashboardElement}
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('learner-dashboard-shell')).toBeInTheDocument();
    });
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();

    unmount();
    vi.clearAllMocks();
    mockGetServerAuthenticatedUser.mockResolvedValue(minimalUser);

    const profileElement = await TeacherProfilePage();
    render(
      <AuthProvider apiClient={apiClient} initialUser={minimalUser} skipInitialFetch>
        {profileElement}
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Teacher Profile & CBC Preferences/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save Teacher Profile' })).toBeInTheDocument();
    });
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it.each([
    ['overview (/dashboard)', LearnerDashboardPage, '/login?next=%2Fdashboard'],
    ['profile (/dashboard/profile)', TeacherProfilePage, '/login?next=%2Fdashboard%2Fprofile'],
    ['library (/dashboard/library)', TeacherLibraryPage, '/login?next=%2Fdashboard%2Flibrary'],
    [
      'notifications (/dashboard/notifications)',
      LearnerNotificationsPage,
      '/login?next=%2Fdashboard%2Fnotifications',
    ],
    ['settings (/dashboard/settings)', AccountSettingsPage, '/login?next=%2Fdashboard%2Fsettings'],
    ['orders (/dashboard/orders)', LearnerOrdersPage, '/login?next=%2Fdashboard%2Forders'],
    [
      'entitlements (/dashboard/entitlements)',
      LearnerEntitlementsPage,
      '/login?next=%2Fdashboard%2Fentitlements',
    ],
  ])(
    '9. enforces consistent unauthenticated SSR route protection on %s -> %s',
    async (_label, PageComponent, expectedLoginRedirect) => {
      mockGetServerAuthenticatedUser.mockResolvedValueOnce(null);

      await expect(PageComponent()).rejects.toThrow(`NEXT_REDIRECT:${expectedLoginRedirect}`);
      expect(mockRedirect).toHaveBeenCalledWith(expectedLoginRedirect);
      expect(screen.queryByTestId('learner-dashboard-nav')).not.toBeInTheDocument();
    },
  );
});
