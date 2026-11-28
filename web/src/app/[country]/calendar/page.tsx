import 'server-only';

import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getServerEnv } from '@/config/server-env';
import {
  CALENDAR_MONTH_NAMES,
  type CalendarPortalViewMode,
} from '@/components/calendar/calendar-event-card';
import {
  CalendarPortalShell,
  type CalendarEducationLevelOption,
} from '@/components/calendar/calendar-portal-shell';
import type {
  CalendarEventTypeDto,
  OfficialCalendarContainerDto,
  OfficialCalendarResponseDto,
} from '@/lib/api/types';

export const dynamic = 'force-dynamic';

const DEFAULT_ACADEMIC_YEAR = '2027';

const CANONICAL_LEVEL_ORDER: Record<string, number> = {
  'pre-primary': 1,
  'primary-school': 2,
  'junior-school': 3,
  'senior-school': 4,
};

function serializeSafeJsonLd(payload: Record<string, unknown>): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function normalizeYearParam(raw: unknown): string {
  if (typeof raw !== 'string') {
    return DEFAULT_ACADEMIC_YEAR;
  }
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === 'all') {
    return 'all';
  }
  if (/^\d{4}$/.test(trimmed)) {
    return trimmed;
  }
  return DEFAULT_ACADEMIC_YEAR;
}

function normalizeMonthParam(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  const trimmed = raw.trim();
  if (/^\d{1,2}$/.test(trimmed)) {
    const parsed = Number(trimmed);
    if (parsed >= 1 && parsed <= 12) {
      return String(parsed);
    }
  }
  return '';
}

function computeMonthDateBounds(
  yearStr: string,
  monthStr: string,
): { startDate?: string; endDate?: string } {
  if (!/^\d{4}$/.test(yearStr) || !/^\d{1,2}$/.test(monthStr)) {
    return {};
  }
  const year = Number(yearStr);
  const month = Number(monthStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const paddedMonth = String(month).padStart(2, '0');
  return {
    startDate: `${year}-${paddedMonth}-01`,
    endDate: `${year}-${paddedMonth}-${String(lastDay).padStart(2, '0')}`,
  };
}

function extractLevelOptions(
  containers: OfficialCalendarContainerDto[],
): CalendarEducationLevelOption[] {
  const levelMap = new Map<string, string>();
  for (const container of containers) {
    if (container.educationLevelSlug && container.educationLevelName) {
      levelMap.set(container.educationLevelSlug, container.educationLevelName);
    }
  }
  return Array.from(levelMap.entries())
    .map(([slug, name]) => ({ slug, name }))
    .sort((a, b) => {
      const orderA = CANONICAL_LEVEL_ORDER[a.slug] ?? 99;
      const orderB = CANONICAL_LEVEL_ORDER[b.slug] ?? 99;
      if (orderA !== orderB) return orderA - orderB;
      return a.name.localeCompare(b.name);
    });
}

function extractAvailableYears(
  containers: OfficialCalendarContainerDto[],
  activeYear: string,
): string[] {
  const yearSet = new Set<string>([DEFAULT_ACADEMIC_YEAR]);
  if (/^\d{4}$/.test(activeYear)) {
    yearSet.add(activeYear);
  }
  for (const container of containers) {
    if (container.academicYear && /^\d{4}$/.test(container.academicYear)) {
      yearSet.add(container.academicYear);
    }
  }
  return Array.from(yearSet).sort((a, b) => b.localeCompare(a));
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ country: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}): Promise<Metadata> {
  const { country } = await params;
  if (country.toLowerCase().trim() !== 'ke') {
    return {
      title: 'Academic Calendar Not Found | ElimuPin',
    };
  }

  const resolved = await searchParams;
  const year = normalizeYearParam(resolved.year);
  const month = normalizeMonthParam(resolved.month);
  const monthLabel = month ? CALENDAR_MONTH_NAMES[Number(month) - 1] : '';

  const title =
    year === 'all'
      ? 'Kenya Official Academic Calendar | ElimuPin'
      : monthLabel
        ? `Kenya ${monthLabel} ${year} Academic Calendar | ElimuPin`
        : `Kenya ${year} Official Academic & Co-Curricular Calendar | ElimuPin`;

  const description =
    'Official Kenya Ministry of Education term dates, half-term breaks, school holidays, KNEC examination dates, and national co-curricular schedules across Pre-Primary, Primary, Junior School, and Senior School.';

  return {
    title,
    description,
    alternates: {
      canonical: '/ke/calendar',
    },
    openGraph: {
      title,
      description,
      type: 'website',
    },
  };
}

async function fetchCalendarPortalData(options: {
  queryString: string;
}): Promise<{
  calendarData: OfficialCalendarResponseDto;
  catalogContainers: OfficialCalendarContainerDto[];
  eventTypes: CalendarEventTypeDto[];
  hasError: boolean;
}> {
  const { FASTIFY_INTERNAL_URL } = getServerEnv();
  const emptyCalendar: OfficialCalendarResponseDto = {
    calendar: null,
    calendars: [],
    events: [],
  };

  try {
    const [filteredRes, catalogRes, eventTypesRes] = await Promise.all([
      fetch(`${FASTIFY_INTERNAL_URL}/api/v1/calendar/official?${options.queryString}`, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      }),
      fetch(`${FASTIFY_INTERNAL_URL}/api/v1/calendar/official?country=ke`, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      }),
      fetch(`${FASTIFY_INTERNAL_URL}/api/v1/calendar/event-types`, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      }),
    ]);

    const hasError = !filteredRes.ok;
    const filteredJson = filteredRes.ok ? await filteredRes.json() : null;
    const catalogJson = catalogRes.ok ? await catalogRes.json() : null;
    const eventTypesJson = eventTypesRes.ok ? await eventTypesRes.json() : null;

    const calendarData: OfficialCalendarResponseDto = filteredJson?.data
      ? {
          calendar: filteredJson.data.calendar ?? null,
          calendars: Array.isArray(filteredJson.data.calendars)
            ? filteredJson.data.calendars
            : [],
          events: Array.isArray(filteredJson.data.events)
            ? filteredJson.data.events
            : [],
        }
      : emptyCalendar;

    const catalogContainers: OfficialCalendarContainerDto[] = Array.isArray(
      catalogJson?.data?.calendars,
    )
      ? catalogJson.data.calendars
      : calendarData.calendars;

    const eventTypes: CalendarEventTypeDto[] = Array.isArray(eventTypesJson?.data)
      ? eventTypesJson.data
      : [];

    return {
      calendarData,
      catalogContainers,
      eventTypes,
      hasError,
    };
  } catch {
    return {
      calendarData: emptyCalendar,
      catalogContainers: [],
      eventTypes: [],
      hasError: true,
    };
  }
}

interface CountryCalendarPageProps {
  params: Promise<{ country: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function CountryCalendarPage({
  params,
  searchParams,
}: CountryCalendarPageProps) {
  const { country } = await params;
  const normalizedCountry = country.toLowerCase().trim();

  if (normalizedCountry !== 'ke') {
    notFound();
    return null;
  }

  const resolvedQuery = await searchParams;
  const academicYear = normalizeYearParam(resolvedQuery.year);
  const selectedMonth = normalizeMonthParam(resolvedQuery.month);
  const selectedLevel =
    typeof resolvedQuery.level === 'string'
      ? resolvedQuery.level.trim()
      : typeof resolvedQuery.educationLevel === 'string'
        ? resolvedQuery.educationLevel.trim()
        : '';
  const selectedEventType =
    typeof resolvedQuery.type === 'string'
      ? resolvedQuery.type.trim()
      : typeof resolvedQuery.eventType === 'string'
        ? resolvedQuery.eventType.trim()
        : '';
  const includeShared = resolvedQuery.includeShared === 'false' ? false : true;
  const viewMode: CalendarPortalViewMode =
    resolvedQuery.view === 'month' ? 'month' : 'list';

  const apiParams = new URLSearchParams();
  apiParams.set('country', 'ke');
  if (academicYear !== 'all') {
    apiParams.set('academicYear', academicYear);
  }
  if (selectedLevel) {
    apiParams.set('educationLevel', selectedLevel);
  }
  if (selectedEventType) {
    apiParams.set('eventType', selectedEventType);
  }
  if (!includeShared) {
    apiParams.set('includeShared', 'false');
  }

  if (selectedMonth && academicYear !== 'all') {
    const bounds = computeMonthDateBounds(academicYear, selectedMonth);
    if (bounds.startDate) apiParams.set('startDate', bounds.startDate);
    if (bounds.endDate) apiParams.set('endDate', bounds.endDate);
  }

  const { calendarData, catalogContainers, eventTypes, hasError } =
    await fetchCalendarPortalData({
      queryString: apiParams.toString(),
    });

  const educationLevels = extractLevelOptions(
    catalogContainers.length > 0 ? catalogContainers : calendarData.calendars,
  );
  const availableYears = extractAvailableYears(catalogContainers, academicYear);

  const jsonLdPayload: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `Kenya ${academicYear !== 'all' ? `${academicYear} ` : ''}Official Academic Calendar`,
    description:
      'Official Ministry of Education term dates, national examinations, and co-curricular schedules for Kenya.',
    url: '/ke/calendar',
    publisher: {
      '@type': 'Organization',
      name: 'ElimuPin',
    },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: calendarData.events.length,
      itemListElement: calendarData.events.slice(0, 20).map((ev, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: ev.title,
        url: `/ke/calendar/${encodeURIComponent(ev.id)}`,
      })),
    },
  };

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">
      <script type="application/ld+json">{serializeSafeJsonLd(jsonLdPayload)}</script>
      <CalendarPortalShell
        country="ke"
        initialData={calendarData}
        eventTypes={eventTypes}
        educationLevels={educationLevels}
        availableYears={availableYears}
        academicYear={academicYear}
        selectedMonth={selectedMonth}
        selectedLevel={selectedLevel}
        selectedEventType={selectedEventType}
        includeShared={includeShared}
        viewMode={viewMode}
        hasError={hasError}
      />
    </div>
  );
}
