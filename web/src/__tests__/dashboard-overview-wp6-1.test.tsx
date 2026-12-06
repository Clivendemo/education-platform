import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockPush = vi.fn();
const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    refresh: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

import { LearnerDashboardShell } from '@/components/dashboard/learner-dashboard-shell';
import { BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type CalendarEventItemDto,
  type CalendarViewDto,
  type CatalogueResourceItemDto,
  type ListNotificationsResponseDto,
  type ListSavedResourcesResponseDto,
  type NotificationDto,
} from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';
import {
  computeUpcomingCalendarWindow,
  selectUpcomingPersonalEvents,
} from '@/lib/learner/dashboard-overview';

const SRC_ROOT = path.resolve(__dirname, '..');
const USER_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ORDER_1_ID = '44444444-4444-4444-8444-444444444444';
const RESOURCE_1_ID = '11111111-1111-4111-8111-111111111111';

function makeUser(overrides: Partial<AuthenticatedUserProfile> = {}): AuthenticatedUserProfile {
  return {
    id: USER_A_ID,
    email: 'grace.wanjiku@elimupin.ke',
    displayName: 'Grace Wanjiku',
    phone: '+254712345678',
    status: 'ACTIVE',
    roles: ['standard_user'],
    permissions: ['resource.read'],
    savedResourceVersionIds: ['rv-1', 'rv-2', 'rv-3'],
    school: {
      id: 'sch-1',
      name: 'Alliance High School',
      code: 'AHS001',
      schoolType: 'SECONDARY',
      countyId: 'cnty-kiambu',
    },
    profileData: {
      curriculum: 'CBC',
      selfDeclaredGrades: ['Grade 7', 'Grade 8'],
      selfDeclaredSubjects: ['Mathematics', 'Integrated Science'],
      tscNumber: 'TSC-100200',
      schoolId: 'sch-1',
      countyId: 'cnty-kiambu',
      subCountyId: null,
      wardId: null,
      bio: null,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeSavedResource(index: number, overrides: Partial<CatalogueResourceItemDto> = {}): CatalogueResourceItemDto {
  return {
    id: `res-${index}`,
    title: `CBC Resource ${index}`,
    slug: `cbc-resource-${index}`,
    description: `Description ${index}`,
    qualityLabel: 'VERIFIED',
    quality: {
      label: 'VERIFIED',
      displayMark: '✓',
      isVerified: true,
      verifiedAt: '2026-10-01T00:00:00.000Z',
    },
    resourceType: {
      id: `rt-${index}`,
      code: 'LESSON_PLANS',
      name: 'Lesson Plans',
      slug: 'lesson-plans',
      pillar: 'LESSON_PLANS',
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
    grade: { id: `g-${index}`, code: 'GRADE_7', name: `Grade ${6 + index}` },
    pathway: null,
    subject: { id: `sub-${index}`, code: 'MATH', name: index === 1 ? 'Mathematics' : `Subject ${index}` },
    topic: null,
    school: null,
    academicYear: 2026,
    term: 1,
    publishedVersion: {
      id: `rv-${index}`,
      versionNumber: 1,
      versionLabel: 'v1.0',
      title: `CBC Resource ${index}`,
      publishedAt: '2026-11-01T00:00:00.000Z',
    },
    fileCount: 1,
    primaryFile: null,
    ...overrides,
  };
}

function makeCalendarEvent(overrides: Partial<CalendarEventItemDto> = {}): CalendarEventItemDto {
  return {
    id: 'evt-1',
    calendarId: 'cal-1',
    calendarName: 'My Personal Calendar',
    academicYear: '2026',
    educationLevelId: null,
    educationLevelName: null,
    educationLevelSlug: null,
    curriculumId: null,
    curriculumName: null,
    curriculumSlug: null,
    eventTypeId: 'et-lesson',
    eventTypeName: 'Lesson Prep',
    eventTypeSlug: 'lesson-prep',
    title: 'Grade 7 Algebra Mock Review',
    description: 'Review term 1 equations',
    startDate: '2026-12-10',
    endDate: '2026-12-10',
    startTime: '09:00',
    endTime: '10:30',
    allDay: false,
    location: 'Staffroom B',
    sourceType: 'USER',
    sourceId: null,
    visibility: 'PRIVATE',
    status: 'ACTIVE',
    isReadOnly: false,
    createdAt: '2026-11-20T08:00:00.000Z',
    updatedAt: '2026-11-20T08:00:00.000Z',
    ...overrides,
  };
}

function makeCalendarView(overrides: Partial<CalendarViewDto> = {}): CalendarViewDto {
  return {
    calendar: {
      id: 'cal-1',
      name: 'My Personal Calendar',
      description: null,
      calendarScope: 'USER',
      academicYear: '2026',
      countryId: null,
      curriculumId: null,
      educationLevelId: null,
      schoolId: null,
      userId: USER_A_ID,
      sessionId: null,
      status: 'ACTIVE',
      expiresAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    officialEvents: [],
    personalEvents: [],
    events: [],
    ...overrides,
  };
}

function makeNotification(index: number, overrides: Partial<NotificationDto> = {}): NotificationDto {
  return {
    id: `notif-${index}`,
    userId: USER_A_ID,
    category: 'TRANSACTIONAL',
    notificationType: 'ORDER_COMPLETED',
    title: `Notification Title ${index}`,
    message: `Notification details ${index}`,
    entityType: 'ORDER',
    entityId: ORDER_1_ID,
    priority: 'NORMAL',
    status: index === 1 ? 'UNREAD' : 'READ',
    deduplicationKey: null,
    metadata: {},
    createdAt: '2026-12-03T08:00:00.000Z',
    readAt: index === 1 ? null : '2026-12-03T09:00:00.000Z',
    archivedAt: null,
    ...overrides,
  };
}

function createBaseMockClient(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    getUserOrders: vi.fn().mockResolvedValue([]),
    getUserEntitlements: vi.fn().mockResolvedValue([]),
    request: vi.fn().mockResolvedValue(null),
    requestEnvelope: vi.fn().mockResolvedValue({
      data: [],
      pagination: { page: 1, pageSize: 4, total: 0, hasMore: false },
    } satisfies ListSavedResourcesResponseDto),
    getPersonalCalendar: vi.fn().mockResolvedValue(makeCalendarView()),
    listNotifications: vi.fn().mockResolvedValue({
      items: [],
      unreadCount: 0,
      pagination: { page: 1, limit: 3, total: 0, totalPages: 1 },
    } satisfies ListNotificationsResponseDto),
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
    ...overrides,
  };
}

describe('Phase 6 WP6-1: Teacher Dashboard Overview Enrichment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('1 & 2. renders Saved Library loading state then up to 4 saved resources with resource links and Open Saved Library link', async () => {
    let resolveLibrary!: (val: ListSavedResourcesResponseDto) => void;
    const pendingLibrary = new Promise<ListSavedResourcesResponseDto>((resolve) => {
      resolveLibrary = resolve;
    });

    const mockApiClient = createBaseMockClient({
      requestEnvelope: vi.fn().mockReturnValue(pendingLibrary),
    });

    render(
      <AuthProvider
        apiClient={mockApiClient as unknown as BrowserApiClient}
        initialUser={makeUser()}
        skipInitialFetch
      >
        <LearnerDashboardShell
          apiClient={mockApiClient as unknown as BrowserApiClient}
          nowIso="2026-12-03T10:00:00.000Z"
        />
      </AuthProvider>,
    );

    expect(screen.getByTestId('dashboard-saved-loading')).toBeInTheDocument();
    expect(mockApiClient.requestEnvelope).toHaveBeenCalledWith(
      '/library/resources?page=1&pageSize=4',
      expect.objectContaining({ method: 'GET' }),
    );

    resolveLibrary({
      data: [
        makeSavedResource(1),
        makeSavedResource(2, {
          resourceType: {
            id: 'rt-past',
            code: 'PAST_PAPERS',
            name: 'Past Papers',
            slug: 'past-papers',
            pillar: 'PAST_PAPERS',
          },
          subject: { id: 'sub-bio', code: 'BIO', name: 'Biology' },
        }),
        makeSavedResource(3),
        makeSavedResource(4),
        makeSavedResource(5),
      ],
      pagination: { page: 1, pageSize: 4, total: 7, hasMore: true },
    });

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-saved-list')).toBeInTheDocument();
    });

    const savedSection = screen.getByTestId('dashboard-saved-section');
    const items = within(savedSection).getAllByRole('listitem');
    expect(items).toHaveLength(4);

    expect(within(items[0]).getByText('CBC Resource 1')).toBeInTheDocument();
    expect(within(items[0]).getByText('Lesson Plans')).toBeInTheDocument();
    expect(within(items[0]).getByText('Mathematics')).toBeInTheDocument();
    expect(within(items[1]).getByText('Past Papers')).toBeInTheDocument();
    expect(within(items[1]).getByText('Biology')).toBeInTheDocument();
    expect(within(savedSection).queryByText('CBC Resource 5')).not.toBeInTheDocument();

    expect(
      within(savedSection).getByRole('link', { name: 'CBC Resource 1' }),
    ).toHaveAttribute('href', '/ke/resources/cbc-resource-1');

    expect(
      within(savedSection).getByRole('link', { name: 'Open Saved Library' }),
    ).toHaveAttribute('href', '/dashboard/library');

    expect(screen.getByTestId('dashboard-saved-count')).toHaveTextContent('7');
  });

  it('3. renders Saved Library empty state cleanly with Browse Resources link when 0 resources are saved', async () => {
    const mockApiClient = createBaseMockClient();

    render(
      <AuthProvider
        apiClient={mockApiClient as unknown as BrowserApiClient}
        initialUser={makeUser({ savedResourceVersionIds: [] })}
        skipInitialFetch
      >
        <LearnerDashboardShell
          apiClient={mockApiClient as unknown as BrowserApiClient}
          nowIso="2026-12-03T10:00:00.000Z"
        />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-saved-empty')).toBeInTheDocument();
    });

    const savedSection = screen.getByTestId('dashboard-saved-section');
    expect(
      within(savedSection).getByRole('link', { name: 'Open Saved Library' }),
    ).toHaveAttribute('href', '/dashboard/library');
    expect(
      within(savedSection).getByRole('link', { name: 'Browse Resources' }),
    ).toHaveAttribute('href', '/ke/resources');
  });

  it('4 & 5. renders up to 3 upcoming personal calendar events across month boundaries while excluding past, cancelled, and official events', async () => {
    const mockApiClient = createBaseMockClient({
      getPersonalCalendar: vi.fn().mockResolvedValue(
        makeCalendarView({
          officialEvents: [
            makeCalendarEvent({
              id: 'official-term',
              title: 'Official Ministry Term Date',
              startDate: '2026-12-31',
              endDate: '2026-12-31',
              sourceType: 'OFFICIAL',
              isReadOnly: true,
            }),
          ],
          personalEvents: [
            makeCalendarEvent({
              id: 'past-event',
              title: 'Past November Exam Marking',
              startDate: '2026-12-28',
              endDate: '2026-12-29',
            }),
            makeCalendarEvent({
              id: 'cancelled-event',
              title: 'Cancelled Staff Briefing',
              startDate: '2027-01-02',
              endDate: '2027-01-02',
              status: 'CANCELLED',
            }),
            makeCalendarEvent({
              id: 'ongoing-multiday',
              title: 'Ongoing Science Scheme Prep',
              startDate: '2026-12-28',
              endDate: '2026-12-31',
              allDay: true,
              startTime: null,
              endTime: null,
            }),
            makeCalendarEvent({
              id: 'next-month-early',
              title: 'Term 1 Opening Lesson Plan',
              startDate: '2027-01-02',
              endDate: '2027-01-02',
              startTime: '08:00',
              endTime: '09:00',
            }),
            makeCalendarEvent({
              id: 'next-month-mid',
              title: 'Grade 8 Lab Assessment',
              startDate: '2027-01-10',
              endDate: '2027-01-10',
              startTime: '11:00',
              endTime: '12:00',
            }),
            makeCalendarEvent({
              id: 'fourth-upcoming',
              title: 'Parent Teacher Meeting',
              startDate: '2027-01-20',
              endDate: '2027-01-20',
            }),
          ],
        }),
      ),
    });

    render(
      <AuthProvider
        apiClient={mockApiClient as unknown as BrowserApiClient}
        initialUser={makeUser()}
        skipInitialFetch
      >
        <LearnerDashboardShell
          apiClient={mockApiClient as unknown as BrowserApiClient}
          nowIso="2026-12-30T09:00:00.000Z"
        />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-calendar-list')).toBeInTheDocument();
    });

    expect(mockApiClient.getPersonalCalendar).toHaveBeenCalledWith(
      {
        country: 'ke',
        startDate: '2026-12-30',
        endDate: '2027-01-31',
      },
      expect.any(AbortSignal),
    );

    const calSection = screen.getByTestId('dashboard-calendar-section');
    const eventItems = within(calSection).getAllByRole('listitem');
    expect(eventItems).toHaveLength(3);

    expect(within(calSection).getByText('Ongoing Science Scheme Prep')).toBeInTheDocument();
    expect(within(calSection).getByText('Term 1 Opening Lesson Plan')).toBeInTheDocument();
    expect(within(calSection).getByText('Grade 8 Lab Assessment')).toBeInTheDocument();

    expect(within(calSection).queryByText('Past November Exam Marking')).not.toBeInTheDocument();
    expect(within(calSection).queryByText('Cancelled Staff Briefing')).not.toBeInTheDocument();
    expect(within(calSection).queryByText('Official Ministry Term Date')).not.toBeInTheDocument();
    expect(within(calSection).queryByText('Parent Teacher Meeting')).not.toBeInTheDocument();

    expect(
      within(calSection).getByRole('link', { name: 'Open Calendar' }),
    ).toHaveAttribute('href', '/dashboard/calendar');
  });

  it('6. handles leap-year January -> February boundary cleanly in pure helpers and renders Calendar empty state when no upcoming personal events exist', async () => {
    expect(computeUpcomingCalendarWindow('2028-01-31T10:00:00.000Z')).toEqual({
      todayIso: '2028-01-31',
      startDate: '2028-01-31',
      endDate: '2028-02-29',
    });

    const filtered = selectUpcomingPersonalEvents(
      makeCalendarView({
        personalEvents: [
          makeCalendarEvent({ id: 'old', startDate: '2028-01-30', endDate: '2028-01-30' }),
        ],
      }),
      '2028-01-31',
    );
    expect(filtered).toEqual([]);

    const mockApiClient = createBaseMockClient({
      getPersonalCalendar: vi.fn().mockResolvedValue(
        makeCalendarView({
          officialEvents: [
            makeCalendarEvent({
              id: 'official-1',
              title: 'Official Holiday',
              startDate: '2026-12-12',
              sourceType: 'OFFICIAL',
              isReadOnly: true,
            }),
          ],
          personalEvents: [
            makeCalendarEvent({
              id: 'past-1',
              title: 'Yesterday Event',
              startDate: '2026-12-01',
              endDate: '2026-12-02',
            }),
          ],
        }),
      ),
    });

    render(
      <AuthProvider
        apiClient={mockApiClient as unknown as BrowserApiClient}
        initialUser={makeUser()}
        skipInitialFetch
      >
        <LearnerDashboardShell
          apiClient={mockApiClient as unknown as BrowserApiClient}
          nowIso="2026-12-03T10:00:00.000Z"
        />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-calendar-empty')).toBeInTheDocument();
    });

    const calSection = screen.getByTestId('dashboard-calendar-section');
    expect(
      within(calSection).getByRole('link', { name: 'Plan Term Events' }),
    ).toHaveAttribute('href', '/dashboard/calendar');
  });

  it('7 & 8. renders up to 3 recent notifications with unread count when provided and omits badge when unreadCount is absent', async () => {
    const mockApiClient = createBaseMockClient({
      listNotifications: vi
        .fn()
        .mockResolvedValueOnce({
          items: [
            makeNotification(1, { title: 'Payment Confirmed', category: 'TRANSACTIONAL' }),
            makeNotification(2, {
              title: 'New CBC Update',
              category: 'CURRICULUM_UPDATE',
              entityType: 'EDUCATION_UPDATE',
              entityId: 'upd-1',
              metadata: { slug: 'term-1-guidelines' },
            }),
            makeNotification(3, { title: 'Password Updated', category: 'SECURITY', entityType: null, entityId: null }),
            makeNotification(4, { title: 'Extra Notification 4' }),
          ],
          unreadCount: 4,
          pagination: { page: 1, limit: 3, total: 4, totalPages: 2 },
        })
        .mockResolvedValueOnce({
          items: [makeNotification(1, { title: 'Second Account Notice' })],
          pagination: { page: 1, limit: 3, total: 1, totalPages: 1 },
        } as unknown as ListNotificationsResponseDto),
    });

    const { rerender } = render(
      <AuthProvider
        key="user-1"
        apiClient={mockApiClient as unknown as BrowserApiClient}
        initialUser={makeUser()}
        skipInitialFetch
      >
        <LearnerDashboardShell
          apiClient={mockApiClient as unknown as BrowserApiClient}
          nowIso="2026-12-03T10:00:00.000Z"
        />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-notifications-list')).toBeInTheDocument();
    });

    expect(mockApiClient.listNotifications).toHaveBeenCalledWith(
      { page: 1, limit: 3 },
      expect.any(AbortSignal),
    );

    const notifSection = screen.getByTestId('dashboard-notifications-section');
    expect(screen.getByTestId('dashboard-notifications-unread-count')).toHaveTextContent('4 unread');
    expect(within(notifSection).getAllByRole('listitem')).toHaveLength(3);
    expect(within(notifSection).getByText('Payment Confirmed')).toBeInTheDocument();
    expect(within(notifSection).getByText('New CBC Update')).toBeInTheDocument();
    expect(within(notifSection).queryByText('Extra Notification 4')).not.toBeInTheDocument();

    expect(within(notifSection).getByRole('link', { name: /View Order/i })).toHaveAttribute(
      'href',
      `/dashboard/orders/${ORDER_1_ID}`,
    );
    expect(within(notifSection).getByRole('link', { name: /View Update/i })).toHaveAttribute(
      'href',
      '/ke/updates/term-1-guidelines',
    );
    expect(
      within(notifSection).getByRole('link', { name: 'Open Notifications' }),
    ).toHaveAttribute('href', '/dashboard/notifications');

    // Switch user to a response without unreadCount field
    rerender(
      <AuthProvider
        key="user-2"
        apiClient={mockApiClient as unknown as BrowserApiClient}
        initialUser={makeUser({ id: USER_B_ID, displayName: 'Peter Kariuki' })}
        skipInitialFetch
      >
        <LearnerDashboardShell
          apiClient={mockApiClient as unknown as BrowserApiClient}
          nowIso="2026-12-03T10:00:00.000Z"
        />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Second Account Notice')).toBeInTheDocument();
    });

    expect(
      screen.queryByTestId('dashboard-notifications-unread-count'),
    ).not.toBeInTheDocument();
  });

  it('9. isolates API failures across Saved Library, Calendar, and Notifications and recovers independently via Retry', async () => {
    const requestEnvelope = vi
      .fn()
      .mockRejectedValueOnce(new Error('Library timeout'))
      .mockResolvedValueOnce({
        data: [makeSavedResource(1)],
        pagination: { page: 1, pageSize: 4, total: 1, hasMore: false },
      });

    const getPersonalCalendar = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiClientError({
          status: 503,
          code: 'CALENDAR_DOWN',
          message: 'Calendar temporarily unavailable.',
        }),
      )
      .mockResolvedValueOnce(
        makeCalendarView({
          personalEvents: [makeCalendarEvent({ id: 'recovered-evt', title: 'Recovered Event' })],
        }),
      );

    const listNotifications = vi
      .fn()
      .mockRejectedValueOnce(new Error('Inbox unreachable'))
      .mockResolvedValueOnce({
        items: [makeNotification(1, { title: 'Recovered Notification' })],
        unreadCount: 1,
        pagination: { page: 1, limit: 3, total: 1, totalPages: 1 },
      });

    const mockApiClient = createBaseMockClient({
      requestEnvelope,
      getPersonalCalendar,
      listNotifications,
    });

    render(
      <AuthProvider
        apiClient={mockApiClient as unknown as BrowserApiClient}
        initialUser={makeUser()}
        skipInitialFetch
      >
        <LearnerDashboardShell
          apiClient={mockApiClient as unknown as BrowserApiClient}
          nowIso="2026-12-03T10:00:00.000Z"
        />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-saved-error')).toBeInTheDocument();
      expect(screen.getByTestId('dashboard-calendar-error')).toBeInTheDocument();
      expect(screen.getByTestId('dashboard-notifications-error')).toBeInTheDocument();
    });

    // Existing orders, entitlements, and Continue Exploring remain healthy and isolated
    expect(screen.getByTestId('dashboard-entitlements-empty')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-orders-empty')).toBeInTheDocument();
    expect(screen.getByTestId('continue-exploring-section')).toBeInTheDocument();
    expect(screen.queryByTestId('dashboard-notifications-unread-count')).not.toBeInTheDocument();

    // Retry Calendar ONLY — orders/entitlements/library/notifications are not re-triggered
    await userEvent.click(screen.getByTestId('dashboard-calendar-retry'));
    await waitFor(() => {
      expect(screen.getByText('Recovered Event')).toBeInTheDocument();
    });
    expect(mockApiClient.getUserOrders).toHaveBeenCalledTimes(1);
    expect(mockApiClient.getUserEntitlements).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('dashboard-saved-error')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-notifications-error')).toBeInTheDocument();

    // Retry Saved Library and Notifications independently
    await userEvent.click(screen.getByTestId('dashboard-saved-retry'));
    await userEvent.click(screen.getByTestId('dashboard-notifications-retry'));

    await waitFor(() => {
      expect(screen.getByText('CBC Resource 1')).toBeInTheDocument();
      expect(screen.getByText('Recovered Notification')).toBeInTheDocument();
    });
    expect(screen.getByTestId('dashboard-notifications-unread-count')).toHaveTextContent('1 unread');
  });

  it('10. preserves existing dashboard test IDs, sections, user-switch isolation, and Design Constitution compliance', async () => {
    let resolveUserALibrary!: (val: ListSavedResourcesResponseDto) => void;
    const userALibraryPromise = new Promise<ListSavedResourcesResponseDto>((resolve) => {
      resolveUserALibrary = resolve;
    });

    const mockApiClient = createBaseMockClient({
      requestEnvelope: vi
        .fn()
        .mockReturnValueOnce(userALibraryPromise)
        .mockResolvedValueOnce({
          data: [makeSavedResource(2, { title: 'User B Saved Scheme' })],
          pagination: { page: 1, pageSize: 4, total: 1, hasMore: false },
        }),
      getPersonalCalendar: vi.fn().mockResolvedValue(makeCalendarView()),
      listNotifications: vi.fn().mockResolvedValue({
        items: [],
        unreadCount: 0,
        pagination: { page: 1, limit: 3, total: 0, totalPages: 1 },
      }),
    });

    const { rerender } = render(
      <AuthProvider
        key="switch-a"
        apiClient={mockApiClient as unknown as BrowserApiClient}
        initialUser={makeUser({ id: USER_A_ID, displayName: 'User A' })}
        skipInitialFetch
      >
        <LearnerDashboardShell
          apiClient={mockApiClient as unknown as BrowserApiClient}
          nowIso="2026-12-03T10:00:00.000Z"
        />
      </AuthProvider>,
    );

    rerender(
      <AuthProvider
        key="switch-b"
        apiClient={mockApiClient as unknown as BrowserApiClient}
        initialUser={makeUser({
          id: USER_B_ID,
          displayName: 'User B',
          email: 'userb@elimupin.ke',
          savedResourceVersionIds: [],
        })}
        skipInitialFetch
      >
        <LearnerDashboardShell
          apiClient={mockApiClient as unknown as BrowserApiClient}
          nowIso="2026-12-03T10:00:00.000Z"
        />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('User B Saved Scheme')).toBeInTheDocument();
    });

    await act(async () => {
      resolveUserALibrary({
        data: [makeSavedResource(1, { id: RESOURCE_1_ID, title: 'User A Stale Resource' })],
        pagination: { page: 1, pageSize: 4, total: 9, hasMore: true },
      });
    });

    expect(screen.queryByText('User A Stale Resource')).not.toBeInTheDocument();
    expect(screen.getByTestId('dashboard-saved-count')).toHaveTextContent('1');
    expect(screen.getByTestId('dashboard-entitlements-count')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-orders-count')).toBeInTheDocument();
    expect(screen.getByTestId('continue-exploring-section')).toBeInTheDocument();

    const filesToCheck = [
      path.join(SRC_ROOT, 'lib/learner/dashboard-overview.ts'),
      path.join(SRC_ROOT, 'components/dashboard/dashboard-overview-sections.tsx'),
      path.join(SRC_ROOT, 'components/dashboard/learner-dashboard-shell.tsx'),
    ];
    for (const filePath of filesToCheck) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(content).not.toMatch(/\brounded-full\b/);
      expect(content).not.toMatch(/\bborder-l-[248]\b/);
      expect(content).not.toMatch(/\.(?:png|jpe?g|webp|avif|gif|bmp|ico)\b/i);
      expect(content).not.toMatch(/--primary(?:-foreground|-hover)?\b/);
      expect(content).not.toContain('--bg-surface-hover');
    }
  });

  it('11. WP-TW2A: renders compact teaching-focus callout with /dashboard/profile and discovery shortcut without altering WP6-1 counts or exposing private fields', async () => {
    const mockApiClient = createBaseMockClient({
      requestEnvelope: vi.fn().mockResolvedValue({
        data: [makeSavedResource(1)],
        pagination: { page: 1, pageSize: 4, total: 3, hasMore: false },
      }),
      getPersonalCalendar: vi.fn().mockResolvedValue(makeCalendarView()),
      listNotifications: vi.fn().mockResolvedValue({
        items: [],
        unreadCount: 0,
        pagination: { page: 1, limit: 3, total: 0, totalPages: 1 },
      }),
    });

    const user = makeUser({
      roles: ['verified_teacher', 'standard_user'],
    });

    const { container } = render(
      <AuthProvider
        apiClient={mockApiClient as unknown as BrowserApiClient}
        initialUser={user}
        skipInitialFetch
      >
        <LearnerDashboardShell
          apiClient={mockApiClient as unknown as BrowserApiClient}
          nowIso="2026-12-03T10:00:00.000Z"
        />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-profile-completeness-callout')).toBeInTheDocument();
    });

    const callout = screen.getByTestId('dashboard-profile-completeness-callout');
    expect(callout).toHaveTextContent('80%');
    expect(
      within(callout).getByRole('link', { name: 'Review Profile Preferences' }),
    ).toHaveAttribute('href', '/dashboard/profile');
    expect(
      within(callout).getByRole('link', { name: 'Browse resources for your subject' }),
    ).toHaveAttribute('href', '/ke/resources?q=Mathematics');

    // WP6-1 counts & WP-TW1 header role preserved intact
    expect(screen.getByTestId('dashboard-account-meta')).toHaveTextContent('Verified Teacher');
    expect(screen.getByTestId('dashboard-saved-count')).toHaveTextContent('3');
    expect(screen.getByRole('link', { name: 'Teacher Profile' })).toHaveAttribute(
      'href',
      '/dashboard/profile',
    );

    // Private phone and TSC number must never leak
    expect(container.textContent).not.toContain('254712345678');
    expect(container.textContent).not.toContain('TSC-100200');
  });
});

