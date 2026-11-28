import { eq, and, or, isNull, gt, lte, asc, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { db as defaultDb } from '../../db/index.js';
import * as schemas from '../../db/schemas.js';

export type DbTransaction = Parameters<Parameters<NodePgDatabase<typeof schemas>['transaction']>[0]>[0];
import {
  calendars,
  calendarEvents,
  calendarEventTypes,
  calendarExports,
} from '../../db/schema/calendar.js';
import {
  curricula,
  curriculumVersions,
  educationLevels,
} from '../../db/schema/curriculum.js';
import { countries } from '../../db/schema/geography.js';
import type { StorageProvider } from '../storage/storage-provider.interface.js';
import { defaultStorageProvider } from '../storage/default-storage-provider.js';
import type { CalendarExportProvider } from './export/calendar-export-provider.interface.js';
import { PdfCalendarExportProvider } from './export/pdf-calendar-export-provider.js';
import {
  type CalendarOwnershipContext,
  type CalendarContainer,
  type CalendarEventItem,
  type OfficialCalendarResponse,
  type OfficialCalendarEventDetail,
  type CalendarView,
  type CreateEventInput,
  type UpdateEventInput,
  type CalendarFilterOptions,
  type ExportCalendarOptions,
  type ExportCalendarResult,
  CalendarError,
  CalendarNotFoundError,
  CalendarEventNotFoundError,
  UnauthorizedCalendarAccessError,
  OfficialCalendarModificationError,
  ExpiredSessionError,
  InvalidEventDateError,
  InvalidCalendarIdentifierError,
} from './calendar.interface.js';

const ANONYMOUS_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days rolling TTL
const EXPORT_EXPIRY_MS = 24 * 60 * 60 * 1000; // 24 hours TTL for generated export download
const ZERO_CALENDAR_ID = '00000000-0000-0000-0000-000000000000';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME_24H_REGEX = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

function isValidCalendarDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function isValidCalendarTimeString(value: string): boolean {
  return TIME_24H_REGEX.test(value.trim());
}

function normalizeTimeToHms(value: string): string {
  const trimmed = value.trim();
  return trimmed.length === 5 ? `${trimmed}:00` : trimmed;
}

export interface CalendarServiceOptions {
  db?: NodePgDatabase<typeof schemas>;
  storageProvider?: StorageProvider;
  pdfExportProvider?: CalendarExportProvider;
}

export class CalendarService {
  private readonly db: NodePgDatabase<typeof schemas>;
  private readonly storageProvider: StorageProvider;
  private readonly pdfExportProvider: CalendarExportProvider;

  constructor(options: CalendarServiceOptions = {}) {
    this.db = options.db ?? defaultDb;
    this.storageProvider = options.storageProvider ?? defaultStorageProvider;
    this.pdfExportProvider = options.pdfExportProvider ?? new PdfCalendarExportProvider();
  }

  /**
   * Retrieves all active calendar event types ordered by displayOrder.
   */
  async getEventTypes() {
    return this.db
      .select()
      .from(calendarEventTypes)
      .where(eq(calendarEventTypes.status, 'ACTIVE'))
      .orderBy(asc(calendarEventTypes.displayOrder), asc(calendarEventTypes.name));
  }

  /**
   * Retrieves or creates an active anonymous calendar session with a 7-day rolling TTL.
   */
  async getOrCreateAnonymousCalendar(sessionId: string): Promise<CalendarContainer> {
    const now = new Date();
    const newExpiresAt = new Date(now.getTime() + ANONYMOUS_SESSION_TTL_MS);

    // Look for existing session calendar
    const [existing] = await this.db
      .select()
      .from(calendars)
      .where(
        and(
          eq(calendars.sessionId, sessionId),
          eq(calendars.calendarScope, 'ANONYMOUS_SESSION'),
        ),
      )
      .limit(1);

    if (existing) {
      // If already expired, re-initialize cleanly
      if (existing.expiresAt && existing.expiresAt <= now) {
        const [renewed] = await this.db
          .update(calendars)
          .set({
            name: 'My Personal Calendar',
            status: 'ACTIVE',
            expiresAt: newExpiresAt,
            updatedAt: now,
          })
          .where(eq(calendars.id, existing.id))
          .returning();
        return this.mapCalendarContainer(renewed);
      }

      // Touch active session with rolling TTL
      const [updated] = await this.db
        .update(calendars)
        .set({
          expiresAt: newExpiresAt,
          updatedAt: now,
        })
        .where(eq(calendars.id, existing.id))
        .returning();
      return this.mapCalendarContainer(updated);
    }

    // Create new anonymous calendar
    const [created] = await this.db
      .insert(calendars)
      .values({
        name: 'My Personal Calendar',
        calendarScope: 'ANONYMOUS_SESSION',
        sessionId,
        status: 'ACTIVE',
        expiresAt: newExpiresAt,
      })
      .returning();

    return this.mapCalendarContainer(created);
  }

  /**
   * Retrieves or creates an authenticated user's primary personal calendar.
   * If an active transaction executor `tx` is provided, executes inside that transaction.
   * Otherwise, opens and owns a transaction to guarantee atomic advisory locking.
   */
  async getOrCreateUserCalendar(
    userId: string,
    tx?: DbTransaction,
  ): Promise<CalendarContainer> {
    if (tx) {
      return this.executeGetOrCreateUserCalendar(userId, tx);
    }

    return await this.db.transaction(async (ownedTx) => {
      return this.executeGetOrCreateUserCalendar(userId, ownedTx);
    });
  }

  private async executeGetOrCreateUserCalendar(
    userId: string,
    tx: DbTransaction,
  ): Promise<CalendarContainer> {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('user_calendar_' || ${userId}))`,
    );

    const [existing] = await tx
      .select()
      .from(calendars)
      .where(
        and(
          eq(calendars.userId, userId),
          eq(calendars.calendarScope, 'USER'),
        ),
      )
      .limit(1);

    if (existing) {
      return this.mapCalendarContainer(existing);
    }

    const [created] = await tx
      .insert(calendars)
      .values({
        name: 'My Personal Calendar',
        calendarScope: 'USER',
        userId,
        status: 'ACTIVE',
      })
      .returning();

    return this.mapCalendarContainer(created);
  }

  /**
   * Retrieves official calendar containers and public official events, filtered by country,
   * academicYear, educationLevel, eventType, and overlapping date range.
   */
  async getOfficialCalendar(filters?: CalendarFilterOptions): Promise<OfficialCalendarResponse>;
  async getOfficialCalendar(
    countryId?: string,
    academicYear?: string,
  ): Promise<OfficialCalendarResponse>;
  async getOfficialCalendar(
    filtersOrCountryId?: CalendarFilterOptions | string,
    academicYear?: string,
  ): Promise<OfficialCalendarResponse> {
    const filters: CalendarFilterOptions =
      typeof filtersOrCountryId === 'string'
        ? { countryId: filtersOrCountryId, academicYear }
        : filtersOrCountryId === undefined
          ? academicYear !== undefined
            ? { academicYear }
            : {}
          : filtersOrCountryId;

    this.validateFilterDates(filters.startDate, filters.endDate);

    // 1. Resolve and validate explicit country / countryId (fail closed: no global fallback)
    let resolvedCountryId: string | undefined;
    if (filters.countryId !== undefined) {
      if (!isUuid(filters.countryId)) {
        throw new InvalidCalendarIdentifierError('Invalid countryId UUID');
      }
      const [countryRow] = await this.db
        .select({
          id: countries.id,
          isoCode: countries.isoCode,
          urlPrefix: countries.urlPrefix,
        })
        .from(countries)
        .where(and(eq(countries.id, filters.countryId), eq(countries.status, 'ACTIVE')))
        .limit(1);

      if (!countryRow) {
        return { calendar: null, calendars: [], events: [] };
      }

      if (filters.country !== undefined) {
        const normalizedCountry = filters.country.trim();
        const matchesCountry = isUuid(normalizedCountry)
          ? countryRow.id === normalizedCountry
          : countryRow.urlPrefix.toLowerCase() === normalizedCountry.toLowerCase() ||
            countryRow.isoCode.toUpperCase() === normalizedCountry.toUpperCase();
        if (!matchesCountry) {
          return { calendar: null, calendars: [], events: [] };
        }
      }

      resolvedCountryId = countryRow.id;
    } else if (filters.country !== undefined && filters.country.trim().length > 0) {
      const normalizedCountry = filters.country.trim();
      const countryPredicate = isUuid(normalizedCountry)
        ? eq(countries.id, normalizedCountry)
        : or(
            sql`lower(${countries.urlPrefix}) = lower(${normalizedCountry})`,
            sql`upper(${countries.isoCode}) = upper(${normalizedCountry})`,
          )!;

      const [countryRow] = await this.db
        .select({ id: countries.id })
        .from(countries)
        .where(and(countryPredicate, eq(countries.status, 'ACTIVE')))
        .limit(1);

      if (!countryRow) {
        return { calendar: null, calendars: [], events: [] };
      }
      resolvedCountryId = countryRow.id;
    }

    // 2. Resolve and validate explicit educationLevel / educationLevelId
    let resolvedEducationLevelId: string | undefined;
    if (filters.educationLevelId !== undefined) {
      if (!isUuid(filters.educationLevelId)) {
        throw new InvalidCalendarIdentifierError('Invalid educationLevelId UUID');
      }
      const levelConditions = [
        eq(educationLevels.id, filters.educationLevelId),
        eq(educationLevels.status, 'ACTIVE'),
        eq(curriculumVersions.status, 'CURRENT'),
        eq(curricula.status, 'ACTIVE'),
      ];
      if (resolvedCountryId) {
        levelConditions.push(eq(curricula.countryId, resolvedCountryId));
      }

      const [levelRow] = await this.db
        .select({
          id: educationLevels.id,
          slug: educationLevels.slug,
          code: educationLevels.code,
        })
        .from(educationLevels)
        .innerJoin(
          curriculumVersions,
          eq(educationLevels.curriculumVersionId, curriculumVersions.id),
        )
        .innerJoin(curricula, eq(curriculumVersions.curriculumId, curricula.id))
        .where(and(...levelConditions))
        .limit(1);

      if (!levelRow) {
        return { calendar: null, calendars: [], events: [] };
      }

      if (filters.educationLevel !== undefined && filters.educationLevel.trim().length > 0) {
        const normalizedLevel = filters.educationLevel.trim();
        const matchesLevel = isUuid(normalizedLevel)
          ? levelRow.id === normalizedLevel
          : levelRow.slug.toLowerCase() === normalizedLevel.toLowerCase() ||
            (levelRow.code ? levelRow.code.toLowerCase() === normalizedLevel.toLowerCase() : false);
        if (!matchesLevel) {
          return { calendar: null, calendars: [], events: [] };
        }
      }

      resolvedEducationLevelId = levelRow.id;
    } else if (
      filters.educationLevel !== undefined &&
      filters.educationLevel.trim().length > 0
    ) {
      const normalizedLevel = filters.educationLevel.trim();
      const levelPredicate = isUuid(normalizedLevel)
        ? eq(educationLevels.id, normalizedLevel)
        : or(
            sql`lower(${educationLevels.slug}) = lower(${normalizedLevel})`,
            sql`lower(COALESCE(${educationLevels.code}, '')) = lower(${normalizedLevel})`,
          )!;

      const levelConditions = [
        levelPredicate,
        eq(educationLevels.status, 'ACTIVE'),
        eq(curriculumVersions.status, 'CURRENT'),
        eq(curricula.status, 'ACTIVE'),
      ];
      if (resolvedCountryId) {
        levelConditions.push(eq(curricula.countryId, resolvedCountryId));
      }

      const [levelRow] = await this.db
        .select({ id: educationLevels.id })
        .from(educationLevels)
        .innerJoin(
          curriculumVersions,
          eq(educationLevels.curriculumVersionId, curriculumVersions.id),
        )
        .innerJoin(curricula, eq(curriculumVersions.curriculumId, curricula.id))
        .where(and(...levelConditions))
        .limit(1);

      if (!levelRow) {
        return { calendar: null, calendars: [], events: [] };
      }
      resolvedEducationLevelId = levelRow.id;
    }

    // 3. Resolve and validate explicit eventType / eventTypeId
    let resolvedEventTypeId: string | undefined;
    if (filters.eventTypeId !== undefined) {
      if (!isUuid(filters.eventTypeId)) {
        throw new InvalidCalendarIdentifierError('Invalid eventTypeId UUID');
      }
      const [typeRow] = await this.db
        .select({ id: calendarEventTypes.id, slug: calendarEventTypes.slug })
        .from(calendarEventTypes)
        .where(
          and(
            eq(calendarEventTypes.id, filters.eventTypeId),
            eq(calendarEventTypes.status, 'ACTIVE'),
          ),
        )
        .limit(1);

      if (!typeRow) {
        return { calendar: null, calendars: [], events: [] };
      }

      if (filters.eventType !== undefined && filters.eventType.trim().length > 0) {
        const normalizedType = filters.eventType.trim();
        const matchesType = isUuid(normalizedType)
          ? typeRow.id === normalizedType
          : typeRow.slug.toLowerCase() === normalizedType.toLowerCase();
        if (!matchesType) {
          return { calendar: null, calendars: [], events: [] };
        }
      }

      resolvedEventTypeId = typeRow.id;
    } else if (filters.eventType !== undefined && filters.eventType.trim().length > 0) {
      const normalizedType = filters.eventType.trim();
      const typePredicate = isUuid(normalizedType)
        ? eq(calendarEventTypes.id, normalizedType)
        : sql`lower(${calendarEventTypes.slug}) = lower(${normalizedType})`;

      const [typeRow] = await this.db
        .select({ id: calendarEventTypes.id })
        .from(calendarEventTypes)
        .where(and(typePredicate, eq(calendarEventTypes.status, 'ACTIVE')))
        .limit(1);

      if (!typeRow) {
        return { calendar: null, calendars: [], events: [] };
      }
      resolvedEventTypeId = typeRow.id;
    }

    // 4. Fetch ALL matching active official calendars with strict public-surface invariants
    const now = new Date();
    const calendarConditions = [
      eq(calendars.calendarScope, 'OFFICIAL'),
      eq(calendars.status, 'ACTIVE'),
      isNull(calendars.userId),
      isNull(calendars.sessionId),
      isNull(calendars.schoolId),
      or(isNull(calendars.expiresAt), gt(calendars.expiresAt, now))!,
      or(isNull(calendars.curriculumId), eq(curricula.status, 'ACTIVE'))!,
      or(
        isNull(calendars.educationLevelId),
        and(
          eq(educationLevels.status, 'ACTIVE'),
          eq(curriculumVersions.status, 'CURRENT'),
        ),
      )!,
    ];

    if (resolvedCountryId) {
      calendarConditions.push(eq(calendars.countryId, resolvedCountryId));
    } else {
      calendarConditions.push(or(isNull(calendars.countryId), eq(countries.status, 'ACTIVE'))!);
    }

    if (filters.academicYear) {
      calendarConditions.push(eq(calendars.academicYear, filters.academicYear));
    }

    if (resolvedEducationLevelId) {
      if (filters.includeShared === false) {
        calendarConditions.push(eq(calendars.educationLevelId, resolvedEducationLevelId));
      } else {
        calendarConditions.push(
          or(
            eq(calendars.educationLevelId, resolvedEducationLevelId),
            isNull(calendars.educationLevelId),
          )!,
        );
      }
    }

    const calendarRows = await this.db
      .select({
        calendar: calendars,
        curriculumName: curricula.name,
        curriculumSlug: curricula.slug,
        educationLevelName: educationLevels.name,
        educationLevelSlug: educationLevels.slug,
      })
      .from(calendars)
      .leftJoin(countries, eq(calendars.countryId, countries.id))
      .leftJoin(curricula, eq(calendars.curriculumId, curricula.id))
      .leftJoin(educationLevels, eq(calendars.educationLevelId, educationLevels.id))
      .leftJoin(
        curriculumVersions,
        eq(educationLevels.curriculumVersionId, curriculumVersions.id),
      )
      .where(and(...calendarConditions));

    if (calendarRows.length === 0) {
      return { calendar: null, calendars: [], events: [] };
    }

    // Sort deterministically: level-specific primary container first when filtered, then academicYear DESC, name ASC, id ASC
    const sortedRows = [...calendarRows].sort((a, b) => {
      if (resolvedEducationLevelId) {
        const aExact = a.calendar.educationLevelId === resolvedEducationLevelId ? 0 : 1;
        const bExact = b.calendar.educationLevelId === resolvedEducationLevelId ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
      }
      const yearA = a.calendar.academicYear ?? '';
      const yearB = b.calendar.academicYear ?? '';
      if (yearA !== yearB) {
        if (!yearA) return 1;
        if (!yearB) return -1;
        return yearB.localeCompare(yearA);
      }
      const nameCmp = a.calendar.name.localeCompare(b.calendar.name);
      if (nameCmp !== 0) return nameCmp;
      return a.calendar.id.localeCompare(b.calendar.id);
    });

    const mappedCalendars = sortedRows.map((row) =>
      this.mapCalendarContainer(row.calendar, {
        curriculumName: row.curriculumName ?? null,
        curriculumSlug: row.curriculumSlug ?? null,
        educationLevelName: row.educationLevelName ?? null,
        educationLevelSlug: row.educationLevelSlug ?? null,
      }),
    );

    const calendarMetaMap = new Map<string, CalendarContainer>(
      mappedCalendars.map((c) => [c.id, c]),
    );

    // 5. Fetch ALL public active official events across matched official calendars with overlap & active type invariants
    const eventConditions = [
      inArray(
        calendarEvents.calendarId,
        mappedCalendars.map((c) => c.id),
      ),
      eq(calendarEvents.status, 'ACTIVE'),
      eq(calendarEvents.visibility, 'PUBLIC'),
      eq(calendarEvents.sourceType, 'OFFICIAL'),
      eq(calendarEventTypes.status, 'ACTIVE'),
    ];

    if (resolvedEventTypeId) {
      eventConditions.push(eq(calendarEvents.eventTypeId, resolvedEventTypeId));
    }
    if (filters.startDate) {
      eventConditions.push(
        sql`COALESCE(${calendarEvents.endDate}, ${calendarEvents.startDate}) >= ${filters.startDate}::date`,
      );
    }
    if (filters.endDate) {
      eventConditions.push(lte(calendarEvents.startDate, filters.endDate));
    }

    const eventRows = await this.db
      .select({
        event: calendarEvents,
        eventType: calendarEventTypes,
      })
      .from(calendarEvents)
      .innerJoin(
        calendarEventTypes,
        eq(calendarEvents.eventTypeId, calendarEventTypes.id),
      )
      .where(and(...eventConditions))
      .orderBy(
        asc(calendarEvents.startDate),
        asc(calendarEvents.startTime),
        asc(calendarEvents.title),
        asc(calendarEvents.id),
      );

    const events: CalendarEventItem[] = eventRows.map((r) => {
      const parent = calendarMetaMap.get(r.event.calendarId);
      return {
        id: r.event.id,
        calendarId: r.event.calendarId,
        calendarName: parent?.name,
        academicYear: parent?.academicYear ?? null,
        educationLevelId: parent?.educationLevelId ?? null,
        educationLevelName: parent?.educationLevelName ?? null,
        educationLevelSlug: parent?.educationLevelSlug ?? null,
        curriculumId: parent?.curriculumId ?? null,
        curriculumName: parent?.curriculumName ?? null,
        curriculumSlug: parent?.curriculumSlug ?? null,
        eventTypeId: r.event.eventTypeId,
        eventTypeName: r.eventType.name,
        eventTypeSlug: r.eventType.slug,
        title: r.event.title,
        description: r.event.description,
        startDate: r.event.startDate,
        endDate: r.event.endDate,
        startTime: r.event.startTime,
        endTime: r.event.endTime,
        allDay: r.event.allDay,
        location: r.event.location,
        sourceType: r.event.sourceType as CalendarEventItem['sourceType'],
        sourceId: r.event.sourceId,
        visibility: r.event.visibility,
        status: r.event.status as CalendarEventItem['status'],
        isReadOnly: true,
        createdAt: r.event.createdAt,
        updatedAt: r.event.updatedAt,
      };
    });

    return {
      calendar: mappedCalendars[0] ?? null,
      calendars: mappedCalendars,
      events,
    };
  }

  /**
   * Retrieves a single public official event detail by ID, enforcing all official visibility
   * and parent container invariants. Returns 404 for non-official, private, cancelled, or inactive records.
   */
  async getOfficialEventById(eventId: string): Promise<OfficialCalendarEventDetail> {
    if (!isUuid(eventId)) {
      throw new InvalidCalendarIdentifierError('Invalid calendar event ID');
    }

    const now = new Date();
    const [row] = await this.db
      .select({
        event: calendarEvents,
        eventType: calendarEventTypes,
        calendar: calendars,
        country: countries,
        curriculum: curricula,
        educationLevel: educationLevels,
      })
      .from(calendarEvents)
      .innerJoin(
        calendarEventTypes,
        eq(calendarEvents.eventTypeId, calendarEventTypes.id),
      )
      .innerJoin(calendars, eq(calendarEvents.calendarId, calendars.id))
      .leftJoin(countries, eq(calendars.countryId, countries.id))
      .leftJoin(curricula, eq(calendars.curriculumId, curricula.id))
      .leftJoin(educationLevels, eq(calendars.educationLevelId, educationLevels.id))
      .leftJoin(
        curriculumVersions,
        eq(educationLevels.curriculumVersionId, curriculumVersions.id),
      )
      .where(
        and(
          eq(calendarEvents.id, eventId),
          eq(calendarEvents.status, 'ACTIVE'),
          eq(calendarEvents.visibility, 'PUBLIC'),
          eq(calendarEvents.sourceType, 'OFFICIAL'),
          eq(calendarEventTypes.status, 'ACTIVE'),
          eq(calendars.calendarScope, 'OFFICIAL'),
          eq(calendars.status, 'ACTIVE'),
          isNull(calendars.userId),
          isNull(calendars.sessionId),
          isNull(calendars.schoolId),
          or(isNull(calendars.expiresAt), gt(calendars.expiresAt, now))!,
          or(isNull(calendars.countryId), eq(countries.status, 'ACTIVE'))!,
          or(isNull(calendars.curriculumId), eq(curricula.status, 'ACTIVE'))!,
          or(
            isNull(calendars.educationLevelId),
            and(
              eq(educationLevels.status, 'ACTIVE'),
              eq(curriculumVersions.status, 'CURRENT'),
            ),
          )!,
        ),
      )
      .limit(1);

    if (!row) {
      throw new CalendarEventNotFoundError();
    }

    return {
      id: row.event.id,
      calendarId: row.event.calendarId,
      calendarName: row.calendar.name,
      academicYear: row.calendar.academicYear,
      educationLevelId: row.calendar.educationLevelId,
      educationLevelName: row.educationLevel?.name ?? null,
      educationLevelSlug: row.educationLevel?.slug ?? null,
      curriculumId: row.calendar.curriculumId,
      curriculumName: row.curriculum?.name ?? null,
      curriculumSlug: row.curriculum?.slug ?? null,
      eventTypeId: row.event.eventTypeId,
      eventTypeName: row.eventType.name,
      eventTypeSlug: row.eventType.slug,
      title: row.event.title,
      description: row.event.description,
      startDate: row.event.startDate,
      endDate: row.event.endDate,
      startTime: row.event.startTime,
      endTime: row.event.endTime,
      allDay: row.event.allDay,
      location: row.event.location,
      sourceType: 'OFFICIAL',
      sourceId: row.event.sourceId,
      visibility: row.event.visibility,
      status: row.event.status as CalendarEventItem['status'],
      isReadOnly: true,
      createdAt: row.event.createdAt,
      updatedAt: row.event.updatedAt,
      calendar: {
        id: row.calendar.id,
        name: row.calendar.name,
        calendarScope: 'OFFICIAL',
        academicYear: row.calendar.academicYear,
        description: row.calendar.description ?? null,
        curriculumId: row.calendar.curriculumId,
        curriculumName: row.curriculum?.name ?? null,
        curriculumSlug: row.curriculum?.slug ?? null,
        educationLevelId: row.calendar.educationLevelId,
        educationLevelName: row.educationLevel?.name ?? null,
        educationLevelSlug: row.educationLevel?.slug ?? null,
      },
      country: row.country
        ? {
            id: row.country.id,
            name: row.country.name,
            isoCode: row.country.isoCode,
            urlPrefix: row.country.urlPrefix,
          }
        : null,
    };
  }

  /**
   * Retrieves combined calendar view (Official Events + Personal Events).
   */
  async getCombinedCalendar(
    context: CalendarOwnershipContext,
    filters: CalendarFilterOptions = {},
  ): Promise<CalendarView> {
    this.validateFilterDates(filters.startDate, filters.endDate);

    // 1. Resolve personal calendar container ONLY when requester has user or session identity
    let hasPersonalCalendar = false;
    let personalCalendar: CalendarContainer;

    if (context.isAuthenticated && context.userId) {
      personalCalendar = await this.getOrCreateUserCalendar(context.userId);
      hasPersonalCalendar = true;
    } else if (context.sessionId) {
      personalCalendar = await this.getOrCreateAnonymousCalendar(context.sessionId);
      hasPersonalCalendar = true;
    } else {
      personalCalendar = {
        id: '00000000-0000-0000-0000-000000000000',
        name: 'Public Academic Calendar',
        calendarScope: 'OFFICIAL',
        academicYear: filters.academicYear ?? null,
        countryId: filters.countryId ?? null,
        curriculumId: null,
        educationLevelId: null,
        schoolId: null,
        userId: null,
        sessionId: null,
        status: 'ACTIVE',
        expiresAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    }

    // 2. Fetch Official events using all supported filters
    const { calendar: officialCalContainer, events: officialEvents } =
      await this.getOfficialCalendar(filters);

    // If viewing public official preview without personal identity, adopt official calendar container
    if (!hasPersonalCalendar && officialCalContainer) {
      personalCalendar = officialCalContainer;
    }

    // 3. Fetch Personal events strictly when a personal calendar exists
    const rawPersonalEvents = hasPersonalCalendar
      ? await this.getEventsForCalendar(personalCalendar.id, filters)
      : [];

    // 4. Merge timeline
    const allEvents = [...officialEvents, ...rawPersonalEvents];
    allEvents.sort((a, b) => {
      const cmpDate = a.startDate.localeCompare(b.startDate);
      if (cmpDate !== 0) return cmpDate;
      const timeA = a.startTime || '00:00:00';
      const timeB = b.startTime || '00:00:00';
      return timeA.localeCompare(timeB);
    });

    return {
      calendar: personalCalendar,
      officialEvents,
      personalEvents: rawPersonalEvents,
      events: allEvents,
    };
  }

  /**
   * Creates a personal event on the requester's calendar.
   */
  async createEvent(
    context: CalendarOwnershipContext,
    input: CreateEventInput,
  ): Promise<CalendarEventItem> {
    if (input.calendarId !== undefined && !isUuid(input.calendarId)) {
      throw new InvalidCalendarIdentifierError('Invalid calendarId UUID');
    }
    const effectiveAllDay =
      input.allDay ?? !(input.startTime != null || input.endTime != null);

    await this.assertValidActiveEventType(input.eventTypeId);
    this.validateEventDates(
      input.startDate,
      input.endDate,
      input.startTime,
      input.endTime,
      effectiveAllDay,
    );

    // 1. Resolve and authorize target calendar for mutation
    const calendar = await this.resolveAndAuthorizeCalendar(context, input.calendarId, 'write');

    if (calendar.calendarScope === 'OFFICIAL') {
      throw new OfficialCalendarModificationError();
    }
    if (
      calendar.calendarScope !== 'USER' &&
      calendar.calendarScope !== 'ANONYMOUS_SESSION'
    ) {
      throw new UnauthorizedCalendarAccessError();
    }

    // 2. Insert private personal event
    const [created] = await this.db
      .insert(calendarEvents)
      .values({
        calendarId: calendar.id,
        eventTypeId: input.eventTypeId,
        title: input.title,
        description: input.description,
        startDate: input.startDate,
        endDate: input.endDate,
        startTime: input.startTime ? normalizeTimeToHms(input.startTime) : null,
        endTime: input.endTime ? normalizeTimeToHms(input.endTime) : null,
        allDay: effectiveAllDay,
        location: input.location,
        sourceType: 'USER',
        visibility: 'PRIVATE',
        status: 'ACTIVE',
        createdBy: context.userId ?? null,
      })
      .returning();

    return this.getEventById(created.id);
  }

  /**
   * Updates an existing personal event on the requester's calendar.
   */
  async updateEvent(
    context: CalendarOwnershipContext,
    eventId: string,
    input: UpdateEventInput,
  ): Promise<CalendarEventItem> {
    if (!isUuid(eventId)) {
      throw new InvalidCalendarIdentifierError('Invalid calendar event ID');
    }
    if (input.eventTypeId !== undefined) {
      await this.assertValidActiveEventType(input.eventTypeId);
    }

    const event = await this.getEventById(eventId);
    if (event.sourceType === 'OFFICIAL') {
      throw new OfficialCalendarModificationError();
    }
    if (event.sourceType === 'SCHOOL') {
      throw new UnauthorizedCalendarAccessError();
    }

    const calendar = await this.resolveAndAuthorizeCalendar(context, event.calendarId, 'write');

    if (calendar.calendarScope === 'OFFICIAL') {
      throw new OfficialCalendarModificationError();
    }

    const nextAllDay = input.allDay !== undefined ? input.allDay : event.allDay;
    const startDate = input.startDate ?? event.startDate;
    const endDate = input.endDate !== undefined ? input.endDate : event.endDate;
    const startTime =
      input.allDay === true && input.startTime === undefined
        ? null
        : input.startTime !== undefined
          ? input.startTime
          : event.startTime;
    const endTime =
      input.allDay === true && input.endTime === undefined
        ? null
        : input.endTime !== undefined
          ? input.endTime
          : event.endTime;

    this.validateEventDates(startDate, endDate, startTime, endTime, nextAllDay);

    const [updated] = await this.db
      .update(calendarEvents)
      .set({
        eventTypeId: input.eventTypeId ?? event.eventTypeId,
        title: input.title ?? event.title,
        description: input.description !== undefined ? input.description : event.description,
        startDate,
        endDate,
        startTime: startTime ? normalizeTimeToHms(startTime) : null,
        endTime: endTime ? normalizeTimeToHms(endTime) : null,
        allDay: nextAllDay,
        location: input.location !== undefined ? input.location : event.location,
        status: input.status ?? event.status,
        updatedAt: new Date(),
        updatedBy: context.userId ?? null,
      })
      .where(eq(calendarEvents.id, eventId))
      .returning();

    return this.getEventById(updated.id);
  }

  /**
   * Deletes a personal event from the requester's calendar.
   */
  async deleteEvent(context: CalendarOwnershipContext, eventId: string): Promise<void> {
    if (!isUuid(eventId)) {
      throw new InvalidCalendarIdentifierError('Invalid calendar event ID');
    }

    const event = await this.getEventById(eventId);
    if (event.sourceType === 'OFFICIAL') {
      throw new OfficialCalendarModificationError();
    }
    if (event.sourceType === 'SCHOOL') {
      throw new UnauthorizedCalendarAccessError();
    }

    const calendar = await this.resolveAndAuthorizeCalendar(context, event.calendarId, 'write');

    if (calendar.calendarScope === 'OFFICIAL') {
      throw new OfficialCalendarModificationError();
    }

    await this.db.delete(calendarEvents).where(eq(calendarEvents.id, eventId));
  }

  /**
   * Atomically transfers an anonymous session calendar and all its events to an authenticated user.
   */
  async transferAnonymousSession(
    userId: string,
    sessionId: string,
  ): Promise<{ transferredCalendarId: string; eventCount: number }> {
    const now = new Date();

    return await this.db.transaction(async (tx) => {
      // 1. Locate and lock anonymous calendar
      const [anonCal] = await tx
        .select()
        .from(calendars)
        .where(
          and(
            eq(calendars.sessionId, sessionId),
            eq(calendars.calendarScope, 'ANONYMOUS_SESSION'),
          ),
        )
        .for('update')
        .limit(1);

      if (!anonCal) {
        throw new CalendarNotFoundError('Anonymous calendar session not found');
      }

      // Idempotency: if already ARCHIVED, return cleanly with 0 events
      if (anonCal.status === 'ARCHIVED') {
        const userCal = await this.getOrCreateUserCalendar(userId, tx);
        return {
          transferredCalendarId: userCal.id,
          eventCount: 0,
        };
      }

      if (anonCal.expiresAt && anonCal.expiresAt <= now) {
        throw new ExpiredSessionError();
      }

      // 2. Fetch or create target user calendar within the same transaction
      const userCal = await this.getOrCreateUserCalendar(userId, tx);

      // 3. Move all events from anonymous calendar to user calendar
      const eventsToMove = await tx
        .select({ id: calendarEvents.id })
        .from(calendarEvents)
        .where(eq(calendarEvents.calendarId, anonCal.id));

      if (eventsToMove.length > 0) {
        await tx
          .update(calendarEvents)
          .set({
            calendarId: userCal.id,
            updatedAt: now,
            updatedBy: userId,
          })
          .where(eq(calendarEvents.calendarId, anonCal.id));
      }

      // 4. Clean up / mark anonymous calendar as archived
      await tx
        .update(calendars)
        .set({
          status: 'ARCHIVED',
          updatedAt: now,
        })
        .where(eq(calendars.id, anonCal.id));

      return {
        transferredCalendarId: userCal.id,
        eventCount: eventsToMove.length,
      };
    });
  }

  /**
   * Generates a snapshot export of the authorized calendar view as PDF.
   * Supports cooperative AbortSignal cancellation prior to `storageProvider.putObject`;
   * once object upload begins, execution runs to completion so no orphaned storage object is left unrecorded.
   */
  async exportCalendar(
    context: CalendarOwnershipContext,
    options: ExportCalendarOptions = {},
    execOptions?: { signal?: AbortSignal },
  ): Promise<ExportCalendarResult> {
    const signal = execOptions?.signal;
    const checkAbortedPreUpload = () => {
      if (signal?.aborted) {
        const reason = signal.reason;
        const msg =
          reason instanceof Error ? reason.message : String(reason || 'ABORTED');
        const err = new Error(
          msg === 'CLIENT_DISCONNECTED'
            ? 'Client disconnected before PDF export upload.'
            : 'Calendar PDF export timed out before completion.',
        ) as Error & { statusCode?: number; code?: string };
        err.statusCode = msg === 'CLIENT_DISCONNECTED' ? 499 : 503;
        err.code =
          msg === 'CLIENT_DISCONNECTED' ? 'CLIENT_CLOSED_REQUEST' : 'SERVER_BUSY';
        throw err;
      }
    };

    checkAbortedPreUpload();

    // 1. Snapshot authorized combined calendar view
    const view = await this.getCombinedCalendar(context, {
      startDate: options.startDate,
      endDate: options.endDate,
      academicYear: options.academicYear,
      countryId: options.countryId,
      country: options.country,
      educationLevel: options.educationLevel,
      eventType: options.eventType,
      includeShared: options.includeShared,
    });

    checkAbortedPreUpload();

    // Determine persisted owner calendar cleanly prior to uploading to object storage.
    // Never fall back to synthetic un-cookied anonymous sessions.
    let targetCalendarId = view.calendar.id;
    if (
      targetCalendarId === ZERO_CALENDAR_ID ||
      (view.calendar.calendarScope !== 'USER' &&
        view.calendar.calendarScope !== 'ANONYMOUS_SESSION' &&
        view.calendar.calendarScope !== 'OFFICIAL')
    ) {
      throw new CalendarNotFoundError(
        'No active official or personal calendar available for export',
      );
    }

    // Resolve country name from explicit countryId, explicit country code/prefix, or calendar countryId
    let countryName: string | null = null;
    if (options.countryId || view.calendar.countryId) {
      const cId = options.countryId || view.calendar.countryId;
      const [c] = await this.db
        .select({ name: countries.name })
        .from(countries)
        .where(and(eq(countries.id, cId!), eq(countries.status, 'ACTIVE')))
        .limit(1);
      if (c) countryName = c.name;
    } else if (options.country && options.country.trim().length > 0) {
      const normalizedCountry = options.country.trim();
      const countryPredicate = isUuid(normalizedCountry)
        ? eq(countries.id, normalizedCountry)
        : or(
            sql`lower(${countries.urlPrefix}) = lower(${normalizedCountry})`,
            sql`upper(${countries.isoCode}) = upper(${normalizedCountry})`,
          )!;
      const [c] = await this.db
        .select({ name: countries.name })
        .from(countries)
        .where(and(countryPredicate, eq(countries.status, 'ACTIVE')))
        .limit(1);
      if (c) countryName = c.name;
    }

    checkAbortedPreUpload();

    // 2. Generate PDF document using provider
    const exportResult = await this.pdfExportProvider.exportCalendar({
      calendar: view.calendar,
      events: view.events,
      title: options.title,
      academicYear: options.academicYear || view.calendar.academicYear,
      countryName,
      requesterContext: context,
    });

    // Final safe cancellation checkpoint strictly BEFORE `storageProvider.putObject`
    checkAbortedPreUpload();

    // 3. Save export binary to StorageProvider
    const now = new Date();
    const expiresAt = new Date(now.getTime() + EXPORT_EXPIRY_MS);
    const storageKey = `calendar-exports/${targetCalendarId}/${Date.now()}-${exportResult.filename}`;

    await this.storageProvider.putObject({
      key: storageKey,
      body: exportResult.buffer,
      contentType: exportResult.contentType,
      metadata: exportResult.metadata,
    });

    // 4. Generate signed download URL
    const downloadUrl = await this.storageProvider.getSignedDownloadUrl(storageKey, {
      expiresInSeconds: 86400, // 24 hours
      responseContentType: exportResult.contentType,
      responseContentDisposition: `attachment; filename="${exportResult.filename}"`,
    });

    // 5. Persist export record (NOTE: no files.resource_files FK per correction)
    const [exportRecord] = await this.db
      .insert(calendarExports)
      .values({
        calendarId: targetCalendarId,
        exportType: 'PDF',
        status: 'COMPLETED',
        storageKey,
        requestedAt: now,
        completedAt: now,
        expiresAt,
      })
      .returning();

    return {
      exportId: exportRecord.id,
      calendarId: targetCalendarId,
      exportType: 'PDF',
      status: 'COMPLETED',
      downloadUrl,
      expiresAt,
      eventCount: view.events.length,
    };
  }

  /**
   * Retrieves an export record and its download URL if authorized.
   */
  async getExport(
    context: CalendarOwnershipContext,
    exportId: string,
  ): Promise<ExportCalendarResult> {
    if (!isUuid(exportId)) {
      throw new InvalidCalendarIdentifierError('Invalid export ID');
    }

    const [rec] = await this.db
      .select()
      .from(calendarExports)
      .where(eq(calendarExports.id, exportId))
      .limit(1);

    if (!rec) {
      throw new CalendarNotFoundError('Export not found');
    }

    // Authorize requester against export's calendar
    const calendar = await this.resolveAndAuthorizeCalendar(
      context,
      rec.calendarId,
      'export_read',
    );

    const nowMs = Date.now();
    if (rec.expiresAt && rec.expiresAt.getTime() <= nowMs) {
      throw new ExpiredSessionError('This calendar export has expired');
    }

    let downloadUrl = '';
    if (rec.storageKey) {
      const remainingSeconds = rec.expiresAt
        ? Math.max(1, Math.floor((rec.expiresAt.getTime() - nowMs) / 1000))
        : 3600;
      downloadUrl = await this.storageProvider.getSignedDownloadUrl(rec.storageKey, {
        expiresInSeconds: Math.min(3600, remainingSeconds),
        responseContentType: 'application/pdf',
        responseContentDisposition: 'attachment; filename="calendar.pdf"',
      });
    }

    return {
      exportId: rec.id,
      calendarId: calendar.id,
      exportType: 'PDF',
      status: rec.status as ExportCalendarResult['status'],
      downloadUrl,
      expiresAt: rec.expiresAt,
      eventCount: 0,
    };
  }

  /**
   * Internal helpers
   */
  private async assertValidActiveEventType(eventTypeId: string): Promise<void> {
    if (!isUuid(eventTypeId)) {
      throw new InvalidCalendarIdentifierError('Invalid eventTypeId UUID');
    }

    const [eventType] = await this.db
      .select({ id: calendarEventTypes.id })
      .from(calendarEventTypes)
      .where(
        and(
          eq(calendarEventTypes.id, eventTypeId),
          eq(calendarEventTypes.status, 'ACTIVE'),
        ),
      )
      .limit(1);

    if (!eventType) {
      throw new CalendarError(
        'Invalid or inactive calendar event type',
        'INVALID_EVENT_TYPE',
        400,
      );
    }
  }

  private async resolveAndAuthorizeCalendar(
    context: CalendarOwnershipContext,
    explicitCalendarId?: string,
    mode: 'write' | 'export_read' = 'write',
  ): Promise<CalendarContainer> {
    const now = new Date();

    if (explicitCalendarId) {
      if (!isUuid(explicitCalendarId)) {
        throw new InvalidCalendarIdentifierError('Invalid calendar ID');
      }

      const [row] = await this.db
        .select({
          calendar: calendars,
          countryStatus: countries.status,
        })
        .from(calendars)
        .leftJoin(countries, eq(calendars.countryId, countries.id))
        .where(eq(calendars.id, explicitCalendarId))
        .limit(1);

      if (!row) {
        throw new CalendarNotFoundError();
      }

      const cal = row.calendar;

      if (cal.calendarScope === 'USER') {
        if (
          !context.isAuthenticated ||
          !context.userId ||
          cal.userId !== context.userId ||
          cal.status !== 'ACTIVE'
        ) {
          throw new UnauthorizedCalendarAccessError();
        }
      } else if (cal.calendarScope === 'ANONYMOUS_SESSION') {
        if (
          context.isAuthenticated ||
          !context.sessionId ||
          cal.sessionId !== context.sessionId ||
          cal.status !== 'ACTIVE'
        ) {
          throw new UnauthorizedCalendarAccessError();
        }
        if (cal.expiresAt && cal.expiresAt <= now) {
          throw new ExpiredSessionError();
        }
      } else if (cal.calendarScope === 'OFFICIAL') {
        if (mode === 'write') {
          throw new OfficialCalendarModificationError();
        }
        const isOfficialEligible =
          cal.status === 'ACTIVE' &&
          cal.userId === null &&
          cal.sessionId === null &&
          cal.schoolId === null &&
          (!cal.expiresAt || cal.expiresAt > now) &&
          (!cal.countryId || row.countryStatus === 'ACTIVE');
        if (!isOfficialEligible) {
          throw new UnauthorizedCalendarAccessError();
        }
      } else {
        // Reject SCHOOL or any non-personal/non-official scope
        throw new UnauthorizedCalendarAccessError();
      }

      return this.mapCalendarContainer(cal);
    }

    // Fallback: resolve user calendar if authenticated, or session calendar if anonymous
    if (context.isAuthenticated && context.userId) {
      return this.getOrCreateUserCalendar(context.userId);
    }

    if (context.sessionId) {
      return this.getOrCreateAnonymousCalendar(context.sessionId);
    }

    throw new UnauthorizedCalendarAccessError('Calendar context required');
  }

  private async getEventById(eventId: string): Promise<CalendarEventItem> {
    if (!isUuid(eventId)) {
      throw new InvalidCalendarIdentifierError('Invalid calendar event ID');
    }

    const [row] = await this.db
      .select({
        event: calendarEvents,
        eventType: calendarEventTypes,
      })
      .from(calendarEvents)
      .innerJoin(
        calendarEventTypes,
        eq(calendarEvents.eventTypeId, calendarEventTypes.id),
      )
      .where(eq(calendarEvents.id, eventId))
      .limit(1);

    if (!row) {
      throw new CalendarEventNotFoundError();
    }

    return {
      id: row.event.id,
      calendarId: row.event.calendarId,
      eventTypeId: row.event.eventTypeId,
      eventTypeName: row.eventType.name,
      eventTypeSlug: row.eventType.slug,
      title: row.event.title,
      description: row.event.description,
      startDate: row.event.startDate,
      endDate: row.event.endDate,
      startTime: row.event.startTime,
      endTime: row.event.endTime,
      allDay: row.event.allDay,
      location: row.event.location,
      sourceType: row.event.sourceType as CalendarEventItem['sourceType'],
      sourceId: row.event.sourceId,
      visibility: row.event.visibility,
      status: row.event.status as CalendarEventItem['status'],
      isReadOnly: row.event.sourceType === 'OFFICIAL',
      createdAt: row.event.createdAt,
      updatedAt: row.event.updatedAt,
    };
  }

  private async getEventsForCalendar(
    calendarId: string,
    filters: CalendarFilterOptions = {},
    options: { publicOnly?: boolean } = {},
  ): Promise<CalendarEventItem[]> {
    const conditions = [
      eq(calendarEvents.calendarId, calendarId),
      eq(calendarEvents.status, 'ACTIVE'),
      eq(calendarEventTypes.status, 'ACTIVE'),
    ];
    if (options.publicOnly) {
      conditions.push(eq(calendarEvents.visibility, 'PUBLIC'));
    }

    if (filters.startDate) {
      conditions.push(
        sql`COALESCE(${calendarEvents.endDate}, ${calendarEvents.startDate}) >= ${filters.startDate}::date`,
      );
    }
    if (filters.endDate) {
      conditions.push(lte(calendarEvents.startDate, filters.endDate));
    }
    if (filters.eventTypeId) {
      if (!isUuid(filters.eventTypeId)) {
        throw new InvalidCalendarIdentifierError('Invalid eventTypeId UUID');
      }
      conditions.push(eq(calendarEvents.eventTypeId, filters.eventTypeId));
    } else if (filters.eventType && filters.eventType.trim().length > 0) {
      const normalizedType = filters.eventType.trim();
      conditions.push(
        isUuid(normalizedType)
          ? eq(calendarEvents.eventTypeId, normalizedType)
          : sql`lower(${calendarEventTypes.slug}) = lower(${normalizedType})`,
      );
    }

    const rows = await this.db
      .select({
        event: calendarEvents,
        eventType: calendarEventTypes,
      })
      .from(calendarEvents)
      .innerJoin(
        calendarEventTypes,
        eq(calendarEvents.eventTypeId, calendarEventTypes.id),
      )
      .where(and(...conditions))
      .orderBy(asc(calendarEvents.startDate), asc(calendarEvents.startTime));

    return rows.map((r) => ({
      id: r.event.id,
      calendarId: r.event.calendarId,
      eventTypeId: r.event.eventTypeId,
      eventTypeName: r.eventType.name,
      eventTypeSlug: r.eventType.slug,
      title: r.event.title,
      description: r.event.description,
      startDate: r.event.startDate,
      endDate: r.event.endDate,
      startTime: r.event.startTime,
      endTime: r.event.endTime,
      allDay: r.event.allDay,
      location: r.event.location,
      sourceType: r.event.sourceType as CalendarEventItem['sourceType'],
      sourceId: r.event.sourceId,
      visibility: r.event.visibility,
      status: r.event.status as CalendarEventItem['status'],
      isReadOnly: r.event.sourceType === 'OFFICIAL',
      createdAt: r.event.createdAt,
      updatedAt: r.event.updatedAt,
    }));
  }

  private validateFilterDates(startDate?: string, endDate?: string): void {
    if (startDate !== undefined && !isValidCalendarDateString(startDate)) {
      throw new InvalidEventDateError('Invalid startDate format; expected valid YYYY-MM-DD');
    }
    if (endDate !== undefined && !isValidCalendarDateString(endDate)) {
      throw new InvalidEventDateError('Invalid endDate format; expected valid YYYY-MM-DD');
    }
    if (startDate && endDate && endDate < startDate) {
      throw new InvalidEventDateError('Filter endDate must be greater than or equal to startDate');
    }
  }

  private validateEventDates(
    startDate: string,
    endDate?: string | null,
    startTime?: string | null,
    endTime?: string | null,
    allDay?: boolean,
  ) {
    if (!isValidCalendarDateString(startDate)) {
      throw new InvalidEventDateError('Invalid startDate; expected valid YYYY-MM-DD');
    }
    if (endDate && !isValidCalendarDateString(endDate)) {
      throw new InvalidEventDateError('Invalid endDate; expected valid YYYY-MM-DD');
    }
    if (endDate && endDate < startDate) {
      throw new InvalidEventDateError('Event end_date must be greater than or equal to start_date');
    }

    if (startTime !== undefined && startTime !== null && !isValidCalendarTimeString(startTime)) {
      throw new InvalidEventDateError('Invalid startTime; expected 24-hour HH:MM or HH:MM:SS');
    }
    if (endTime !== undefined && endTime !== null && !isValidCalendarTimeString(endTime)) {
      throw new InvalidEventDateError('Invalid endTime; expected 24-hour HH:MM or HH:MM:SS');
    }

    if (allDay === true && ((startTime !== undefined && startTime !== null) || (endTime !== undefined && endTime !== null))) {
      throw new InvalidEventDateError('All-day events cannot specify startTime or endTime');
    }

    if (
      (!endDate || startDate === endDate) &&
      startTime &&
      endTime &&
      normalizeTimeToHms(endTime) < normalizeTimeToHms(startTime)
    ) {
      throw new InvalidEventDateError('Event end_time cannot precede start_time for the same day');
    }
  }

  private mapCalendarContainer(
    row: typeof calendars.$inferSelect,
    metadata?: {
      curriculumName?: string | null;
      curriculumSlug?: string | null;
      educationLevelName?: string | null;
      educationLevelSlug?: string | null;
    },
  ): CalendarContainer {
    return {
      id: row.id,
      name: row.name,
      description: row.description ?? null,
      calendarScope: row.calendarScope as CalendarContainer['calendarScope'],
      academicYear: row.academicYear,
      countryId: row.countryId,
      curriculumId: row.curriculumId,
      curriculumName: metadata?.curriculumName,
      curriculumSlug: metadata?.curriculumSlug,
      educationLevelId: row.educationLevelId,
      educationLevelName: metadata?.educationLevelName,
      educationLevelSlug: metadata?.educationLevelSlug,
      schoolId: row.schoolId,
      userId: row.userId,
      sessionId: row.sessionId,
      status: row.status as CalendarContainer['status'],
      expiresAt: row.expiresAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}

export const defaultCalendarService = new CalendarService();
