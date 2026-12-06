import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { getDb, closeDatabase, type AppDatabase } from '../../src/db/index.js';
import { buildApp } from '../../src/app.js';
import { enableTestCsrfAutoInject } from '../helpers/build-test-app.js';
import {
  calendars,
  calendarEvents,
  calendarEventTypes,
  countries,
  users,
} from '../../src/db/schemas.js';
import {
  defaultAuthService,
  SESSION_COOKIE_NAME,
  type AuthService,
} from '../../src/services/auth.service.js';
import { CALENDAR_SESSION_COOKIE_NAME } from '../../src/routes/api/v1/calendar.js';
import {
  CalendarService,
  defaultCalendarService,
} from '../../src/services/calendar/calendar.service.js';
import { CalendarEventNotFoundError } from '../../src/services/calendar/calendar.interface.js';
import { MemoryStorageProvider } from '../../src/services/storage/memory-storage-provider.js';
import { withDbRetry } from '../helpers/db-retry.js';
import { setupCalendarSchema } from '../../src/db/seeds/calendar-setup.js';

const isDbAvailable = Boolean(process.env.DATABASE_TEST_URL || process.env.DATABASE_URL);

describe.skipIf(!isDbAvailable)('Calendar HTTP Route Integration Tests', () => {
  let db: AppDatabase;
  let app: FastifyInstance;
  let testCountryId: string;
  let testUserToken: string;
  let testUserId: string;
  let examEventTypeId: string;
  let personalEventTypeId: string;
  const createdCalendarIds: string[] = [];

  beforeAll(async () => {
    db = getDb();
    await withDbRetry(() => setupCalendarSchema(db));
    app = enableTestCsrfAutoInject(buildApp());
    await app.ready();

    // 1. Resolve country
    const [c] = await withDbRetry(async () =>
      db.select().from(countries).where(eq(countries.status, 'ACTIVE')).limit(1),
    );
    testCountryId = c.id;

    // 2. Resolve event types
    const types = await withDbRetry(async () =>
      db.select().from(calendarEventTypes).where(eq(calendarEventTypes.status, 'ACTIVE')),
    );
    examEventTypeId = types.find((t) => t.slug === 'examination')!.id;
    personalEventTypeId = types.find((t) => t.slug === 'personal')!.id;

    // 3. Register test user for authenticated flows
    const testEmail = `cal-route-test-${Date.now()}@example.com`;
    const regResult = await withDbRetry(async () =>
      defaultAuthService.register({
        email: testEmail,
        password: 'Password123!',
        displayName: 'Calendar Route Tester',
      }),
    );
    testUserToken = regResult.sessionToken;
    testUserId = regResult.user.id;

    // 4. Seed an official calendar with official events
    const [officialCal] = await withDbRetry(async () =>
      db
        .insert(calendars)
        .values({
          name: `Ministry of Education 2026 Academic Calendar`,
          calendarScope: 'OFFICIAL',
          countryId: testCountryId,
          academicYear: '2026',
          status: 'ACTIVE',
        })
        .returning(),
    );
    createdCalendarIds.push(officialCal.id);

    await withDbRetry(async () =>
      db.insert(calendarEvents).values({
        calendarId: officialCal.id,
        eventTypeId: examEventTypeId,
        title: 'Kenya National Exams 2026',
        startDate: '2026-11-03',
        endDate: '2026-11-20',
        allDay: true,
        sourceType: 'OFFICIAL',
        status: 'ACTIVE',
      }),
    );
  }, 120000);

  afterAll(async () => {
    for (const calId of createdCalendarIds) {
      await withDbRetry(async () => {
        await db.delete(calendars).where(eq(calendars.id, calId));
      }).catch(() => {});
    }
    if (testUserId) {
      await withDbRetry(async () => {
        await db.delete(users).where(eq(users.id, testUserId));
      }).catch(() => {});
    }
    await app.close();
    await closeDatabase();
  });

  describe('1. Public & Official Calendar Endpoints', () => {
    it('GET /api/v1/calendar returns combined calendar preview without requiring credentials', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar?academicYear=2026',
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data).toBeDefined();
      expect(json.data.events).toBeInstanceOf(Array);
      expect(json.data.officialEvents.length).toBeGreaterThanOrEqual(1);

      const officialItem = json.data.officialEvents.find(
        (e: any) => e.title === 'Kenya National Exams 2026',
      );
      expect(officialItem).toBeDefined();
      expect(officialItem.isReadOnly).toBe(true);
      expect(officialItem.sourceType).toBe('OFFICIAL');
    });

    it('GET /api/v1/calendar/official returns official platform calendar events', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/calendar/official?countryId=${testCountryId}&academicYear=2026`,
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.calendar).toBeDefined();
      expect(json.data.events.length).toBeGreaterThanOrEqual(1);
    });

    it('GET /api/v1/calendar/event-types returns active event types list', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar/event-types',
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data).toBeInstanceOf(Array);
      expect(json.data.some((t: any) => t.slug === 'examination')).toBe(true);
      expect(json.data.some((t: any) => t.slug === 'holiday')).toBe(true);
    });

    it('GET /api/v1/calendar/official/events/:id returns public official event detail or 404/400 cleanly', async () => {
      const listRes = await app.inject({
        method: 'GET',
        url: `/api/v1/calendar/official?countryId=${testCountryId}&academicYear=2026`,
      });
      expect(listRes.statusCode).toBe(200);
      const eventId = listRes.json().data.events[0].id;

      const detailRes = await app.inject({
        method: 'GET',
        url: `/api/v1/calendar/official/events/${eventId}`,
      });
      expect(detailRes.statusCode).toBe(200);
      expect(detailRes.json().data.id).toBe(eventId);
      expect(detailRes.json().data.isReadOnly).toBe(true);

      const missingRes = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar/official/events/00000000-0000-4000-8000-000000000000',
      });
      expect(missingRes.statusCode).toBe(404);
      expect(missingRes.json().error.code).toBe('EVENT_NOT_FOUND');

      const badIdRes = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar/official/events/not-a-uuid',
      });
      expect(badIdRes.statusCode).toBe(400);
      expect(badIdRes.json().error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('2. Anonymous Calendar Construction & Session Management', () => {
    let sessionCookie: string;
    let createdEventId: string;

    it('POST /api/v1/calendar/session initializes an anonymous session and sets HttpOnly cookie', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session',
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.calendar).toBeDefined();
      expect(json.data.calendar.calendarScope).toBe('ANONYMOUS_SESSION');
      expect(json.data.calendar.sessionId).toBeNull();
      expect(json.data.sessionId).toBeUndefined();

      const issuedCookie = res.cookies.find((c) => c.name === CALENDAR_SESSION_COOKIE_NAME);
      expect(issuedCookie).toBeDefined();
      expect(issuedCookie?.value).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );

      sessionCookie = `${CALENDAR_SESSION_COOKIE_NAME}=${issuedCookie!.value}`;
      createdCalendarIds.push(json.data.calendar.id);
    });

    it('POST /api/v1/calendar/session/events adds a personal event to anonymous calendar', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session/events',
        headers: { cookie: sessionCookie },
        payload: {
          eventTypeId: personalEventTypeId,
          title: 'Revision Session: Calculus',
          startDate: '2026-05-18',
          startTime: '09:00:00',
          endTime: '11:00:00',
          allDay: false,
          location: 'Home Study Room',
        },
      });

      expect(res.statusCode).toBe(201);
      const json = res.json();
      expect(json.data.id).toBeDefined();
      expect(json.data.title).toBe('Revision Session: Calculus');
      expect(json.data.sourceType).toBe('USER');
      expect(json.data.isReadOnly).toBe(false);

      createdEventId = json.data.id;
    });

    it('GET /api/v1/calendar/session retrieves anonymous calendar and personal events', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar/session',
        headers: { cookie: sessionCookie },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.personalEvents.some((e: any) => e.id === createdEventId)).toBe(true);
    });

    it('GET /api/v1/calendar preview combines anonymous events with official dates', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar?academicYear=2026',
        headers: { cookie: sessionCookie },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.personalEvents.some((e: any) => e.id === createdEventId)).toBe(true);
      expect(json.data.officialEvents.length).toBeGreaterThanOrEqual(1);
    });

    it('PATCH /api/v1/calendar/session/events/:id updates anonymous event', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/v1/calendar/session/events/${createdEventId}`,
        headers: { cookie: sessionCookie },
        payload: {
          title: 'Advanced Calculus & Algebra Revision',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.title).toBe('Advanced Calculus & Algebra Revision');
    });

    it('rejects cross-session update attempt (Session B cannot update Session A event)', async () => {
      const otherSessionCookie = `${CALENDAR_SESSION_COOKIE_NAME}=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;

      const res = await app.inject({
        method: 'PATCH',
        url: `/api/v1/calendar/session/events/${createdEventId}`,
        headers: { cookie: otherSessionCookie },
        payload: {
          title: 'Unauthorized Intrusion Title',
        },
      });

      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe('UNAUTHORIZED_CALENDAR_ACCESS');
    });

    it('DELETE /api/v1/calendar/session/events/:id removes anonymous event', async () => {
      const res = await app.inject({
        method: 'DELETE',
        url: `/api/v1/calendar/session/events/${createdEventId}`,
        headers: { cookie: sessionCookie },
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().data.success).toBe(true);

      // Verify deletion
      const checkRes = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar/session',
        headers: { cookie: sessionCookie },
      });
      expect(checkRes.json().data.personalEvents.some((e: any) => e.id === createdEventId)).toBe(false);
    });
  });

  describe('3. Authenticated User Calendar & Anonymous-to-Account Transfer', () => {
    const getAuthCookie = () => `${SESSION_COOKIE_NAME}=${testUserToken}`;
    let anonSessionCookie: string;
    let anonEventId: string;

    it('allows anonymous building then atomic transfer to authenticated account', async () => {
      // 1. Build an event anonymously
      const sessionRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session',
      });
      const anonSessionId = sessionRes.cookies.find(
        (c) => c.name === CALENDAR_SESSION_COOKIE_NAME,
      )?.value;
      expect(anonSessionId).toBeDefined();
      anonSessionCookie = `${CALENDAR_SESSION_COOKIE_NAME}=${anonSessionId}`;

      const eventRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session/events',
        headers: { cookie: anonSessionCookie },
        payload: {
          eventTypeId: personalEventTypeId,
          title: 'Anonymous Pre-Login Study Session',
          startDate: '2026-06-25',
        },
      });
      anonEventId = eventRes.json().data.id;

      // 2. Transfer into authenticated account
      const transferRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session/transfer',
        headers: {
          cookie: `${getAuthCookie()}; ${anonSessionCookie}`,
        },
      });

      expect(transferRes.statusCode).toBe(200);
      expect(transferRes.json().data.eventCount).toBeGreaterThanOrEqual(1);
      expect(transferRes.json().data.transferredCalendarId).toBeDefined();

      // Verify calendar_session cookie was cleared only upon successful commit
      const clearHeaders = transferRes.headers['set-cookie'];
      const clearArr = Array.isArray(clearHeaders)
        ? clearHeaders
        : clearHeaders
          ? [clearHeaders]
          : [];
      expect(clearArr.some((c) => c.includes(`${CALENDAR_SESSION_COOKIE_NAME}=;`))).toBe(true);

      // 3. Verify same-session idempotency on repeated claim
      const repeatRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session/transfer',
        headers: {
          cookie: `${getAuthCookie()}; ${anonSessionCookie}`,
        },
      });
      expect(repeatRes.statusCode).toBe(200);
      expect(repeatRes.json().data.eventCount).toBe(0);
      expect(repeatRes.json().data.transferredCalendarId).toBe(
        transferRes.json().data.transferredCalendarId,
      );

      // 4. Verify event now appears in authenticated user's calendar
      const meRes = await app.inject({
        method: 'GET',
        url: '/api/v1/me/calendar',
        headers: { cookie: getAuthCookie() },
      });

      expect(meRes.statusCode).toBe(200);
      const userEvents = meRes.json().data.personalEvents;
      expect(userEvents.some((e: any) => e.id === anonEventId)).toBe(true);
    });

    it('enforces CSRF protection on POST /calendar/session/transfer and preserves cookie on failure', async () => {
      const strictApp = buildApp();
      await strictApp.ready();
      try {
        const sessionRes = await app.inject({
          method: 'POST',
          url: '/api/v1/calendar/session',
        });
        const anonId = sessionRes.cookies.find(
          (c) => c.name === CALENDAR_SESSION_COOKIE_NAME,
        )!.value;
        createdCalendarIds.push(sessionRes.json().data.calendar.id);

        await app.inject({
          method: 'POST',
          url: '/api/v1/calendar/session/events',
          headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=${anonId}` },
          payload: {
            eventTypeId: personalEventTypeId,
            title: 'CSRF Protected Event',
            startDate: '2026-08-10',
          },
        });

        // Missing x-csrf-token must be rejected with 403 before service executes
        const missingCsrfRes = await strictApp.inject({
          method: 'POST',
          url: '/api/v1/calendar/session/transfer',
          headers: {
            origin: 'http://localhost:3000',
            'content-type': 'application/json',
            cookie: `${getAuthCookie()}; ${CALENDAR_SESSION_COOKIE_NAME}=${anonId}`,
          },
          payload: {},
        });
        expect(missingCsrfRes.statusCode).toBe(403);
        expect(missingCsrfRes.json().error.code).toBe('CSRF_TOKEN_MISSING');

        // Verify cookie was NOT cleared and anonymous events remain intact
        const clearHeaders = missingCsrfRes.headers['set-cookie'];
        expect(clearHeaders).toBeUndefined();

        const checkRes = await app.inject({
          method: 'GET',
          url: '/api/v1/calendar/session',
          headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=${anonId}` },
        });
        expect(checkRes.statusCode).toBe(200);
        expect(
          checkRes.json().data.personalEvents.some((e: any) => e.title === 'CSRF Protected Event'),
        ).toBe(true);
      } finally {
        await strictApp.close();
      }
    });

    it('handles concurrent transfers atomically without duplicating events and preserves cookie on rollback', async () => {
      const sessionRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session',
      });
      const anonId = sessionRes.cookies.find(
        (c) => c.name === CALENDAR_SESSION_COOKIE_NAME,
      )!.value;
      createdCalendarIds.push(sessionRes.json().data.calendar.id);

      const createdEvent = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session/events',
        headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=${anonId}` },
        payload: {
          eventTypeId: personalEventTypeId,
          title: 'Concurrent Claim Event',
          startDate: '2026-09-14',
        },
      });
      const eventId = createdEvent.json().data.id;

      // Controlled failure simulation preserves anonymous session & cookie
      const spy = vi
        .spyOn(defaultCalendarService, 'transferAnonymousSession')
        .mockRejectedValueOnce(new Error('Simulated DB failure'));
      const failedTransfer = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session/transfer',
        headers: {
          cookie: `${getAuthCookie()}; ${CALENDAR_SESSION_COOKIE_NAME}=${anonId}`,
        },
      });
      spy.mockRestore();
      expect(failedTransfer.statusCode).toBe(500);
      expect(failedTransfer.headers['set-cookie']).toBeUndefined();

      // Fire concurrent claims for the same anonymous session
      const [resA, resB] = await Promise.all([
        app.inject({
          method: 'POST',
          url: '/api/v1/calendar/session/transfer',
          headers: { cookie: `${getAuthCookie()}; ${CALENDAR_SESSION_COOKIE_NAME}=${anonId}` },
        }),
        app.inject({
          method: 'POST',
          url: '/api/v1/calendar/session/transfer',
          headers: { cookie: `${getAuthCookie()}; ${CALENDAR_SESSION_COOKIE_NAME}=${anonId}` },
        }),
      ]);

      expect(resA.statusCode).toBe(200);
      expect(resB.statusCode).toBe(200);
      const totalMoved = resA.json().data.eventCount + resB.json().data.eventCount;
      expect(totalMoved).toBe(1);

      const meRes = await app.inject({
        method: 'GET',
        url: '/api/v1/me/calendar',
        headers: { cookie: getAuthCookie() },
      });
      const matches = meRes.json().data.personalEvents.filter((e: any) => e.id === eventId);
      expect(matches).toHaveLength(1);
    });

    it('supports direct authenticated user event CRUD via /me/calendar/events', async () => {
      // Create
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/v1/me/calendar/events',
        headers: { cookie: getAuthCookie() },
        payload: {
          eventTypeId: personalEventTypeId,
          title: 'Biology Practical Lab Session',
          startDate: '2026-07-02',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const createdId = createRes.json().data.id;

      // Update
      const updateRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/me/calendar/events/${createdId}`,
        headers: { cookie: getAuthCookie() },
        payload: {
          title: 'Advanced Biology Practical Lab Session',
        },
      });
      expect(updateRes.statusCode).toBe(200);
      expect(updateRes.json().data.title).toBe('Advanced Biology Practical Lab Session');

      // Delete
      const deleteRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/me/calendar/events/${createdId}`,
        headers: { cookie: getAuthCookie() },
      });
      expect(deleteRes.statusCode).toBe(200);
    });
  });

  describe('4. Calendar PDF Export Endpoints', () => {
    it('POST /api/v1/calendar/export generates PDF calendar export with download URL', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/export',
        payload: {
          format: 'PDF',
          title: 'My 2026 Term Schedule',
          academicYear: '2026',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.exportId).toBeDefined();
      expect(json.data.exportType).toBe('PDF');
      expect(json.data.status).toBe('COMPLETED');
      expect(json.data.downloadUrl).toBeDefined();
      expect(json.data.downloadUrl).toContain('http');

      // GET export status
      const getRes = await app.inject({
        method: 'GET',
        url: `/api/v1/calendar/export/${json.data.exportId}`,
      });
      expect(getRes.statusCode).toBe(200);
      expect(getRes.json().data.status).toBe('COMPLETED');
    });
  });
});

describe('Calendar Transfer CSRF, Transaction Safety & Idempotency Unit Tests', () => {
  const mockUser = {
    id: 'u0000000-0000-0000-0000-000000000099',
    email: 'cal-teacher@example.com',
    displayName: 'Calendar Teacher',
    phone: null,
    status: 'ACTIVE' as const,
    profileData: {},
    savedResourceVersionIds: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };

  const mockAuthService: AuthService = {
    register: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    validateSession: vi.fn().mockImplementation(async (token: string) => {
      if (token === 'valid-cal-token') {
        return {
          user: mockUser,
          session: {
            id: 's-1',
            userId: mockUser.id,
            tokenHash: 'h',
            createdAt: new Date(),
            expiresAt: new Date(Date.now() + 60000),
            revokedAt: null,
            lastSeenAt: null,
            deviceMetadata: {},
          },
        };
      }
      return null;
    }),
  };

  it('rejects POST /api/v1/calendar/session/transfer without x-csrf-token and preserves calendar_session cookie', async () => {
    const transferSpy = vi.fn();
    const mockCalService = {
      transferAnonymousSession: transferSpy,
    } as unknown as CalendarService;

    const strictApp = buildApp({
      services: {
        authService: mockAuthService,
        calendarService: mockCalService,
      },
    });
    await strictApp.ready();

    try {
      const res = await strictApp.inject({
        method: 'POST',
        url: '/api/v1/calendar/session/transfer',
        headers: {
          origin: 'http://localhost:3000',
          'content-type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=valid-cal-token; ${CALENDAR_SESSION_COOKIE_NAME}=11111111-1111-4111-8111-111111111111`,
        },
        payload: {},
      });

      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe('CSRF_TOKEN_MISSING');
      expect(transferSpy).not.toHaveBeenCalled();
      expect(res.headers['set-cookie']).toBeUndefined();
    } finally {
      await strictApp.close();
    }
  });

  it('clears calendar_session cookie ONLY on committed transfer and preserves it when transfer throws', async () => {
    const transferSpy = vi
      .fn()
      .mockRejectedValueOnce(new Error('DB write error'))
      .mockResolvedValueOnce({
        transferredCalendarId: 'cal-user-1',
        eventCount: 2,
      });

    const mockCalService = {
      transferAnonymousSession: transferSpy,
    } as unknown as CalendarService;

    const app = enableTestCsrfAutoInject(
      buildApp({
        services: {
          authService: mockAuthService,
          calendarService: mockCalService,
        },
      }),
    );
    await app.ready();

    try {
      const failRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session/transfer',
        headers: {
          cookie: `${SESSION_COOKIE_NAME}=valid-cal-token; ${CALENDAR_SESSION_COOKIE_NAME}=22222222-2222-4222-8222-222222222222`,
        },
      });
      expect(failRes.statusCode).toBe(500);
      expect(failRes.headers['set-cookie']).toBeUndefined();

      const okRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session/transfer',
        headers: {
          cookie: `${SESSION_COOKIE_NAME}=valid-cal-token; ${CALENDAR_SESSION_COOKIE_NAME}=22222222-2222-4222-8222-222222222222`,
        },
      });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.json().data).toEqual({
        transferredCalendarId: 'cal-user-1',
        eventCount: 2,
      });
      const setCookies = okRes.headers['set-cookie'];
      const cookieArr = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
      expect(cookieArr.some((c) => c.includes(`${CALENDAR_SESSION_COOKIE_NAME}=;`))).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('acquires pg_advisory_xact_lock inside an owned transaction when getOrCreateUserCalendar is called without tx', async () => {
    let transactionDepth = 0;
    let lockAcquiredInsideTx = false;

    const fakeCalendar = {
      id: 'cal-user-tx-1',
      name: 'My Personal Calendar',
      description: null,
      calendarScope: 'USER',
      countryId: null,
      userId: mockUser.id,
      sessionId: null,
      academicYear: null,
      status: 'ACTIVE',
      expiresAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const fakeTx = {
      execute: vi.fn().mockImplementation(async () => {
        lockAcquiredInsideTx = transactionDepth > 0;
        return [];
      }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [fakeCalendar],
          }),
        }),
      }),
    };

    const fakeDb = {
      transaction: vi.fn().mockImplementation(async (fn: (tx: any) => Promise<any>) => {
        transactionDepth += 1;
        try {
          return await fn(fakeTx);
        } finally {
          transactionDepth -= 1;
        }
      }),
    } as unknown as AppDatabase;

    const svc = new CalendarService({ db: fakeDb });
    const result = await svc.getOrCreateUserCalendar(mockUser.id);
    expect(result.id).toBe(fakeCalendar.id);
    expect(fakeDb.transaction).toHaveBeenCalledTimes(1);
    expect(fakeTx.execute).toHaveBeenCalledTimes(1);
    expect(lockAcquiredInsideTx).toBe(true);
  });

  it('executes transferAnonymousSession idempotently inside single serialized transaction with row locking', async () => {
    let archived = false;
    let movedEvents = 0;
    const anonCal = {
      id: 'cal-anon-1',
      name: 'Anonymous Session Calendar',
      description: null,
      calendarScope: 'ANONYMOUS_SESSION',
      countryId: null,
      userId: null,
      sessionId: 'anon-sid-999',
      academicYear: null,
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() + 86400000),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const userCal = {
      id: 'cal-user-2',
      name: 'My Personal Calendar',
      description: null,
      calendarScope: 'USER',
      countryId: null,
      userId: mockUser.id,
      sessionId: null,
      academicYear: null,
      status: 'ACTIVE',
      expiresAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    let txSelectCall = 0;
    const fakeTx = {
      execute: vi.fn().mockResolvedValue([]),
      select: () => ({
        from: (table: any) => ({
          where: () => {
            if (table === calendars) {
              return {
                for: () => ({
                  limit: async () => [{ ...anonCal, status: archived ? 'ARCHIVED' : 'ACTIVE' }],
                }),
                limit: async () => [userCal],
              };
            }
            txSelectCall += 1;
            return Promise.resolve([{ id: 'evt-1' }, { id: 'evt-2' }]);
          },
        }),
      }),
      update: (table: any) => ({
        set: (vals: any) => ({
          where: async () => {
            if (table === calendarEvents) {
              movedEvents += 2;
            }
            if (table === calendars && vals.status === 'ARCHIVED') {
              archived = true;
            }
          },
        }),
      }),
    };

    // Serialize simulated concurrent transaction execution (mirrors PostgreSQL FOR UPDATE lock)
    let lockChain = Promise.resolve();
    const fakeDb = {
      transaction: (fn: (tx: any) => Promise<any>) => {
        const next = lockChain.then(() => fn(fakeTx));
        lockChain = next.then(
          () => {},
          () => {},
        );
        return next;
      },
    } as unknown as AppDatabase;

    const svc = new CalendarService({ db: fakeDb });
    const [first, second] = await Promise.all([
      svc.transferAnonymousSession(mockUser.id, 'anon-sid-999'),
      svc.transferAnonymousSession(mockUser.id, 'anon-sid-999'),
    ]);

    expect(first).toEqual({ transferredCalendarId: 'cal-user-2', eventCount: 2 });
    expect(second).toEqual({ transferredCalendarId: 'cal-user-2', eventCount: 0 });
    expect(movedEvents).toBe(2);
    expect(txSelectCall).toBe(1);
  });
});

describe('Official Calendar Routes & UUID/Filter Validation Unit Tests', () => {
  const mockUser = {
    id: 'u0000000-0000-0000-0000-000000000099',
    email: 'cal-teacher@example.com',
    displayName: 'Calendar Teacher',
    phone: null,
    status: 'ACTIVE' as const,
    profileData: {},
    savedResourceVersionIds: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };

  const mockAuthService: AuthService = {
    register: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    validateSession: vi.fn().mockImplementation(async (token: string) => {
      if (token === 'valid-cal-token') {
        return {
          user: mockUser,
          session: {
            id: 's-1',
            userId: mockUser.id,
            tokenHash: 'h',
            createdAt: new Date(),
            expiresAt: new Date(Date.now() + 60000),
            revokedAt: null,
            lastSeenAt: null,
            deviceMetadata: {},
          },
        };
      }
      return null;
    }),
  };

  it('forwards full filter set to calendarService.getOfficialCalendar and returns 200', async () => {
    const getOfficialSpy = vi.fn().mockResolvedValue({
      calendar: null,
      calendars: [],
      events: [],
    });
    const mockCalService = {
      getOfficialCalendar: getOfficialSpy,
    } as unknown as CalendarService;

    const app = buildApp({
      services: {
        authService: mockAuthService,
        calendarService: mockCalService,
      },
    });
    await app.ready();

    try {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar/official?country=ke&academicYear=2026&educationLevel=junior-school&eventType=holiday&startDate=2026-04-01&endDate=2026-04-30&includeShared=false',
      });

      expect(res.statusCode).toBe(200);
      expect(getOfficialSpy).toHaveBeenCalledWith({
        country: 'ke',
        academicYear: '2026',
        educationLevel: 'junior-school',
        eventType: 'holiday',
        startDate: '2026-04-01',
        endDate: '2026-04-30',
        includeShared: false,
      });
    } finally {
      await app.close();
    }
  });

  it('rejects invalid official filter dates, inverted ranges, and malformed UUID query params with 400 VALIDATION_ERROR', async () => {
    const getOfficialSpy = vi.fn();
    const mockCalService = {
      getOfficialCalendar: getOfficialSpy,
    } as unknown as CalendarService;

    const app = buildApp({
      services: {
        authService: mockAuthService,
        calendarService: mockCalService,
      },
    });
    await app.ready();

    try {
      const invalidDateRes = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar/official?startDate=2026-02-30',
      });
      expect(invalidDateRes.statusCode).toBe(400);
      expect(invalidDateRes.json().error.code).toBe('VALIDATION_ERROR');

      const invertedRangeRes = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar/official?startDate=2026-05-10&endDate=2026-05-01',
      });
      expect(invertedRangeRes.statusCode).toBe(400);
      expect(invertedRangeRes.json().error.code).toBe('VALIDATION_ERROR');

      const badCountryUuidRes = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar/official?countryId=not-a-uuid',
      });
      expect(badCountryUuidRes.statusCode).toBe(400);
      expect(badCountryUuidRes.json().error.code).toBe('VALIDATION_ERROR');

      expect(getOfficialSpy).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('handles GET /api/v1/calendar/official/events/:id (200, 404 EVENT_NOT_FOUND, 400 VALIDATION_ERROR)', async () => {
    const validEventId = '11111111-1111-4111-8111-111111111111';
    const missingEventId = '22222222-2222-4222-8222-222222222222';
    const getOfficialEventSpy = vi.fn().mockImplementation(async (id: string) => {
      if (id === missingEventId) {
        throw new CalendarEventNotFoundError();
      }
      return {
        id,
        title: 'KCSE Exams',
        isReadOnly: true,
        sourceType: 'OFFICIAL',
      };
    });

    const mockCalService = {
      getOfficialEventById: getOfficialEventSpy,
    } as unknown as CalendarService;

    const app = buildApp({
      services: {
        authService: mockAuthService,
        calendarService: mockCalService,
      },
    });
    await app.ready();

    try {
      const okRes = await app.inject({
        method: 'GET',
        url: `/api/v1/calendar/official/events/${validEventId}`,
      });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.json().data.id).toBe(validEventId);

      const notFoundRes = await app.inject({
        method: 'GET',
        url: `/api/v1/calendar/official/events/${missingEventId}`,
      });
      expect(notFoundRes.statusCode).toBe(404);
      expect(notFoundRes.json().error.code).toBe('EVENT_NOT_FOUND');

      const badUuidRes = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar/official/events/bad-id',
      });
      expect(badUuidRes.statusCode).toBe(400);
      expect(badUuidRes.json().error.code).toBe('VALIDATION_ERROR');
      expect(getOfficialEventSpy).toHaveBeenCalledTimes(2);
    } finally {
      await app.close();
    }
  });

  it('rejects malformed :id params with 400 VALIDATION_ERROR on session, user, and export routes before service execution', async () => {
    const updateSpy = vi.fn();
    const deleteSpy = vi.fn();
    const getExportSpy = vi.fn();
    const exportSpy = vi.fn();
    const mockCalService = {
      updateEvent: updateSpy,
      deleteEvent: deleteSpy,
      getExport: getExportSpy,
      exportCalendar: exportSpy,
    } as unknown as CalendarService;

    const app = enableTestCsrfAutoInject(
      buildApp({
        services: {
          authService: mockAuthService,
          calendarService: mockCalService,
        },
      }),
    );
    await app.ready();

    try {
      const sessionPatchRes = await app.inject({
        method: 'PATCH',
        url: '/api/v1/calendar/session/events/not-a-uuid',
        headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=33333333-3333-4333-8333-333333333333` },
        payload: { title: 'Updated' },
      });
      expect(sessionPatchRes.statusCode).toBe(400);
      expect(sessionPatchRes.json().error.code).toBe('VALIDATION_ERROR');

      const sessionDeleteRes = await app.inject({
        method: 'DELETE',
        url: '/api/v1/calendar/session/events/not-a-uuid',
        headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=33333333-3333-4333-8333-333333333333` },
      });
      expect(sessionDeleteRes.statusCode).toBe(400);
      expect(sessionDeleteRes.json().error.code).toBe('VALIDATION_ERROR');

      const mePatchRes = await app.inject({
        method: 'PATCH',
        url: '/api/v1/me/calendar/events/not-a-uuid',
        headers: { cookie: `${SESSION_COOKIE_NAME}=valid-cal-token` },
        payload: { title: 'Updated' },
      });
      expect(mePatchRes.statusCode).toBe(400);
      expect(mePatchRes.json().error.code).toBe('VALIDATION_ERROR');

      const meDeleteRes = await app.inject({
        method: 'DELETE',
        url: '/api/v1/me/calendar/events/not-a-uuid',
        headers: { cookie: `${SESSION_COOKIE_NAME}=valid-cal-token` },
      });
      expect(meDeleteRes.statusCode).toBe(400);
      expect(meDeleteRes.json().error.code).toBe('VALIDATION_ERROR');

      const getExportRes = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar/export/not-a-uuid',
      });
      expect(getExportRes.statusCode).toBe(400);
      expect(getExportRes.json().error.code).toBe('VALIDATION_ERROR');

      const badExportRangeRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/export',
        payload: {
          format: 'PDF',
          startDate: '2026-06-10',
          endDate: '2026-06-01',
        },
      });
      expect(badExportRangeRes.statusCode).toBe(400);
      expect(badExportRangeRes.json().error.code).toBe('VALIDATION_ERROR');

      expect(updateSpy).not.toHaveBeenCalled();
      expect(deleteSpy).not.toHaveBeenCalled();
      expect(getExportSpy).not.toHaveBeenCalled();
      expect(exportSpy).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('rejects unauthorized mutation attempts (403 OFFICIAL/SCHOOL and 401 unauthenticated) and invalid event payloads (400)', async () => {
    const officialEventId = '11111111-1111-4111-8111-111111111111';
    const schoolEventId = '22222222-2222-4222-8222-222222222222';
    const validTypeId = '33333333-3333-4333-8333-333333333333';

    const { OfficialCalendarModificationError, UnauthorizedCalendarAccessError } =
      await import('../../src/services/calendar/calendar.interface.js');

    const updateSpy = vi.fn().mockImplementation(async (_ctx: unknown, id: string) => {
      if (id === officialEventId) throw new OfficialCalendarModificationError();
      throw new UnauthorizedCalendarAccessError();
    });
    const deleteSpy = vi.fn().mockImplementation(async (_ctx: unknown, id: string) => {
      if (id === officialEventId) throw new OfficialCalendarModificationError();
      throw new UnauthorizedCalendarAccessError();
    });
    const createSpy = vi.fn().mockResolvedValue({
      id: '44444444-4444-4444-8444-444444444444',
      title: 'Personal Event',
      sourceType: 'USER',
      isReadOnly: false,
    });
    const mockCalService = {
      updateEvent: updateSpy,
      deleteEvent: deleteSpy,
      createEvent: createSpy,
    } as unknown as CalendarService;

    const app = enableTestCsrfAutoInject(
      buildApp({
        services: {
          authService: mockAuthService,
          calendarService: mockCalService,
        },
      }),
    );
    await app.ready();

    try {
      // Unauthenticated mutation to /me/calendar/events -> 401
      const unauthCreateRes = await app.inject({
        method: 'POST',
        url: '/api/v1/me/calendar/events',
        payload: {
          eventTypeId: validTypeId,
          title: 'Unauth Event',
          startDate: '2026-06-01',
        },
      });
      expect(unauthCreateRes.statusCode).toBe(401);

      // Attempting to mutate OFFICIAL event via /me/calendar/events/:id -> 403
      const officialPatchRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/me/calendar/events/${officialEventId}`,
        headers: { cookie: `${SESSION_COOKIE_NAME}=valid-cal-token` },
        payload: { title: 'Tampered' },
      });
      expect(officialPatchRes.statusCode).toBe(403);
      expect(officialPatchRes.json().error.code).toBe(
        'OFFICIAL_CALENDAR_MODIFICATION_PROHIBITED',
      );

      // Attempting to delete SCHOOL event via anonymous session -> 403
      const schoolDeleteRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/calendar/session/events/${schoolEventId}`,
        headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=33333333-3333-4333-8333-333333333333` },
      });
      expect(schoolDeleteRes.statusCode).toBe(403);
      expect(schoolDeleteRes.json().error.code).toBe('UNAUTHORIZED_CALENDAR_ACCESS');

      // Invalid date on POST /api/v1/calendar/session/events -> 400
      const invalidDateCreateRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session/events',
        headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=33333333-3333-4333-8333-333333333333` },
        payload: {
          eventTypeId: validTypeId,
          title: 'Bad Date Event',
          startDate: '2026-02-30',
        },
      });
      expect(invalidDateCreateRes.statusCode).toBe(400);
      expect(invalidDateCreateRes.json().error.code).toBe('VALIDATION_ERROR');

      // Valid personal event creation remains preserved -> 201
      const validCreateRes = await app.inject({
        method: 'POST',
        url: '/api/v1/me/calendar/events',
        headers: { cookie: `${SESSION_COOKIE_NAME}=valid-cal-token` },
        payload: {
          eventTypeId: validTypeId,
          title: 'Personal Study Session',
          startDate: '2026-06-01',
        },
      });
      expect(validCreateRes.statusCode).toBe(201);
      expect(validCreateRes.json().data.title).toBe('Personal Event');
    } finally {
      await app.close();
    }
  });

  it('rejects authenticated callers on anonymous session endpoints with 409 while keeping DELETE /calendar/session available', async () => {
    const anonCalSpy = vi.fn();
    const combinedSpy = vi.fn();
    const createSpy = vi.fn();
    const updateSpy = vi.fn();
    const deleteSpy = vi.fn();

    const mockCalService = {
      getOrCreateAnonymousCalendar: anonCalSpy,
      getCombinedCalendar: combinedSpy,
      createEvent: createSpy,
      updateEvent: updateSpy,
      deleteEvent: deleteSpy,
    } as unknown as CalendarService;

    const app = enableTestCsrfAutoInject(
      buildApp({
        services: {
          authService: mockAuthService,
          calendarService: mockCalService,
        },
      }),
    );
    await app.ready();

    try {
      const validEventId = '11111111-1111-4111-8111-111111111111';
      const validTypeId = '33333333-3333-4333-8333-333333333333';
      const authCookie = `${SESSION_COOKIE_NAME}=valid-cal-token`;

      const postSessionRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session',
        headers: { cookie: authCookie },
      });
      expect(postSessionRes.statusCode).toBe(409);
      expect(postSessionRes.json().error.code).toBe(
        'AUTHENTICATED_CALENDAR_SESSION_CONFLICT',
      );
      expect(
        postSessionRes.cookies.some((c) => c.name === CALENDAR_SESSION_COOKIE_NAME),
      ).toBe(false);

      const getSessionRes = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar/session',
        headers: { cookie: authCookie },
      });
      expect(getSessionRes.statusCode).toBe(409);
      expect(getSessionRes.json().error.code).toBe(
        'AUTHENTICATED_CALENDAR_SESSION_CONFLICT',
      );

      const postSessionEventRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session/events',
        headers: { cookie: authCookie },
        payload: {
          eventTypeId: validTypeId,
          title: 'Should Conflict',
          startDate: '2026-06-15',
        },
      });
      expect(postSessionEventRes.statusCode).toBe(409);
      expect(postSessionEventRes.json().error.code).toBe(
        'AUTHENTICATED_CALENDAR_SESSION_CONFLICT',
      );

      const patchSessionEventRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/calendar/session/events/${validEventId}`,
        headers: { cookie: authCookie },
        payload: { title: 'Should Conflict' },
      });
      expect(patchSessionEventRes.statusCode).toBe(409);

      const deleteSessionEventRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/calendar/session/events/${validEventId}`,
        headers: { cookie: authCookie },
      });
      expect(deleteSessionEventRes.statusCode).toBe(409);

      // DELETE /calendar/session stays open so stale cookies can still be cleared
      const clearSessionRes = await app.inject({
        method: 'DELETE',
        url: '/api/v1/calendar/session',
        headers: { cookie: authCookie },
      });
      expect(clearSessionRes.statusCode).toBe(200);
      expect(clearSessionRes.json().data.success).toBe(true);

      expect(anonCalSpy).not.toHaveBeenCalled();
      expect(combinedSpy).not.toHaveBeenCalled();
      expect(createSpy).not.toHaveBeenCalled();
      expect(updateSpy).not.toHaveBeenCalled();
      expect(deleteSpy).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('validates 24-hour event times at route layer and forwards country filters on POST /api/v1/calendar/export', async () => {
    const validTypeId = '33333333-3333-4333-8333-333333333333';
    const missingCalError = new (
      await import('../../src/services/calendar/calendar.interface.js')
    ).CalendarNotFoundError('No active official or personal calendar available for export');

    const createSpy = vi.fn().mockResolvedValue({
      id: '44444444-4444-4444-8444-444444444444',
      title: 'Timed Session',
      startTime: '09:00:00',
      allDay: false,
      sourceType: 'USER',
      isReadOnly: false,
    });
    const exportSpy = vi.fn().mockImplementation(async (_ctx: unknown, opts: any) => {
      if (opts.country === 'ug') {
        throw missingCalError;
      }
      return {
        exportId: '55555555-5555-4555-8555-555555555555',
        calendarId: '66666666-6666-4666-8666-666666666666',
        exportType: 'PDF',
        status: 'COMPLETED',
        downloadUrl: 'https://cdn.example.com/export.pdf',
        expiresAt: new Date(Date.now() + 86400_000),
        eventCount: 2,
      };
    });

    const mockCalService = {
      createEvent: createSpy,
      exportCalendar: exportSpy,
    } as unknown as CalendarService;

    const app = enableTestCsrfAutoInject(
      buildApp({
        services: {
          authService: mockAuthService,
          calendarService: mockCalService,
        },
      }),
    );
    await app.ready();

    try {
      const authCookie = `${SESSION_COOKIE_NAME}=valid-cal-token`;

      // Invalid HH:MM -> 400
      const badTimeRes = await app.inject({
        method: 'POST',
        url: '/api/v1/me/calendar/events',
        headers: { cookie: authCookie },
        payload: {
          eventTypeId: validTypeId,
          title: 'Invalid Time',
          startDate: '2026-06-01',
          startTime: '25:99',
          allDay: false,
        },
      });
      expect(badTimeRes.statusCode).toBe(400);
      expect(badTimeRes.json().error.code).toBe('VALIDATION_ERROR');

      // allDay: true with startTime -> 400
      const conflictTimeRes = await app.inject({
        method: 'POST',
        url: '/api/v1/me/calendar/events',
        headers: { cookie: authCookie },
        payload: {
          eventTypeId: validTypeId,
          title: 'All Day Conflict',
          startDate: '2026-06-01',
          startTime: '09:00',
          allDay: true,
        },
      });
      expect(conflictTimeRes.statusCode).toBe(400);
      expect(conflictTimeRes.json().error.code).toBe('VALIDATION_ERROR');
      expect(createSpy).not.toHaveBeenCalled();

      // Empty string startTime preprocessed to null when allDay=true -> 201
      const okAllDayRes = await app.inject({
        method: 'POST',
        url: '/api/v1/me/calendar/events',
        headers: { cookie: authCookie },
        payload: {
          eventTypeId: validTypeId,
          title: '  Trimmed Title  ',
          startDate: '2026-06-01',
          startTime: '',
          allDay: true,
        },
      });
      expect(okAllDayRes.statusCode).toBe(201);
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({ isAuthenticated: true }),
        expect.objectContaining({
          title: 'Trimmed Title',
          startTime: null,
          allDay: true,
        }),
      );

      // Export forwards country/educationLevel/eventType/includeShared
      const exportOkRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/export',
        payload: {
          format: 'PDF',
          country: 'ke',
          academicYear: '2026',
          educationLevel: 'primary',
          eventType: 'holiday',
          includeShared: false,
        },
      });
      expect(exportOkRes.statusCode).toBe(200);
      expect(exportSpy).toHaveBeenCalledWith(
        expect.any(Object),
        expect.objectContaining({
          format: 'PDF',
          country: 'ke',
          academicYear: '2026',
          educationLevel: 'primary',
          eventType: 'holiday',
          includeShared: false,
        }),
        expect.any(Object),
      );

      // Missing calendar -> 404 CALENDAR_NOT_FOUND
      const exportMissingRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/export',
        payload: {
          format: 'PDF',
          country: 'ug',
        },
      });
      expect(exportMissingRes.statusCode).toBe(404);
      expect(exportMissingRes.json().error.code).toBe('CALENDAR_NOT_FOUND');
    } finally {
      await app.close();
    }
  });

  it('enforces cookie-only UUID anonymous session transport: ignores X-Calendar-Session header, omits sessionId from JSON, rejects malformed cookies with 400, and propagates 410 expiry', async () => {
    const validAnonSessionUuid = '77777777-7777-4777-8777-777777777777';
    const validTypeId = '33333333-3333-4333-8333-333333333333';
    const { ExpiredSessionError } = await import(
      '../../src/services/calendar/calendar.interface.js'
    );

    const anonCalSpy = vi.fn().mockImplementation(async (sid: string) => {
      if (sid === validAnonSessionUuid) {
        throw new ExpiredSessionError();
      }
      return {
        id: '88888888-8888-4888-8888-888888888888',
        name: 'My Personal Calendar',
        calendarScope: 'ANONYMOUS_SESSION',
        sessionId: null,
        userId: null,
        status: 'ACTIVE',
      };
    });
    const combinedSpy = vi.fn().mockResolvedValue({
      calendar: { id: '88888888-8888-4888-8888-888888888888', sessionId: null },
      officialEvents: [],
      personalEvents: [],
      events: [],
    });
    const createSpy = vi.fn().mockResolvedValue({
      id: '99999999-9999-4999-8999-999999999999',
      title: 'Cookie Only Event',
    });
    const transferSpy = vi.fn();
    const exportSpy = vi.fn().mockResolvedValue({
      exportId: '55555555-5555-4555-8555-555555555555',
      calendarId: '66666666-6666-4666-8666-666666666666',
      exportType: 'PDF',
      status: 'COMPLETED',
      downloadUrl: 'https://cdn.example.com/export.pdf',
      expiresAt: new Date(Date.now() + 86400_000),
      eventCount: 0,
    });

    const mockCalService = {
      getOrCreateAnonymousCalendar: anonCalSpy,
      getCombinedCalendar: combinedSpy,
      createEvent: createSpy,
      transferAnonymousSession: transferSpy,
      exportCalendar: exportSpy,
    } as unknown as CalendarService;

    const app = enableTestCsrfAutoInject(
      buildApp({
        services: {
          authService: mockAuthService,
          calendarService: mockCalService,
        },
      }),
    );
    await app.ready();

    try {
      // 1. POST /calendar/session mints UUID cookie and omits sessionId from JSON body
      const initRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session',
      });
      expect(initRes.statusCode).toBe(200);
      expect(initRes.json().data.sessionId).toBeUndefined();
      expect(initRes.json().data.calendar.sessionId).toBeNull();
      expect(initRes.cookies.find((c) => c.name === CALENDAR_SESSION_COOKIE_NAME)?.value).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );

      // 2. X-Calendar-Session header is completely ignored across GET/POST/transfer/export
      const spoofedHeaderId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

      const getWithHeaderRes = await app.inject({
        method: 'GET',
        url: '/api/v1/calendar/session',
        headers: { 'x-calendar-session': spoofedHeaderId },
      });
      expect(getWithHeaderRes.statusCode).toBe(404);
      expect(combinedSpy).not.toHaveBeenCalled();

      const createWithHeaderRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session/events',
        headers: { 'x-calendar-session': spoofedHeaderId },
        payload: {
          eventTypeId: validTypeId,
          title: 'Header Spoof Test',
          startDate: '2026-06-15',
        },
      });
      expect(createWithHeaderRes.statusCode).toBe(201);
      // Should have auto-generated a fresh cookie UUID instead of trusting the header
      expect(createSpy.mock.calls[0]?.[0]?.sessionId).not.toBe(spoofedHeaderId);

      const transferWithHeaderRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session/transfer',
        headers: {
          cookie: `${SESSION_COOKIE_NAME}=valid-cal-token`,
          'x-calendar-session': spoofedHeaderId,
        },
      });
      expect(transferWithHeaderRes.statusCode).toBe(400);
      expect(transferWithHeaderRes.json().error.code).toBe('NO_ANONYMOUS_SESSION_TO_TRANSFER');
      expect(transferSpy).not.toHaveBeenCalled();

      const exportWithHeaderRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/export',
        headers: { 'x-calendar-session': spoofedHeaderId },
        payload: { format: 'PDF' },
      });
      expect(exportWithHeaderRes.statusCode).toBe(200);
      expect(exportSpy.mock.calls[0]?.[0]?.sessionId).toBeUndefined();

      // 3. Malformed calendar_session cookie returns 400 VALIDATION_ERROR without creating a new session, while DELETE remains open
      const badCookieRoutes: Array<{ method: 'POST' | 'GET'; url: string; payload?: object }> = [
        { method: 'GET', url: '/api/v1/calendar/session' },
        { method: 'POST', url: '/api/v1/calendar/session' },
        {
          method: 'POST',
          url: '/api/v1/calendar/session/events',
          payload: {
            eventTypeId: validTypeId,
            title: 'Should Reject Bad Cookie',
            startDate: '2026-06-15',
          },
        },
        { method: 'POST', url: '/api/v1/calendar/export', payload: { format: 'PDF' } },
      ];
      createSpy.mockClear();
      anonCalSpy.mockClear();

      for (const reqSpec of badCookieRoutes) {
        const badRes = await app.inject({
          method: reqSpec.method,
          url: reqSpec.url,
          headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=malformed-not-uuid` },
          payload: reqSpec.payload,
        });
        expect(badRes.statusCode).toBe(400);
        expect(badRes.json().error.code).toBe('VALIDATION_ERROR');
        expect(badRes.cookies.some((c) => c.name === CALENDAR_SESSION_COOKIE_NAME)).toBe(false);
      }
      expect(createSpy).not.toHaveBeenCalled();
      expect(anonCalSpy).not.toHaveBeenCalled();

      const badTransferRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session/transfer',
        headers: {
          cookie: `${SESSION_COOKIE_NAME}=valid-cal-token; ${CALENDAR_SESSION_COOKIE_NAME}=malformed-not-uuid`,
        },
      });
      expect(badTransferRes.statusCode).toBe(400);
      expect(badTransferRes.json().error.code).toBe('VALIDATION_ERROR');
      expect(transferSpy).not.toHaveBeenCalled();

      // DELETE /calendar/session stays open so malformed cookies can still be cleared
      const clearBadCookieRes = await app.inject({
        method: 'DELETE',
        url: '/api/v1/calendar/session',
        headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=malformed-not-uuid` },
      });
      expect(clearBadCookieRes.statusCode).toBe(200);
      expect(clearBadCookieRes.json().data.success).toBe(true);

      // 4. Expired or ARCHIVED session returns 410 CALENDAR_SESSION_EXPIRED cleanly
      const expiredInitRes = await app.inject({
        method: 'POST',
        url: '/api/v1/calendar/session',
        headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=${validAnonSessionUuid}` },
      });
      expect(expiredInitRes.statusCode).toBe(410);
      expect(expiredInitRes.json().error.code).toBe('CALENDAR_SESSION_EXPIRED');
    } finally {
      await app.close();
    }
  });

  it('WP3 route regression: returns 410 CALENDAR_SESSION_EXPIRED for archived/expired anonymous sessions, 403 for mismatched ownership, 410 CALENDAR_EXPORT_EXPIRED for expired export links, and preserves authenticated access', async () => {
    const ownerSessionId = '11111111-1111-4111-8111-111111111111';
    const otherSessionId = '22222222-2222-4222-8222-222222222222';
    const anonCalId = '33333333-3333-4333-8333-333333333333';
    const userCalId = '44444444-4444-4444-8444-444444444444';
    const eventId = '55555555-5555-4555-8555-555555555555';
    const exportId = '66666666-6666-4666-8666-666666666666';
    const eventTypeId = '77777777-7777-4777-8777-777777777777';
    const now = new Date();

    const makeMockDb = (selectQueue: unknown[][]) => {
      const queue = [...selectQueue];
      const nextChain = () => {
        const result = queue.shift() ?? [];
        const chain: any = {
          from: () => chain,
          innerJoin: () => chain,
          leftJoin: () => chain,
          where: () => chain,
          orderBy: () => chain,
          limit: () => chain,
          then: (resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) =>
            Promise.resolve(result).then(resolve, reject),
        };
        return chain;
      };
      return {
        select: vi.fn(() => nextChain()),
        delete: vi.fn(() => ({ where: vi.fn(async () => []) })),
      } as unknown as AppDatabase;
    };

    const baseAnonEvent = {
      event: {
        id: eventId,
        calendarId: anonCalId,
        eventTypeId,
        title: 'Guest Note',
        description: null,
        startDate: '2026-07-01',
        endDate: null,
        startTime: null,
        endTime: null,
        allDay: true,
        location: null,
        sourceType: 'USER',
        sourceId: null,
        visibility: 'PRIVATE',
        status: 'ACTIVE',
        recurrenceRuleId: null,
        createdAt: now,
        updatedAt: now,
        createdBy: null,
        updatedBy: null,
      },
      eventType: { name: 'Personal', slug: 'personal' },
    };
    const makeAnonCal = (overrides: Record<string, unknown> = {}) => ({
      calendar: {
        id: anonCalId,
        name: 'Guest Calendar',
        description: null,
        calendarScope: 'ANONYMOUS_SESSION',
        countryId: null,
        curriculumId: null,
        educationLevelId: null,
        schoolId: null,
        userId: null,
        sessionId: ownerSessionId,
        academicYear: null,
        status: 'ACTIVE',
        expiresAt: new Date(now.getTime() + 60_000),
        createdAt: now,
        updatedAt: now,
        ...overrides,
      },
      countryStatus: null,
    });

    const selectQueue: unknown[][] = [
      // 1. PATCH matching ARCHIVED anonymous session -> 410 CALENDAR_SESSION_EXPIRED
      [baseAnonEvent],
      [makeAnonCal({ status: 'ARCHIVED' })],
      // 2. DELETE matching expired anonymous session -> 410 CALENDAR_SESSION_EXPIRED
      [baseAnonEvent],
      [makeAnonCal({ expiresAt: new Date(now.getTime() - 1_000) })],
      // 3. PATCH mismatched anonymous session -> 403 UNAUTHORIZED_CALENDAR_ACCESS
      [baseAnonEvent],
      [makeAnonCal({ status: 'ARCHIVED' })],
      // 4. GET /calendar/export/:id matching ARCHIVED session -> 410 CALENDAR_SESSION_EXPIRED
      [
        {
          id: exportId,
          calendarId: anonCalId,
          exportType: 'PDF',
          status: 'COMPLETED',
          storageKey: 'calendar-exports/anon.pdf',
          expiresAt: new Date(now.getTime() + 60_000),
        },
      ],
      [makeAnonCal({ status: 'ARCHIVED' })],
      // 5. GET /calendar/export/:id expired export link on ACTIVE session -> 410 CALENDAR_EXPORT_EXPIRED
      [
        {
          id: exportId,
          calendarId: anonCalId,
          exportType: 'PDF',
          status: 'COMPLETED',
          storageKey: 'calendar-exports/anon-expired.pdf',
          expiresAt: new Date(now.getTime() - 1_000),
        },
      ],
      [makeAnonCal()],
      // 6. Authenticated DELETE /me/calendar/events/:id -> 200
      [{ event: { ...baseAnonEvent.event, calendarId: userCalId }, eventType: baseAnonEvent.eventType }],
      [
        {
          calendar: {
            ...makeAnonCal().calendar,
            id: userCalId,
            calendarScope: 'USER',
            userId: mockUser.id,
            sessionId: null,
            expiresAt: null,
          },
          countryStatus: null,
        },
      ],
    ];

    const realCalService = new CalendarService({
      db: makeMockDb(selectQueue),
      storageProvider: new MemoryStorageProvider(),
    });

    const app = enableTestCsrfAutoInject(
      buildApp({
        services: {
          authService: mockAuthService,
          calendarService: realCalService,
        },
      }),
    );
    await app.ready();

    try {
      const archivedPatch = await app.inject({
        method: 'PATCH',
        url: `/api/v1/calendar/session/events/${eventId}`,
        headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=${ownerSessionId}` },
        payload: { title: 'Updated' },
      });
      expect(archivedPatch.statusCode).toBe(410);
      expect(archivedPatch.json().error.code).toBe('CALENDAR_SESSION_EXPIRED');

      const expiredDelete = await app.inject({
        method: 'DELETE',
        url: `/api/v1/calendar/session/events/${eventId}`,
        headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=${ownerSessionId}` },
      });
      expect(expiredDelete.statusCode).toBe(410);
      expect(expiredDelete.json().error.code).toBe('CALENDAR_SESSION_EXPIRED');

      const mismatchedPatch = await app.inject({
        method: 'PATCH',
        url: `/api/v1/calendar/session/events/${eventId}`,
        headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=${otherSessionId}` },
        payload: { title: 'Hijack' },
      });
      expect(mismatchedPatch.statusCode).toBe(403);
      expect(mismatchedPatch.json().error.code).toBe('UNAUTHORIZED_CALENDAR_ACCESS');

      const archivedExportGet = await app.inject({
        method: 'GET',
        url: `/api/v1/calendar/export/${exportId}`,
        headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=${ownerSessionId}` },
      });
      expect(archivedExportGet.statusCode).toBe(410);
      expect(archivedExportGet.json().error.code).toBe('CALENDAR_SESSION_EXPIRED');

      const expiredLinkExportGet = await app.inject({
        method: 'GET',
        url: `/api/v1/calendar/export/${exportId}`,
        headers: { cookie: `${CALENDAR_SESSION_COOKIE_NAME}=${ownerSessionId}` },
      });
      expect(expiredLinkExportGet.statusCode).toBe(410);
      expect(expiredLinkExportGet.json().error.code).toBe('CALENDAR_EXPORT_EXPIRED');

      const authedDelete = await app.inject({
        method: 'DELETE',
        url: `/api/v1/me/calendar/events/${eventId}`,
        headers: { cookie: `${SESSION_COOKIE_NAME}=valid-cal-token` },
      });
      expect(authedDelete.statusCode).toBe(200);
      expect(authedDelete.json().data.success).toBe(true);
    } finally {
      await app.close();
    }
  });
});
