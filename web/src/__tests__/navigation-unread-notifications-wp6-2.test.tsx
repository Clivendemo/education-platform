import fs from 'node:fs';
import path from 'node:path';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserNav } from '@/components/auth/user-nav';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { LearnerDashboardShell } from '@/components/dashboard/learner-dashboard-shell';
import { LearnerNotificationsShell } from '@/components/dashboard/learner-notifications-shell';
import { SiteHeader } from '@/components/layout/site-header';
import type { BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type ListNotificationsResponseDto,
  type NotificationDto,
} from '@/lib/api/types';
import { AuthProvider, useAuth } from '@/lib/auth/auth-context';
import { ThemeProvider } from '@/providers/theme-provider';

const { mockReplace } = vi.hoisted(() => ({
  mockReplace: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => '/dashboard/notifications',
}));

const WEB_ROOT = path.resolve(__dirname, '../..');

const USER_A: AuthenticatedUserProfile = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'wanjiku.wp62@elimupin.co.ke',
  displayName: 'Wanjiku Kamau',
  phone: null,
  status: 'ACTIVE',
  roles: ['TEACHER'],
  permissions: [],
  savedResourceVersionIds: [],
  school: null,
  profileData: {
    curriculum: 'CBC',
    selfDeclaredGrades: ['Grade 7'],
    selfDeclaredSubjects: ['Mathematics'],
    tscNumber: null,
    schoolId: null,
    countyId: null,
    subCountyId: null,
    wardId: null,
    bio: null,
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const USER_B: AuthenticatedUserProfile = {
  ...USER_A,
  id: '22222222-2222-4222-8222-222222222222',
  email: 'otieno.wp62@elimupin.co.ke',
  displayName: 'Otieno Mwangi',
};

function makeNotification(
  id: string,
  overrides: Partial<NotificationDto> = {},
): NotificationDto {
  return {
    id,
    userId: USER_A.id,
    category: 'CURRICULUM_UPDATE',
    notificationType: 'CURRICULUM_UPDATE',
    title: `Notification ${id}`,
    message: 'New CBC curriculum update published.',
    entityType: null,
    entityId: null,
    priority: 'NORMAL',
    status: 'UNREAD',
    deduplicationKey: null,
    metadata: {},
    createdAt: '2026-12-03T08:00:00.000Z',
    readAt: null,
    archivedAt: null,
    ...overrides,
  };
}

function makeNotificationsResponse(
  overrides: Partial<ListNotificationsResponseDto> = {},
): ListNotificationsResponseDto {
  const items = overrides.items ?? [];
  return {
    items,
    unreadCount: overrides.unreadCount ?? 0,
    pagination: overrides.pagination ?? {
      page: 1,
      limit: 20,
      total: items.length,
      totalPages: 1,
    },
  };
}

function createApiClientMock(
  overrides: Partial<Record<keyof BrowserApiClient, unknown>> = {},
): BrowserApiClient {
  return {
    request: vi.fn().mockResolvedValue({}),
    requestEnvelope: vi.fn().mockResolvedValue({
      data: [],
      pagination: { page: 1, pageSize: 4, total: 0, hasMore: false },
    }),
    getUserOrders: vi.fn().mockResolvedValue([]),
    getUserEntitlements: vi.fn().mockResolvedValue([]),
    getPersonalCalendar: vi.fn().mockResolvedValue({
      calendar: null,
      officialEvents: [],
      personalEvents: [],
      events: [],
    }),
    getContinueExploringRecommendations: vi.fn().mockResolvedValue({
      strategy: 'EXPLORE',
      items: [],
    }),
    listNotifications: vi
      .fn()
      .mockResolvedValue(makeNotificationsResponse({ items: [], unreadCount: 0 })),
    markNotificationRead: vi.fn().mockImplementation(async (id: string) =>
      makeNotification(id, {
        status: 'READ',
        readAt: '2026-12-03T09:00:00.000Z',
      }),
    ),
    markAllNotificationsRead: vi.fn().mockResolvedValue({ updatedCount: 1 }),
    archiveNotification: vi.fn().mockImplementation(async (id: string) =>
      makeNotification(id, {
        status: 'ARCHIVED',
        archivedAt: '2026-12-03T09:05:00.000Z',
      }),
    ),
    ...overrides,
  } as unknown as BrowserApiClient;
}

describe('Phase 6, WP6-2: Navigation Unread Notification Indicators', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('1 & 9. displays synchronized positive unreadCount across LearnerDashboardNav, UserNav, and SiteHeader mobile drawer with a single shared fetch', async () => {
    const listNotifications = vi.fn().mockResolvedValue(
      makeNotificationsResponse({
        unreadCount: 4,
        items: [makeNotification('aaaa1111-1111-4111-8111-111111111111')],
      }),
    );
    const apiClient = createApiClientMock({ listNotifications });

    render(
      <ThemeProvider>
        <AuthProvider apiClient={apiClient} initialUser={USER_A} skipInitialFetch>
          <SiteHeader />
          <LearnerDashboardNav activeSection="overview" />
        </AuthProvider>
      </ThemeProvider>,
    );

    const dashBadge = await screen.findByTestId('dashboard-nav-notifications-unread-badge');
    expect(dashBadge).toHaveTextContent('4');

    // Only one shared listNotifications({ page: 1, limit: 1 }) fetch despite SiteHeader, UserNav, and LearnerDashboardNav all mounting
    expect(listNotifications).toHaveBeenCalledTimes(1);
    expect(listNotifications).toHaveBeenCalledWith(
      { page: 1, limit: 1 },
      expect.any(AbortSignal),
    );

    // Open UserNav account dropdown -> exact same unreadCount without any additional fetch
    await userEvent.click(
      screen.getByRole('button', { name: /Account menu for Wanjiku Kamau/i }),
    );
    const userNavBadge = screen.getByTestId('user-nav-notifications-unread-badge');
    expect(userNavBadge).toHaveTextContent('4');
    const accountMenu = screen.getByRole('menu', { name: 'Account actions' });
    expect(
      within(accountMenu).getByRole('menuitem', { name: /Notifications/i }),
    ).toHaveAttribute('href', '/dashboard/notifications');

    // Open SiteHeader mobile drawer -> exact same unreadCount without any additional fetch
    await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));
    const mobileBadge = screen.getByTestId('mobile-nav-notifications-unread-badge');
    expect(mobileBadge).toHaveTextContent('4');
    const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    expect(
      within(mobileNav).getByRole('link', { name: /Notifications/i }),
    ).toHaveAttribute('href', '/dashboard/notifications');

    expect(listNotifications).toHaveBeenCalledTimes(1);
  });

  it('2. hides unread badges across all navigation surfaces when unreadCount is zero', async () => {
    const listNotifications = vi
      .fn()
      .mockResolvedValue(makeNotificationsResponse({ unreadCount: 0, items: [] }));
    const apiClient = createApiClientMock({ listNotifications });

    render(
      <ThemeProvider>
        <AuthProvider apiClient={apiClient} initialUser={USER_A} skipInitialFetch>
          <SiteHeader />
          <LearnerDashboardNav activeSection="notifications" />
        </AuthProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(listNotifications).toHaveBeenCalledTimes(1);
    });

    expect(
      screen.queryByTestId('dashboard-nav-notifications-unread-badge'),
    ).not.toBeInTheDocument();

    const dashNav = screen.getByTestId('learner-dashboard-nav');
    expect(within(dashNav).getByRole('link', { name: 'Notifications' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await userEvent.click(
      screen.getByRole('button', { name: /Account menu for Wanjiku Kamau/i }),
    );
    expect(
      screen.queryByTestId('user-nav-notifications-unread-badge'),
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));
    expect(
      screen.queryByTestId('mobile-nav-notifications-unread-badge'),
    ).not.toBeInTheDocument();
  });

  it('3 & 4. omits badges while loading and degrades gracefully when notification API fails', async () => {
    let rejectPending!: (err: unknown) => void;
    const pendingFetch = new Promise<ListNotificationsResponseDto>((_, reject) => {
      rejectPending = reject;
    });
    const listNotifications = vi.fn().mockReturnValueOnce(pendingFetch);
    const apiClient = createApiClientMock({ listNotifications });

    render(
      <ThemeProvider>
        <AuthProvider apiClient={apiClient} initialUser={USER_A} skipInitialFetch>
          <SiteHeader />
          <LearnerDashboardNav activeSection="orders" />
        </AuthProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(listNotifications).toHaveBeenCalledTimes(1);
    });

    // During loading: no badge shown, navigation links remain clean & accessible
    expect(
      screen.queryByTestId('dashboard-nav-notifications-unread-badge'),
    ).not.toBeInTheDocument();
    const dashNav = screen.getByTestId('learner-dashboard-nav');
    expect(within(dashNav).getByRole('link', { name: 'Notifications' })).toBeInTheDocument();

    // Reject with upstream error -> no badge fabricated, no error alert in nav
    rejectPending(
      new ApiClientError({
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Notifications service down',
      }),
    );

    await userEvent.click(
      screen.getByRole('button', { name: /Account menu for Wanjiku Kamau/i }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));

    expect(
      screen.queryByTestId('dashboard-nav-notifications-unread-badge'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('user-nav-notifications-unread-badge'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('mobile-nav-notifications-unread-badge'),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('5. does not fetch or display notification counts to unauthenticated users', async () => {
    const listNotifications = vi.fn();
    const apiClient = createApiClientMock({ listNotifications });

    render(
      <ThemeProvider>
        <AuthProvider apiClient={apiClient} initialUser={null} skipInitialFetch>
          <SiteHeader />
          <LearnerDashboardNav activeSection="overview" />
        </AuthProvider>
      </ThemeProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));

    expect(listNotifications).not.toHaveBeenCalled();
    expect(
      screen.queryByTestId('dashboard-nav-notifications-unread-badge'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('user-nav-notifications-unread-badge'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('mobile-nav-notifications-unread-badge'),
    ).not.toBeInTheDocument();
  });

  it('6, 7 & 8. updates unread badges across all navigation surfaces on mark-read, archive (UNREAD vs READ), and mark-all-read without duplicate fetches', async () => {
    const unread1 = makeNotification('11111111-1111-4111-8111-000000000001', {
      title: 'Unread One',
      status: 'UNREAD',
    });
    const unread2 = makeNotification('11111111-1111-4111-8111-000000000002', {
      title: 'Unread Two',
      status: 'UNREAD',
    });
    const unread3 = makeNotification('11111111-1111-4111-8111-000000000003', {
      title: 'Unread Three',
      status: 'UNREAD',
    });
    const alreadyRead = makeNotification('11111111-1111-4111-8111-000000000004', {
      title: 'Already Read',
      status: 'READ',
      readAt: '2026-12-03T07:00:00.000Z',
    });

    const listNotifications = vi.fn().mockResolvedValue(
      makeNotificationsResponse({
        unreadCount: 3,
        items: [unread1, unread2, unread3, alreadyRead],
        pagination: { page: 1, limit: 20, total: 4, totalPages: 1 },
      }),
    );
    const apiClient = createApiClientMock({
      listNotifications,
      markAllNotificationsRead: vi.fn().mockResolvedValue({ updatedCount: 1 }),
    });

    render(
      <ThemeProvider>
        <AuthProvider apiClient={apiClient} initialUser={USER_A} skipInitialFetch>
          <SiteHeader />
          <LearnerDashboardNav activeSection="notifications" />
          <LearnerNotificationsShell apiClient={apiClient} />
        </AuthProvider>
      </ThemeProvider>,
    );

    await screen.findByTestId('notifications-list');

    // Open SiteHeader mobile drawer + verify initial 3 across all nav surfaces (0 duplicate fetch)
    await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));
    expect(listNotifications).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('dashboard-nav-notifications-unread-badge')).toHaveTextContent('3');
    expect(screen.getByTestId('mobile-nav-notifications-unread-badge')).toHaveTextContent('3');

    await userEvent.click(
      screen.getByRole('button', { name: /Account menu for Wanjiku Kamau/i }),
    );
    expect(screen.getByTestId('user-nav-notifications-unread-badge')).toHaveTextContent('3');

    // 6. Mark one notification read -> 3 -> 2 everywhere
    await userEvent.click(screen.getByTestId(`notification-mark-read-${unread1.id}`));
    await waitFor(() => {
      expect(screen.getByTestId('dashboard-nav-notifications-unread-badge')).toHaveTextContent('2');
      expect(screen.getByTestId('mobile-nav-notifications-unread-badge')).toHaveTextContent('2');
    });
    await userEvent.click(
      screen.getByRole('button', { name: /Account menu for Wanjiku Kamau/i }),
    );
    expect(screen.getByTestId('user-nav-notifications-unread-badge')).toHaveTextContent('2');

    // 8a. Archive an UNREAD notification -> 2 -> 1 everywhere
    await userEvent.click(screen.getByTestId(`notification-archive-${unread2.id}`));
    await waitFor(() => {
      expect(screen.getByTestId('dashboard-nav-notifications-unread-badge')).toHaveTextContent('1');
      expect(screen.getByTestId('mobile-nav-notifications-unread-badge')).toHaveTextContent('1');
    });
    await userEvent.click(
      screen.getByRole('button', { name: /Account menu for Wanjiku Kamau/i }),
    );
    expect(screen.getByTestId('user-nav-notifications-unread-badge')).toHaveTextContent('1');

    // 8b. Archive a READ notification -> count remains 1 everywhere
    await userEvent.click(screen.getByTestId(`notification-archive-${alreadyRead.id}`));
    await waitFor(() => {
      expect(screen.getByTestId(`notification-status-${alreadyRead.id}`)).toHaveTextContent(
        'Archived',
      );
    });
    expect(screen.getByTestId('dashboard-nav-notifications-unread-badge')).toHaveTextContent('1');
    expect(screen.getByTestId('mobile-nav-notifications-unread-badge')).toHaveTextContent('1');
    await userEvent.click(
      screen.getByRole('button', { name: /Account menu for Wanjiku Kamau/i }),
    );
    expect(screen.getByTestId('user-nav-notifications-unread-badge')).toHaveTextContent('1');

    // 7. Mark all as read -> 1 -> 0, hiding badges everywhere
    await userEvent.click(screen.getByTestId('notifications-mark-all-button'));
    await waitFor(() => {
      expect(
        screen.queryByTestId('dashboard-nav-notifications-unread-badge'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('mobile-nav-notifications-unread-badge'),
      ).not.toBeInTheDocument();
    });
    await userEvent.click(
      screen.getByRole('button', { name: /Account menu for Wanjiku Kamau/i }),
    );
    expect(
      screen.queryByTestId('user-nav-notifications-unread-badge'),
    ).not.toBeInTheDocument();
  });

  it('9b. synchronizes unread badge from LearnerDashboardShell on /dashboard without duplicate notification requests', async () => {
    const listNotifications = vi.fn().mockResolvedValue(
      makeNotificationsResponse({
        unreadCount: 5,
        items: [makeNotification('11111111-1111-4111-8111-000000000010')],
        pagination: { page: 1, limit: 3, total: 5, totalPages: 2 },
      }),
    );
    const apiClient = createApiClientMock({ listNotifications });

    render(
      <ThemeProvider>
        <AuthProvider apiClient={apiClient} initialUser={USER_A} skipInitialFetch>
          <SiteHeader />
          <LearnerDashboardNav activeSection="overview" />
          <LearnerDashboardShell
            apiClient={apiClient}
            nowIso="2026-12-03T10:00:00.000Z"
          />
        </AuthProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-nav-notifications-unread-badge')).toHaveTextContent('5');
      expect(screen.getByTestId('dashboard-notifications-unread-count')).toHaveTextContent(
        '5 unread',
      );
    });

    expect(listNotifications).toHaveBeenCalledTimes(1);
  });

  it('10. prevents previous user unread counts or late responses from leaking after account switch or logout', async () => {
    let activeSessionUser: AuthenticatedUserProfile | null = USER_A;

    const authRequest = vi.fn().mockImplementation(async (path: string) => {
      if (path === '/auth/login') {
        activeSessionUser = USER_B;
        return { user: USER_B };
      }
      if (path === '/auth/me') {
        return { user: activeSessionUser };
      }
      if (path === '/calendar/session/transfer') {
        return { transferredCalendarId: 'cal-1', eventCount: 0 };
      }
      if (path === '/auth/logout') {
        activeSessionUser = null;
        return {};
      }
      return {};
    });

    let resolveUserALate!: (value: ListNotificationsResponseDto) => void;
    const userADeferred = new Promise<ListNotificationsResponseDto>((resolve) => {
      resolveUserALate = resolve;
    });

    const listNotifications = vi
      .fn()
      .mockReturnValueOnce(userADeferred)
      .mockResolvedValueOnce(
        makeNotificationsResponse({ unreadCount: 2, items: [] }),
      );

    const apiClient = createApiClientMock({
      request: authRequest,
      listNotifications,
    });

    function SessionHarness() {
      const { login, logout } = useAuth();
      return (
        <div>
          <button
            type="button"
            onClick={() => void login({ email: USER_B.email, password: 'Password123!' })}
          >
            Switch to User B
          </button>
          <button type="button" onClick={() => void logout()}>
            Trigger Logout
          </button>
          <LearnerDashboardNav activeSection="overview" />
          <UserNav />
        </div>
      );
    }

    render(
      <ThemeProvider>
        <AuthProvider apiClient={apiClient} initialUser={USER_A} skipInitialFetch>
          <SessionHarness />
        </AuthProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(listNotifications).toHaveBeenCalledTimes(1);
    });

    // Switch account from User A -> User B before User A's response resolves
    await userEvent.click(screen.getByRole('button', { name: 'Switch to User B' }));

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-nav-notifications-unread-badge')).toHaveTextContent('2');
    });

    // Late resolution for User A with unreadCount=9 must NOT overwrite User B's count=2
    resolveUserALate(makeNotificationsResponse({ unreadCount: 9, items: [] }));

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-nav-notifications-unread-badge')).toHaveTextContent('2');
    });

    // Logout immediately clears badge and prevents leakage
    await userEvent.click(screen.getByRole('button', { name: 'Trigger Logout' }));
    await waitFor(() => {
      expect(
        screen.queryByTestId('dashboard-nav-notifications-unread-badge'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('user-nav-notifications-unread-badge'),
      ).not.toBeInTheDocument();
    });
  });

  it('11. preserves min-h-11 touch targets and Design Constitution compliance across WP6-2 files', () => {
    const wp62Files = [
      'src/lib/learner/notification-unread-context.tsx',
      'src/components/dashboard/learner-dashboard-nav.tsx',
      'src/components/auth/user-nav.tsx',
      'src/components/layout/site-header.tsx',
      'src/components/dashboard/learner-notifications-shell.tsx',
    ];

    for (const relPath of wp62Files) {
      const content = fs.readFileSync(path.join(WEB_ROOT, relPath), 'utf8');
      expect(content).not.toMatch(/\brounded-full\b/);
      expect(content).not.toMatch(/\bborder-l-[248]\b/);
      expect(content).not.toMatch(/\.(?:png|jpe?g|webp|avif|gif|bmp|ico)\b/i);
      expect(content).not.toContain('dangerouslySetInnerHTML');
    }

    const navContent = fs.readFileSync(
      path.join(WEB_ROOT, 'src/components/dashboard/learner-dashboard-nav.tsx'),
      'utf8',
    );
    expect(navContent).toContain('min-h-11');
  });
});
