import {
  type CalendarEventItemDto,
  type CalendarViewDto,
  type CatalogueResourceItemDto,
} from '@/lib/api/types';
import { parseIsoCalendarDateUtc } from '@/components/calendar/calendar-event-card';
import {
  sanitizeCheckoutCountryCode,
  sanitizeCheckoutResourceSlug,
} from '@/lib/commerce/checkout-url';

const PILLAR_DISPLAY_NAMES: Record<string, string> = {
  PAST_PAPERS: 'Past Papers',
  LESSON_PLANS: 'Lesson Plans',
  SCHEMES_OF_WORK: 'Schemes of Work',
  NOTES_REVISION: 'Notes & Revision',
  SCHOOL_DOCUMENTS: 'School Documents',
  ACADEMIC_CALENDAR: 'Academic Calendar',
  EDUCATION_UPDATES: 'Education Updates',
  TEACHER_RESOURCES: 'Teacher Resources',
};

export interface UpcomingCalendarWindow {
  readonly todayIso: string;
  readonly startDate: string;
  readonly endDate: string;
}

/**
 * Resolves a UTC-aligned date range starting today through the end of the next
 * calendar month so upcoming events near month or year boundaries (e.g. Dec 30 -> Jan 2
 * or Jan 31 -> Feb 28/29) are captured via standard `startDate`/`endDate` filter params.
 */
export function computeUpcomingCalendarWindow(
  referenceDate?: Date | string,
): UpcomingCalendarWindow {
  const parsed =
    referenceDate instanceof Date
      ? referenceDate
      : typeof referenceDate === 'string' && referenceDate.trim().length > 0
        ? new Date(referenceDate)
        : new Date();
  const safeNow = Number.isNaN(parsed.getTime()) ? new Date() : parsed;

  const year = safeNow.getUTCFullYear();
  const month = safeNow.getUTCMonth() + 1;
  const day = safeNow.getUTCDate();

  const todayIso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextMonthLastDay = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  const endDate = `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(nextMonthLastDay).padStart(2, '0')}`;

  return {
    todayIso,
    startDate: todayIso,
    endDate,
  };
}

/**
 * Filters and sorts upcoming non-cancelled personal events from `CalendarViewDto`.
 * Past events (where effective end date < `todayIso`) and read-only/official items are excluded.
 */
export function selectUpcomingPersonalEvents(
  view: Pick<CalendarViewDto, 'personalEvents'> | null | undefined,
  todayIso: string,
  limit = 3,
): CalendarEventItemDto[] {
  const rawPersonal = Array.isArray(view?.personalEvents) ? view.personalEvents : [];
  if (rawPersonal.length === 0 || limit <= 0) {
    return [];
  }

  return rawPersonal
    .filter((ev) => {
      if (!ev || ev.status === 'CANCELLED') {
        return false;
      }
      if (ev.isReadOnly === true || ev.sourceType === 'OFFICIAL') {
        return false;
      }
      const startParsed = parseIsoCalendarDateUtc(ev.startDate);
      if (!startParsed) {
        return false;
      }
      const startIso = ev.startDate.trim();
      const endParsed = ev.endDate ? parseIsoCalendarDateUtc(ev.endDate) : null;
      const effectiveEndIso =
        endParsed && ev.endDate!.trim() >= startIso ? ev.endDate!.trim() : startIso;

      return effectiveEndIso >= todayIso;
    })
    .sort((a, b) => {
      const dateCmp = a.startDate.localeCompare(b.startDate);
      if (dateCmp !== 0) {
        return dateCmp;
      }
      const timeA = a.allDay ? '00:00:00' : a.startTime || '00:00:00';
      const timeB = b.allDay ? '00:00:00' : b.startTime || '00:00:00';
      const timeCmp = timeA.localeCompare(timeB);
      if (timeCmp !== 0) {
        return timeCmp;
      }
      const titleCmp = a.title.localeCompare(b.title);
      if (titleCmp !== 0) {
        return titleCmp;
      }
      return a.id.localeCompare(b.id);
    })
    .slice(0, limit);
}

export function resolveSavedResourceHref(
  resource: Pick<CatalogueResourceItemDto, 'slug' | 'country'>,
): string | null {
  const safeSlug = sanitizeCheckoutResourceSlug(resource.slug);
  if (!safeSlug) {
    return null;
  }
  const safeCountry = sanitizeCheckoutCountryCode(resource.country?.urlPrefix ?? 'ke') ?? 'ke';
  return `/${safeCountry}/resources/${safeSlug}`;
}

export function formatSavedResourceTypeLabel(
  resource: Pick<CatalogueResourceItemDto, 'resourceType'>,
): string {
  const name = resource.resourceType?.name?.trim();
  if (name) {
    return name;
  }
  const pillar = resource.resourceType?.pillar?.trim();
  if (pillar && PILLAR_DISPLAY_NAMES[pillar]) {
    return PILLAR_DISPLAY_NAMES[pillar];
  }
  return pillar || 'Educational Resource';
}

export function sanitizeDashboardDomainError(
  message: string | null | undefined,
  fallback: string,
): string {
  if (typeof message === 'string' && message.trim().length > 0 && message.length <= 240) {
    if (!/\b(?:sql|postgres|drizzle|stack|token|secret|password)\b/i.test(message)) {
      return message.trim();
    }
  }
  return fallback;
}
