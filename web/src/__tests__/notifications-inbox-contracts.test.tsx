import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LearnerNotificationsPage from '@/app/(dashboard)/dashboard/notifications/page';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { LearnerNotificationsShell } from '@/components/dashboard/learner-notifications-shell';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { BrowserApiClient } from '@/lib/api/browser-client';
import { CsrfManager } from '@/lib/api/csrf-manager';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type ListNotificationsQueryParams,
  type ListNotificationsResponseDto,
  type MarkAllNotificationsReadResponseDto,
  type NotificationDto,
} from '@/lib/api/types';
import { AuthProvider, useAuth } from '@/lib/auth/auth-context';
import { resolveNotificationDestination } from '@/lib/learner/notifications';
import { ThemeProvider } from '@/providers/theme-provider';

const { mockPush, mockReplace, mockRefresh, mockRedirect, mockGetServerAuthenticatedUser } =
  vi.hoisted(() => ({
    mockPush: vi.fn(),
    mockReplace: vi.fn(),
    mockRefresh: vi.fn(),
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
    refresh: mockRefresh,
  }),
  usePathname: () => '/dashboard/notifications',
  useSearchParams: () => new URLSearchParams(),
  redirect: mockRedirect,
}));

const emptyProfileData = {
  curriculum: 'CBC' as const,
  selfDeclaredGrades: [],
  selfDeclaredSubjects: [],
  tscNumber: null,
  schoolId: null,
  countyId: null,
  subCountyId: null,
  wardId: null,
  bio: null,
};

const sampleUserA: AuthenticatedUserProfile = {
  id: 'user-a-11111111-1111-4111-8111-111111111111',
  email: 'wanjiku@elimupin.ke',
  displayName: 'Wanjiku Kamau',
  phone: '+254712345678',
  status: 'ACTIVE',
  roles: ['standard_user'],
  permissions: ['resources:download'],
  school: null,
  profileData: emptyProfileData,
  createdAt: '2026-01-15T08:00:00.000Z',
  updatedAt: '2026-02-01T10:00:00.000Z',
};

const sampleUserB: AuthenticatedUserProfile = {
  id: 'user-b-22222222-2222-4222-8222-222222222222',
  email: 'otieno@elimupin.ke',
  displayName: 'Otieno Ochieng',
  phone: null,
  status: 'ACTIVE',
  roles: ['creator'],
  permissions: ['resources:download'],
  school: null,
  profileData: emptyProfileData,
  createdAt: '2026-03-10T09:00:00.000Z',
  updatedAt: '2026-03-10T09:00:00.000Z',
};

const VALID_ORDER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeNotification(overrides: Partial<NotificationDto> = {}): NotificationDto {
  return {
    id: overrides.id ?? '11111111-1111-4111-8111-111111111111',
    userId: overrides.userId ?? sampleUserA.id,
    category: overrides.category ?? 'TRANSACTIONAL',
    notificationType: overrides.notificationType ?? 'ORDER_CONFIRMED',
    title: overrides.title ?? 'Order confirmed',
    message:
      overrides.message ?? 'Your M-Pesa purchase for Grade 6 Maths Revision is confirmed.',
    entityType: overrides.entityType ?? 'ORDER',
    entityId: overrides.entityId === undefined ? VALID_ORDER_ID : overrides.entityId,
    priority: overrides.priority ?? 'NORMAL',
    status: overrides.status ?? 'UNREAD',
    deduplicationKey: overrides.deduplicationKey ?? null,
    metadata: overrides.metadata ?? {},
    createdAt: overrides.createdAt ?? '2026-04-01T09:30:00.000Z',
    readAt: overrides.readAt ?? null,
    archivedAt: overrides.archivedAt ?? null,
  };
}

const sampleUnread = makeNotification({
  id: '11111111-1111-4111-8111-111111111111',
  category: 'TRANSACTIONAL',
  title: 'M-Pesa order receipt ready',
  message: 'Your order receipt ORD-AAAAAAAA is ready in your dashboard.',
  entityType: 'ORDER',
  entityId: VALID_ORDER_ID,
  priority: 'HIGH',
  status: 'UNREAD',
});

const sampleRead = makeNotification({
  id: '22222222-2222-4222-8222-222222222222',
  category: 'SECURITY',
  notificationType: 'PASSWORD_CHANGED',
  title: 'Password updated',
  message: 'Your ElimuPin password was updated from a trusted session.',
  entityType: null,
  entityId: null,
  priority: 'URGENT',
  status: 'READ',
  readAt: '2026-04-01T08:00:00.000Z',
});

const sampleArchived = makeNotification({
  id: '33333333-3333-4333-8333-333333333333',
  category: 'CURRICULUM_UPDATE',
  notificationType: 'TERM_CALENDAR_PUBLISHED',
  title: 'Term 2 dates updated',
  message: 'Official Kenya Term 2 mid-term break dates have been published.',
  entityType: 'CALENDAR',
  entityId: null,
  priority: 'NORMAL',
  status: 'ARCHIVED',
  readAt: '2026-03-29T10:00:00.000Z',
  archivedAt: '2026-03-30T10:00:00.000Z',
});

function makeListResponse(
  overrides: Partial<ListNotificationsResponseDto> = {},
): ListNotificationsResponseDto {
  const items = overrides.items ?? [sampleUnread, sampleRead, sampleArchived];
  return {
    items,
    unreadCount: overrides.unreadCount ?? items.filter((i) => i.status === 'UNREAD').length,
    pagination: overrides.pagination ?? {
      page: 1,
      limit: 20,
      total: items.length,
      totalPages: 1,
    },
  };
}

function createInboxApiClient(overrides?: {
  listNotifications?: (
    params?: ListNotificationsQueryParams,
    signal?: AbortSignal,
  ) => Promise<ListNotificationsResponseDto>;
  markNotificationRead?: (id: string, signal?: AbortSignal) => Promise<NotificationDto>;
  markAllNotificationsRead?: (
    signal?: AbortSignal,
  ) => Promise<MarkAllNotificationsReadResponseDto>;
  archiveNotification?: (id: string, signal?: AbortSignal) => Promise<NotificationDto>;
}) {
  return {
    listNotifications:
      overrides?.listNotifications ?? vi.fn().mockResolvedValue(makeListResponse()),
    markNotificationRead:
      overrides?.markNotificationRead ??
      vi.fn().mockImplementation(async (id: string) => ({
        ...sampleUnread,
        id,
        status: 'READ' as const,
        readAt: '2026-04-02T10:00:00.000Z',
        archivedAt: null,
      })),
    markAllNotificationsRead:
      overrides?.markAllNotificationsRead ??
      vi.fn().mockResolvedValue({ updatedCount: 1 }),
    archiveNotification:
      overrides?.archiveNotification ??
      vi.fn().mockImplementation(async (id: string) => ({
        ...sampleUnread,
        id,
        status: 'ARCHIVED' as const,
        archivedAt: '2026-04-02T10:05:00.000Z',
      })),
  };
}

describe('Stage 2: In-App Notification Inbox Contracts (/dashboard/notifications)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('1. protects /dashboard/notifications server-side for unauthenticated visitors and redirects to /login?next=%2Fdashboard%2Fnotifications', async () => {
    mockGetServerAuthenticatedUser.mockResolvedValueOnce(null);

    await expect(LearnerNotificationsPage()).rejects.toThrow(
      'NEXT_REDIRECT:/login?next=%2Fdashboard%2Fnotifications',
    );
    expect(mockRedirect).toHaveBeenCalledWith(
      '/login?next=%2Fdashboard%2Fnotifications',
    );
    expect(screen.queryByTestId('notifications-inbox-shell')).not.toBeInTheDocument();
  });

  it('2 & 3. hides Notifications links from guests and exposes them across authenticated navigation surfaces', async () => {
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;

    const { rerender } = render(
      <ThemeProvider>
        <AuthProvider
          key="guest"
          apiClient={authClient}
          initialUser={null}
          skipInitialFetch
        >
          <SiteHeader />
          <SiteFooter />
        </AuthProvider>
      </ThemeProvider>,
    );

    expect(screen.queryByRole('link', { name: 'Notifications' })).not.toBeInTheDocument();

    rerender(
      <ThemeProvider>
        <AuthProvider
          key="authed"
          apiClient={authClient}
          initialUser={sampleUserA}
          skipInitialFetch
        >
          <SiteHeader />
          <LearnerDashboardNav activeSection="notifications" />
          <SiteFooter />
        </AuthProvider>
      </ThemeProvider>,
    );

    const dashNav = screen.getByTestId('learner-dashboard-nav');
    const dashNotifLink = within(dashNav).getByRole('link', { name: 'Notifications' });
    expect(dashNotifLink).toHaveAttribute('href', '/dashboard/notifications');
    expect(dashNotifLink).toHaveAttribute('aria-current', 'page');

    await userEvent.click(
      screen.getByRole('button', { name: /Account menu for Wanjiku Kamau/i }),
    );
    const menu = screen.getByRole('menu', { name: 'Account actions' });
    expect(within(menu).getByRole('menuitem', { name: 'Notifications' })).toHaveAttribute(
      'href',
      '/dashboard/notifications',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));
    const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    expect(within(mobileNav).getByRole('link', { name: 'Notifications' })).toHaveAttribute(
      'href',
      '/dashboard/notifications',
    );

    const footerLinks = screen.getAllByRole('link', { name: 'Notifications' });
    expect(footerLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of footerLinks) {
      expect(link).toHaveAttribute('href', '/dashboard/notifications');
    }
  });

  it('4 & 7. displays 3 aria-busy loading skeletons initially and supports Retry after fetch failure', async () => {
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;
    let rejectFirst!: (err: unknown) => void;
    const firstLoad = new Promise<ListNotificationsResponseDto>((_, reject) => {
      rejectFirst = reject;
    });

    const listMock = vi
      .fn()
      .mockReturnValueOnce(firstLoad)
      .mockResolvedValueOnce(makeListResponse({ items: [sampleUnread], unreadCount: 1 }));
    const inboxClient = createInboxApiClient({ listNotifications: listMock });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <LearnerNotificationsShell apiClient={inboxClient} />
      </AuthProvider>,
    );

    const skeleton = screen.getByTestId('notifications-loading-skeleton');
    expect(skeleton).toHaveAttribute('aria-busy', 'true');
    expect(skeleton.children).toHaveLength(3);

    rejectFirst(
      new ApiClientError({
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Notifications temporarily unavailable.',
      }),
    );

    const errorAlert = await screen.findByTestId('notifications-error-state');
    expect(errorAlert).toHaveAttribute('role', 'alert');
    expect(errorAlert).toHaveTextContent(/Notifications temporarily unavailable/i);

    await userEvent.click(screen.getByTestId('notifications-retry-button'));

    await waitFor(() => {
      expect(screen.getByTestId(`notification-card-${sampleUnread.id}`)).toBeInTheDocument();
    });
    expect(listMock).toHaveBeenCalledTimes(2);
  });

  it('5. renders empty inbox guidance with links to resource catalogue and notification preferences', async () => {
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;
    const inboxClient = createInboxApiClient({
      listNotifications: vi
        .fn()
        .mockResolvedValue(makeListResponse({ items: [], unreadCount: 0 })),
    });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <LearnerNotificationsShell apiClient={inboxClient} />
      </AuthProvider>,
    );

    const empty = await screen.findByTestId('notifications-empty-state');
    expect(empty).toHaveTextContent(/Account, order, security, and update notifications/i);
    expect(within(empty).getByRole('link', { name: 'Browse Resources' })).toHaveAttribute(
      'href',
      '/ke/resources',
    );
    expect(
      within(empty).getByRole('link', { name: 'Notification Preferences' }),
    ).toHaveAttribute('href', '/dashboard/settings');
  });

  it('6, 8 & 9. supports status & category filtering, resets page to 1, and handles filtered-empty Clear filters', async () => {
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;
    const listMock = vi.fn().mockImplementation(async (params?: ListNotificationsQueryParams) => {
      if (params?.status === 'READ' && params?.category === 'MARKETING') {
        return makeListResponse({
          items: [],
          unreadCount: 1,
          pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
        });
      }
      if (params?.status === 'UNREAD') {
        return makeListResponse({
          items: [sampleUnread],
          unreadCount: 1,
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        });
      }
      if (params?.status === 'ARCHIVED') {
        return makeListResponse({
          items: [sampleArchived],
          unreadCount: 1,
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        });
      }
      return makeListResponse();
    });
    const inboxClient = createInboxApiClient({ listNotifications: listMock });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <LearnerNotificationsShell apiClient={inboxClient} />
      </AuthProvider>,
    );

    await screen.findByTestId('notifications-list');

    // Initial "All" call omits status & category
    expect(listMock).toHaveBeenNthCalledWith(
      1,
      { page: 1, limit: 20 },
      expect.any(AbortSignal),
    );

    // Filter Unread
    await userEvent.click(screen.getByTestId('notifications-status-filter-UNREAD'));
    await waitFor(() => {
      expect(listMock).toHaveBeenLastCalledWith(
        { page: 1, limit: 20, status: 'UNREAD' },
        expect.any(AbortSignal),
      );
    });

    // Filter Archived
    await userEvent.click(screen.getByTestId('notifications-status-filter-ARCHIVED'));
    await waitFor(() => {
      expect(listMock).toHaveBeenLastCalledWith(
        { page: 1, limit: 20, status: 'ARCHIVED' },
        expect.any(AbortSignal),
      );
    });

    // Filter Read + Marketing -> filtered empty
    await userEvent.click(screen.getByTestId('notifications-status-filter-READ'));
    await userEvent.selectOptions(
      screen.getByTestId('notifications-category-select'),
      'MARKETING',
    );

    const filteredEmpty = await screen.findByTestId('notifications-filter-empty-state');
    expect(filteredEmpty).toHaveTextContent(/No notifications match the selected filters/i);

    await userEvent.click(screen.getByTestId('notifications-clear-filters-button'));
    await waitFor(() => {
      expect(listMock).toHaveBeenLastCalledWith(
        { page: 1, limit: 20 },
        expect.any(AbortSignal),
      );
      expect(screen.getByTestId('notifications-list')).toBeInTheDocument();
    });
  });

  it('10. paginates across pages and hides pagination when totalPages <= 1', async () => {
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;
    const page2Item = makeNotification({
      id: '44444444-4444-4444-8444-444444444444',
      title: 'Page 2 notification',
    });

    const listMock = vi.fn().mockImplementation(async (params?: ListNotificationsQueryParams) => {
      if (params?.page === 2) {
        return {
          items: [page2Item],
          unreadCount: 2,
          pagination: { page: 2, limit: 20, total: 21, totalPages: 2 },
        };
      }
      return {
        items: [sampleUnread],
        unreadCount: 2,
        pagination: { page: 1, limit: 20, total: 21, totalPages: 2 },
      };
    });
    const inboxClient = createInboxApiClient({ listNotifications: listMock });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <LearnerNotificationsShell apiClient={inboxClient} />
      </AuthProvider>,
    );

    const pagination = await screen.findByTestId('notifications-pagination');
    expect(pagination).toHaveTextContent(/Page 1 of 2 \(21 notifications\)/i);
    expect(screen.getByTestId('notifications-prev-page')).toBeDisabled();
    expect(screen.getByTestId('notifications-next-page')).toBeEnabled();

    await userEvent.click(screen.getByTestId('notifications-next-page'));

    await waitFor(() => {
      expect(listMock).toHaveBeenLastCalledWith(
        { page: 2, limit: 20 },
        expect.any(AbortSignal),
      );
      expect(screen.getByTestId(`notification-card-${page2Item.id}`)).toBeInTheDocument();
      expect(screen.getByTestId('notifications-prev-page')).toBeEnabled();
      expect(screen.getByTestId('notifications-next-page')).toBeDisabled();
    });

    // Switching category resets page back to 1
    await userEvent.selectOptions(
      screen.getByTestId('notifications-category-select'),
      'SECURITY',
    );
    await waitFor(() => {
      expect(listMock).toHaveBeenLastCalledWith(
        { page: 1, limit: 20, category: 'SECURITY' },
        expect.any(AbortSignal),
      );
    });
  });

  it('11 & 13. handles individual mark-as-read (UNREAD only) and archive rules accurately', async () => {
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;
    const inboxClient = createInboxApiClient({
      listNotifications: vi.fn().mockResolvedValue(
        makeListResponse({
          items: [sampleUnread, sampleRead, sampleArchived],
          unreadCount: 1,
        }),
      ),
    });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <LearnerNotificationsShell apiClient={inboxClient} />
      </AuthProvider>,
    );

    await screen.findByTestId('notifications-list');

    // UNREAD card: both Mark as read and Archive
    expect(screen.getByTestId(`notification-mark-read-${sampleUnread.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`notification-archive-${sampleUnread.id}`)).toBeInTheDocument();

    // READ card: Archive only, NO Mark as read
    expect(
      screen.queryByTestId(`notification-mark-read-${sampleRead.id}`),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId(`notification-archive-${sampleRead.id}`)).toBeInTheDocument();

    // ARCHIVED card: NO Mark as read and NO Archive (no unarchive)
    expect(
      screen.queryByTestId(`notification-mark-read-${sampleArchived.id}`),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId(`notification-archive-${sampleArchived.id}`),
    ).not.toBeInTheDocument();

    // Mark UNREAD as read -> decrements unreadCount to 0 and switches card to READ
    await userEvent.click(screen.getByTestId(`notification-mark-read-${sampleUnread.id}`));
    await waitFor(() => {
      expect(inboxClient.markNotificationRead).toHaveBeenCalledWith(
        sampleUnread.id,
        expect.any(AbortSignal),
      );
      expect(screen.getByTestId('notifications-unread-count')).toHaveTextContent('0 unread');
      expect(screen.getByTestId(`notification-status-${sampleUnread.id}`)).toHaveTextContent(
        'Read',
      );
    });

    // Archive READ card -> unreadCount stays 0, card transitions to Archived
    await userEvent.click(screen.getByTestId(`notification-archive-${sampleRead.id}`));
    await waitFor(() => {
      expect(inboxClient.archiveNotification).toHaveBeenCalledWith(
        sampleRead.id,
        expect.any(AbortSignal),
      );
      expect(screen.getByTestId('notifications-unread-count')).toHaveTextContent('0 unread');
      expect(screen.getByTestId(`notification-status-${sampleRead.id}`)).toHaveTextContent(
        'Archived',
      );
    });
  });

  it('12 & 13b. mark-all-as-read updates UNREAD rows without altering ARCHIVED rows, and archiving UNREAD decreases unread count', async () => {
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;
    const secondUnread = makeNotification({
      id: '55555555-5555-4555-8555-555555555555',
      title: 'Second unread item',
      status: 'UNREAD',
    });

    const inboxClient = createInboxApiClient({
      listNotifications: vi.fn().mockResolvedValue(
        makeListResponse({
          items: [sampleUnread, secondUnread, sampleArchived],
          unreadCount: 2,
        }),
      ),
      markAllNotificationsRead: vi.fn().mockResolvedValue({ updatedCount: 1 }),
    });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <LearnerNotificationsShell apiClient={inboxClient} />
      </AuthProvider>,
    );

    await screen.findByTestId('notifications-list');

    // Archive first UNREAD item -> unreadCount decreases from 2 to 1
    await userEvent.click(screen.getByTestId(`notification-archive-${sampleUnread.id}`));
    await waitFor(() => {
      expect(screen.getByTestId('notifications-unread-count')).toHaveTextContent('1 unread');
    });

    // Mark all as read -> updates remaining UNREAD item, keeps ARCHIVED archived, sets unreadCount to 0
    await userEvent.click(screen.getByTestId('notifications-mark-all-button'));
    await waitFor(() => {
      expect(inboxClient.markAllNotificationsRead).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('notifications-unread-count')).toHaveTextContent('0 unread');
      expect(screen.getByTestId(`notification-status-${secondUnread.id}`)).toHaveTextContent(
        'Read',
      );
      expect(screen.getByTestId(`notification-status-${sampleArchived.id}`)).toHaveTextContent(
        'Archived',
      );
    });

    const feedback = screen.getByTestId('notifications-action-feedback');
    expect(within(feedback).getByRole('status')).toHaveTextContent(
      /Marked 1 notification as read/i,
    );
    expect(screen.getByTestId('notifications-mark-all-button')).toBeDisabled();
  });

  it('14. prevents duplicate mutation requests while individual or bulk mutations are in flight', async () => {
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;

    let resolveRead!: (value: NotificationDto) => void;
    const pendingRead = new Promise<NotificationDto>((resolve) => {
      resolveRead = resolve;
    });
    const markReadMock = vi.fn().mockReturnValue(pendingRead);

    let resolveMarkAll!: (value: MarkAllNotificationsReadResponseDto) => void;
    const pendingMarkAll = new Promise<MarkAllNotificationsReadResponseDto>((resolve) => {
      resolveMarkAll = resolve;
    });
    const markAllMock = vi.fn().mockReturnValue(pendingMarkAll);

    const inboxClient = createInboxApiClient({
      listNotifications: vi
        .fn()
        .mockResolvedValue(makeListResponse({ items: [sampleUnread], unreadCount: 1 })),
      markNotificationRead: markReadMock,
      markAllNotificationsRead: markAllMock,
    });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <LearnerNotificationsShell apiClient={inboxClient} />
      </AuthProvider>,
    );

    const markReadBtn = await screen.findByTestId(
      `notification-mark-read-${sampleUnread.id}`,
    );
    await userEvent.dblClick(markReadBtn);
    expect(markReadMock).toHaveBeenCalledTimes(1);
    expect(markReadBtn).toBeDisabled();

    resolveRead({
      ...sampleUnread,
      status: 'READ',
      readAt: '2026-04-02T12:00:00.000Z',
    });

    await waitFor(() => {
      expect(screen.getByTestId('notifications-unread-count')).toHaveTextContent('0 unread');
    });

    // Render a fresh shell to test Mark All duplicate prevention
    const inboxClient2 = createInboxApiClient({
      listNotifications: vi
        .fn()
        .mockResolvedValue(makeListResponse({ items: [sampleUnread], unreadCount: 1 })),
      markAllNotificationsRead: markAllMock,
    });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <LearnerNotificationsShell apiClient={inboxClient2} />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getAllByTestId('notifications-list')).toHaveLength(2);
    });
    const markAllButtons = screen.getAllByTestId('notifications-mark-all-button');
    const secondMarkAllBtn = markAllButtons[1];
    await userEvent.dblClick(secondMarkAllBtn);
    expect(markAllMock).toHaveBeenCalledTimes(1);
    expect(secondMarkAllBtn).toBeDisabled();

    resolveMarkAll({ updatedCount: 1 });
    await waitFor(() => {
      expect(screen.getByTestId('notifications-action-feedback')).toHaveTextContent(
        /Marked 1 notification as read/i,
      );
    });
  });

  it('15 & 17. preserves existing items on mutation failure and shows clear cooldown message for 429', async () => {
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;
    const archiveMock = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiClientError({
          status: 500,
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Temporary storage issue.',
        }),
      )
      .mockRejectedValueOnce(
        new ApiClientError({
          status: 429,
          code: 'RATE_LIMITED',
          message: 'Too many requests.',
        }),
      );

    const inboxClient = createInboxApiClient({
      listNotifications: vi
        .fn()
        .mockResolvedValue(makeListResponse({ items: [sampleUnread], unreadCount: 1 })),
      archiveNotification: archiveMock,
    });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <LearnerNotificationsShell apiClient={inboxClient} />
      </AuthProvider>,
    );

    await screen.findByTestId('notifications-list');

    await userEvent.click(screen.getByTestId(`notification-archive-${sampleUnread.id}`));
    const mutErr = await screen.findByTestId('notifications-mutation-error');
    expect(within(mutErr).getByRole('alert')).toHaveTextContent(/Temporary storage issue/i);
    // Item & unread count remain intact
    expect(screen.getByTestId(`notification-status-${sampleUnread.id}`)).toHaveTextContent(
      'Unread',
    );
    expect(screen.getByTestId('notifications-unread-count')).toHaveTextContent('1 unread');

    // Second attempt hits 429 -> clear cooldown message
    await userEvent.click(screen.getByTestId(`notification-archive-${sampleUnread.id}`));
    await waitFor(() => {
      expect(screen.getByTestId('notifications-mutation-error')).toHaveTextContent(
        /Too many notification requests right now\. Please wait a moment/i,
      );
    });
    expect(screen.getByTestId(`notification-card-${sampleUnread.id}`)).toBeInTheDocument();
  });

  it('16. handles 401 session expiry cleanly during fetch and mutation', async () => {
    const authRequestMock = vi.fn().mockRejectedValue(
      new ApiClientError({ status: 401, code: 'UNAUTHENTICATED', message: 'Expired' }),
    );
    const authClient = { request: authRequestMock } as unknown as BrowserApiClient;

    const unauthInboxClient = createInboxApiClient({
      listNotifications: vi.fn().mockRejectedValue(
        new ApiClientError({
          status: 401,
          code: 'UNAUTHENTICATED',
          message: 'Session expired.',
        }),
      ),
    });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <LearnerNotificationsShell apiClient={unauthInboxClient} />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        '/login?next=%2Fdashboard%2Fnotifications',
      );
      expect(mockReplace).toHaveBeenCalledTimes(1);
    });

    vi.clearAllMocks();

    // Also verify 401 during mutation
    const mutUnauthClient = createInboxApiClient({
      listNotifications: vi
        .fn()
        .mockResolvedValue(makeListResponse({ items: [sampleUnread], unreadCount: 1 })),
      markNotificationRead: vi.fn().mockRejectedValue(
        new ApiClientError({
          status: 401,
          code: 'UNAUTHENTICATED',
          message: 'Session expired.',
        }),
      ),
    });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <LearnerNotificationsShell apiClient={mutUnauthClient} />
      </AuthProvider>,
    );

    await userEvent.click(
      await screen.findByTestId(`notification-mark-read-${sampleUnread.id}`),
    );
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        '/login?next=%2Fdashboard%2Fnotifications',
      );
    });
  });

  it('18, 19 & 20. resolves strictly allowlisted contextual links, rejects unsafe destinations, and renders title/message as plain text', async () => {
    // Direct unit coverage of destination allowlist
    expect(
      resolveNotificationDestination({
        entityType: 'ORDER',
        entityId: VALID_ORDER_ID,
        metadata: {},
      }),
    ).toEqual({ href: `/dashboard/orders/${VALID_ORDER_ID}`, label: 'View Order' });

    expect(
      resolveNotificationDestination({
        entityType: 'ENTITLEMENT',
        entityId: null,
        metadata: {},
      }),
    ).toEqual({ href: '/dashboard/entitlements', label: 'View Purchased Resources' });

    expect(
      resolveNotificationDestination({
        entityType: 'CALENDAR_EVENT',
        entityId: null,
        metadata: {},
      }),
    ).toEqual({ href: '/dashboard/calendar', label: 'Open Term Calendar' });

    expect(
      resolveNotificationDestination({
        entityType: 'RESOURCE',
        entityId: null,
        metadata: { slug: 'grade-6-cbc-science', country: 'ke' },
      }),
    ).toEqual({ href: '/ke/resources/grade-6-cbc-science', label: 'View Resource' });

    expect(
      resolveNotificationDestination({
        entityType: 'EDUCATION_UPDATE',
        entityId: null,
        metadata: { slug: 'term-2-circular-2026' },
      }),
    ).toEqual({ href: '/ke/updates/term-2-circular-2026', label: 'View Update' });

    // Unsafe / invalid inputs must resolve to null
    expect(
      resolveNotificationDestination({
        entityType: 'ORDER',
        entityId: 'not-a-uuid',
        metadata: { url: 'https://evil.example/phish' },
      }),
    ).toBeNull();
    expect(
      resolveNotificationDestination({
        entityType: 'RESOURCE',
        entityId: null,
        metadata: { slug: 'javascript:alert(1)', url: '//evil.example' },
      }),
    ).toBeNull();
    expect(
      resolveNotificationDestination({
        entityType: 'EXTERNAL_LINK',
        entityId: null,
        metadata: { url: 'https://evil.example', href: 'javascript:alert(1)' },
      }),
    ).toBeNull();

    // Component rendering: valid link rendered, unsafe destination omitted, HTML tags rendered literally
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;
    const xssPayloadItem = makeNotification({
      id: '66666666-6666-4666-8666-666666666666',
      title: '<script>alert("xss")</script> Security Notice',
      message: '<img src=x onerror="alert(1)" /> Review account activity.',
      entityType: 'UNKNOWN_EXTERNAL',
      entityId: null,
      metadata: { url: 'javascript:alert(1)' },
      status: 'UNREAD',
    });

    const inboxClient = createInboxApiClient({
      listNotifications: vi.fn().mockResolvedValue(
        makeListResponse({
          items: [sampleUnread, xssPayloadItem],
          unreadCount: 2,
        }),
      ),
    });

    const { container } = render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <LearnerNotificationsShell apiClient={inboxClient} />
      </AuthProvider>,
    );

    await screen.findByTestId('notifications-list');

    expect(screen.getByTestId(`notification-destination-${sampleUnread.id}`)).toHaveAttribute(
      'href',
      `/dashboard/orders/${VALID_ORDER_ID}`,
    );
    expect(
      screen.queryByTestId(`notification-destination-${xssPayloadItem.id}`),
    ).not.toBeInTheDocument();

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('<script>alert("xss")</script> Security Notice')).toBeInTheDocument();
    expect(
      screen.getByText('<img src=x onerror="alert(1)" /> Review account activity.'),
    ).toBeInTheDocument();
  });

  it('18b. enforces Kenya-only country routing for RESOURCE, EDUCATION_UPDATE, and UPDATE notifications', () => {
    // Missing or undefined country defaults to 'ke'
    expect(
      resolveNotificationDestination({
        entityType: 'RESOURCE',
        entityId: null,
        metadata: { slug: 'grade-7-integrated-science' },
      }),
    ).toEqual({ href: '/ke/resources/grade-7-integrated-science', label: 'View Resource' });

    expect(
      resolveNotificationDestination({
        entityType: 'RESOURCE',
        entityId: null,
        metadata: { resourceSlug: 'grade-7-maths-pack', country: undefined },
      }),
    ).toEqual({ href: '/ke/resources/grade-7-maths-pack', label: 'View Resource' });

    expect(
      resolveNotificationDestination({
        entityType: 'UPDATE',
        entityId: null,
        metadata: { updateSlug: 'knec-kpsea-timetable', country: undefined },
      }),
    ).toEqual({ href: '/ke/updates/knec-kpsea-timetable', label: 'View Update' });

    // Uppercase 'KE' normalizes to 'ke'; lowercase 'ke' accepted across RESOURCE & UPDATE aliases
    expect(
      resolveNotificationDestination({
        entityType: 'RESOURCE',
        entityId: null,
        metadata: { slug: 'grade-6-cbc-science', country: 'KE' },
      }),
    ).toEqual({ href: '/ke/resources/grade-6-cbc-science', label: 'View Resource' });

    expect(
      resolveNotificationDestination({
        entityType: 'EDUCATION_UPDATE',
        entityId: null,
        metadata: { slug: 'term-2-circular-2026', country: 'KE' },
      }),
    ).toEqual({ href: '/ke/updates/term-2-circular-2026', label: 'View Update' });

    expect(
      resolveNotificationDestination({
        entityType: 'UPDATE',
        entityId: null,
        metadata: { slug: 'term-3-circular-2026', country: 'ke' },
      }),
    ).toEqual({ href: '/ke/updates/term-3-circular-2026', label: 'View Update' });

    // Unsupported or malformed country values must reject and return null (no silent fallback)
    for (const badCountry of ['ug', 'xx', '../', 'invalid']) {
      expect(
        resolveNotificationDestination({
          entityType: 'RESOURCE',
          entityId: null,
          metadata: { slug: 'grade-6-cbc-science', country: badCountry },
        }),
      ).toBeNull();

      expect(
        resolveNotificationDestination({
          entityType: 'EDUCATION_UPDATE',
          entityId: null,
          metadata: { slug: 'term-2-circular-2026', country: badCountry },
        }),
      ).toBeNull();

      expect(
        resolveNotificationDestination({
          entityType: 'UPDATE',
          entityId: null,
          metadata: { updateSlug: 'term-2-circular-2026', countryCode: badCountry },
        }),
      ).toBeNull();
    }
  });

  it('21. prevents stale responses from User A overwriting User B after account switch', async () => {
    const authRequestMock = vi.fn().mockImplementation(async (path: string) => {
      if (path === '/auth/login' || path === '/auth/me') {
        return { user: sampleUserB };
      }
      if (path === '/calendar/session/transfer') {
        return { transferredCalendarId: 'cal-1', eventCount: 0 };
      }
      return {};
    });
    const authClient = { request: authRequestMock } as unknown as BrowserApiClient;

    let resolveUserAList!: (res: ListNotificationsResponseDto) => void;
    const deferredUserAList = new Promise<ListNotificationsResponseDto>((resolve) => {
      resolveUserAList = resolve;
    });

    const userBItem = makeNotification({
      id: '77777777-7777-4777-8777-777777777777',
      userId: sampleUserB.id,
      title: 'User B Exclusive Notification',
      message: 'Only visible to Otieno.',
    });

    const listMock = vi
      .fn()
      .mockReturnValueOnce(deferredUserAList)
      .mockResolvedValueOnce(makeListResponse({ items: [userBItem], unreadCount: 1 }));
    const inboxClient = createInboxApiClient({ listNotifications: listMock });

    function AccountSwitchHarness() {
      const { login } = useAuth();
      return (
        <>
          <button
            type="button"
            onClick={() => void login({ email: sampleUserB.email, password: 'Password123!' })}
          >
            Switch Account
          </button>
          <LearnerNotificationsShell apiClient={inboxClient} />
        </>
      );
    }

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <AccountSwitchHarness />
      </AuthProvider>,
    );

    expect(screen.getByTestId('notifications-loading-skeleton')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Switch Account' }));

    await waitFor(() => {
      expect(screen.getByText('User B Exclusive Notification')).toBeInTheDocument();
    });

    // Late resolution of User A's list must NOT overwrite User B
    resolveUserAList(makeListResponse({ items: [sampleUnread], unreadCount: 5 }));

    await waitFor(() => {
      expect(screen.getByText('User B Exclusive Notification')).toBeInTheDocument();
      expect(screen.queryByText(sampleUnread.title)).not.toBeInTheDocument();
      expect(screen.getByTestId('notifications-unread-count')).toHaveTextContent('1 unread');
    });
  });

  it('22. enforces accessible controls, min-h-11 touch targets, and BrowserApiClient endpoints', async () => {
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;
    const inboxClient = createInboxApiClient({
      listNotifications: vi.fn().mockResolvedValue({
        items: [sampleUnread],
        unreadCount: 1,
        pagination: { page: 1, limit: 20, total: 25, totalPages: 2 },
      }),
    });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <LearnerNotificationsShell apiClient={inboxClient} />
      </AuthProvider>,
    );

    await screen.findByTestId('notifications-list');

    const touchControls = [
      screen.getByTestId('notifications-mark-all-button'),
      screen.getByRole('link', { name: 'Notification Preferences' }),
      screen.getByTestId('notifications-status-filter-ALL'),
      screen.getByTestId('notifications-status-filter-UNREAD'),
      screen.getByTestId('notifications-category-select'),
      screen.getByTestId(`notification-destination-${sampleUnread.id}`),
      screen.getByTestId(`notification-mark-read-${sampleUnread.id}`),
      screen.getByTestId(`notification-archive-${sampleUnread.id}`),
      screen.getByTestId('notifications-prev-page'),
      screen.getByTestId('notifications-next-page'),
    ];

    for (const el of touchControls) {
      expect(el.className).toContain('min-h-11');
    }

    expect(screen.getByTestId('notifications-status-filter-ALL')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('notifications-status-filter-UNREAD')).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    // Verify BrowserApiClient exact paths & envelope unwrapping
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).endsWith('/auth/csrf')) {
        return new Response(
          JSON.stringify({ data: { csrfToken: 'csrf-token-123', expiresInSeconds: 300 } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (String(url).includes('/me/notifications/read-all')) {
        return new Response(JSON.stringify({ data: { updatedCount: 3 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (String(url).includes('/read')) {
        return new Response(JSON.stringify({ data: { ...sampleUnread, status: 'READ' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (String(url).includes('/archive')) {
        return new Response(
          JSON.stringify({ data: { ...sampleUnread, status: 'ARCHIVED' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ data: makeListResponse({ items: [sampleUnread], unreadCount: 1 }) }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const csrfManager = new CsrfManager({
      apiBasePath: '/api/v1',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const realClient = new BrowserApiClient({
      basePath: '/api/v1',
      csrfManager,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const listRes = await realClient.listNotifications({
      status: 'UNREAD',
      category: 'TRANSACTIONAL',
      page: 2,
      limit: 10,
    });
    expect(listRes.unreadCount).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/me/notifications?status=UNREAD&category=TRANSACTIONAL&page=2&limit=10',
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    );

    const readRes = await realClient.markNotificationRead(sampleUnread.id);
    expect(readRes.status).toBe('READ');
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/me/notifications/${sampleUnread.id}/read`,
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );

    const readAllRes = await realClient.markAllNotificationsRead();
    expect(readAllRes).toEqual({ updatedCount: 3 });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/me/notifications/read-all',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );

    const archiveRes = await realClient.archiveNotification(sampleUnread.id);
    expect(archiveRes.status).toBe('ARCHIVED');
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/me/notifications/${sampleUnread.id}/archive`,
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });
});
