import { createHash } from 'node:crypto';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { getDb, closeDatabase } from '../index.js';
import * as schemas from '../schemas.js';
import {
  calendars,
  calendarEvents,
  calendarEventTypes,
  countries,
  curricula,
  curriculumVersions,
  educationLevels,
} from '../schemas.js';
import { seedCalendarEventTypes } from './calendar-setup.js';

export type SeedDb = NodePgDatabase<typeof schemas>;

export const KENYA_2027_ACADEMIC_YEAR = '2027';

export const ACADEMIC_CIRCULAR_SOURCE =
  'Ministry of Education Circular Ref. MOE.HQS/3/13/3/VOL III (19 October 2026)';

export const COCURRICULAR_CIRCULAR_SOURCE =
  'Ministry of Education Circular Ref. MOE.HQS/3/4/15/VOL III (19 October 2026)';

export const KENYA_CALENDAR_LEVEL_SLUGS = [
  'pre-primary',
  'primary-school',
  'junior-school',
  'senior-school',
] as const;

export type KenyaCalendarLevelSlug = (typeof KENYA_CALENDAR_LEVEL_SLUGS)[number];

export interface SeedEventDefinition {
  key: string;
  title: string;
  eventTypeSlug: 'term-dates' | 'half-term' | 'holiday' | 'examination' | 'sports' | 'academic';
  startDate: string;
  endDate: string;
  location: string | null;
  description: string;
}

/**
 * Generates a deterministic RFC-4122 compliant UUID from a stable seed key.
 * Combined with ON CONFLICT (id) DO NOTHING, repeated seed runs remain idempotent
 * without overwriting administrator edits, cancellations, or visibility updates.
 */
export function deterministicCalendarUuid(seedKey: string): string {
  const hash = createHash('sha256').update(`elimupin:kenya-calendar:${seedKey}`).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

const PRE_PRIMARY_PRIMARY_JUNIOR_BASE_EVENTS: Omit<SeedEventDefinition, 'key' | 'description'>[] = [
  {
    title: 'Term 1',
    eventTypeSlug: 'term-dates',
    startDate: '2027-01-04',
    endDate: '2027-04-09',
    location: null,
  },
  {
    title: 'Half-term 1',
    eventTypeSlug: 'half-term',
    startDate: '2027-02-19',
    endDate: '2027-02-28',
    location: null,
  },
  {
    title: 'April holiday',
    eventTypeSlug: 'holiday',
    startDate: '2027-04-10',
    endDate: '2027-05-02',
    location: null,
  },
  {
    title: 'Term 2',
    eventTypeSlug: 'term-dates',
    startDate: '2027-05-03',
    endDate: '2027-07-30',
    location: null,
  },
  {
    title: 'Half-term 2',
    eventTypeSlug: 'half-term',
    startDate: '2027-06-09',
    endDate: '2027-06-20',
    location: null,
  },
  {
    title: 'August holiday',
    eventTypeSlug: 'holiday',
    startDate: '2027-07-31',
    endDate: '2027-08-29',
    location: null,
  },
  {
    title: 'Term 3',
    eventTypeSlug: 'term-dates',
    startDate: '2027-08-30',
    endDate: '2027-11-05',
    location: null,
  },
  {
    title: 'December holiday',
    eventTypeSlug: 'holiday',
    startDate: '2027-11-08',
    endDate: '2028-01-03',
    location: null,
  },
];

const SENIOR_SCHOOL_BASE_EVENTS: Omit<SeedEventDefinition, 'key' | 'description'>[] = [
  {
    title: 'Term 1',
    eventTypeSlug: 'term-dates',
    startDate: '2027-01-04',
    endDate: '2027-04-02',
    location: null,
  },
  {
    title: 'Half-term 1',
    eventTypeSlug: 'half-term',
    startDate: '2027-02-19',
    endDate: '2027-02-28',
    location: null,
  },
  {
    title: 'April holiday',
    eventTypeSlug: 'holiday',
    startDate: '2027-04-03',
    endDate: '2027-05-02',
    location: null,
  },
  {
    title: 'Term 2',
    eventTypeSlug: 'term-dates',
    startDate: '2027-05-03',
    endDate: '2027-07-30',
    location: null,
  },
  {
    title: 'Half-term 2',
    eventTypeSlug: 'half-term',
    startDate: '2027-06-09',
    endDate: '2027-06-20',
    location: null,
  },
  {
    title: 'August holiday',
    eventTypeSlug: 'holiday',
    startDate: '2027-07-31',
    endDate: '2027-08-29',
    location: null,
  },
  {
    title: 'Term 3',
    eventTypeSlug: 'term-dates',
    startDate: '2027-08-30',
    endDate: '2027-11-05',
    location: null,
  },
  {
    title: 'December holiday',
    eventTypeSlug: 'holiday',
    startDate: '2027-11-06',
    endDate: '2028-01-03',
    location: null,
  },
];

function buildAcademicEventsForLevel(
  levelSlug: KenyaCalendarLevelSlug,
  levelLabel: string,
): SeedEventDefinition[] {
  const baseRows =
    levelSlug === 'senior-school'
      ? SENIOR_SCHOOL_BASE_EVENTS
      : PRE_PRIMARY_PRIMARY_JUNIOR_BASE_EVENTS;

  const events: SeedEventDefinition[] = baseRows.map((row) => ({
    ...row,
    key: `ke:2027:academic:${levelSlug}:${row.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}:${row.startDate}`,
    description: `${row.title} (${row.startDate} to ${row.endDate}) for ${levelLabel}. Source: ${ACADEMIC_CIRCULAR_SOURCE}.`,
  }));

  if (levelSlug === 'primary-school' || levelSlug === 'junior-school') {
    events.push({
      key: `ke:2027:academic:${levelSlug}:kpsea-kilea-kjsea-kplea:2027-11-01`,
      title: 'KPSEA/KILEA/KJSEA/KPLEA',
      eventTypeSlug: 'examination',
      startDate: '2027-11-01',
      endDate: '2027-11-05',
      location: null,
      description: `National assessments (KPSEA/KILEA/KJSEA/KPLEA) scheduled from 2027-11-01 to 2027-11-05 for ${levelLabel}. Source: ${ACADEMIC_CIRCULAR_SOURCE}.`,
    });
  }

  if (levelSlug === 'senior-school') {
    events.push({
      key: `ke:2027:academic:${levelSlug}:kcse:2027-11-08`,
      title: 'KCSE',
      eventTypeSlug: 'examination',
      startDate: '2027-11-08',
      endDate: '2027-11-26',
      location: null,
      description: `Kenya Certificate of Secondary Education (KCSE) examination scheduled from 2027-11-08 to 2027-11-26 for Senior School. Source: ${ACADEMIC_CIRCULAR_SOURCE}.`,
    });
  }

  return events;
}

export const KENYA_2027_COCURRICULAR_EVENTS: SeedEventDefinition[] = [
  // Term 1 (6 events)
  {
    key: 'ke:2027:cocurricular:term-1:kenya-science-and-engineering-fair:2027-03-28',
    title: 'Kenya Science and Engineering Fair',
    eventTypeSlug: 'academic',
    startDate: '2027-03-28',
    endDate: '2027-04-04',
    location: 'Shimo La Tewa, Mombasa',
    description: `National Kenya Science and Engineering Fair (Term 1 schedule: 2027-03-28 to 2027-04-04). Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
  },
  {
    key: 'ke:2027:cocurricular:term-1:secondary-schools-sports:2027-04-08',
    title: 'Secondary Schools Sports',
    eventTypeSlug: 'sports',
    startDate: '2027-04-08',
    endDate: '2027-04-15',
    location: 'Machakos',
    description: `Term 1 Secondary Schools Sports championship (overall schedule: 2027-04-08 to 2027-04-15). Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
  },
  {
    key: 'ke:2027:cocurricular:term-1:secondary-special-schools-sports:2027-04-08',
    title: 'Secondary Special Schools Sports',
    eventTypeSlug: 'sports',
    startDate: '2027-04-08',
    endDate: '2027-04-15',
    location: 'Machakos',
    description: `Term 1 Secondary Special Schools Sports championship (overall schedule: 2027-04-08 to 2027-04-15). Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
  },
  {
    key: 'ke:2027:cocurricular:term-1:primary-schools-sports:2027-04-08',
    title: 'Primary Schools Sports',
    eventTypeSlug: 'sports',
    startDate: '2027-04-08',
    endDate: '2027-04-15',
    location: 'Machakos',
    description: `Term 1 Primary Schools Sports championship (overall schedule: 2027-04-08 to 2027-04-15). Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
  },
  {
    key: 'ke:2027:cocurricular:term-1:primary-special-schools-athletics:2027-04-08',
    title: 'Primary Special Schools Athletics',
    eventTypeSlug: 'sports',
    startDate: '2027-04-08',
    endDate: '2027-04-15',
    location: 'Machakos',
    description: `Term 1 Primary Special Schools Athletics championship (overall schedule: 2027-04-08 to 2027-04-15). Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
  },
  {
    key: 'ke:2027:cocurricular:term-1:junior-schools-sports:2027-04-08',
    title: 'Junior Schools Sports',
    eventTypeSlug: 'sports',
    startDate: '2027-04-08',
    endDate: '2027-04-15',
    location: 'Machakos',
    description: `Term 1 Junior Schools Sports championship (overall schedule: 2027-04-08 to 2027-04-15). Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
  },

  // Term 2 (5 events — pending venues stored as null)
  {
    key: 'ke:2027:cocurricular:term-2:secondary-schools-sports:2027-07-24',
    title: 'Secondary Schools Sports',
    eventTypeSlug: 'sports',
    startDate: '2027-07-24',
    endDate: '2027-08-01',
    location: null,
    description: `Term 2 Secondary Schools Sports championship (overall schedule: 2027-07-24 to 2027-08-01). Venue to be communicated. Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
  },
  {
    key: 'ke:2027:cocurricular:term-2:secondary-special-schools-sports:2027-07-24',
    title: 'Secondary Special Schools Sports',
    eventTypeSlug: 'sports',
    startDate: '2027-07-24',
    endDate: '2027-08-01',
    location: null,
    description: `Term 2 Secondary Special Schools Sports championship (overall schedule: 2027-07-24 to 2027-08-01). Venue to be communicated. Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
  },
  {
    key: 'ke:2027:cocurricular:term-2:junior-schools-ball-games:2027-07-24',
    title: 'Junior Schools Ball Games',
    eventTypeSlug: 'sports',
    startDate: '2027-07-24',
    endDate: '2027-08-01',
    location: null,
    description: `Term 2 Junior Schools Ball Games championship (overall schedule: 2027-07-24 to 2027-08-01). Venue to be communicated. Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
  },
  {
    key: 'ke:2027:cocurricular:term-2:primary-schools-ball-games:2027-07-24',
    title: 'Primary Schools Ball Games',
    eventTypeSlug: 'sports',
    startDate: '2027-07-24',
    endDate: '2027-08-01',
    location: null,
    description: `Term 2 Primary Schools Ball Games championship (overall schedule: 2027-07-24 to 2027-08-01). Venue to be communicated. Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
  },
  {
    key: 'ke:2027:cocurricular:term-2:special-primary-schools-ball-games:2027-07-24',
    title: 'Special Primary Schools Ball Games',
    eventTypeSlug: 'sports',
    startDate: '2027-07-24',
    endDate: '2027-08-01',
    location: null,
    description: `Term 2 Special Primary Schools Ball Games championship (overall schedule: 2027-07-24 to 2027-08-01). Venue to be communicated. Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
  },

  // Term 3 (3 events)
  {
    key: 'ke:2027:cocurricular:term-3:feassa-training-camp:2027-08-17',
    title: 'FEASSA Training Camp',
    eventTypeSlug: 'sports',
    startDate: '2027-08-17',
    endDate: '2027-08-22',
    location: null,
    description: `Term 3 FEASSA Training Camp (overall schedule: 2027-08-17 to 2027-08-22). Venue to be communicated. Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
  },
  {
    key: 'ke:2027:cocurricular:term-3:feassa-games-and-championship:2027-08-23',
    title: 'FEASSA Games and Championship',
    eventTypeSlug: 'sports',
    startDate: '2027-08-23',
    endDate: '2027-09-03',
    location: 'Kigali, Rwanda',
    description: `Term 3 FEASSA Games and Championship (overall schedule: 2027-08-23 to 2027-09-03). Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
  },
  {
    key: 'ke:2027:cocurricular:term-3:east-africa-music-dance-and-drama:2027-08-18',
    title: 'East Africa Music, Dance and Drama',
    eventTypeSlug: 'academic',
    startDate: '2027-08-18',
    endDate: '2027-08-28',
    location: 'Uganda',
    description: `Term 3 East Africa Music, Dance and Drama festival (overall schedule: 2027-08-18 to 2027-08-28). Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
  },
];

export interface KenyaCalendarSeedResult {
  countryId: string;
  academicYear: string;
  calendars: {
    prePrimary: string;
    primarySchool: string;
    juniorSchool: string;
    seniorSchool: string;
    sharedCoCurricular: string;
  };
  academicEventCount: number;
  cocurricularEventCount: number;
  totalConfiguredEvents: number;
  insertedCalendarsCount: number;
  insertedEventsCount: number;
}

const REQUIRED_EVENT_TYPE_SLUGS = [
  'term-dates',
  'half-term',
  'holiday',
  'examination',
  'sports',
  'academic',
] as const;

export async function seedKenyaCalendar(
  dbInstance: SeedDb = getDb(),
): Promise<KenyaCalendarSeedResult> {
  return dbInstance.transaction(async (tx) => {
    // 1. Resolve active Kenya country record (fail clearly; never fall back to global)
    const [kenya] = await tx
      .select({ id: countries.id })
      .from(countries)
      .where(and(eq(countries.isoCode, 'KE'), eq(countries.status, 'ACTIVE')))
      .limit(1);

    if (!kenya) {
      throw new Error(
        'Active Kenya country record (isoCode="KE") is required before seeding the Kenya 2027 calendar.',
      );
    }

    // 2. Ensure required calendar event types exist without overwriting existing rows
    await seedCalendarEventTypes(tx);

    const eventTypeRows = await tx
      .select({
        id: calendarEventTypes.id,
        slug: calendarEventTypes.slug,
        status: calendarEventTypes.status,
      })
      .from(calendarEventTypes)
      .where(inArray(calendarEventTypes.slug, [...REQUIRED_EVENT_TYPE_SLUGS]));

    const eventTypeMap = new Map<string, string>();
    for (const row of eventTypeRows) {
      if (row.status === 'ACTIVE') {
        eventTypeMap.set(row.slug, row.id);
      }
    }

    const missingTypes = REQUIRED_EVENT_TYPE_SLUGS.filter((slug) => !eventTypeMap.has(slug));
    if (missingTypes.length > 0) {
      throw new Error(
        `Required active calendar event types missing for Kenya 2027 seed: ${missingTypes.join(', ')}`,
      );
    }

    // 3. Resolve Kenya's active education levels from CURRENT curriculum version under ACTIVE curriculum
    const levelRows = await tx
      .select({
        id: educationLevels.id,
        slug: educationLevels.slug,
        name: educationLevels.name,
        curriculumId: curricula.id,
      })
      .from(educationLevels)
      .innerJoin(
        curriculumVersions,
        eq(educationLevels.curriculumVersionId, curriculumVersions.id),
      )
      .innerJoin(curricula, eq(curriculumVersions.curriculumId, curricula.id))
      .where(
        and(
          eq(curricula.countryId, kenya.id),
          eq(curricula.status, 'ACTIVE'),
          eq(curriculumVersions.status, 'CURRENT'),
          eq(educationLevels.status, 'ACTIVE'),
          inArray(educationLevels.slug, [...KENYA_CALENDAR_LEVEL_SLUGS]),
        ),
      );

    const levelsBySlug = new Map(levelRows.map((row) => [row.slug, row]));
    const missingLevels = KENYA_CALENDAR_LEVEL_SLUGS.filter((slug) => !levelsBySlug.has(slug));
    if (missingLevels.length > 0) {
      throw new Error(
        `Missing required active Kenya education levels for 2027 calendar seed: ${missingLevels.join(', ')}`,
      );
    }

    let insertedCalendarsCount = 0;
    let insertedEventsCount = 0;

    const ensureOfficialContainer = async (params: {
      seedKey: string;
      name: string;
      description: string;
      curriculumId: string | null;
      educationLevelId: string | null;
    }): Promise<string> => {
      const deterministicId = deterministicCalendarUuid(params.seedKey);

      const levelCondition = params.educationLevelId
        ? eq(calendars.educationLevelId, params.educationLevelId)
        : isNull(calendars.educationLevelId);

      // Avoid duplicating an existing container even if a prior container has another UUID
      const [existingByNaturalKey] = await tx
        .select({ id: calendars.id })
        .from(calendars)
        .where(
          and(
            eq(calendars.calendarScope, 'OFFICIAL'),
            eq(calendars.countryId, kenya.id),
            eq(calendars.academicYear, KENYA_2027_ACADEMIC_YEAR),
            levelCondition,
          ),
        )
        .limit(1);

      if (existingByNaturalKey) {
        return existingByNaturalKey.id;
      }

      const inserted = await tx
        .insert(calendars)
        .values({
          id: deterministicId,
          name: params.name,
          description: params.description,
          calendarScope: 'OFFICIAL',
          countryId: kenya.id,
          curriculumId: params.curriculumId,
          educationLevelId: params.educationLevelId,
          schoolId: null,
          userId: null,
          sessionId: null,
          academicYear: KENYA_2027_ACADEMIC_YEAR,
          status: 'ACTIVE',
          expiresAt: null,
        })
        .onConflictDoNothing({ target: calendars.id })
        .returning({ id: calendars.id });

      if (inserted.length > 0) {
        insertedCalendarsCount += inserted.length;
        return inserted[0].id;
      }

      return deterministicId;
    };

    const insertBaselineEvents = async (
      calendarId: string,
      definitions: SeedEventDefinition[],
    ): Promise<number> => {
      if (definitions.length === 0) return 0;

      const valuesToInsert = definitions.map((def) => ({
        id: deterministicCalendarUuid(def.key),
        calendarId,
        eventTypeId: eventTypeMap.get(def.eventTypeSlug)!,
        title: def.title,
        description: def.description,
        startDate: def.startDate,
        endDate: def.endDate,
        startTime: null,
        endTime: null,
        allDay: true,
        location: def.location,
        sourceType: 'OFFICIAL',
        sourceId: null,
        visibility: 'PUBLIC',
        status: 'ACTIVE',
      }));

      const inserted = await tx
        .insert(calendarEvents)
        .values(valuesToInsert)
        .onConflictDoNothing({ target: calendarEvents.id })
        .returning({ id: calendarEvents.id });

      insertedEventsCount += inserted.length;
      return definitions.length;
    };

    // 4. Create official containers for the 4 education levels and seed academic events
    const levelContainerConfigs: Array<{
      slug: KenyaCalendarLevelSlug;
      label: string;
      calendarName: string;
    }> = [
      {
        slug: 'pre-primary',
        label: 'Pre-Primary',
        calendarName: 'Kenya 2027 Academic Calendar — Pre-Primary',
      },
      {
        slug: 'primary-school',
        label: 'Primary School',
        calendarName: 'Kenya 2027 Academic Calendar — Primary School',
      },
      {
        slug: 'junior-school',
        label: 'Junior School',
        calendarName: 'Kenya 2027 Academic Calendar — Junior School',
      },
      {
        slug: 'senior-school',
        label: 'Senior School',
        calendarName: 'Kenya 2027 Academic Calendar — Senior School',
      },
    ];

    const resolvedContainerIds: Record<KenyaCalendarLevelSlug, string> = {
      'pre-primary': '',
      'primary-school': '',
      'junior-school': '',
      'senior-school': '',
    };

    let academicEventCount = 0;

    for (const cfg of levelContainerConfigs) {
      const level = levelsBySlug.get(cfg.slug)!;
      const containerId = await ensureOfficialContainer({
        seedKey: `container:ke:2027:${cfg.slug}`,
        name: cfg.calendarName,
        description: `Official 2027 academic calendar for ${cfg.label} in Kenya. Source: ${ACADEMIC_CIRCULAR_SOURCE}.`,
        curriculumId: level.curriculumId,
        educationLevelId: level.id,
      });
      resolvedContainerIds[cfg.slug] = containerId;

      const levelEvents = buildAcademicEventsForLevel(cfg.slug, cfg.label);
      academicEventCount += await insertBaselineEvents(containerId, levelEvents);
    }

    // 5. Create shared official co-curricular calendar container (educationLevelId = null) and seed eligible events
    const sharedCoCurricularId = await ensureOfficialContainer({
      seedKey: 'container:ke:2027:shared-cocurricular',
      name: 'Kenya 2027 Co-Curricular & National Activities Calendar',
      description: `Shared official 2027 national and regional school co-curricular calendar for Kenya. Source: ${COCURRICULAR_CIRCULAR_SOURCE}.`,
      curriculumId: null,
      educationLevelId: null,
    });

    const cocurricularEventCount = await insertBaselineEvents(
      sharedCoCurricularId,
      KENYA_2027_COCURRICULAR_EVENTS,
    );

    return {
      countryId: kenya.id,
      academicYear: KENYA_2027_ACADEMIC_YEAR,
      calendars: {
        prePrimary: resolvedContainerIds['pre-primary'],
        primarySchool: resolvedContainerIds['primary-school'],
        juniorSchool: resolvedContainerIds['junior-school'],
        seniorSchool: resolvedContainerIds['senior-school'],
        sharedCoCurricular: sharedCoCurricularId,
      },
      academicEventCount,
      cocurricularEventCount,
      totalConfiguredEvents: academicEventCount + cocurricularEventCount,
      insertedCalendarsCount,
      insertedEventsCount,
    };
  });
}

// Allow direct CLI execution via tsx src/db/seeds/kenya-calendar.ts
if (process.argv[1]?.endsWith('kenya-calendar.ts')) {
  const db = getDb();
  seedKenyaCalendar(db)
    .then(async (result) => {
      console.log('Seeded Kenya 2027 academic & co-curricular calendars:', result);
      await closeDatabase();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Error seeding Kenya 2027 calendars:', err);
      await closeDatabase();
      process.exit(1);
    });
}
