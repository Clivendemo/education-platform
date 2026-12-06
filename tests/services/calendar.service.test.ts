import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import { getDb, closeDatabase, type AppDatabase } from '../../src/db/index.js';
import {
  calendars,
  calendarEvents,
  countries,
  users,
} from '../../src/db/schemas.js';
import { CalendarService } from '../../src/services/calendar/calendar.service.js';
import { MemoryStorageProvider } from '../../src/services/storage/memory-storage-provider.js';
import {
  PdfCalendarExportProvider,
  sanitizePdfText,
} from '../../src/services/calendar/export/pdf-calendar-export-provider.js';
import {
  OfficialCalendarModificationError,
  UnauthorizedCalendarAccessError,
  InvalidEventDateError,
  CalendarNotFoundError,
  CalendarEventNotFoundError,
  ExpiredSessionError,
  CalendarExportExpiredError,
  InvalidCalendarIdentifierError,
  CalendarError,
} from '../../src/services/calendar/calendar.interface.js';
import { withDbRetry } from '../helpers/db-retry.js';
import { setupCalendarSchema } from '../../src/db/seeds/calendar-setup.js';

const isDbAvailable = Boolean(process.env.DATABASE_TEST_URL || process.env.DATABASE_URL);

describe.skipIf(!isDbAvailable)('Calendar Service Unit & Functional Tests', () => {
  let db: AppDatabase;
  let storageProvider: MemoryStorageProvider;
  let calendarService: CalendarService;
  let testCountryId: string;
  let testCountryUrlPrefix: string;
  let testUserId: string;
  let holidayTypeId: string;
  let examTypeId: string;
  let personalTypeId: string;
  const createdCalendarIds: string[] = [];

  beforeAll(async () => {
    db = getDb();
    await withDbRetry(() => setupCalendarSchema(db));
    storageProvider = new MemoryStorageProvider();
    calendarService = new CalendarService({ db, storageProvider });

    // Country
    const [c] = await withDbRetry(async () =>
      db.select().from(countries).where(eq(countries.status, 'ACTIVE')).limit(1),
    );
    testCountryId = c.id;
    testCountryUrlPrefix = c.urlPrefix;

    // User
    const [u] = await withDbRetry(async () =>
      db.select().from(users).limit(1),
    );
    testUserId = u.id;

    // Event types
    const types = await calendarService.getEventTypes();
    holidayTypeId = types.find((t) => t.slug === 'holiday')!.id;
    examTypeId = types.find((t) => t.slug === 'examination')!.id;
    personalTypeId = types.find((t) => t.slug === 'personal')!.id;
  }, 120000);

  afterAll(async () => {
    if (!db) return;
    for (const calId of createdCalendarIds) {
      await withDbRetry(async () => {
        await db.delete(calendars).where(eq(calendars.id, calId));
      }).catch(() => {});
    }
    await closeDatabase();
  });

  describe('1. Anonymous Session Lifecycle & Rolling Expiry', () => {
    it('creates an anonymous calendar with 7-day rolling expiry', async () => {
      const sessionId = `test-session-${Date.now()}`;
      const cal = await calendarService.getOrCreateAnonymousCalendar(sessionId);
      createdCalendarIds.push(cal.id);

      expect(cal.calendarScope).toBe('ANONYMOUS_SESSION');
      expect(cal.sessionId).toBeNull();
      expect(cal.expiresAt).toBeDefined();

      const timeDiff = cal.expiresAt!.getTime() - Date.now();
      expect(timeDiff).toBeGreaterThan(6 * 24 * 3600 * 1000);
      expect(timeDiff).toBeLessThanOrEqual(7 * 24 * 3600 * 1000);
    });

    it('extends rolling expiry on subsequent access', async () => {
      const sessionId = `touch-session-${Date.now()}`;
      const cal1 = await calendarService.getOrCreateAnonymousCalendar(sessionId);
      createdCalendarIds.push(cal1.id);

      // Simulate passage of time
      await new Promise((r) => setTimeout(r, 20));
      const cal2 = await calendarService.getOrCreateAnonymousCalendar(sessionId);

      expect(cal2.id).toBe(cal1.id);
      expect(cal2.expiresAt!.getTime()).toBeGreaterThanOrEqual(cal1.expiresAt!.getTime());
    });

    it('throws ExpiredSessionError when attempting to access an already-expired or ARCHIVED anonymous session', async () => {
      const expiredSessionId = `expired-session-${Date.now()}`;
      const [expiredRow] = await withDbRetry(async () =>
        db
          .insert(calendars)
          .values({
            name: 'Expired Guest Calendar',
            calendarScope: 'ANONYMOUS_SESSION',
            sessionId: expiredSessionId,
            status: 'ACTIVE',
            expiresAt: new Date(Date.now() - 60_000),
          })
          .returning(),
      );
      createdCalendarIds.push(expiredRow.id);

      await expect(
        calendarService.getOrCreateAnonymousCalendar(expiredSessionId),
      ).rejects.toThrow(ExpiredSessionError);

      const archivedSessionId = `archived-session-${Date.now()}`;
      const [archivedRow] = await withDbRetry(async () =>
        db
          .insert(calendars)
          .values({
            name: 'Archived Guest Calendar',
            calendarScope: 'ANONYMOUS_SESSION',
            sessionId: archivedSessionId,
            status: 'ARCHIVED',
            expiresAt: new Date(Date.now() + 3_600_000),
          })
          .returning(),
      );
      createdCalendarIds.push(archivedRow.id);

      await expect(
        calendarService.getOrCreateAnonymousCalendar(archivedSessionId),
      ).rejects.toThrow(ExpiredSessionError);
    });
  });

  describe('2. Combined Calendar & Chronological Event Merging', () => {
    it('merges official events with personal events and marks read-only properties', async () => {
      // 1. Create an official calendar and events
      const [officialCal] = await withDbRetry(async () =>
        db
          .insert(calendars)
          .values({
            name: `Official Ministry Calendar ${Date.now()}`,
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
          eventTypeId: holidayTypeId,
          title: 'Madaraka Day Holiday',
          startDate: '2026-06-01',
          sourceType: 'OFFICIAL',
          status: 'ACTIVE',
        }),
      );

      // 2. Create anonymous session and personal event
      const sessionId = `merge-session-${Date.now()}`;
      const anonContext = { sessionId, isAuthenticated: false };

      await calendarService.createEvent(anonContext, {
        eventTypeId: personalTypeId,
        title: 'My Math Study Group',
        startDate: '2026-05-15',
        startTime: '10:00:00',
        endTime: '12:00:00',
        allDay: false,
      });

      // 3. Fetch combined calendar
      const view = await calendarService.getCombinedCalendar(anonContext, {
        countryId: testCountryId,
        academicYear: '2026',
      });
      createdCalendarIds.push(view.calendar.id);

      expect(view.officialEvents.length).toBeGreaterThanOrEqual(1);
      expect(view.personalEvents.length).toBeGreaterThanOrEqual(1);

      // Verify read-only marking
      const officialItem = view.events.find((e) => e.title === 'Madaraka Day Holiday');
      expect(officialItem).toBeDefined();
      expect(officialItem!.isReadOnly).toBe(true);
      expect(officialItem!.sourceType).toBe('OFFICIAL');

      const personalItem = view.events.find((e) => e.title === 'My Math Study Group');
      expect(personalItem).toBeDefined();
      expect(personalItem!.isReadOnly).toBe(false);
      expect(personalItem!.sourceType).toBe('USER');

      // Verify chronological order (May 15 before June 01)
      const mayIndex = view.events.findIndex((e) => e.startDate === '2026-05-15');
      const juneIndex = view.events.findIndex((e) => e.startDate === '2026-06-01');
      expect(mayIndex).toBeLessThan(juneIndex);
    });
  });

  describe('3. Ownership Gating & Protection Invariants', () => {
    it('prohibits creating an event on an OFFICIAL calendar through personal event API', async () => {
      const [officialCal] = await withDbRetry(async () =>
        db
          .insert(calendars)
          .values({
            name: `Protected Official Calendar ${Date.now()}`,
            calendarScope: 'OFFICIAL',
            status: 'ACTIVE',
          })
          .returning(),
      );
      createdCalendarIds.push(officialCal.id);

      const context = { userId: testUserId, isAuthenticated: true };

      await expect(
        calendarService.createEvent(context, {
          calendarId: officialCal.id, // Targeting official calendar!
          eventTypeId: personalTypeId,
          title: 'Illegal Event on Official Calendar',
          startDate: '2026-07-01',
        }),
      ).rejects.toThrow(OfficialCalendarModificationError);
    });

    it('prohibits updating or deleting official events', async () => {
      const [officialCal] = await withDbRetry(async () =>
        db
          .insert(calendars)
          .values({
            name: `Official Protected Events ${Date.now()}`,
            calendarScope: 'OFFICIAL',
            status: 'ACTIVE',
          })
          .returning(),
      );
      createdCalendarIds.push(officialCal.id);

      const [officialEv] = await withDbRetry(async () =>
        db
          .insert(calendarEvents)
          .values({
            calendarId: officialCal.id,
            eventTypeId: examTypeId,
            title: 'KCSE Official Exam',
            startDate: '2026-11-01',
            sourceType: 'OFFICIAL',
            status: 'ACTIVE',
          })
          .returning(),
      );

      const context = { userId: testUserId, isAuthenticated: true };

      await expect(
        calendarService.updateEvent(context, officialEv.id, {
          title: 'Hacked Official Title',
        }),
      ).rejects.toThrow(OfficialCalendarModificationError);

      await expect(
        calendarService.deleteEvent(context, officialEv.id),
      ).rejects.toThrow(OfficialCalendarModificationError);
    });

    it('prohibits cross-session event access (Session B cannot update or delete Session A event)', async () => {
      const sessionA = `session-a-${Date.now()}`;
      const sessionB = `session-b-${Date.now()}`;

      const evA = await calendarService.createEvent(
        { sessionId: sessionA, isAuthenticated: false },
        {
          eventTypeId: personalTypeId,
          title: 'Session A Private Event',
          startDate: '2026-04-10',
        },
      );

      // Session B attempts update
      await expect(
        calendarService.updateEvent(
          { sessionId: sessionB, isAuthenticated: false },
          evA.id,
          { title: 'Session B Tampered Title' },
        ),
      ).rejects.toThrow(UnauthorizedCalendarAccessError);

      // Session B attempts delete
      await expect(
        calendarService.deleteEvent(
          { sessionId: sessionB, isAuthenticated: false },
          evA.id,
        ),
      ).rejects.toThrow(UnauthorizedCalendarAccessError);
    });

    it('rejects invalid event dates (end_date < start_date or time order mismatch)', async () => {
      const context = { sessionId: `date-val-${Date.now()}`, isAuthenticated: false };

      await expect(
        calendarService.createEvent(context, {
          eventTypeId: personalTypeId,
          title: 'Invalid Date Range Event',
          startDate: '2026-08-20',
          endDate: '2026-08-10', // End precedes start!
        }),
      ).rejects.toThrow(InvalidEventDateError);

      await expect(
        calendarService.createEvent(context, {
          eventTypeId: personalTypeId,
          title: 'Invalid Time Range Event',
          startDate: '2026-08-20',
          endDate: '2026-08-20',
          startTime: '15:00:00',
          endTime: '11:00:00', // End precedes start!
          allDay: false,
        }),
      ).rejects.toThrow(InvalidEventDateError);
    });
  });

  describe('4. Anonymous-to-Account Calendar Transfer', () => {
    it('atomically transfers anonymous session events to authenticated user account', async () => {
      const sessionId = `transfer-source-${Date.now()}`;
      const anonContext = { sessionId, isAuthenticated: false };

      // Add 2 events to anonymous calendar
      await calendarService.createEvent(anonContext, {
        eventTypeId: personalTypeId,
        title: 'Transfer Event 1: Study Algebra',
        startDate: '2026-03-01',
      });
      await calendarService.createEvent(anonContext, {
        eventTypeId: personalTypeId,
        title: 'Transfer Event 2: Physics Lab Prep',
        startDate: '2026-03-05',
      });

      // Transfer to user
      const transferResult = await calendarService.transferAnonymousSession(
        testUserId,
        sessionId,
      );

      expect(transferResult.eventCount).toBe(2);
      expect(transferResult.transferredCalendarId).toBeDefined();

      // Verify user calendar now has both events
      const userView = await calendarService.getCombinedCalendar({
        userId: testUserId,
        isAuthenticated: true,
      });

      const titles = userView.personalEvents.map((e) => e.title);
      expect(titles).toContain('Transfer Event 1: Study Algebra');
      expect(titles).toContain('Transfer Event 2: Physics Lab Prep');
    });
  });

  describe('5. PDF Calendar Export Flow', () => {
    it('snapshots authorized calendar view and generates printable PDF export with signed URL', async () => {
      const sessionId = `pdf-export-${Date.now()}`;
      const context = { sessionId, isAuthenticated: false };

      await calendarService.createEvent(context, {
        eventTypeId: personalTypeId,
        title: 'Chemistry Revision Session',
        startDate: '2026-09-12',
        location: 'School Library',
      });

      const exportResult = await calendarService.exportCalendar(context, {
        title: 'My Custom Term Calendar 2026',
        academicYear: '2026',
      });

      expect(exportResult.exportId).toBeDefined();
      expect(exportResult.exportType).toBe('PDF');
      expect(exportResult.status).toBe('COMPLETED');
      expect(exportResult.downloadUrl).toBeDefined();
      expect(exportResult.downloadUrl.length).toBeGreaterThan(10);
      expect(exportResult.eventCount).toBeGreaterThanOrEqual(1);

      // Verify retrieval of export
      const retrieved = await calendarService.getExport(context, exportResult.exportId);
      expect(retrieved.status).toBe('COMPLETED');
      expect(retrieved.downloadUrl).toBeDefined();
    });
  });

  describe('6. Official Calendar Filtering, Event Detail & Security Invariants', () => {
    it('supports country urlPrefix, eventType slug, all 5 date-range overlap cases, missing endDate, and never falls back to global on unmatched country', async () => {
      const [officialCal] = await withDbRetry(async () =>
        db
          .insert(calendars)
          .values({
            name: `Kenya Official Stage 1 ${Date.now()}`,
            calendarScope: 'OFFICIAL',
            countryId: testCountryId,
            academicYear: '2027',
            status: 'ACTIVE',
          })
          .returning(),
      );
      createdCalendarIds.push(officialCal.id);

      const [
        startsBeforeEndsInside,
        startsInsideEndsAfter,
        enclosingRange,
        outsideBefore,
        outsideAfter,
        noEndDateInside,
        noEndDateOutside,
      ] = await withDbRetry(async () =>
        db
          .insert(calendarEvents)
          .values([
            {
              calendarId: officialCal.id,
              eventTypeId: holidayTypeId,
              title: 'Starts Before Ends Within',
              startDate: '2027-03-28',
              endDate: '2027-04-05',
              sourceType: 'OFFICIAL',
              visibility: 'PUBLIC',
              status: 'ACTIVE',
            },
            {
              calendarId: officialCal.id,
              eventTypeId: holidayTypeId,
              title: 'Starts Within Ends After',
              startDate: '2027-04-25',
              endDate: '2027-05-05',
              sourceType: 'OFFICIAL',
              visibility: 'PUBLIC',
              status: 'ACTIVE',
            },
            {
              calendarId: officialCal.id,
              eventTypeId: holidayTypeId,
              title: 'Encloses Entire Range',
              startDate: '2027-03-20',
              endDate: '2027-05-10',
              sourceType: 'OFFICIAL',
              visibility: 'PUBLIC',
              status: 'ACTIVE',
            },
            {
              calendarId: officialCal.id,
              eventTypeId: holidayTypeId,
              title: 'Outside Before Range',
              startDate: '2027-03-01',
              endDate: '2027-03-20',
              sourceType: 'OFFICIAL',
              visibility: 'PUBLIC',
              status: 'ACTIVE',
            },
            {
              calendarId: officialCal.id,
              eventTypeId: holidayTypeId,
              title: 'Outside After Range',
              startDate: '2027-05-05',
              endDate: '2027-05-12',
              sourceType: 'OFFICIAL',
              visibility: 'PUBLIC',
              status: 'ACTIVE',
            },
            {
              calendarId: officialCal.id,
              eventTypeId: holidayTypeId,
              title: 'Single Day Inside No End Date',
              startDate: '2027-04-15',
              endDate: null,
              sourceType: 'OFFICIAL',
              visibility: 'PUBLIC',
              status: 'ACTIVE',
            },
            {
              calendarId: officialCal.id,
              eventTypeId: holidayTypeId,
              title: 'Single Day Outside No End Date',
              startDate: '2027-03-31',
              endDate: null,
              sourceType: 'OFFICIAL',
              visibility: 'PUBLIC',
              status: 'ACTIVE',
            },
          ])
          .returning(),
      );

      // Requested range: 2027-04-01 .. 2027-04-30
      const filtered = await calendarService.getOfficialCalendar({
        country: testCountryUrlPrefix,
        academicYear: '2027',
        eventType: 'holiday',
        startDate: '2027-04-01',
        endDate: '2027-04-30',
      });
      const returnedIds = new Set(filtered.events.map((e) => e.id));
      expect(filtered.calendars.some((c) => c.id === officialCal.id)).toBe(true);
      expect(returnedIds.has(startsBeforeEndsInside.id)).toBe(true);
      expect(returnedIds.has(startsInsideEndsAfter.id)).toBe(true);
      expect(returnedIds.has(enclosingRange.id)).toBe(true);
      expect(returnedIds.has(noEndDateInside.id)).toBe(true);
      expect(returnedIds.has(outsideBefore.id)).toBe(false);
      expect(returnedIds.has(outsideAfter.id)).toBe(false);
      expect(returnedIds.has(noEndDateOutside.id)).toBe(false);

      // Unmatched country must return empty without global fallback
      const unmatched = await calendarService.getOfficialCalendar({
        country: 'non-existent-country-zz',
        academicYear: '2027',
      });
      expect(unmatched).toEqual({ calendar: null, calendars: [], events: [] });
    });

    it('returns official event detail only for public active official events and 404 for private, cancelled, or personal events', async () => {
      const [officialCal] = await withDbRetry(async () =>
        db
          .insert(calendars)
          .values({
            name: `Official Detail Test ${Date.now()}`,
            calendarScope: 'OFFICIAL',
            countryId: testCountryId,
            academicYear: '2027',
            status: 'ACTIVE',
          })
          .returning(),
      );
      createdCalendarIds.push(officialCal.id);

      const [publicEvent, privateEvent, cancelledEvent] = await withDbRetry(async () =>
        db
          .insert(calendarEvents)
          .values([
            {
              calendarId: officialCal.id,
              eventTypeId: examTypeId,
              title: 'Public National Assessment',
              startDate: '2027-10-15',
              sourceType: 'OFFICIAL',
              visibility: 'PUBLIC',
              status: 'ACTIVE',
            },
            {
              calendarId: officialCal.id,
              eventTypeId: examTypeId,
              title: 'Internal Draft Assessment',
              startDate: '2027-10-20',
              sourceType: 'OFFICIAL',
              visibility: 'PRIVATE',
              status: 'ACTIVE',
            },
            {
              calendarId: officialCal.id,
              eventTypeId: examTypeId,
              title: 'Cancelled Official Assessment',
              startDate: '2027-10-22',
              sourceType: 'OFFICIAL',
              visibility: 'PUBLIC',
              status: 'CANCELLED',
            },
          ])
          .returning(),
      );

      const personalEv = await calendarService.createEvent(
        { sessionId: `detail-isolation-${Date.now()}`, isAuthenticated: false },
        {
          eventTypeId: personalTypeId,
          title: 'Personal Event Hidden From Official Detail',
          startDate: '2027-10-25',
        },
      );
      createdCalendarIds.push(personalEv.calendarId);

      const detail = await calendarService.getOfficialEventById(publicEvent.id);
      expect(detail.id).toBe(publicEvent.id);
      expect(detail.isReadOnly).toBe(true);
      expect(detail.calendar.id).toBe(officialCal.id);

      await expect(
        calendarService.getOfficialEventById(privateEvent.id),
      ).rejects.toThrow(CalendarEventNotFoundError);

      await expect(
        calendarService.getOfficialEventById(cancelledEvent.id),
      ).rejects.toThrow(CalendarEventNotFoundError);

      await expect(
        calendarService.getOfficialEventById(personalEv.id),
      ).rejects.toThrow(CalendarEventNotFoundError);
    });

    it('creates personal events as PRIVATE and does not duplicate official events into personalEvents when unauthenticated', async () => {
      const created = await calendarService.createEvent(
        { sessionId: `priv-session-${Date.now()}`, isAuthenticated: false },
        {
          eventTypeId: personalTypeId,
          title: 'Private Study Goal',
          startDate: '2027-02-10',
        },
      );
      createdCalendarIds.push(created.calendarId);
      expect(created.visibility).toBe('PRIVATE');

      const preview = await calendarService.getCombinedCalendar(
        { isAuthenticated: false },
        { academicYear: '2026' },
      );
      expect(preview.personalEvents).toEqual([]);
    });
  });
});

describe('Calendar Service Official Filtering & Security Unit Tests (Mocked DB)', () => {
  const kenyaId = '11111111-1111-4111-8111-111111111111';
  const primaryLevelId = '22222222-2222-4222-8222-222222222222';
  const cbcCurriculumId = '33333333-3333-4333-8333-333333333333';
  const holidayTypeId = '44444444-4444-4444-8444-444444444444';
  const personalTypeId = '55555555-5555-4555-8555-555555555555';
  const primaryCalId = '66666666-6666-4666-8666-666666666666';
  const sharedCalId = '77777777-7777-4777-8777-777777777777';
  const schoolCalId = '88888888-8888-4888-8888-888888888888';
  const userCalId = '99999999-9999-4999-8999-999999999999';
  const eventId1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const eventId2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const exportId1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const userId1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

  function createMockDb(options: {
    selectQueue?: unknown[][];
    insertReturning?: unknown[];
    updateReturning?: unknown[];
    onInsertValues?: (vals: Record<string, unknown>) => void;
  }) {
    const queue = [...(options.selectQueue ?? [])];
    const makeSelectChain = () => {
      const nextResult = queue.shift() ?? [];
      const chain: any = {
        from: () => chain,
        innerJoin: () => chain,
        leftJoin: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: () => chain,
        for: () => chain,
        then: (resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) =>
          Promise.resolve(nextResult).then(resolve, reject),
      };
      return chain;
    };

    return {
      select: vi.fn(() => makeSelectChain()),
      insert: vi.fn(() => ({
        values: vi.fn((vals: Record<string, unknown>) => {
          options.onInsertValues?.(vals);
          return {
            returning: vi.fn(async () => options.insertReturning ?? []),
          };
        }),
      })),
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(() => ({
            returning: vi.fn(async () => options.updateReturning ?? []),
          })),
        })),
      })),
      delete: vi.fn(() => ({
        where: vi.fn(async () => []),
      })),
      transaction: vi.fn(async (fn: (tx: any) => Promise<any>) => fn(createMockDb(options))),
    } as unknown as AppDatabase;
  }

  const now = new Date();
  const basePrimaryCal = {
    id: primaryCalId,
    name: 'Kenya Primary Academic Calendar 2026',
    description: 'Official Ministry term dates',
    calendarScope: 'OFFICIAL',
    countryId: kenyaId,
    curriculumId: cbcCurriculumId,
    educationLevelId: primaryLevelId,
    schoolId: null,
    userId: null,
    sessionId: null,
    academicYear: '2026',
    status: 'ACTIVE',
    expiresAt: null,
    createdAt: now,
    updatedAt: now,
    createdBy: null,
    updatedBy: null,
  };
  const baseSharedCal = {
    ...basePrimaryCal,
    id: sharedCalId,
    name: 'Kenya National Co-Curricular Calendar 2026',
    educationLevelId: null,
  };

  it('aggregates multiple active official calendars (level + shared) and attaches metadata to events', async () => {
    const db = createMockDb({
      selectQueue: [
        [{ id: kenyaId }], // country lookup 'ke'
        [{ id: primaryLevelId }], // educationLevel lookup 'primary'
        [{ id: holidayTypeId }], // eventType lookup 'holiday'
        [
          {
            calendar: baseSharedCal,
            curriculumName: 'CBC',
            curriculumSlug: 'cbc',
            educationLevelName: null,
            educationLevelSlug: null,
          },
          {
            calendar: basePrimaryCal,
            curriculumName: 'CBC',
            curriculumSlug: 'cbc',
            educationLevelName: 'Primary',
            educationLevelSlug: 'primary',
          },
        ],
        [
          {
            event: {
              id: eventId1,
              calendarId: primaryCalId,
              eventTypeId: holidayTypeId,
              title: 'Term 1 Mid-Term Break',
              description: null,
              startDate: '2026-02-26',
              endDate: '2026-03-01',
              startTime: null,
              endTime: null,
              allDay: true,
              location: 'Nationwide',
              sourceType: 'OFFICIAL',
              sourceId: null,
              visibility: 'PUBLIC',
              status: 'ACTIVE',
              recurrenceRuleId: null,
              createdAt: now,
              updatedAt: now,
              createdBy: null,
              updatedBy: null,
            },
            eventType: { name: 'Holiday', slug: 'holiday' },
          },
          {
            event: {
              id: eventId2,
              calendarId: sharedCalId,
              eventTypeId: holidayTypeId,
              title: 'National Music Festival Break',
              description: null,
              startDate: '2026-08-10',
              endDate: '2026-08-15',
              startTime: null,
              endTime: null,
              allDay: true,
              location: 'Eldoret',
              sourceType: 'OFFICIAL',
              sourceId: null,
              visibility: 'PUBLIC',
              status: 'ACTIVE',
              recurrenceRuleId: null,
              createdAt: now,
              updatedAt: now,
              createdBy: null,
              updatedBy: null,
            },
            eventType: { name: 'Holiday', slug: 'holiday' },
          },
        ],
      ],
    });

    const svc = new CalendarService({ db });
    const result = await svc.getOfficialCalendar({
      country: 'ke',
      academicYear: '2026',
      educationLevel: 'primary',
      eventType: 'holiday',
      startDate: '2026-02-01',
      endDate: '2026-08-31',
    });

    expect(result.calendar?.id).toBe(primaryCalId);
    expect(result.calendars.map((c) => c.id)).toEqual([primaryCalId, sharedCalId]);
    expect(result.events).toHaveLength(2);
    expect(result.events[0]).toMatchObject({
      id: eventId1,
      calendarName: 'Kenya Primary Academic Calendar 2026',
      educationLevelSlug: 'primary',
      curriculumSlug: 'cbc',
      isReadOnly: true,
    });
    expect(result.events[1]).toMatchObject({
      id: eventId2,
      calendarName: 'Kenya National Co-Curricular Calendar 2026',
      educationLevelId: null,
    });
  });

  it('fails closed without global fallback when requested country is inactive or unknown', async () => {
    const db = createMockDb({
      selectQueue: [[]], // country lookup returns empty
    });
    const svc = new CalendarService({ db });

    const res = await svc.getOfficialCalendar({ country: 'ug', academicYear: '2026' });
    expect(res).toEqual({ calendar: null, calendars: [], events: [] });
    expect((db.select as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid filter date ranges and invalid UUID identifiers cleanly', async () => {
    const svc = new CalendarService({ db: createMockDb({}) });

    await expect(
      svc.getOfficialCalendar({ startDate: '2026-05-10', endDate: '2026-05-01' }),
    ).rejects.toThrow(InvalidEventDateError);

    await expect(
      svc.getOfficialCalendar({ startDate: '2026-02-30' }),
    ).rejects.toThrow(InvalidEventDateError);

    await expect(
      svc.getOfficialCalendar({ countryId: 'not-a-uuid' }),
    ).rejects.toThrow(InvalidCalendarIdentifierError);

    await expect(svc.getOfficialEventById('not-a-uuid')).rejects.toThrow(
      InvalidCalendarIdentifierError,
    );
  });

  it('returns OfficialCalendarEventDetail when eligible and 404 when missing/private/inactive', async () => {
    const okDb = createMockDb({
      selectQueue: [
        [
          {
            event: {
              id: eventId1,
              calendarId: primaryCalId,
              eventTypeId: holidayTypeId,
              title: 'KCPEA Assessment',
              description: 'Official exam schedule',
              startDate: '2026-10-26',
              endDate: '2026-10-28',
              startTime: null,
              endTime: null,
              allDay: true,
              location: 'All Primary Schools',
              sourceType: 'OFFICIAL',
              sourceId: null,
              visibility: 'PUBLIC',
              status: 'ACTIVE',
              recurrenceRuleId: null,
              createdAt: now,
              updatedAt: now,
              createdBy: null,
              updatedBy: null,
            },
            eventType: { name: 'Holiday', slug: 'holiday' },
            calendar: basePrimaryCal,
            country: { id: kenyaId, name: 'Kenya', isoCode: 'KE', urlPrefix: 'ke' },
            curriculum: { id: cbcCurriculumId, name: 'CBC', slug: 'cbc' },
            educationLevel: { id: primaryLevelId, name: 'Primary', slug: 'primary' },
          },
        ],
      ],
    });
    const okSvc = new CalendarService({ db: okDb });
    const detail = await okSvc.getOfficialEventById(eventId1);
    expect(detail.id).toBe(eventId1);
    expect(detail.country?.urlPrefix).toBe('ke');
    expect(detail.calendar.curriculumSlug).toBe('cbc');

    const missDb = createMockDb({ selectQueue: [[]] });
    const missSvc = new CalendarService({ db: missDb });
    await expect(missSvc.getOfficialEventById(eventId1)).rejects.toThrow(
      CalendarEventNotFoundError,
    );
  });

  it('does not duplicate official events into personalEvents when unauthenticated without session', async () => {
    const db = createMockDb({
      selectQueue: [
        [
          {
            calendar: basePrimaryCal,
            curriculumName: 'CBC',
            curriculumSlug: 'cbc',
            educationLevelName: 'Primary',
            educationLevelSlug: 'primary',
          },
        ],
        [
          {
            event: {
              id: eventId1,
              calendarId: primaryCalId,
              eventTypeId: holidayTypeId,
              title: 'Term 1 Opening',
              description: null,
              startDate: '2026-01-05',
              endDate: null,
              startTime: null,
              endTime: null,
              allDay: true,
              location: null,
              sourceType: 'OFFICIAL',
              sourceId: null,
              visibility: 'PUBLIC',
              status: 'ACTIVE',
              recurrenceRuleId: null,
              createdAt: now,
              updatedAt: now,
              createdBy: null,
              updatedBy: null,
            },
            eventType: { name: 'Holiday', slug: 'holiday' },
          },
        ],
      ],
    });
    const svc = new CalendarService({ db });
    const view = await svc.getCombinedCalendar(
      { isAuthenticated: false },
      { academicYear: '2026' },
    );
    expect(view.calendar.id).toBe(primaryCalId);
    expect(view.officialEvents).toHaveLength(1);
    expect(view.personalEvents).toEqual([]);
    expect(view.events).toHaveLength(1);
  });

  it('inserts personal events with visibility PRIVATE and rejects invalid/inactive eventTypeId', async () => {
    let insertedValues: Record<string, unknown> | undefined;
    const db = createMockDb({
      selectQueue: [
        [{ id: personalTypeId }], // assertValidActiveEventType
        [{ calendar: { ...basePrimaryCal, id: userCalId, calendarScope: 'USER', userId: userId1, countryId: null }, countryStatus: null }],
        [
          {
            event: {
              id: eventId1,
              calendarId: userCalId,
              eventTypeId: personalTypeId,
              title: 'My Private Study Plan',
              description: null,
              startDate: '2026-05-01',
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
              createdBy: userId1,
              updatedBy: null,
            },
            eventType: { name: 'Personal', slug: 'personal' },
          },
        ],
      ],
      insertReturning: [{ id: eventId1 }],
      onInsertValues: (vals) => {
        insertedValues = vals;
      },
    });
    const svc = new CalendarService({ db });
    const created = await svc.createEvent(
      { isAuthenticated: true, userId: userId1 },
      {
        calendarId: userCalId,
        eventTypeId: personalTypeId,
        title: 'My Private Study Plan',
        startDate: '2026-05-01',
      },
    );
    expect(insertedValues?.visibility).toBe('PRIVATE');
    expect(created.visibility).toBe('PRIVATE');

    const badTypeDb = createMockDb({ selectQueue: [[]] });
    const badTypeSvc = new CalendarService({ db: badTypeDb });
    await expect(
      badTypeSvc.createEvent(
        { isAuthenticated: true, userId: userId1 },
        {
          eventTypeId: personalTypeId,
          title: 'Invalid Type Event',
          startDate: '2026-05-01',
        },
      ),
    ).rejects.toThrow(CalendarError);
  });

  it('blocks SCHOOL calendar/event mutations with 403 and protects OFFICIAL calendars from write while allowing eligible official export reads', async () => {
    // SCHOOL calendar mutation rejected
    const schoolWriteDb = createMockDb({
      selectQueue: [
        [{ id: personalTypeId }], // active event type
        [{ calendar: { ...basePrimaryCal, id: schoolCalId, calendarScope: 'SCHOOL', schoolId: '12121212-1212-4121-8121-121212121212' }, countryStatus: 'ACTIVE' }],
      ],
    });
    const schoolWriteSvc = new CalendarService({ db: schoolWriteDb });
    await expect(
      schoolWriteSvc.createEvent(
        { isAuthenticated: true, userId: userId1 },
        {
          calendarId: schoolCalId,
          eventTypeId: personalTypeId,
          title: 'Forbidden School Event',
          startDate: '2026-06-01',
        },
      ),
    ).rejects.toThrow(UnauthorizedCalendarAccessError);

    // SCHOOL event delete rejected
    const schoolDeleteDb = createMockDb({
      selectQueue: [
        [
          {
            event: {
              id: eventId1,
              calendarId: schoolCalId,
              eventTypeId: personalTypeId,
              title: 'School Event',
              description: null,
              startDate: '2026-06-01',
              endDate: null,
              startTime: null,
              endTime: null,
              allDay: true,
              location: null,
              sourceType: 'SCHOOL',
              sourceId: null,
              visibility: 'SCHOOL',
              status: 'ACTIVE',
              recurrenceRuleId: null,
              createdAt: now,
              updatedAt: now,
              createdBy: null,
              updatedBy: null,
            },
            eventType: { name: 'Personal', slug: 'personal' },
          },
        ],
      ],
    });
    const schoolDeleteSvc = new CalendarService({ db: schoolDeleteDb });
    await expect(
      schoolDeleteSvc.deleteEvent({ isAuthenticated: true, userId: userId1 }, eventId1),
    ).rejects.toThrow(UnauthorizedCalendarAccessError);

    // OFFICIAL write rejected with OfficialCalendarModificationError
    const officialWriteDb = createMockDb({
      selectQueue: [
        [{ id: personalTypeId }],
        [{ calendar: basePrimaryCal, countryStatus: 'ACTIVE' }],
      ],
    });
    const officialWriteSvc = new CalendarService({ db: officialWriteDb });
    await expect(
      officialWriteSvc.createEvent(
        { isAuthenticated: true, userId: userId1 },
        {
          calendarId: primaryCalId,
          eventTypeId: personalTypeId,
          title: 'Illegal Official Write',
          startDate: '2026-06-01',
        },
      ),
    ).rejects.toThrow(OfficialCalendarModificationError);

    // OFFICIAL eligible export read allowed, SCHOOL export read rejected
    const exportOkDb = createMockDb({
      selectQueue: [
        [{ id: exportId1, calendarId: primaryCalId, exportType: 'PDF', status: 'COMPLETED', storageKey: 'calendar-exports/test.pdf', expiresAt: new Date(Date.now() + 3600000) }],
        [{ calendar: basePrimaryCal, countryStatus: 'ACTIVE' }],
      ],
    });
    const exportOkSvc = new CalendarService({
      db: exportOkDb,
      storageProvider: new MemoryStorageProvider(),
    });
    const exportRes = await exportOkSvc.getExport({ isAuthenticated: false }, exportId1);
    expect(exportRes.calendarId).toBe(primaryCalId);

    const exportSchoolDb = createMockDb({
      selectQueue: [
        [{ id: exportId1, calendarId: schoolCalId, exportType: 'PDF', status: 'COMPLETED', storageKey: 'calendar-exports/school.pdf', expiresAt: new Date(Date.now() + 3600000) }],
        [{ calendar: { ...basePrimaryCal, id: schoolCalId, calendarScope: 'SCHOOL', schoolId: '12121212-1212-4121-8121-121212121212' }, countryStatus: 'ACTIVE' }],
      ],
    });
    const exportSchoolSvc = new CalendarService({ db: exportSchoolDb });
    await expect(
      exportSchoolSvc.getExport({ isAuthenticated: true, userId: userId1 }, exportId1),
    ).rejects.toThrow(UnauthorizedCalendarAccessError);
  });

  it('rejects guest export when no session or official calendar exists and forwards country filter cleanly', async () => {
    const mockStorage = new MemoryStorageProvider();
    const putObjectSpy = vi.spyOn(mockStorage, 'putObject');

    // 1. Unauthenticated guest with no session and unknown country -> 404 without uploading to R2
    const emptyDb = createMockDb({
      selectQueue: [[]], // country 'ug' lookup returns empty
    });
    const emptySvc = new CalendarService({ db: emptyDb, storageProvider: mockStorage });
    await expect(
      emptySvc.exportCalendar({ isAuthenticated: false }, { country: 'ug', academicYear: '2026' }),
    ).rejects.toThrow(CalendarNotFoundError);
    expect(putObjectSpy).not.toHaveBeenCalled();

    // 2. Unauthenticated guest exporting eligible Kenya official calendar resolves countryName & official calendarId
    const capturedPdfParams: Array<{ countryName?: string | null; title?: string; calendarId: string }> = [];
    const okDb = createMockDb({
      selectQueue: [
        [{ id: kenyaId }], // getOfficialCalendar -> country 'ke'
        [
          {
            calendar: basePrimaryCal,
            curriculumName: 'CBC',
            curriculumSlug: 'cbc',
            educationLevelName: 'Primary',
            educationLevelSlug: 'primary',
          },
        ], // official calendar row
        [
          {
            event: {
              id: eventId1,
              calendarId: primaryCalId,
              eventTypeId: holidayTypeId,
              title: 'Term 1 Opening',
              description: null,
              startDate: '2026-01-05',
              endDate: null,
              startTime: null,
              endTime: null,
              allDay: true,
              location: 'Kenya',
              sourceType: 'OFFICIAL',
              sourceId: null,
              visibility: 'PUBLIC',
              status: 'ACTIVE',
              recurrenceRuleId: null,
              createdAt: now,
              updatedAt: now,
              createdBy: null,
              updatedBy: null,
            },
            eventType: { name: 'Holiday', slug: 'holiday' },
          },
        ], // official events
        [{ name: 'Kenya' }], // exportCalendar -> country name lookup
      ],
      insertReturning: [{ id: exportId1 }],
    });
    const okSvc = new CalendarService({
      db: okDb,
      storageProvider: mockStorage,
      pdfExportProvider: {
        supportedFormat: 'PDF',
        exportCalendar: async (params) => {
          capturedPdfParams.push({
            countryName: params.countryName,
            title: params.title,
            calendarId: params.calendar.id,
          });
          return {
            buffer: Buffer.from('%PDF-1.4\n'),
            contentType: 'application/pdf',
            filename: 'kenya-calendar.pdf',
            metadata: {},
          };
        },
      },
    });

    const exportRes = await okSvc.exportCalendar(
      { isAuthenticated: false },
      { country: 'ke', academicYear: '2026', title: 'Kenya Term Dates' },
    );

    expect(exportRes.calendarId).toBe(primaryCalId);
    expect(exportRes.eventCount).toBe(1);
    expect(capturedPdfParams[0]).toEqual({
      countryName: 'Kenya',
      title: 'Kenya Term Dates',
      calendarId: primaryCalId,
    });
    expect(putObjectSpy).toHaveBeenCalledTimes(1);
    expect(putObjectSpy.mock.calls[0]?.[0]?.key).toContain(`calendar-exports/${primaryCalId}/`);
  });

  it('clamps export signed download URL TTL to expiresAt and rejects expired exports with 410', async () => {
    const mockStorage = new MemoryStorageProvider();
    const getSignedDownloadUrlSpy = vi.spyOn(mockStorage, 'getSignedDownloadUrl');

    // Remaining TTL is ~120 seconds (< 3600)
    const soonExpiresAt = new Date(Date.now() + 120 * 1000);
    const soonDb = createMockDb({
      selectQueue: [
        [
          {
            id: exportId1,
            calendarId: primaryCalId,
            exportType: 'PDF',
            status: 'COMPLETED',
            storageKey: `calendar-exports/${primaryCalId}/test.pdf`,
            expiresAt: soonExpiresAt,
          },
        ],
        [{ calendar: basePrimaryCal, countryStatus: 'ACTIVE' }],
      ],
    });
    const svc = new CalendarService({ db: soonDb, storageProvider: mockStorage });
    await svc.getExport({ isAuthenticated: false }, exportId1);

    expect(getSignedDownloadUrlSpy).toHaveBeenCalledTimes(1);
    const signedOpts = getSignedDownloadUrlSpy.mock.calls[0]?.[1];
    expect(signedOpts?.expiresInSeconds).toBeGreaterThanOrEqual(1);
    expect(signedOpts?.expiresInSeconds).toBeLessThanOrEqual(120);

    // Expired export -> 410 ExpiredSessionError
    const expiredDb = createMockDb({
      selectQueue: [
        [
          {
            id: exportId1,
            calendarId: primaryCalId,
            exportType: 'PDF',
            status: 'COMPLETED',
            storageKey: `calendar-exports/${primaryCalId}/expired.pdf`,
            expiresAt: new Date(Date.now() - 5000),
          },
        ],
        [{ calendar: basePrimaryCal, countryStatus: 'ACTIVE' }],
      ],
    });
    const expiredSvc = new CalendarService({ db: expiredDb, storageProvider: mockStorage });
    await expect(
      expiredSvc.getExport({ isAuthenticated: false }, exportId1),
    ).rejects.toThrow(ExpiredSessionError);
  });

  it('validates 24-hour HH:MM(:SS) times, allDay invariants, and clears times when switching to allDay on update', async () => {
    const svc = new CalendarService({
      db: createMockDb({
        selectQueue: [
          [{ id: personalTypeId }],
          [{ id: personalTypeId }],
          [{ id: personalTypeId }],
        ],
      }),
    });

    // Malformed startTime
    await expect(
      svc.createEvent(
        { isAuthenticated: true, userId: userId1 },
        {
          eventTypeId: personalTypeId,
          title: 'Bad Time',
          startDate: '2026-06-01',
          startTime: '25:99',
          allDay: false,
        },
      ),
    ).rejects.toThrow(InvalidEventDateError);

    // All-day event with startTime prohibited
    await expect(
      svc.createEvent(
        { isAuthenticated: true, userId: userId1 },
        {
          eventTypeId: personalTypeId,
          title: 'All Day Conflict',
          startDate: '2026-06-01',
          startTime: '09:00',
          allDay: true,
        },
      ),
    ).rejects.toThrow(InvalidEventDateError);

    // Same-day endTime earlier than startTime across HH:MM and HH:MM:SS formats
    await expect(
      svc.createEvent(
        { isAuthenticated: true, userId: userId1 },
        {
          eventTypeId: personalTypeId,
          title: 'Inverted Time',
          startDate: '2026-06-01',
          startTime: '10:00',
          endTime: '09:30:00',
          allDay: false,
        },
      ),
    ).rejects.toThrow(InvalidEventDateError);

    // Switching an existing timed event to allDay=true clears startTime/endTime cleanly
    let capturedUpdateSet: Record<string, unknown> | undefined;
    const baseTimedEvent = {
      id: eventId1,
      calendarId: userCalId,
      eventTypeId: personalTypeId,
      title: 'Timed Study Session',
      description: null,
      startDate: '2026-06-01',
      endDate: null,
      startTime: '09:00:00',
      endTime: '10:30:00',
      allDay: false,
      location: null,
      sourceType: 'USER',
      sourceId: null,
      visibility: 'PRIVATE',
      status: 'ACTIVE',
      recurrenceRuleId: null,
      createdAt: now,
      updatedAt: now,
      createdBy: userId1,
      updatedBy: null,
    };
    const updateQueue = [
      [{ event: baseTimedEvent, eventType: { name: 'Personal', slug: 'personal' } }], // getEventById before update
      [{ calendar: { ...basePrimaryCal, id: userCalId, calendarScope: 'USER', userId: userId1, countryId: null }, countryStatus: null }],
      [{ event: { ...baseTimedEvent, startTime: null, endTime: null, allDay: true }, eventType: { name: 'Personal', slug: 'personal' } }], // getEventById after update
    ];
    const updateDb = {
      select: vi.fn(() => {
        const res = updateQueue.shift() ?? [];
        const chain: any = {
          from: () => chain,
          innerJoin: () => chain,
          leftJoin: () => chain,
          where: () => chain,
          limit: () => chain,
          then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
            Promise.resolve(res).then(resolve, reject),
        };
        return chain;
      }),
      update: vi.fn(() => ({
        set: vi.fn((vals: Record<string, unknown>) => {
          capturedUpdateSet = vals;
          return {
            where: vi.fn(() => ({
              returning: vi.fn(async () => [{ id: eventId1 }]),
            })),
          };
        }),
      })),
    } as unknown as AppDatabase;

    const updateSvc = new CalendarService({ db: updateDb });
    const updated = await updateSvc.updateEvent(
      { isAuthenticated: true, userId: userId1 },
      eventId1,
      { allDay: true },
    );

    expect(capturedUpdateSet?.allDay).toBe(true);
    expect(capturedUpdateSet?.startTime).toBeNull();
    expect(capturedUpdateSet?.endTime).toBeNull();
    expect(updated.allDay).toBe(true);
    expect(updated.startTime).toBeNull();
  });

  it('WP3-1 & WP3-4: enforces resolveAndAuthorizeCalendar archived/expired/missing-expiry (410) vs ownership (403) and distinguishes export-link expiry', async () => {
    const ownerSessionId = 'aaaaaaaa-1111-4111-8111-111111111111';
    const otherSessionId = 'bbbbbbbb-2222-4222-8222-222222222222';
    const anonCalId = 'cccccccc-3333-4333-8333-333333333333';
    const anonEventId = 'dddddddd-4444-4444-8444-444444444444';
    const anonExportId = 'eeeeeeee-5555-4555-8555-555555555555';
    const mockStorage = new MemoryStorageProvider();

    const makeAnonEventRow = () => ({
      event: {
        id: anonEventId,
        calendarId: anonCalId,
        eventTypeId: personalTypeId,
        title: 'Guest Study Block',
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
    });

    const makeAnonCalendarRow = (overrides: Record<string, unknown> = {}) => ({
      calendar: {
        ...basePrimaryCal,
        id: anonCalId,
        calendarScope: 'ANONYMOUS_SESSION',
        countryId: null,
        curriculumId: null,
        educationLevelId: null,
        userId: null,
        sessionId: ownerSessionId,
        status: 'ACTIVE',
        expiresAt: new Date(now.getTime() + 60_000),
        ...overrides,
      },
      countryStatus: null,
    });

    // 1. Matching ARCHIVED anonymous session -> 410 CALENDAR_SESSION_EXPIRED (update, delete, getExport)
    for (const op of ['update', 'delete', 'export'] as const) {
      const db = createMockDb({
        selectQueue:
          op === 'export'
            ? [
                [
                  {
                    id: anonExportId,
                    calendarId: anonCalId,
                    exportType: 'PDF',
                    status: 'COMPLETED',
                    storageKey: 'calendar-exports/anon.pdf',
                    expiresAt: new Date(now.getTime() + 60_000),
                  },
                ],
                [makeAnonCalendarRow({ status: 'ARCHIVED' })],
              ]
            : [[makeAnonEventRow()], [makeAnonCalendarRow({ status: 'ARCHIVED' })]],
      });
      const svc = new CalendarService({ db, storageProvider: mockStorage });
      const act =
        op === 'update'
          ? svc.updateEvent({ isAuthenticated: false, sessionId: ownerSessionId }, anonEventId, {
              title: 'Updated',
            })
          : op === 'delete'
            ? svc.deleteEvent({ isAuthenticated: false, sessionId: ownerSessionId }, anonEventId)
            : svc.getExport({ isAuthenticated: false, sessionId: ownerSessionId }, anonExportId);
      const err = await act.catch((e) => e);
      expect(err).toBeInstanceOf(ExpiredSessionError);
      expect(err.statusCode).toBe(410);
      expect(err.code).toBe('CALENDAR_SESSION_EXPIRED');
    }

    // 2. Matching expired anonymous session -> 410 CALENDAR_SESSION_EXPIRED
    const expiredDb = createMockDb({
      selectQueue: [
        [makeAnonEventRow()],
        [makeAnonCalendarRow({ expiresAt: new Date(now.getTime() - 1_000) })],
      ],
    });
    const expiredSvc = new CalendarService({ db: expiredDb, storageProvider: mockStorage });
    const expiredErr = await expiredSvc
      .deleteEvent({ isAuthenticated: false, sessionId: ownerSessionId }, anonEventId)
      .catch((e) => e);
    expect(expiredErr).toBeInstanceOf(ExpiredSessionError);
    expect(expiredErr.statusCode).toBe(410);
    expect(expiredErr.code).toBe('CALENDAR_SESSION_EXPIRED');

    // 3. Matching anonymous session with missing expiresAt -> 410 CALENDAR_SESSION_EXPIRED
    const noExpiryDb = createMockDb({
      selectQueue: [[makeAnonEventRow()], [makeAnonCalendarRow({ expiresAt: null })]],
    });
    const noExpirySvc = new CalendarService({ db: noExpiryDb, storageProvider: mockStorage });
    const noExpiryErr = await noExpirySvc
      .updateEvent({ isAuthenticated: false, sessionId: ownerSessionId }, anonEventId, {
        title: 'Updated',
      })
      .catch((e) => e);
    expect(noExpiryErr).toBeInstanceOf(ExpiredSessionError);
    expect(noExpiryErr.statusCode).toBe(410);
    expect(noExpiryErr.code).toBe('CALENDAR_SESSION_EXPIRED');

    // 4. Missing or mismatched ownership returns 403 UNAUTHORIZED_CALENDAR_ACCESS (even if ARCHIVED)
    for (const ctx of [
      { isAuthenticated: false },
      { isAuthenticated: false, sessionId: otherSessionId },
      { isAuthenticated: true, userId: userId1, sessionId: ownerSessionId },
    ]) {
      const ownershipDb = createMockDb({
        selectQueue: [[makeAnonEventRow()], [makeAnonCalendarRow({ status: 'ARCHIVED' })]],
      });
      const ownershipSvc = new CalendarService({ db: ownershipDb, storageProvider: mockStorage });
      const err = await ownershipSvc.deleteEvent(ctx, anonEventId).catch((e) => e);
      expect(err).toBeInstanceOf(UnauthorizedCalendarAccessError);
      expect(err.statusCode).toBe(403);
      expect(err.code).toBe('UNAUTHORIZED_CALENDAR_ACCESS');
    }

    // 5. Authenticated USER calendar authorization remains unchanged (403 on wrong user / archived user cal)
    const userOwnedEvent = {
      event: { ...makeAnonEventRow().event, calendarId: userCalId },
      eventType: { name: 'Personal', slug: 'personal' },
    };
    const activeUserCal = {
      calendar: {
        ...basePrimaryCal,
        id: userCalId,
        calendarScope: 'USER',
        countryId: null,
        userId: userId1,
        sessionId: null,
        status: 'ACTIVE',
        expiresAt: null,
      },
      countryStatus: null,
    };
    const userOkDb = createMockDb({
      selectQueue: [[userOwnedEvent], [activeUserCal]],
    });
    const userOkSvc = new CalendarService({ db: userOkDb, storageProvider: mockStorage });
    await expect(
      userOkSvc.deleteEvent({ isAuthenticated: true, userId: userId1 }, anonEventId),
    ).resolves.toBeUndefined();

    const userArchivedDb = createMockDb({
      selectQueue: [
        [userOwnedEvent],
        [{ ...activeUserCal, calendar: { ...activeUserCal.calendar, status: 'ARCHIVED' } }],
      ],
    });
    const userArchivedSvc = new CalendarService({ db: userArchivedDb, storageProvider: mockStorage });
    const userArchivedErr = await userArchivedSvc
      .deleteEvent({ isAuthenticated: true, userId: userId1 }, anonEventId)
      .catch((e) => e);
    expect(userArchivedErr).toBeInstanceOf(UnauthorizedCalendarAccessError);
    expect(userArchivedErr.statusCode).toBe(403);

    // 6. getExport classifies expired export link on active session as 410 CALENDAR_EXPORT_EXPIRED (subclass of ExpiredSessionError)
    const exportLinkExpiredDb = createMockDb({
      selectQueue: [
        [
          {
            id: anonExportId,
            calendarId: anonCalId,
            exportType: 'PDF',
            status: 'COMPLETED',
            storageKey: 'calendar-exports/expired.pdf',
            expiresAt: new Date(now.getTime() - 1_000),
          },
        ],
        [makeAnonCalendarRow()],
      ],
    });
    const exportLinkExpiredSvc = new CalendarService({
      db: exportLinkExpiredDb,
      storageProvider: mockStorage,
    });
    const exportExpiredErr = await exportLinkExpiredSvc
      .getExport({ isAuthenticated: false, sessionId: ownerSessionId }, anonExportId)
      .catch((e) => e);
    expect(exportExpiredErr).toBeInstanceOf(ExpiredSessionError);
    expect(exportExpiredErr).toBeInstanceOf(CalendarExportExpiredError);
    expect(exportExpiredErr.statusCode).toBe(410);
    expect(exportExpiredErr.code).toBe('CALENDAR_EXPORT_EXPIRED');
  });
});

describe('Stage 1A Storage Wiring & PDF Sanitization Unit Tests', () => {
  it('wires CloudflareR2StorageProvider when R2 credentials exist, MemoryStorageProvider in test, and throws in production without R2 credentials', async () => {
    const originalEnv = { ...process.env };
    try {
      // 1. With R2 credentials -> CloudflareR2StorageProvider
      vi.resetModules();
      process.env.NODE_ENV = 'test';
      process.env.R2_ACCOUNT_ID = 'acct-123';
      process.env.R2_ACCESS_KEY_ID = 'key-123';
      process.env.R2_SECRET_ACCESS_KEY = 'secret-123';
      process.env.R2_BUCKET_NAME = 'elimupin-test-bucket';

      const r2ClassMod = await import('../../src/services/storage/r2-storage-provider.js');
      const r2Mod = await import('../../src/services/storage/default-storage-provider.js');
      const r2Provider = r2Mod.createDefaultStorageProvider();
      expect(r2Provider).toBeInstanceOf(r2ClassMod.CloudflareR2StorageProvider);
      expect(r2Provider.getProviderName()).toBe('CLOUDFLARE_R2');
      expect(r2Provider.getBucketName()).toBe('elimupin-test-bucket');

      const calMod = await import('../../src/services/calendar/calendar.service.js');
      const calWithR2 = new calMod.CalendarService({ db: {} as AppDatabase });
      expect((calWithR2 as any).storageProvider).toBeInstanceOf(
        r2ClassMod.CloudflareR2StorageProvider,
      );

      // 2. Without R2 credentials in test -> MemoryStorageProvider
      vi.resetModules();
      process.env.NODE_ENV = 'test';
      delete process.env.R2_ACCOUNT_ID;
      delete process.env.R2_ACCESS_KEY_ID;
      delete process.env.R2_SECRET_ACCESS_KEY;

      const memClassMod = await import('../../src/services/storage/memory-storage-provider.js');
      const memMod = await import('../../src/services/storage/default-storage-provider.js');
      const memProvider = memMod.createDefaultStorageProvider();
      expect(memProvider).toBeInstanceOf(memClassMod.MemoryStorageProvider);
      expect(memProvider.getProviderName()).toBe('MEMORY');

      // 3. Without R2 credentials in production -> throws SECURITY_CONFIG_ERROR
      vi.resetModules();
      vi.doMock('../../src/config/env.js', () => ({
        env: {
          NODE_ENV: 'production',
          R2_ACCOUNT_ID: undefined,
          R2_ACCESS_KEY_ID: undefined,
          R2_SECRET_ACCESS_KEY: undefined,
          R2_BUCKET_NAME: 'elimupin-prod-bucket',
          R2_ENDPOINT: undefined,
        },
      }));

      await expect(
        import('../../src/services/storage/default-storage-provider.js'),
      ).rejects.toThrow(/SECURITY_CONFIG_ERROR/);
    } finally {
      vi.doUnmock('../../src/config/env.js');
      process.env = originalEnv;
      vi.resetModules();
    }
  });

  it('sanitizes WinAnsi Unicode text cleanly and renders ElimuPin-branded PDFs even with emojis and punctuation', async () => {
    expect(sanitizePdfText('Term 1 \u2013 \u201CMidaraka\u201D \uD83C\uDF93 Prep \u2026')).toBe(
      'Term 1 - "Midaraka" Prep ...',
    );

    const provider = new PdfCalendarExportProvider();
    const now = new Date();
    const result = await provider.exportCalendar({
      calendar: {
        id: '66666666-6666-4666-8666-666666666666',
        name: 'ElimuPin Personal Term Calendar',
        calendarScope: 'USER',
        academicYear: '2026',
        countryId: null,
        curriculumId: null,
        educationLevelId: null,
        schoolId: null,
        userId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        sessionId: null,
        status: 'ACTIVE',
        expiresAt: null,
        createdAt: now,
        updatedAt: now,
      },
      title: '\uD83D\uDCC5 \uD83C\uDF93', // Only emojis -> triggers elimupin_calendar filename fallback
      academicYear: '2026',
      countryName: 'Kenya \u2014 KE',
      events: [
        {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          calendarId: '66666666-6666-4666-8666-666666666666',
          eventTypeId: '55555555-5555-4555-8555-555555555555',
          eventTypeName: 'Study \u2022 Plan',
          eventTypeSlug: 'personal',
          title: 'Math \u2014 Revision \u201CTerm 2\u201D \uD83D\uDCDA',
          description: null,
          startDate: '2026-06-01',
          endDate: '2026-06-05',
          startTime: '08:00:00',
          endTime: '10:30:00',
          allDay: false,
          location: 'Nairobi \u2192 Science Lab \uD83D\uDD2C',
          sourceType: 'USER',
          sourceId: null,
          visibility: 'PRIVATE',
          status: 'ACTIVE',
          isReadOnly: false,
          createdAt: now,
          updatedAt: now,
        },
      ],
      requesterContext: { isAuthenticated: true, userId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' },
    });

    expect(result.contentType).toBe('application/pdf');
    expect(result.filename.startsWith('elimupin_calendar-')).toBe(true);
    expect(result.buffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    const parsedDoc = await PDFDocument.load(result.buffer);
    expect(parsedDoc.getPageCount()).toBe(1);
  });

  it('masks sessionId to null and throws ExpiredSessionError for expired or ARCHIVED anonymous sessions (mocked DB)', async () => {
    const now = new Date();
    const makeMockDbForRow = (row: Record<string, unknown>) => {
      const updateSpy = vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(() => ({
            returning: async () => [row],
          })),
        })),
      }));
      return {
        db: {
          select: vi.fn(() => ({
            from: vi.fn(() => ({
              where: vi.fn(() => ({
                limit: async () => [row],
              })),
            })),
          })),
          update: updateSpy,
        } as unknown as AppDatabase,
        updateSpy,
      };
    };

    // 1. Active unexpired row -> updates rolling TTL and masks sessionId to null
    const activeMock = makeMockDbForRow({
      id: '11111111-1111-4111-8111-111111111111',
      name: 'My Personal Calendar',
      description: null,
      calendarScope: 'ANONYMOUS_SESSION',
      academicYear: null,
      countryId: null,
      curriculumId: null,
      educationLevelId: null,
      schoolId: null,
      userId: null,
      sessionId: 'secret-raw-session-uuid',
      status: 'ACTIVE',
      expiresAt: new Date(now.getTime() + 60_000),
      createdAt: now,
      updatedAt: now,
    });
    const activeSvc = new CalendarService({ db: activeMock.db });
    const activeResult = await activeSvc.getOrCreateAnonymousCalendar('secret-raw-session-uuid');
    expect(activeResult.sessionId).toBeNull();
    expect(activeMock.updateSpy).toHaveBeenCalledTimes(1);

    // 2. Expired row -> throws ExpiredSessionError without updating/renewing
    const expiredMock = makeMockDbForRow({
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Expired Guest Calendar',
      description: null,
      calendarScope: 'ANONYMOUS_SESSION',
      academicYear: null,
      countryId: null,
      curriculumId: null,
      educationLevelId: null,
      schoolId: null,
      userId: null,
      sessionId: 'expired-session-uuid',
      status: 'ACTIVE',
      expiresAt: new Date(now.getTime() - 1_000),
      createdAt: now,
      updatedAt: now,
    });
    const expiredSvc = new CalendarService({ db: expiredMock.db });
    await expect(expiredSvc.getOrCreateAnonymousCalendar('expired-session-uuid')).rejects.toThrow(
      ExpiredSessionError,
    );
    expect(expiredMock.updateSpy).not.toHaveBeenCalled();

    // 3. Archived row -> throws ExpiredSessionError without reopening
    const archivedMock = makeMockDbForRow({
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Archived Guest Calendar',
      description: null,
      calendarScope: 'ANONYMOUS_SESSION',
      academicYear: null,
      countryId: null,
      curriculumId: null,
      educationLevelId: null,
      schoolId: null,
      userId: null,
      sessionId: 'archived-session-uuid',
      status: 'ARCHIVED',
      expiresAt: new Date(now.getTime() + 60_000),
      createdAt: now,
      updatedAt: now,
    });
    const archivedSvc = new CalendarService({ db: archivedMock.db });
    await expect(
      archivedSvc.getOrCreateAnonymousCalendar('archived-session-uuid'),
    ).rejects.toThrow(ExpiredSessionError);
    expect(archivedMock.updateSpy).not.toHaveBeenCalled();

    // 4. Active status with missing expiresAt -> throws ExpiredSessionError without renewing
    const missingExpiryMock = makeMockDbForRow({
      id: '44444444-4444-4444-8444-444444444444',
      name: 'No Expiry Guest Calendar',
      description: null,
      calendarScope: 'ANONYMOUS_SESSION',
      academicYear: null,
      countryId: null,
      curriculumId: null,
      educationLevelId: null,
      schoolId: null,
      userId: null,
      sessionId: 'missing-expiry-session-uuid',
      status: 'ACTIVE',
      expiresAt: null,
      createdAt: now,
      updatedAt: now,
    });
    const missingExpirySvc = new CalendarService({ db: missingExpiryMock.db });
    await expect(
      missingExpirySvc.getOrCreateAnonymousCalendar('missing-expiry-session-uuid'),
    ).rejects.toThrow(ExpiredSessionError);
    expect(missingExpiryMock.updateSpy).not.toHaveBeenCalled();
  });
});
