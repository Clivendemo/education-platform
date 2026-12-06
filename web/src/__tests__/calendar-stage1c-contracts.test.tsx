import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockCookiesGet,
  mockCookiesGetAll,
  mockRedirectError,
  mockRedirect,
  mockNotFoundError,
  mockNotFound,
  mockRouterPush,
  mockRouterReplace,
} = vi.hoisted(() => {
  const redirectErr = new Error('NEXT_REDIRECT');
  const notFoundErr = new Error('NEXT_NOT_FOUND');
  return {
    mockCookiesGet: vi.fn(),
    mockCookiesGetAll: vi.fn(),
    mockRedirectError: redirectErr,
    mockRedirect: vi.fn((url: string) => {
      redirectErr.message = `NEXT_REDIRECT:${url}`;
      throw redirectErr;
    }),
    mockNotFoundError: notFoundErr,
    mockNotFound: vi.fn(() => {
      throw notFoundErr;
    }),
    mockRouterPush: vi.fn(),
    mockRouterReplace: vi.fn(),
  };
});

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
    refresh: vi.fn(),
  }),
  usePathname: () => '/dashboard/calendar',
  useSearchParams: () => new URLSearchParams(),
  redirect: mockRedirect,
  notFound: mockNotFound,
}));

import { UserNav } from '@/components/auth/user-nav';
import { CalendarExportPanel } from '@/components/calendar/calendar-export-panel';
import { CalendarPortalShell } from '@/components/calendar/calendar-portal-shell';
import { PersonalCalendarShell } from '@/components/calendar/personal-calendar-shell';
import { PersonalEventModal } from '@/components/calendar/personal-event-modal';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type CalendarContainerDto,
  type CalendarEventItemDto,
  type CalendarEventTypeDto,
  type CalendarExportResponseDto,
  type CalendarViewDto,
  type OfficialCalendarContainerDto,
  type OfficialCalendarResponseDto,
} from '@/lib/api/types';
import { AuthProvider, useAuth } from '@/lib/auth/auth-context';
import { getServerAuthenticatedUser } from '@/lib/auth/server-auth';
import { ThemeProvider } from '@/providers/theme-provider';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '../..');

const OFFICIAL_EVENT_ID = '550e8400-e29b-41d4-a716-446655440201';
const PERSONAL_EVENT_ID = '550e8400-e29b-41d4-a716-446655440202';

const sampleUser: AuthenticatedUserProfile = {
  id: 'usr-cal-1',
  email: 'wanjiku@elimupin.ke',
  displayName: 'Wanjiku Kamau',
  phone: '+254712345678',
  status: 'ACTIVE',
  roles: ['LEARNER'],
  permissions: [],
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
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
};

const sampleEventTypes: CalendarEventTypeDto[] = [
  {
    id: 'et-term',
    name: 'Term Dates',
    slug: 'term-dates',
    description: 'Official school opening and closing dates',
    status: 'ACTIVE',
    displayOrder: 1,
    createdAt: '2026-10-19T00:00:00.000Z',
  },
  {
    id: 'et-study',
    name: 'Study & Revision',
    slug: 'study-revision',
    description: 'Personal teaching and revision reminders',
    status: 'ACTIVE',
    displayOrder: 2,
    createdAt: '2026-10-19T00:00:00.000Z',
  },
];

const sampleOfficialEvent: CalendarEventItemDto = {
  id: OFFICIAL_EVENT_ID,
  calendarId: 'cal-official-ke-2027',
  title: 'Term 1 Opening Date',
  description: 'Official Ministry of Education opening date across Kenya.',
  eventTypeId: 'et-term',
  eventTypeName: 'Term Dates',
  eventTypeSlug: 'term-dates',
  startDate: '2027-01-05',
  endDate: '2027-01-05',
  allDay: true,
  startTime: null,
  endTime: null,
  location: 'National',
  status: 'ACTIVE',
  sourceType: 'OFFICIAL',
  sourceId: null,
  visibility: 'PUBLIC',
  isReadOnly: true,
  calendarName: 'Kenya 2027 Academic Calendar — Senior School',
  academicYear: '2027',
  educationLevelSlug: 'senior-school',
  educationLevelName: 'Senior School',
  createdAt: '2026-10-19T00:00:00.000Z',
  updatedAt: '2026-10-19T00:00:00.000Z',
};

const samplePersonalEvent: CalendarEventItemDto = {
  id: PERSONAL_EVENT_ID,
  calendarId: 'cal-personal-1',
  title: 'Grade 8 Schemes Deadline',
  description: 'Submit Term 1 schemes of work to HOD.',
  eventTypeId: 'et-study',
  eventTypeName: 'Study & Revision',
  eventTypeSlug: 'study-revision',
  startDate: '2027-01-12',
  endDate: '2027-01-12',
  allDay: false,
  startTime: '09:00:00',
  endTime: '11:30:00',
  location: 'Staffroom B',
  status: 'ACTIVE',
  sourceType: 'USER',
  sourceId: null,
  visibility: 'PRIVATE',
  isReadOnly: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const samplePersonalCalendarContainer: CalendarContainerDto = {
  id: 'cal-personal-1',
  name: 'My Term Calendar',
  description: null,
  calendarScope: 'USER',
  academicYear: null,
  countryId: 'country-ke',
  curriculumId: null,
  educationLevelId: null,
  schoolId: null,
  userId: 'usr-cal-1',
  sessionId: null,
  expiresAt: null,
  status: 'ACTIVE',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const sampleCombinedView: CalendarViewDto = {
  calendar: samplePersonalCalendarContainer,
  personalEvents: [samplePersonalEvent],
  officialEvents: [sampleOfficialEvent],
  events: [sampleOfficialEvent, samplePersonalEvent],
};

const sampleContainers: OfficialCalendarContainerDto[] = [
  {
    id: 'cal-official-ke-2027',
    name: 'Kenya 2027 Academic Calendar — Senior School',
    description: null,
    calendarScope: 'OFFICIAL',
    academicYear: '2027',
    countryId: 'country-ke',
    curriculumId: 'curr-cbc',
    curriculumName: 'CBC',
    educationLevelId: 'lvl-senior',
    educationLevelSlug: 'senior-school',
    educationLevelName: 'Senior School',
    schoolId: null,
    userId: null,
    sessionId: null,
    expiresAt: null,
    status: 'ACTIVE',
    createdAt: '2026-10-19T00:00:00.000Z',
    updatedAt: '2026-10-19T00:00:00.000Z',
  },
];

const sampleOfficialCatalog: OfficialCalendarResponseDto = {
  calendar: sampleContainers[0],
  calendars: sampleContainers,
  events: [sampleOfficialEvent],
};

function createMockCalendarApiClient(overrides?: Partial<BrowserApiClient>): BrowserApiClient {
  const client = new BrowserApiClient({ basePath: '/api/v1' });
  client.getCalendarEventTypes = vi.fn(async () => sampleEventTypes);
  client.getOfficialCalendar = vi.fn(async () => sampleOfficialCatalog);
  client.getPersonalCalendar = vi.fn(async () => sampleCombinedView);
  client.getAnonymousCalendarSession = vi.fn(async () => sampleCombinedView);
  client.initAnonymousCalendarSession = vi.fn(async () => ({
    calendar: {
      ...samplePersonalCalendarContainer,
      id: 'cal-anon-1',
      calendarScope: 'ANONYMOUS_SESSION' as const,
      userId: null,
      sessionId: null,
      expiresAt: '2027-02-01T00:00:00.000Z',
    },
  }));
  client.clearAnonymousCalendarSession = vi.fn(async () => ({ success: true }));
  client.createPersonalCalendarEvent = vi.fn(async () => samplePersonalEvent);
  client.updatePersonalCalendarEvent = vi.fn(async () => samplePersonalEvent);
  client.deletePersonalCalendarEvent = vi.fn(async () => ({ success: true }));
  client.createAnonymousCalendarEvent = vi.fn(async () => samplePersonalEvent);
  client.updateAnonymousCalendarEvent = vi.fn(async () => samplePersonalEvent);
  client.deleteAnonymousCalendarEvent = vi.fn(async () => ({ success: true }));
  client.requestCalendarExport = vi.fn(
    async (): Promise<CalendarExportResponseDto> => ({
      exportId: 'exp-1',
      calendarId: 'cal-personal-1',
      exportType: 'PDF',
      status: 'COMPLETED',
      downloadUrl: '/api/v1/calendar/exports/exp-1/download',
      expiresAt: '2099-01-10T12:00:00.000Z',
      eventCount: 2,
    }),
  );
  client.getCalendarExport = vi.fn(
    async (): Promise<CalendarExportResponseDto> => ({
      exportId: 'exp-1',
      calendarId: 'cal-personal-1',
      exportType: 'PDF',
      status: 'COMPLETED',
      downloadUrl: '/api/v1/calendar/exports/exp-1/download',
      expiresAt: '2099-01-10T12:00:00.000Z',
      eventCount: 2,
    }),
  );

  if (overrides) {
    Object.assign(client, overrides);
  }
  return client;
}

describe('ElimuPin Stage 1C — Personal Calendar UI & Routing Contracts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCookiesGet.mockReturnValue(undefined);
    mockCookiesGetAll.mockReturnValue([]);
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.clear();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('validates session on /dashboard/calendar via /api/v1/auth/me (rejecting missing or invalid session_token) and redirects unauthenticated visitors', async () => {
    const { default: DashboardCalendarPage } = await import(
      '@/app/(dashboard)/dashboard/calendar/page'
    );

    // 1. Missing session_token cookie -> immediate null & redirect
    const fetchSpy = vi.fn();
    expect(
      await getServerAuthenticatedUser({ fetchImpl: fetchSpy as unknown as typeof fetch }),
    ).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    await expect(DashboardCalendarPage()).rejects.toThrow(
      'NEXT_REDIRECT:/login?next=%2Fdashboard%2Fcalendar',
    );
    expect(mockRedirect).toHaveBeenCalledWith('/login?next=%2Fdashboard%2Fcalendar');

    // 2. Cookie present, but Fastify /api/v1/auth/me returns 401 -> cookie presence alone MUST NOT grant access
    mockCookiesGet.mockReturnValue({ name: 'session_token', value: 'stale-token' });
    mockCookiesGetAll.mockReturnValue([{ name: 'session_token', value: 'stale-token' }]);
    const rejectedFetch = vi.fn(async () => new Response(null, { status: 401 }));
    vi.stubGlobal('fetch', rejectedFetch);

    expect(
      await getServerAuthenticatedUser({ fetchImpl: rejectedFetch as unknown as typeof fetch }),
    ).toBeNull();
    expect(rejectedFetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/auth/me'),
      expect.objectContaining({
        cache: 'no-store',
        headers: expect.objectContaining({ Cookie: 'session_token=stale-token' }),
      }),
    );

    await expect(DashboardCalendarPage()).rejects.toThrow(
      'NEXT_REDIRECT:/login?next=%2Fdashboard%2Fcalendar',
    );

    // 3. Valid Fastify /api/v1/auth/me response -> renders LearnerDashboardNav + PersonalCalendarShell
    const validFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: { user: sampleUser } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', validFetch);

    const rendered = await DashboardCalendarPage();
    expect(rendered).not.toBeNull();
    const { container } = render(rendered as React.ReactElement);
    const dashNav = screen.getByTestId('learner-dashboard-nav');
    const activeCalendarTab = within(dashNav).getByRole('link', { name: 'My Term Calendar' });
    expect(activeCalendarTab).toHaveAttribute('href', '/dashboard/calendar');
    expect(activeCalendarTab).toHaveAttribute('aria-current', 'page');
    expect(container.querySelector('[data-testid="personal-calendar-shell"]')).not.toBeNull();
  });

  it('enforces Kenya-only guard on /ke/calendar/personal and renders anonymous planner cleanly', async () => {
    const { default: AnonymousPersonalCalendarPage } = await import(
      '@/app/[country]/calendar/personal/page'
    );

    await expect(
      AnonymousPersonalCalendarPage({ params: Promise.resolve({ country: 'ug' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mockNotFound).toHaveBeenCalled();

    const rendered = await AnonymousPersonalCalendarPage({
      params: Promise.resolve({ country: 'KE' }),
    });
    expect(rendered).not.toBeNull();
    const { container } = render(rendered as React.ReactElement);
    expect(container.querySelector('[data-testid="personal-calendar-shell"]')).not.toBeNull();
  });

  it('initializes anonymous session only on 404 (not when active), recovers from 410 expired, handles 409 auth conflict, and renders login/register CTAs', async () => {
    // 1. Existing active anonymous session: GET /calendar/session succeeds -> does NOT call initAnonymousCalendarSession
    const activeClient = createMockCalendarApiClient();
    const { unmount: unmountActive } = render(
      <PersonalCalendarShell
        mode="anonymous"
        country="ke"
        apiClient={activeClient}
        initialNowIso="2027-01-10T09:00:00.000Z"
      />,
    );

    await waitFor(() => {
      const agenda = screen.getByTestId('personal-calendar-agenda');
      expect(within(agenda).getByText('Grade 8 Schemes Deadline')).toBeInTheDocument();
    });
    expect(activeClient.getAnonymousCalendarSession).toHaveBeenCalledTimes(1);
    expect(activeClient.initAnonymousCalendarSession).not.toHaveBeenCalled();

    const cta = screen.getByTestId('anonymous-transfer-cta');
    expect(within(cta).getByRole('link', { name: 'Sign In to Sync' })).toHaveAttribute(
      'href',
      '/login?next=%2Fdashboard%2Fcalendar',
    );
    expect(within(cta).getByRole('link', { name: 'Create Account' })).toHaveAttribute(
      'href',
      '/register?next=%2Fdashboard%2Fcalendar',
    );
    unmountActive();

    // 2. Missing anonymous session (404): initializes once then retrieves view
    let getCalls = 0;
    const missingSessionClient = createMockCalendarApiClient({
      getAnonymousCalendarSession: vi.fn(async () => {
        getCalls += 1;
        if (getCalls === 1) {
          throw new ApiClientError({
            message: 'Not found',
            status: 404,
            code: 'CALENDAR_SESSION_NOT_FOUND',
          });
        }
        return sampleCombinedView;
      }),
    });

    const { unmount: unmountInit } = render(
      <PersonalCalendarShell
        mode="anonymous"
        country="ke"
        apiClient={missingSessionClient}
        initialNowIso="2027-01-10T09:00:00.000Z"
      />,
    );

    await waitFor(() => {
      const agenda = screen.getByTestId('personal-calendar-agenda');
      expect(within(agenda).getByText('Grade 8 Schemes Deadline')).toBeInTheDocument();
    });
    expect(missingSessionClient.initAnonymousCalendarSession).toHaveBeenCalledTimes(1);
    expect(missingSessionClient.getAnonymousCalendarSession).toHaveBeenCalledTimes(2);
    unmountInit();

    // 3. Expired anonymous session (410): clears cookie and offers fresh session CTA
    let expiredState = true;
    const expiredClient = createMockCalendarApiClient({
      getAnonymousCalendarSession: vi.fn(async () => {
        if (expiredState) {
          throw new ApiClientError({
            message: 'Session expired',
            status: 410,
            code: 'CALENDAR_SESSION_EXPIRED',
          });
        }
        return { ...sampleCombinedView, personalEvents: [], events: [sampleOfficialEvent] };
      }),
    });

    const { unmount: unmountExpired } = render(
      <PersonalCalendarShell
        mode="anonymous"
        country="ke"
        apiClient={expiredClient}
        initialNowIso="2027-01-10T09:00:00.000Z"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Guest planning session expired')).toBeInTheDocument();
    });
    expect(expiredClient.clearAnonymousCalendarSession).toHaveBeenCalledTimes(1);

    expiredState = false;
    await userEvent.click(screen.getByRole('button', { name: 'Start New Planning Session' }));
    await waitFor(() => {
      expect(expiredClient.initAnonymousCalendarSession).toHaveBeenCalledTimes(1);
      const agenda = screen.getByTestId('personal-calendar-agenda');
      expect(within(agenda).getByText('Term 1 Opening Date')).toBeInTheDocument();
    });
    unmountExpired();

    // 4. Authenticated conflict (409) on anonymous route -> prompts user to open /dashboard/calendar
    const conflictClient = createMockCalendarApiClient({
      getAnonymousCalendarSession: vi.fn(async () => {
        throw new ApiClientError({
          message: 'Authenticated account active',
          status: 409,
          code: 'AUTHENTICATED_CALENDAR_SESSION_CONFLICT',
        });
      }),
    });

    render(
      <PersonalCalendarShell
        mode="anonymous"
        country="ke"
        apiClient={conflictClient}
        initialNowIso="2027-01-10T09:00:00.000Z"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Signed-in account active')).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Open My Term Calendar' })).toHaveAttribute(
      'href',
      '/dashboard/calendar',
    );
  });

  it('navigates months, applies overlay filters, distinguishes official read-only events from personal events, and handles loading/error/empty states', async () => {
    const client = createMockCalendarApiClient();
    render(
      <PersonalCalendarShell
        mode="authenticated"
        country="ke"
        apiClient={client}
        initialNowIso="2027-01-15T10:00:00.000Z"
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('personal-calendar-month-grid')).toBeInTheDocument();
    });

    expect(screen.getByRole('heading', { level: 2, name: 'January 2027' })).toBeInTheDocument();

    // Official event links to /ke/calendar/[eventId] and exposes ZERO Edit/Delete actions
    const officialItem = screen.getByTestId(`personal-calendar-item-${OFFICIAL_EVENT_ID}`);
    expect(officialItem).toHaveTextContent('Official · Read-only');
    expect(within(officialItem).getByRole('link', { name: /Term 1 Opening Date/i })).toHaveAttribute(
      'href',
      `/ke/calendar/${OFFICIAL_EVENT_ID}`,
    );
    expect(
      within(officialItem).queryByRole('button', { name: /Edit/i }),
    ).not.toBeInTheDocument();
    expect(
      within(officialItem).queryByRole('button', { name: /Delete/i }),
    ).not.toBeInTheDocument();

    // Personal event exposes Edit and Delete buttons
    const personalItem = screen.getByTestId(`personal-calendar-item-${PERSONAL_EVENT_ID}`);
    expect(personalItem).toHaveTextContent('Personal Event');
    expect(
      within(personalItem).getByRole('button', { name: 'Edit Grade 8 Schemes Deadline' }),
    ).toBeInTheDocument();
    expect(
      within(personalItem).getByRole('button', { name: 'Delete Grade 8 Schemes Deadline' }),
    ).toBeInTheDocument();

    // Next month updates heading & query bounds
    await userEvent.click(screen.getByRole('button', { name: /Next month/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'February 2027' })).toBeInTheDocument();
    });
    expect(client.getPersonalCalendar).toHaveBeenLastCalledWith(
      expect.objectContaining({
        country: 'ke',
        startDate: '2027-02-01',
        endDate: '2027-02-28',
      }),
      expect.any(AbortSignal),
    );

    // Filter by level & toggle shared co-curricular
    await userEvent.selectOptions(
      screen.getByLabelText('Education Level (Official Overlay)'),
      'senior-school',
    );
    await userEvent.click(screen.getByLabelText('Include shared co-curricular events'));
    await waitFor(() => {
      expect(client.getPersonalCalendar).toHaveBeenLastCalledWith(
        expect.objectContaining({
          educationLevel: 'senior-school',
          includeShared: false,
        }),
        expect.any(AbortSignal),
      );
    });

    // Empty month state
    (client.getPersonalCalendar as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ...sampleCombinedView,
      personalEvents: [],
      officialEvents: [],
      events: [],
    });
    await userEvent.click(screen.getByRole('button', { name: /Previous month/i }));
    await waitFor(() => {
      expect(screen.getByText('No calendar events in January 2027')).toBeInTheDocument();
    });

    // Error state + Retry
    (client.getPersonalCalendar as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new ApiClientError({
        message: 'Service temporarily unavailable',
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: /Next month/i }));
    await waitFor(() => {
      expect(screen.getByText('Calendar unavailable')).toBeInTheDocument();
      expect(screen.getByText('Service temporarily unavailable')).toBeInTheDocument();
    });

    (client.getPersonalCalendar as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      sampleCombinedView,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      const agenda = screen.getByTestId('personal-calendar-agenda');
      expect(within(agenda).getByText('Grade 8 Schemes Deadline')).toBeInTheDocument();
    });
  });

  it('creates, edits, and deletes personal events with inline confirmation and validation guards', async () => {
    const client = createMockCalendarApiClient();
    render(
      <PersonalCalendarShell
        mode="authenticated"
        country="ke"
        apiClient={client}
        initialNowIso="2027-01-15T10:00:00.000Z"
      />,
    );

    await waitFor(() => {
      const agenda = screen.getByTestId('personal-calendar-agenda');
      expect(within(agenda).getByText('Grade 8 Schemes Deadline')).toBeInTheDocument();
    });

    // Open Create modal and verify client-side validation (empty title + time order)
    await userEvent.click(screen.getByRole('button', { name: 'Add Personal Event' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create Event' }));
    expect(within(dialog).getByText(/Enter a title for this calendar event/i)).toBeInTheDocument();
    expect(client.createPersonalCalendarEvent).not.toHaveBeenCalled();

    // Uncheck all-day and verify time validation
    await userEvent.type(within(dialog).getByLabelText(/Event title/i), 'Mock Assessment Prep');
    await userEvent.click(within(dialog).getByLabelText('All-day event'));
    fireEvent.change(within(dialog).getByLabelText(/Start time/i), {
      target: { value: '14:00' },
    });
    fireEvent.change(within(dialog).getByLabelText(/End time/i), {
      target: { value: '12:00' },
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create Event' }));
    expect(
      within(dialog).getByText(/End time cannot precede start time on the same day/i),
    ).toBeInTheDocument();

    // Fix times and submit valid create payload
    fireEvent.change(within(dialog).getByLabelText(/End time/i), {
      target: { value: '15:30' },
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create Event' }));

    await waitFor(() => {
      expect(client.createPersonalCalendarEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Mock Assessment Prep',
          eventTypeId: 'et-term',
          startDate: '2027-01-01',
          allDay: false,
          startTime: '14:00',
          endTime: '15:30',
        }),
      );
    });

    // Edit existing personal event
    await userEvent.click(
      screen.getByRole('button', { name: 'Edit Grade 8 Schemes Deadline' }),
    );
    const editDialog = screen.getByRole('dialog');
    const titleInput = within(editDialog).getByLabelText(/Event title/i);
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, 'Updated Schemes Deadline');
    await userEvent.click(within(editDialog).getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(client.updatePersonalCalendarEvent).toHaveBeenCalledWith(
        PERSONAL_EVENT_ID,
        expect.objectContaining({
          title: 'Updated Schemes Deadline',
        }),
      );
    });

    // Inline Delete confirmation (no window.confirm)
    await userEvent.click(
      screen.getByRole('button', { name: 'Delete Grade 8 Schemes Deadline' }),
    );
    expect(screen.getByText('Delete this personal event?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));

    await waitFor(() => {
      expect(client.deletePersonalCalendarEvent).toHaveBeenCalledWith(PERSONAL_EVENT_ID);
    });
  });

  it('prevents duplicate submissions and renders backend error notices inside PersonalEventModal', async () => {
    let resolvePending!: () => void;
    const onSubmitCreate = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePending = resolve;
        }),
    );

    const { rerender } = render(
      <PersonalEventModal
        isOpen
        mode="create"
        defaultStartDate="2027-01-10"
        eventTypes={sampleEventTypes}
        isSubmitting={false}
        serverError={null}
        onClose={vi.fn()}
        onSubmitCreate={onSubmitCreate}
        onSubmitEdit={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Event title/i), 'Double Click Guard');
    const submitBtn = within(dialog).getByRole('button', { name: 'Create Event' });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);
    expect(onSubmitCreate).toHaveBeenCalledTimes(1);
    resolvePending();

    rerender(
      <PersonalEventModal
        isOpen
        mode="create"
        defaultStartDate="2027-01-10"
        eventTypes={sampleEventTypes}
        isSubmitting={false}
        serverError="Start time must be before end time."
        onClose={vi.fn()}
        onSubmitCreate={onSubmitCreate}
        onSubmitEdit={vi.fn()}
      />,
    );
    expect(screen.getByText('Could not save event')).toBeInTheDocument();
    expect(screen.getByText('Start time must be before end time.')).toBeInTheDocument();
  });

  it('handles PDF export ready, processing/status-check, expired, and failed states cleanly', async () => {
    const client = createMockCalendarApiClient({
      requestCalendarExport: vi.fn(async (): Promise<CalendarExportResponseDto> => ({
        exportId: 'exp-pending',
        calendarId: 'cal-personal-1',
        exportType: 'PDF' as const,
        status: 'PROCESSING' as CalendarExportResponseDto['status'],
        downloadUrl: '',
        expiresAt: null,
        eventCount: 2,
      })),
      getCalendarExport: vi.fn(async (): Promise<CalendarExportResponseDto> => ({
        exportId: 'exp-pending',
        calendarId: 'cal-personal-1',
        exportType: 'PDF' as const,
        status: 'COMPLETED' as const,
        downloadUrl: '/api/v1/calendar/exports/exp-pending/download',
        expiresAt: '2099-02-01T10:00:00.000Z',
        eventCount: 2,
      })),
    });

    render(
      <CalendarExportPanel
        country="ke"
        activeFilters={{
          country: 'ke',
          startDate: '2027-01-01',
          endDate: '2027-01-31',
          educationLevel: 'senior-school',
          includeShared: true,
        }}
        monthLabel="January 2027"
        apiClient={client}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Generate PDF' }));

    await waitFor(() => {
      expect(screen.getByTestId('calendar-export-processing')).toBeInTheDocument();
    });
    expect(client.requestCalendarExport).toHaveBeenCalledWith(
      expect.objectContaining({
        format: 'PDF',
        country: 'ke',
        startDate: '2027-01-01',
        endDate: '2027-01-31',
        educationLevel: 'senior-school',
        includeShared: true,
      }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Check Export Status' }));
    await waitFor(() => {
      expect(screen.getByTestId('calendar-export-ready')).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Download PDF' })).toHaveAttribute(
      'href',
      '/api/v1/calendar/exports/exp-pending/download',
    );

    // Expired export warning
    (client.getCalendarExport as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new ApiClientError({
        message: 'Expired',
        status: 410,
        code: 'CALENDAR_SESSION_EXPIRED',
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Refresh Link' }));
    await waitFor(() => {
      expect(screen.getByText('PDF export expired')).toBeInTheDocument();
    });

    // Failed export notice
    (client.requestCalendarExport as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      exportId: 'exp-fail',
      calendarId: 'cal-personal-1',
      exportType: 'PDF',
      status: 'FAILED',
      downloadUrl: '',
      expiresAt: null,
      eventCount: 0,
    });
    await userEvent.click(screen.getByRole('button', { name: 'Generate PDF' }));
    await waitFor(() => {
      expect(screen.getByText('PDF export failed')).toBeInTheDocument();
    });
  });

  it('displays and dismisses Stage 1B AuthProvider calendarTransferFeedback inside PersonalCalendarShell', async () => {
    const authClient = createMockCalendarApiClient();
    authClient.request = vi.fn(async (reqPath: string) => {
      if (reqPath === '/auth/login' || reqPath === '/auth/me') {
        return { user: sampleUser } as never;
      }
      throw new Error(`Unexpected request path: ${reqPath}`);
    });
    authClient.transferAnonymousCalendarSession = vi.fn(async () => ({
      transferredCalendarId: 'cal-transferred-1',
      eventCount: 3,
    }));

    function LoginTrigger() {
      const { login } = useAuth();
      return (
        <button
          type="button"
          onClick={() => void login({ email: sampleUser.email, password: 'Password123!' })}
        >
          Trigger Login
        </button>
      );
    }

    function LoginAndCalendarHarness() {
      const [showCalendar, setShowCalendar] = React.useState(false);
      return (
        <AuthProvider apiClient={authClient} initialUser={null} skipInitialFetch>
          <button type="button" onClick={() => setShowCalendar(true)}>
            Open Calendar
          </button>
          <LoginTrigger />
          {showCalendar ? (
            <PersonalCalendarShell
              mode="authenticated"
              country="ke"
              apiClient={authClient}
              initialNowIso="2027-01-15T10:00:00.000Z"
            />
          ) : null}
        </AuthProvider>
      );
    }

    render(<LoginAndCalendarHarness />);
    await userEvent.click(screen.getByRole('button', { name: 'Trigger Login' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open Calendar' }));

    await waitFor(() => {
      expect(screen.getByTestId('calendar-transfer-feedback-banner')).toBeInTheDocument();
    });
    expect(screen.getByTestId('calendar-transfer-feedback-banner')).toHaveTextContent(
      'Transferred 3 personal calendar events to your account.',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('calendar-transfer-feedback-banner')).not.toBeInTheDocument();
  });

  it('updates navigation links across UserNav, LearnerDashboardNav, SiteHeader, SiteFooter, and CalendarPortalShell without Design Constitution violations', async () => {
    const authClient = createMockCalendarApiClient();

    // Guest navigation checks
    const { rerender } = render(
      <ThemeProvider>
        <AuthProvider key="guest" apiClient={authClient} initialUser={null} skipInitialFetch>
          <SiteHeader />
          <CalendarPortalShell
            country="ke"
            initialData={sampleOfficialCatalog}
            eventTypes={sampleEventTypes}
            educationLevels={[{ slug: 'senior-school', name: 'Senior School' }]}
            availableYears={['2027']}
            academicYear="2027"
            selectedMonth=""
            selectedLevel=""
            selectedEventType=""
            includeShared
            viewMode="list"
          />
          <SiteFooter />
        </AuthProvider>
      </ThemeProvider>,
    );

    expect(
      screen.getAllByRole('link', { name: 'Personal Calendar' })[0],
    ).toHaveAttribute('href', '/ke/calendar/personal');
    await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));
    const guestMobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    expect(within(guestMobileNav).getByRole('link', { name: 'Personal Calendar' })).toHaveAttribute(
      'href',
      '/ke/calendar/personal',
    );

    // Authenticated navigation checks
    rerender(
      <ThemeProvider>
        <AuthProvider
          key="authed"
          apiClient={authClient}
          initialUser={sampleUser}
          skipInitialFetch
        >
          <SiteHeader />
          <LearnerDashboardNav activeSection="calendar" />
          <UserNav />
          <CalendarPortalShell
            country="ke"
            initialData={sampleOfficialCatalog}
            eventTypes={sampleEventTypes}
            educationLevels={[{ slug: 'senior-school', name: 'Senior School' }]}
            availableYears={['2027']}
            academicYear="2027"
            selectedMonth=""
            selectedLevel=""
            selectedEventType=""
            includeShared
            viewMode="list"
          />
          <SiteFooter />
        </AuthProvider>
      </ThemeProvider>,
    );

    // UserNav menu item points to /dashboard/calendar (NOT /#calendar)
    const menuTriggers = screen.getAllByRole('button', { name: /Account menu for Wanjiku Kamau/i });
    await userEvent.click(menuTriggers[0]);
    const menu = screen.getByRole('menu', { name: 'Account actions' });
    expect(within(menu).getByRole('menuitem', { name: 'My Term Calendar' })).toHaveAttribute(
      'href',
      '/dashboard/calendar',
    );

    const dashNav = screen.getByTestId('learner-dashboard-nav');
    expect(within(dashNav).getByRole('link', { name: 'My Term Calendar' })).toHaveAttribute(
      'href',
      '/dashboard/calendar',
    );

    // Portal shell CTA points to /dashboard/calendar when authenticated
    expect(screen.getByRole('link', { name: 'Personal Calendar' })).toHaveAttribute(
      'href',
      '/dashboard/calendar',
    );

    // Static code hygiene & security audit on Stage 1C modules
    const stage1cFiles = [
      'src/lib/auth/server-auth.ts',
      'src/app/(dashboard)/dashboard/calendar/page.tsx',
      'src/app/[country]/calendar/personal/page.tsx',
      'src/components/calendar/personal-calendar-shell.tsx',
      'src/components/calendar/personal-event-modal.tsx',
      'src/components/calendar/calendar-export-panel.tsx',
    ];
    for (const relPath of stage1cFiles) {
      const source = fs.readFileSync(path.join(WEB_ROOT, relPath), 'utf8');
      expect(source).not.toContain('rounded-full');
      expect(source).not.toMatch(/\bborder-l-[248]\b/);
      expect(source).not.toContain('dangerouslySetInnerHTML');
      expect(source).not.toContain('x-calendar-session');
      expect(source).not.toContain('localStorage');
      expect(source).not.toContain('sessionStorage');
      expect(source).not.toContain('document.cookie');
    }
  });

  it('WP3-2: transitions anonymous calendar shell into sessionExpired recovery on 410 during create, edit, and delete mutations without generic error notices', async () => {
    const expiredErr = () =>
      new ApiClientError({
        message: 'The anonymous calendar session has expired',
        status: 410,
        code: 'CALENDAR_SESSION_EXPIRED',
      });

    // 1. Create event -> 410
    const createClient = createMockCalendarApiClient({
      createAnonymousCalendarEvent: vi.fn(async () => {
        throw expiredErr();
      }),
    });
    const { unmount: unmountCreate } = render(
      <PersonalCalendarShell
        mode="anonymous"
        country="ke"
        apiClient={createClient}
        initialNowIso="2027-01-15T10:00:00.000Z"
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('personal-calendar-agenda')).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole('button', { name: 'Add Personal Event' }));
    const createDialog = screen.getByRole('dialog');
    await userEvent.type(within(createDialog).getByLabelText(/Event title/i), 'Expired Create');
    await userEvent.click(within(createDialog).getByRole('button', { name: 'Create Event' }));

    await waitFor(() => {
      expect(screen.getByText('Guest planning session expired')).toBeInTheDocument();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Could not save event')).not.toBeInTheDocument();
    expect(createClient.clearAnonymousCalendarSession).toHaveBeenCalledTimes(1);
    unmountCreate();

    // 2. Edit event -> 410
    const editClient = createMockCalendarApiClient({
      updateAnonymousCalendarEvent: vi.fn(async () => {
        throw expiredErr();
      }),
    });
    const { unmount: unmountEdit } = render(
      <PersonalCalendarShell
        mode="anonymous"
        country="ke"
        apiClient={editClient}
        initialNowIso="2027-01-15T10:00:00.000Z"
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('personal-calendar-agenda')).toBeInTheDocument();
    });

    await userEvent.click(
      screen.getByRole('button', { name: 'Edit Grade 8 Schemes Deadline' }),
    );
    const editDialog = screen.getByRole('dialog');
    await userEvent.click(within(editDialog).getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(screen.getByText('Guest planning session expired')).toBeInTheDocument();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Could not save event')).not.toBeInTheDocument();
    expect(editClient.clearAnonymousCalendarSession).toHaveBeenCalledTimes(1);
    unmountEdit();

    // 3. Delete event -> 410
    const deleteClient = createMockCalendarApiClient({
      deleteAnonymousCalendarEvent: vi.fn(async () => {
        throw expiredErr();
      }),
    });
    render(
      <PersonalCalendarShell
        mode="anonymous"
        country="ke"
        apiClient={deleteClient}
        initialNowIso="2027-01-15T10:00:00.000Z"
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('personal-calendar-agenda')).toBeInTheDocument();
    });

    await userEvent.click(
      screen.getByRole('button', { name: 'Delete Grade 8 Schemes Deadline' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));

    await waitFor(() => {
      expect(screen.getByText('Guest planning session expired')).toBeInTheDocument();
    });
    expect(screen.queryByText('Could not delete event')).not.toBeInTheDocument();
    expect(screen.queryByText('Delete this personal event?')).not.toBeInTheDocument();
    expect(deleteClient.clearAnonymousCalendarSession).toHaveBeenCalledTimes(1);
  });

  it('WP3-3: clears stale cookie before fresh-session init, handles failed initial cleanup with bounded single retry, guards duplicate clicks, and surfaces errors cleanly', async () => {
    let getCalls = 0;
    let clearCalls = 0;
    let initCalls = 0;
    const client = createMockCalendarApiClient({
      getAnonymousCalendarSession: vi.fn(async () => {
        getCalls += 1;
        if (getCalls === 1) {
          throw new ApiClientError({
            message: 'Session expired',
            status: 410,
            code: 'CALENDAR_SESSION_EXPIRED',
          });
        }
        return { ...sampleCombinedView, personalEvents: [], events: [sampleOfficialEvent] };
      }),
      clearAnonymousCalendarSession: vi.fn(async () => {
        clearCalls += 1;
        // 1st call (during initial 410 load) fails; 2nd call (during fresh recovery) fails;
        // 3rd call (before bounded retry) succeeds
        if (clearCalls <= 2) {
          throw new Error('Transient cookie clear failure');
        }
        return { success: true };
      }),
      initAnonymousCalendarSession: vi.fn(async () => {
        initCalls += 1;
        if (initCalls === 1) {
          throw new ApiClientError({
            message: 'Still expired',
            status: 410,
            code: 'CALENDAR_SESSION_EXPIRED',
          });
        }
        return {
          calendar: {
            ...samplePersonalCalendarContainer,
            id: 'cal-anon-fresh',
            calendarScope: 'ANONYMOUS_SESSION' as const,
            userId: null,
            sessionId: null,
            expiresAt: '2027-02-01T00:00:00.000Z',
          },
        };
      }),
    });

    const { unmount } = render(
      <PersonalCalendarShell
        mode="anonymous"
        country="ke"
        apiClient={client}
        initialNowIso="2027-01-15T10:00:00.000Z"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Guest planning session expired')).toBeInTheDocument();
    });
    expect(client.clearAnonymousCalendarSession).toHaveBeenCalledTimes(1);

    // Rapid double-click must only execute one fresh-session recovery workflow
    const startBtn = screen.getByRole('button', { name: 'Start New Planning Session' });
    fireEvent.click(startBtn);
    fireEvent.click(startBtn);

    await waitFor(() => {
      expect(screen.getByTestId('personal-calendar-agenda')).toBeInTheDocument();
    });
    expect(client.clearAnonymousCalendarSession).toHaveBeenCalledTimes(3);
    expect(client.initAnonymousCalendarSession).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Calendar unavailable')).not.toBeInTheDocument();
    unmount();

    // Persistent failure after single bounded retry -> displays meaningful error without looping
    const hardFailClient = createMockCalendarApiClient({
      getAnonymousCalendarSession: vi.fn(async () => {
        throw new ApiClientError({
          message: 'Session expired',
          status: 410,
          code: 'CALENDAR_SESSION_EXPIRED',
        });
      }),
      initAnonymousCalendarSession: vi.fn(async () => {
        throw new ApiClientError({
          message: 'Session expired',
          status: 410,
          code: 'CALENDAR_SESSION_EXPIRED',
        });
      }),
    });

    render(
      <PersonalCalendarShell
        mode="anonymous"
        country="ke"
        apiClient={hardFailClient}
        initialNowIso="2027-01-15T10:00:00.000Z"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Guest planning session expired')).toBeInTheDocument();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Start New Planning Session' }));

    await waitFor(() => {
      expect(screen.getByText('Calendar unavailable')).toBeInTheDocument();
    });
    expect(
      screen.getByText(/previous guest calendar session could not be cleared/i),
    ).toBeInTheDocument();
    expect(hardFailClient.initAnonymousCalendarSession).toHaveBeenCalledTimes(2);
  });

  it('WP3-4: triggers guest-session recovery on export POST/GET CALENDAR_SESSION_EXPIRED while keeping export-link expiry distinct', async () => {
    // 1. POST /calendar/export returning CALENDAR_SESSION_EXPIRED triggers shell recovery
    const postExpiredClient = createMockCalendarApiClient({
      requestCalendarExport: vi.fn(async () => {
        throw new ApiClientError({
          message: 'The anonymous calendar session has expired',
          status: 410,
          code: 'CALENDAR_SESSION_EXPIRED',
        });
      }),
    });
    const { unmount: unmountPost } = render(
      <PersonalCalendarShell
        mode="anonymous"
        country="ke"
        apiClient={postExpiredClient}
        initialNowIso="2027-01-15T10:00:00.000Z"
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('calendar-export-panel')).toBeInTheDocument();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Generate PDF' }));
    await waitFor(() => {
      expect(screen.getByText('Guest planning session expired')).toBeInTheDocument();
    });
    expect(postExpiredClient.clearAnonymousCalendarSession).toHaveBeenCalledTimes(1);
    unmountPost();

    // 2. GET /calendar/export/:id distinguishes CALENDAR_EXPORT_EXPIRED (export-link warning) from CALENDAR_SESSION_EXPIRED (guest recovery)
    let refreshAttempt = 0;
    const getClient = createMockCalendarApiClient({
      getCalendarExport: vi.fn(async () => {
        refreshAttempt += 1;
        if (refreshAttempt === 1) {
          throw new ApiClientError({
            message: 'This calendar export has expired',
            status: 410,
            code: 'CALENDAR_EXPORT_EXPIRED',
          });
        }
        throw new ApiClientError({
          message: 'The anonymous calendar session has expired',
          status: 410,
          code: 'CALENDAR_SESSION_EXPIRED',
        });
      }),
    });

    render(
      <PersonalCalendarShell
        mode="anonymous"
        country="ke"
        apiClient={getClient}
        initialNowIso="2027-01-15T10:00:00.000Z"
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('calendar-export-panel')).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole('button', { name: 'Generate PDF' }));
    await waitFor(() => {
      expect(screen.getByTestId('calendar-export-ready')).toBeInTheDocument();
    });

    // First Refresh Link -> CALENDAR_EXPORT_EXPIRED -> shows export-link expiry notice, does NOT expire guest session
    await userEvent.click(screen.getByRole('button', { name: 'Refresh Link' }));
    await waitFor(() => {
      expect(screen.getByText('PDF export expired')).toBeInTheDocument();
    });
    expect(
      screen.getByText('This PDF export link has expired. Generate a fresh PDF export below.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Guest planning session expired')).not.toBeInTheDocument();
    expect(getClient.clearAnonymousCalendarSession).not.toHaveBeenCalled();

    // Re-generate PDF, then Refresh Link hits CALENDAR_SESSION_EXPIRED -> triggers guest-session recovery
    await userEvent.click(screen.getByRole('button', { name: 'Generate PDF' }));
    await waitFor(() => {
      expect(screen.getByTestId('calendar-export-ready')).toBeInTheDocument();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh Link' }));
    await waitFor(() => {
      expect(screen.getByText('Guest planning session expired')).toBeInTheDocument();
    });
    expect(getClient.clearAnonymousCalendarSession).toHaveBeenCalledTimes(1);
  });
});
