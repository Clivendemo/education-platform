import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserApiClient } from '@/lib/api/browser-client';
import {
  CSRF_REQUEST_HEADER_NAME,
  CsrfManager,
  isSessionMutatingRoute,
  SESSION_MUTATING_ROUTES,
} from '@/lib/api/csrf-manager';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type CalendarEventItemDto,
  type CalendarExportResponseDto,
  type CalendarViewDto,
} from '@/lib/api/types';
import {
  AuthProvider,
  CALENDAR_TRANSFER_FEEDBACK_STORAGE_KEY,
  useAuth,
} from '@/lib/auth/auth-context';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '../..');

const SAMPLE_EVENT_ID = '550e8400-e29b-41d4-a716-446655440201';
const SAMPLE_EVENT_TYPE_ID = '550e8400-e29b-41d4-a716-446655440202';
const SAMPLE_EXPORT_ID = '550e8400-e29b-41d4-a716-446655440203';

const sampleTeacherUser: AuthenticatedUserProfile = {
  id: '550e8400-e29b-41d4-a716-446655440999',
  email: 'mwalimu@elimupin.ke',
  displayName: 'Mwalimu Otieno',
  phone: '+254712345678',
  status: 'ACTIVE',
  roles: ['standard_user'],
  permissions: ['calendar:write'],
  savedResourceVersionIds: [],
  school: null,
  profileData: {
    curriculum: 'CBC',
    selfDeclaredGrades: ['grade-7'],
    selfDeclaredSubjects: ['mathematics'],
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

const sampleCalendarView: CalendarViewDto = {
  calendar: {
    id: 'cal-personal-1',
    name: 'Personal Term Calendar',
    description: null,
    calendarScope: 'USER',
    academicYear: '2027',
    countryId: null,
    curriculumId: null,
    educationLevelId: null,
    schoolId: null,
    userId: sampleTeacherUser.id,
    sessionId: null,
    status: 'ACTIVE',
    expiresAt: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  },
  officialEvents: [],
  personalEvents: [
    {
      id: SAMPLE_EVENT_ID,
      calendarId: 'cal-personal-1',
      eventTypeId: SAMPLE_EVENT_TYPE_ID,
      eventTypeName: 'Assessment',
      eventTypeSlug: 'assessment',
      title: 'Grade 7 Mid-Term CAT',
      description: 'Mathematics internal assessment.',
      startDate: '2027-02-18',
      endDate: '2027-02-18',
      startTime: '08:30:00',
      endTime: '10:00:00',
      allDay: false,
      location: 'Room 4B',
      sourceType: 'USER',
      sourceId: null,
      visibility: 'PRIVATE',
      status: 'ACTIVE',
      isReadOnly: false,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    },
  ],
  events: [],
};
sampleCalendarView.events = [...sampleCalendarView.personalEvents];

const sampleExportResult: CalendarExportResponseDto = {
  exportId: SAMPLE_EXPORT_ID,
  calendarId: 'cal-personal-1',
  exportType: 'PDF',
  status: 'COMPLETED',
  downloadUrl: 'https://r2.elimupin.test/exports/term-calendar.pdf',
  expiresAt: '2026-11-29T12:00:00.000Z',
  eventCount: 4,
};

function makeJsonResponse(payload: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  });
}

describe('ElimuPin Stage 1B: Frontend Calendar API Integration & Transfer Feedback', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  describe('BrowserApiClient Calendar & Export Contracts', () => {
    it('supports combined, anonymous-session, personal, and export endpoints with CSRF headers and Kenya filters', async () => {
      const recordedCalls: Array<{
        url: string;
        method: string;
        headers: Record<string, string>;
        credentials: RequestCredentials | undefined;
        body: unknown;
      }> = [];

      let csrfCount = 0;
      const mockFetch: typeof fetch = vi.fn(async (input, init) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        const headers = (init?.headers ?? {}) as Record<string, string>;
        const parsedBody =
          typeof init?.body === 'string' && init.body.length > 0
            ? JSON.parse(init.body)
            : undefined;

        recordedCalls.push({
          url,
          method,
          headers,
          credentials: init?.credentials,
          body: parsedBody,
        });

        if (url.endsWith('/auth/csrf')) {
          csrfCount += 1;
          return makeJsonResponse({
            data: { csrfToken: `csrf-tok-${csrfCount}`, expiresInSeconds: 3600 },
          });
        }

        if (url.startsWith('/api/v1/calendar?') || url === '/api/v1/calendar') {
          return makeJsonResponse({ data: sampleCalendarView });
        }

        if (url === '/api/v1/calendar/session' && method === 'POST') {
          return makeJsonResponse(
            {
              data: {
                calendar: { ...sampleCalendarView.calendar, calendarScope: 'ANONYMOUS_SESSION' },
                sessionId: 'anon-sess-uuid',
              },
            },
            200,
            { 'x-csrf-token': 'csrf-rotated-after-init' },
          );
        }

        if (url.startsWith('/api/v1/calendar/session') && method === 'GET') {
          return makeJsonResponse({
            data: {
              ...sampleCalendarView,
              calendar: { ...sampleCalendarView.calendar, calendarScope: 'ANONYMOUS_SESSION' },
            },
          });
        }

        if (url === '/api/v1/calendar/session' && method === 'DELETE') {
          return makeJsonResponse(
            { data: { success: true } },
            200,
            { 'x-csrf-token': 'csrf-rotated-after-delete' },
          );
        }

        if (url === '/api/v1/calendar/session/events' && method === 'POST') {
          return makeJsonResponse(
            { data: sampleCalendarView.personalEvents[0] },
            201,
            { 'x-csrf-token': 'csrf-rotated-after-anon-create' },
          );
        }

        if (url === `/api/v1/calendar/session/events/${SAMPLE_EVENT_ID}` && method === 'PATCH') {
          return makeJsonResponse({
            data: { ...sampleCalendarView.personalEvents[0], title: 'Updated Guest Event' },
          });
        }

        if (url === `/api/v1/calendar/session/events/${SAMPLE_EVENT_ID}` && method === 'DELETE') {
          return makeJsonResponse({ data: { success: true } });
        }

        if (url === '/api/v1/calendar/session/transfer' && method === 'POST') {
          return makeJsonResponse(
            { data: { transferredCalendarId: 'cal-personal-1', eventCount: 2 } },
            200,
            { 'x-csrf-token': 'csrf-rotated-after-transfer' },
          );
        }

        if (url.startsWith('/api/v1/me/calendar') && method === 'GET') {
          return makeJsonResponse({ data: sampleCalendarView });
        }

        if (url === '/api/v1/me/calendar/events' && method === 'POST') {
          return makeJsonResponse({ data: sampleCalendarView.personalEvents[0] }, 201);
        }

        if (url === `/api/v1/me/calendar/events/${SAMPLE_EVENT_ID}` && method === 'PATCH') {
          return makeJsonResponse({
            data: { ...sampleCalendarView.personalEvents[0], title: 'Updated Personal Event' },
          });
        }

        if (url === `/api/v1/me/calendar/events/${SAMPLE_EVENT_ID}` && method === 'DELETE') {
          return makeJsonResponse({ data: { success: true } });
        }

        if (url === '/api/v1/calendar/export' && method === 'POST') {
          return makeJsonResponse({ data: sampleExportResult });
        }

        if (url === `/api/v1/calendar/export/${SAMPLE_EXPORT_ID}` && method === 'GET') {
          return makeJsonResponse({ data: sampleExportResult });
        }

        return makeJsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
      });

      const csrf = new CsrfManager({ fetchImpl: mockFetch, channelFactory: () => null });
      const client = new BrowserApiClient({
        basePath: '/api/v1',
        csrfManager: csrf,
        fetchImpl: mockFetch,
      });

      const combined = await client.getCombinedCalendar({
        country: 'ke',
        academicYear: '2027',
        educationLevel: 'junior-school',
        eventType: 'assessment',
        startDate: '2027-02-01',
        endDate: '2027-02-28',
        includeShared: true,
      });
      expect(combined.calendar.id).toBe('cal-personal-1');

      const sessionInit = await client.initAnonymousCalendarSession();
      expect(sessionInit.calendar.calendarScope).toBe('ANONYMOUS_SESSION');
      expect(sessionInit.sessionId).toBe('anon-sess-uuid');

      const anonView = await client.getAnonymousCalendarSession({
        country: 'ke',
        includeShared: false,
      });
      expect(anonView.calendar.calendarScope).toBe('ANONYMOUS_SESSION');

      const createdAnon: CalendarEventItemDto = await client.createAnonymousCalendarEvent({
        eventTypeId: SAMPLE_EVENT_TYPE_ID,
        title: 'Guest Revision Slot',
        startDate: '2027-02-18',
        startTime: '08:30',
        endTime: '10:00',
        allDay: false,
      });
      expect(createdAnon.id).toBe(SAMPLE_EVENT_ID);

      const updatedAnon = await client.updateAnonymousCalendarEvent(SAMPLE_EVENT_ID, {
        title: 'Updated Guest Event',
      });
      expect(updatedAnon.title).toBe('Updated Guest Event');

      const deletedAnon = await client.deleteAnonymousCalendarEvent(SAMPLE_EVENT_ID);
      expect(deletedAnon.success).toBe(true);

      const transferred = await client.transferAnonymousCalendarSession();
      expect(transferred).toEqual({
        transferredCalendarId: 'cal-personal-1',
        eventCount: 2,
      });

      const cleared = await client.clearAnonymousCalendarSession();
      expect(cleared.success).toBe(true);

      const personalView = await client.getPersonalCalendar({
        country: 'ke',
        academicYear: '2027',
        educationLevel: 'senior-school',
        includeShared: true,
      });
      expect(personalView.personalEvents).toHaveLength(1);

      const createdPersonal = await client.createPersonalCalendarEvent({
        eventTypeId: SAMPLE_EVENT_TYPE_ID,
        title: 'Personal Lesson Prep',
        startDate: '2027-03-01',
        allDay: true,
      });
      expect(createdPersonal.id).toBe(SAMPLE_EVENT_ID);

      const updatedPersonal = await client.updatePersonalCalendarEvent(SAMPLE_EVENT_ID, {
        title: 'Updated Personal Event',
        status: 'ACTIVE',
      });
      expect(updatedPersonal.title).toBe('Updated Personal Event');

      const deletedPersonal = await client.deletePersonalCalendarEvent(SAMPLE_EVENT_ID);
      expect(deletedPersonal.success).toBe(true);

      const exportCreated = await client.requestCalendarExport({
        title: 'Term 1 Kenya Schedule',
        country: 'ke',
        academicYear: '2027',
        educationLevel: 'senior-school',
        eventType: 'term-dates',
        includeShared: true,
        startDate: '2027-01-01',
        endDate: '2027-04-30',
      });
      expect(exportCreated.exportId).toBe(SAMPLE_EXPORT_ID);
      expect(exportCreated.eventCount).toBe(4);

      const exportStatus = await client.getCalendarExport(SAMPLE_EXPORT_ID);
      expect(exportStatus.status).toBe('COMPLETED');
      expect(exportStatus.downloadUrl).toBe('https://r2.elimupin.test/exports/term-calendar.pdf');

      const apiCalls = recordedCalls.filter((call) => !call.url.endsWith('/auth/csrf'));
      expect(apiCalls.map((c) => `${c.method} ${c.url.split('?')[0]}`)).toEqual([
        'GET /api/v1/calendar',
        'POST /api/v1/calendar/session',
        'GET /api/v1/calendar/session',
        'POST /api/v1/calendar/session/events',
        `PATCH /api/v1/calendar/session/events/${SAMPLE_EVENT_ID}`,
        `DELETE /api/v1/calendar/session/events/${SAMPLE_EVENT_ID}`,
        'POST /api/v1/calendar/session/transfer',
        'DELETE /api/v1/calendar/session',
        'GET /api/v1/me/calendar',
        'POST /api/v1/me/calendar/events',
        `PATCH /api/v1/me/calendar/events/${SAMPLE_EVENT_ID}`,
        `DELETE /api/v1/me/calendar/events/${SAMPLE_EVENT_ID}`,
        'POST /api/v1/calendar/export',
        `GET /api/v1/calendar/export/${SAMPLE_EXPORT_ID}`,
      ]);

      const combinedCall = apiCalls.find((c) => c.method === 'GET' && c.url.startsWith('/api/v1/calendar?'));
      expect(combinedCall?.url).toContain('country=ke');
      expect(combinedCall?.url).toContain('academicYear=2027');
      expect(combinedCall?.url).toContain('educationLevel=junior-school');
      expect(combinedCall?.url).toContain('eventType=assessment');
      expect(combinedCall?.url).toContain('includeShared=true');

      const exportCall = apiCalls.find((c) => c.url === '/api/v1/calendar/export');
      expect(exportCall?.body).toEqual({
        format: 'PDF',
        title: 'Term 1 Kenya Schedule',
        country: 'ke',
        academicYear: '2027',
        educationLevel: 'senior-school',
        eventType: 'term-dates',
        includeShared: true,
        startDate: '2027-01-01',
        endDate: '2027-04-30',
      });

      // Security checks: credentials include, CSRF token on all unsafe requests, zero x-calendar-session header, zero JS storage of sessionId
      for (const call of apiCalls) {
        expect(call.credentials).toBe('include');
        const headerKeysLower = Object.keys(call.headers).map((k) => k.toLowerCase());
        expect(headerKeysLower).not.toContain('x-calendar-session');
        if (call.method !== 'GET') {
          expect(call.headers[CSRF_REQUEST_HEADER_NAME]).toBeTruthy();
        }
      }

      expect(window.localStorage.length).toBe(0);
      expect(window.sessionStorage.length).toBe(0);
      expect(document.cookie).not.toContain('calendar_session');
    });

    it('surfaces 409 AUTHENTICATED_CALENDAR_SESSION_CONFLICT without silent cross-endpoint redirection and retries once on CSRF mismatch', async () => {
      let exportAttempts = 0;
      const mockFetch: typeof fetch = vi.fn(async (input, init) => {
        const url = String(input);
        const headers = (init?.headers ?? {}) as Record<string, string>;

        if (url.endsWith('/auth/csrf')) {
          return makeJsonResponse({
            data: {
              csrfToken: exportAttempts === 0 ? 'stale-token' : 'fresh-token',
              expiresInSeconds: 3600,
            },
          });
        }

        if (url === '/api/v1/calendar/session' && (init?.method ?? 'GET') === 'GET') {
          return makeJsonResponse(
            {
              error: {
                code: 'AUTHENTICATED_CALENDAR_SESSION_CONFLICT',
                message: 'Authenticated users must use /me/calendar.',
              },
            },
            409,
          );
        }

        if (url === '/api/v1/calendar/export') {
          exportAttempts += 1;
          if (headers[CSRF_REQUEST_HEADER_NAME] === 'stale-token') {
            return makeJsonResponse(
              { error: { code: 'CSRF_TOKEN_INVALID', message: 'Invalid CSRF token.' } },
              403,
            );
          }
          return makeJsonResponse({ data: sampleExportResult });
        }

        return makeJsonResponse({ error: { code: 'NOT_FOUND' } }, 404);
      });

      const csrf = new CsrfManager({ fetchImpl: mockFetch, channelFactory: () => null });
      const client = new BrowserApiClient({
        basePath: '/api/v1',
        csrfManager: csrf,
        fetchImpl: mockFetch,
      });

      await expect(client.getAnonymousCalendarSession()).rejects.toMatchObject({
        status: 409,
        code: 'AUTHENTICATED_CALENDAR_SESSION_CONFLICT',
      } satisfies Partial<ApiClientError>);

      const exported = await client.requestCalendarExport({ country: 'ke' });
      expect(exported.exportId).toBe(SAMPLE_EXPORT_ID);
      expect(exportAttempts).toBe(2);
    });

    it('keeps SESSION_MUTATING_ROUTES aligned with backend CSRF rotation (9 routes; /calendar/export excluded)', () => {
      expect(SESSION_MUTATING_ROUTES).toHaveLength(9);
      expect(isSessionMutatingRoute('POST', '/api/v1/calendar/export')).toBe(false);
      expect(isSessionMutatingRoute('POST', '/api/v1/calendar/session')).toBe(true);
      expect(isSessionMutatingRoute('DELETE', '/api/v1/calendar/session')).toBe(true);
      expect(isSessionMutatingRoute('POST', '/api/v1/calendar/session/events')).toBe(true);
      expect(isSessionMutatingRoute('POST', '/api/v1/calendar/session/transfer')).toBe(true);
    });

    it('contains zero x-calendar-session header writes or calendar_session JS persistence in Stage 1B modules', () => {
      const files = [
        'src/lib/api/types.ts',
        'src/lib/api/browser-client.ts',
        'src/lib/api/csrf-manager.ts',
        'src/lib/auth/auth-context.tsx',
      ];
      for (const relPath of files) {
        const source = fs.readFileSync(path.join(WEB_ROOT, relPath), 'utf8');
        expect(source).not.toContain('x-calendar-session');
        expect(source).not.toContain('document.cookie');
      }
    });
  });

  describe('AuthProvider Post-Login / Post-Registration Transfer Feedback', () => {
    function AuthFeedbackHarness() {
      const {
        user,
        lastCalendarTransfer,
        calendarTransferFeedback,
        dismissCalendarTransferFeedback,
        login,
        register,
        logout,
      } = useAuth();

      return (
        <div>
          <span data-testid="user-email">{user?.email ?? 'guest'}</span>
          <span data-testid="transfer-count">{lastCalendarTransfer?.eventCount ?? 'null'}</span>
          <span data-testid="feedback-status">{calendarTransferFeedback?.status ?? 'none'}</span>
          <span data-testid="feedback-tone">{calendarTransferFeedback?.tone ?? 'none'}</span>
          <span data-testid="feedback-message">{calendarTransferFeedback?.message ?? 'none'}</span>
          <span data-testid="feedback-code">{calendarTransferFeedback?.code ?? 'none'}</span>
          <button
            type="button"
            onClick={() =>
              void login({ email: 'mwalimu@elimupin.ke', password: 'Password123!' }).catch(
                () => {},
              )
            }
          >
            Login
          </button>
          <button
            type="button"
            onClick={() =>
              void register({
                email: 'mwalimu@elimupin.ke',
                password: 'Password123!',
                displayName: 'Mwalimu Otieno',
              }).catch(() => {})
            }
          >
            Register
          </button>
          <button type="button" onClick={dismissCalendarTransferFeedback}>
            Dismiss Feedback
          </button>
          <button type="button" onClick={() => void logout()}>
            Logout
          </button>
        </div>
      );
    }

    it('publishes non-sensitive transfer success feedback on login, persists across remount, and clears on dismiss or logout', async () => {
      const requestMock = vi.fn(async (reqPath: string) => {
        if (reqPath === '/auth/login' || reqPath === '/auth/me') {
          return { user: sampleTeacherUser };
        }
        if (reqPath === '/auth/logout') {
          return { success: true };
        }
        return {};
      });
      const transferMock = vi.fn(async () => ({
        transferredCalendarId: 'secret-cal-uuid-should-not-hit-storage',
        eventCount: 2,
      }));

      const apiClient = {
        request: requestMock,
        transferAnonymousCalendarSession: transferMock,
        clearAnonymousCalendarSession: vi.fn(async () => ({ success: true })),
      } as unknown as BrowserApiClient;

      const { unmount } = render(
        <AuthProvider apiClient={apiClient} skipInitialFetch>
          <AuthFeedbackHarness />
        </AuthProvider>,
      );

      await userEvent.click(screen.getByRole('button', { name: 'Login' }));

      await waitFor(() => {
        expect(screen.getByTestId('user-email')).toHaveTextContent('mwalimu@elimupin.ke');
        expect(screen.getByTestId('transfer-count')).toHaveTextContent('2');
        expect(screen.getByTestId('feedback-status')).toHaveTextContent('transferred');
        expect(screen.getByTestId('feedback-tone')).toHaveTextContent('ok');
        expect(screen.getByTestId('feedback-message')).toHaveTextContent(
          'Transferred 2 personal calendar events to your account.',
        );
      });
      expect(transferMock).toHaveBeenCalledTimes(1);

      const storedRaw = window.sessionStorage.getItem(CALENDAR_TRANSFER_FEEDBACK_STORAGE_KEY);
      expect(storedRaw).toBeTruthy();
      expect(storedRaw).not.toContain('secret-cal-uuid-should-not-hit-storage');
      expect(storedRaw).not.toContain('sessionId');
      expect(storedRaw).not.toContain('transferredCalendarId');

      unmount();

      // Simulate route navigation / remount restoring transient feedback when /auth/me authenticates
      render(
        <AuthProvider apiClient={apiClient}>
          <AuthFeedbackHarness />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('user-email')).toHaveTextContent('mwalimu@elimupin.ke');
        expect(screen.getByTestId('feedback-status')).toHaveTextContent('transferred');
      });

      await userEvent.click(screen.getByRole('button', { name: 'Dismiss Feedback' }));
      expect(screen.getByTestId('feedback-status')).toHaveTextContent('none');
      expect(window.sessionStorage.getItem(CALENDAR_TRANSFER_FEEDBACK_STORAGE_KEY)).toBeNull();

      // Trigger another login and verify logout clears both transfer state & storage
      await userEvent.click(screen.getByRole('button', { name: 'Login' }));
      await waitFor(() => {
        expect(screen.getByTestId('feedback-status')).toHaveTextContent('transferred');
      });

      await userEvent.click(screen.getByRole('button', { name: 'Logout' }));
      await waitFor(() => {
        expect(screen.getByTestId('user-email')).toHaveTextContent('guest');
        expect(screen.getByTestId('transfer-count')).toHaveTextContent('null');
        expect(screen.getByTestId('feedback-status')).toHaveTextContent('none');
      });
      expect(window.sessionStorage.getItem(CALENDAR_TRANSFER_FEEDBACK_STORAGE_KEY)).toBeNull();
    });

    it('publishes transfer success feedback on register as well as empty outcome when eventCount is 0', async () => {
      let transferCalls = 0;
      const apiClient = {
        request: vi.fn(async (reqPath: string) => {
          if (reqPath === '/auth/register' || reqPath === '/auth/me') {
            return { user: sampleTeacherUser };
          }
          return {};
        }),
        transferAnonymousCalendarSession: vi.fn(async () => {
          transferCalls += 1;
          if (transferCalls === 1) {
            return { transferredCalendarId: 'cal-reg-1', eventCount: 1 };
          }
          return { transferredCalendarId: 'cal-reg-2', eventCount: 0 };
        }),
        clearAnonymousCalendarSession: vi.fn(async () => ({ success: true })),
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider apiClient={apiClient} skipInitialFetch>
          <AuthFeedbackHarness />
        </AuthProvider>,
      );

      await userEvent.click(screen.getByRole('button', { name: 'Register' }));
      await waitFor(() => {
        expect(screen.getByTestId('feedback-status')).toHaveTextContent('transferred');
        expect(screen.getByTestId('feedback-message')).toHaveTextContent(
          'Transferred 1 personal calendar event to your account.',
        );
      });

      await userEvent.click(screen.getByRole('button', { name: 'Register' }));
      await waitFor(() => {
        expect(screen.getByTestId('feedback-status')).toHaveTextContent('empty');
        expect(screen.getByTestId('feedback-tone')).toHaveTextContent('info');
        expect(screen.getByTestId('transfer-count')).toHaveTextContent('null');
      });
    });

    it('handles HTTP 410 CALENDAR_SESSION_EXPIRED with best-effort DELETE /calendar/session without blocking auth', async () => {
      const clearMock = vi.fn(async () => {
        throw new Error('Cleanup network hiccup');
      });
      const apiClient = {
        request: vi.fn(async (reqPath: string) => {
          if (reqPath === '/auth/login' || reqPath === '/auth/register' || reqPath === '/auth/me') {
            return { user: sampleTeacherUser };
          }
          return {};
        }),
        transferAnonymousCalendarSession: vi.fn(async () => {
          throw new ApiClientError({
            status: 410,
            code: 'CALENDAR_SESSION_EXPIRED',
            message: 'Anonymous calendar session has expired.',
          });
        }),
        clearAnonymousCalendarSession: clearMock,
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider apiClient={apiClient} skipInitialFetch>
          <AuthFeedbackHarness />
        </AuthProvider>,
      );

      await userEvent.click(screen.getByRole('button', { name: 'Register' }));

      await waitFor(() => {
        expect(screen.getByTestId('user-email')).toHaveTextContent('mwalimu@elimupin.ke');
        expect(screen.getByTestId('feedback-status')).toHaveTextContent('expired');
        expect(screen.getByTestId('feedback-tone')).toHaveTextContent('warn');
        expect(screen.getByTestId('feedback-code')).toHaveTextContent('CALENDAR_SESSION_EXPIRED');
        expect(screen.getByTestId('transfer-count')).toHaveTextContent('null');
      });
      expect(clearMock).toHaveBeenCalledTimes(1);
    });

    it('surfaces non-blocking warning on HTTP 500 or network errors during transfer', async () => {
      let attempt = 0;
      const apiClient = {
        request: vi.fn(async (reqPath: string) => {
          if (reqPath === '/auth/login' || reqPath === '/auth/me') {
            return { user: sampleTeacherUser };
          }
          return {};
        }),
        transferAnonymousCalendarSession: vi.fn(async () => {
          attempt += 1;
          if (attempt === 1) {
            throw new ApiClientError({
              status: 500,
              code: 'INTERNAL_SERVER_ERROR',
              message: 'Database error.',
            });
          }
          throw new TypeError('Failed to fetch');
        }),
        clearAnonymousCalendarSession: vi.fn(async () => ({ success: true })),
      } as unknown as BrowserApiClient;

      render(
        <AuthProvider apiClient={apiClient} skipInitialFetch>
          <AuthFeedbackHarness />
        </AuthProvider>,
      );

      await userEvent.click(screen.getByRole('button', { name: 'Login' }));
      await waitFor(() => {
        expect(screen.getByTestId('user-email')).toHaveTextContent('mwalimu@elimupin.ke');
        expect(screen.getByTestId('feedback-status')).toHaveTextContent('failed');
        expect(screen.getByTestId('feedback-tone')).toHaveTextContent('warn');
        expect(screen.getByTestId('feedback-code')).toHaveTextContent('INTERNAL_SERVER_ERROR');
      });

      await userEvent.click(screen.getByRole('button', { name: 'Login' }));
      await waitFor(() => {
        expect(screen.getByTestId('feedback-status')).toHaveTextContent('failed');
        expect(screen.getByTestId('feedback-code')).toHaveTextContent('NETWORK_ERROR');
      });
    });

    it('deduplicates transfer calls across concurrent overlapping auth transitions while allowing subsequent logins', async () => {
      let releaseTransfer!: () => void;
      const transferGate = new Promise<void>((resolve) => {
        releaseTransfer = resolve;
      });
      let transferCalls = 0;

      const apiClient = {
        request: vi.fn(async (reqPath: string) => {
          if (reqPath === '/auth/login' || reqPath === '/auth/me') {
            return { user: sampleTeacherUser };
          }
          return {};
        }),
        transferAnonymousCalendarSession: vi.fn(async () => {
          transferCalls += 1;
          if (transferCalls === 1) {
            await transferGate;
          }
          return { transferredCalendarId: 'cal-dedup', eventCount: 3 };
        }),
        clearAnonymousCalendarSession: vi.fn(async () => ({ success: true })),
      } as unknown as BrowserApiClient;

      let capturedLogin!: ReturnType<typeof useAuth>['login'];
      function ConcurrentRunner() {
        const auth = useAuth();
        capturedLogin = auth.login;
        return <span data-testid="concurrent-status">{auth.calendarTransferFeedback?.status ?? 'none'}</span>;
      }

      render(
        <AuthProvider apiClient={apiClient} skipInitialFetch>
          <ConcurrentRunner />
        </AuthProvider>,
      );

      let p1!: Promise<AuthenticatedUserProfile>;
      let p2!: Promise<AuthenticatedUserProfile>;
      await act(async () => {
        p1 = capturedLogin({ email: 'mwalimu@elimupin.ke', password: 'Password123!' });
        p2 = capturedLogin({ email: 'mwalimu@elimupin.ke', password: 'Password123!' });
        await Promise.resolve();
        await Promise.resolve();
        releaseTransfer();
        await Promise.all([p1, p2]);
      });

      expect(transferCalls).toBe(1);
      expect(screen.getByTestId('concurrent-status')).toHaveTextContent('transferred');

      // A subsequent, non-overlapping login transition can still execute transfer
      await act(async () => {
        await capturedLogin({ email: 'mwalimu@elimupin.ke', password: 'Password123!' });
      });
      expect(transferCalls).toBe(2);
    });
  });
});
