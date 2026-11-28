import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockRouterPush, mockNotFoundError, mockNotFound } = vi.hoisted(() => {
  const notFoundErr = new Error('NEXT_NOT_FOUND');
  return {
    mockRouterPush: vi.fn(),
    mockNotFoundError: notFoundErr,
    mockNotFound: vi.fn(() => {
      throw notFoundErr;
    }),
  };
});

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => '/ke/calendar',
  useSearchParams: () => new URLSearchParams(),
  notFound: mockNotFound,
}));

import {
  CalendarEventCard,
  formatCalendarDateRange,
  formatCalendarTimeRange,
  resolveCalendarEventDetailHref,
} from '@/components/calendar/calendar-event-card';
import { CalendarEventDetailView } from '@/components/calendar/calendar-event-detail-view';
import {
  buildCalendarPortalHref,
  CalendarPortalShell,
} from '@/components/calendar/calendar-portal-shell';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { BrowserApiClient } from '@/lib/api/browser-client';
import type {
  CalendarEventTypeDto,
  OfficialCalendarContainerDto,
  OfficialCalendarEventDetailDto,
  OfficialCalendarEventItemDto,
} from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';
import { ThemeProvider } from '@/providers/theme-provider';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '../..');

const SENIOR_EVENT_ID = '550e8400-e29b-41d4-a716-446655440101';
const SHARED_EVENT_ID = '550e8400-e29b-41d4-a716-446655440102';
const FOREIGN_EVENT_ID = '550e8400-e29b-41d4-a716-446655440103';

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
    id: 'et-exam',
    name: 'Examination',
    slug: 'examination',
    description: 'National examinations and assessments',
    status: 'ACTIVE',
    displayOrder: 4,
    createdAt: '2026-10-19T00:00:00.000Z',
  },
  {
    id: 'et-sports',
    name: 'Sports',
    slug: 'sports',
    description: 'Co-curricular games and athletics',
    status: 'ACTIVE',
    displayOrder: 5,
    createdAt: '2026-10-19T00:00:00.000Z',
  },
];

const sampleContainers: OfficialCalendarContainerDto[] = [
  {
    id: 'cal-senior-2027',
    name: 'Kenya 2027 Academic Calendar — Senior School',
    description: 'Official 2027 academic calendar for Senior School in Kenya.',
    calendarScope: 'OFFICIAL',
    academicYear: '2027',
    countryId: 'country-ke',
    curriculumId: 'curr-cbc',
    curriculumName: 'Competency Based Curriculum (CBC)',
    curriculumSlug: 'cbc',
    educationLevelId: 'lvl-senior',
    educationLevelName: 'Senior School',
    educationLevelSlug: 'senior-school',
    schoolId: null,
    userId: null,
    sessionId: null,
    status: 'ACTIVE',
    expiresAt: null,
    createdAt: '2026-10-19T00:00:00.000Z',
    updatedAt: '2026-10-19T00:00:00.000Z',
  },
  {
    id: 'cal-shared-2027',
    name: 'Kenya 2027 Co-Curricular & National Activities Calendar',
    description: 'Shared official 2027 co-curricular calendar for Kenya.',
    calendarScope: 'OFFICIAL',
    academicYear: '2027',
    countryId: 'country-ke',
    curriculumId: null,
    curriculumName: null,
    curriculumSlug: null,
    educationLevelId: null,
    educationLevelName: null,
    educationLevelSlug: null,
    schoolId: null,
    userId: null,
    sessionId: null,
    status: 'ACTIVE',
    expiresAt: null,
    createdAt: '2026-10-19T00:00:00.000Z',
    updatedAt: '2026-10-19T00:00:00.000Z',
  },
];

const sampleSeniorTermEvent: OfficialCalendarEventItemDto = {
  id: SENIOR_EVENT_ID,
  calendarId: 'cal-senior-2027',
  calendarName: 'Kenya 2027 Academic Calendar — Senior School',
  academicYear: '2027',
  educationLevelId: 'lvl-senior',
  educationLevelName: 'Senior School',
  educationLevelSlug: 'senior-school',
  curriculumId: 'curr-cbc',
  curriculumName: 'Competency Based Curriculum (CBC)',
  curriculumSlug: 'cbc',
  eventTypeId: 'et-term',
  eventTypeName: 'Term Dates',
  eventTypeSlug: 'term-dates',
  title: 'Term 1',
  description: 'Term 1 (2027-01-04 to 2027-04-02) for Senior School.',
  startDate: '2027-01-04',
  endDate: '2027-04-02',
  startTime: null,
  endTime: null,
  allDay: true,
  location: null,
  sourceType: 'OFFICIAL',
  sourceId: null,
  visibility: 'PUBLIC',
  status: 'ACTIVE',
  isReadOnly: true,
  createdAt: '2026-10-19T00:00:00.000Z',
  updatedAt: '2026-10-19T00:00:00.000Z',
};

const sampleSharedCocurricularEvent: OfficialCalendarEventItemDto = {
  id: SHARED_EVENT_ID,
  calendarId: 'cal-shared-2027',
  calendarName: 'Kenya 2027 Co-Curricular & National Activities Calendar',
  academicYear: '2027',
  educationLevelId: null,
  educationLevelName: null,
  educationLevelSlug: null,
  curriculumId: null,
  curriculumName: null,
  curriculumSlug: null,
  eventTypeId: 'et-sports',
  eventTypeName: 'Sports',
  eventTypeSlug: 'sports',
  title: 'Secondary Schools Sports',
  description: 'Term 1 Secondary Schools Sports championship.',
  startDate: '2027-04-08',
  endDate: '2027-04-15',
  startTime: null,
  endTime: null,
  allDay: true,
  location: 'Machakos',
  sourceType: 'OFFICIAL',
  sourceId: null,
  visibility: 'PUBLIC',
  status: 'ACTIVE',
  isReadOnly: true,
  createdAt: '2026-10-19T00:00:00.000Z',
  updatedAt: '2026-10-19T00:00:00.000Z',
};

const sampleEventDetail: OfficialCalendarEventDetailDto = {
  ...sampleSeniorTermEvent,
  description:
    'Paragraph one describing KCSE and Term 1 directives.\n\nParagraph two <script>alert("xss")</script> safe text check.',
  calendar: {
    id: 'cal-senior-2027',
    name: 'Kenya 2027 Academic Calendar — Senior School',
    calendarScope: 'OFFICIAL',
    academicYear: '2027',
    description: 'Ministry of Education Circular Ref. MOE.HQS/3/13/3/VOL III.',
    curriculumId: 'curr-cbc',
    curriculumName: 'Competency Based Curriculum (CBC)',
    curriculumSlug: 'cbc',
    educationLevelId: 'lvl-senior',
    educationLevelName: 'Senior School',
    educationLevelSlug: 'senior-school',
  },
  country: {
    id: 'country-ke',
    name: 'Kenya',
    isoCode: 'KE',
    urlPrefix: 'ke',
  },
};

describe('ElimuPin Phase 2 Public Academic Calendar Portal Contracts', () => {
  beforeEach(() => {
    mockRouterPush.mockReset();
    mockNotFound.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('formats UTC dates safely without off-by-one shifts and resolves safe event detail URLs', () => {
    expect(formatCalendarDateRange('2027-01-04', '2027-04-02')).toBe(
      '4 Jan – 2 Apr 2027',
    );
    expect(formatCalendarDateRange('2027-11-08', '2028-01-03')).toBe(
      '8 Nov 2027 – 3 Jan 2028',
    );
    expect(formatCalendarDateRange('2027-03-28', '2027-03-28')).toBe('28 Mar 2027');
    expect(formatCalendarTimeRange(true, null, null)).toBe('All day');
    expect(formatCalendarTimeRange(false, '08:00:00', '16:30:00')).toBe('08:00 – 16:30');

    expect(resolveCalendarEventDetailHref(SENIOR_EVENT_ID, 'ke')).toBe(
      `/ke/calendar/${SENIOR_EVENT_ID}`,
    );
    expect(resolveCalendarEventDetailHref('   ', 'ke')).toBeNull();
    expect(resolveCalendarEventDetailHref('bad/path', 'ke')).toBeNull();
    expect(resolveCalendarEventDetailHref(SENIOR_EVENT_ID, 'javascript:alert(1)')).toBeNull();
  });

  it('distinguishes official level-specific academic events from shared co-curricular events on CalendarEventCard', () => {
    const { container: academicContainer, unmount } = render(
      React.createElement(CalendarEventCard, { item: sampleSeniorTermEvent }),
    );
    expect(academicContainer).toHaveTextContent('Official Academic Date');
    expect(academicContainer).toHaveTextContent('Senior School');
    expect(academicContainer).toHaveTextContent('4 Jan – 2 Apr 2027');
    const academicLinks = Array.from(academicContainer.querySelectorAll('a'));
    expect(academicLinks).toHaveLength(2);
    for (const anchor of academicLinks) {
      expect(anchor).toHaveAttribute('href', `/ke/calendar/${SENIOR_EVENT_ID}`);
    }
    unmount();

    const { container: sharedContainer } = render(
      React.createElement(CalendarEventCard, { item: sampleSharedCocurricularEvent }),
    );
    expect(sharedContainer).toHaveTextContent('Co-Curricular Activity');
    expect(sharedContainer).toHaveTextContent('All Education Levels · Shared Co-Curricular');
    expect(sharedContainer).toHaveTextContent('Machakos');
  });

  it('supports CalendarPortalShell level/category/month filters, includeShared toggle, month grid view, and empty/error states', () => {
    const { unmount } = render(
      React.createElement(CalendarPortalShell, {
        country: 'ke',
        initialData: {
          calendar: sampleContainers[0],
          calendars: sampleContainers,
          events: [sampleSeniorTermEvent, sampleSharedCocurricularEvent],
        },
        eventTypes: sampleEventTypes,
        educationLevels: [{ slug: 'senior-school', name: 'Senior School' }],
        availableYears: ['2027'],
        academicYear: '2027',
        selectedMonth: '1',
        selectedLevel: 'senior-school',
        selectedEventType: '',
        includeShared: true,
        viewMode: 'month',
      }),
    );

    expect(screen.getByText('2 events')).toBeDefined();
    expect(screen.getByText('1 official academic')).toBeDefined();
    expect(screen.getByText('1 shared co-curricular')).toBeDefined();
    expect(screen.getByTestId('calendar-month-grid')).toBeDefined();
    expect(screen.getAllByText('January 2027').length).toBeGreaterThanOrEqual(1);

    // Switching education level navigates with updated URL
    fireEvent.change(screen.getByLabelText('Filter by education level'), {
      target: { value: '' },
    });
    expect(mockRouterPush).toHaveBeenCalledWith(
      buildCalendarPortalHref({
        country: 'ke',
        academicYear: '2027',
        month: '1',
        level: '',
        eventType: '',
        includeShared: true,
        view: 'month',
      }),
    );

    // Toggling shared co-curricular checkbox updates includeShared=false
    fireEvent.click(screen.getByLabelText('Include shared co-curricular events'));
    expect(mockRouterPush).toHaveBeenCalledWith(
      buildCalendarPortalHref({
        country: 'ke',
        academicYear: '2027',
        month: '1',
        level: 'senior-school',
        eventType: '',
        includeShared: false,
        view: 'month',
      }),
    );

    // Switching layout view to Schedule
    fireEvent.click(screen.getByRole('button', { name: 'Schedule' }));
    expect(mockRouterPush).toHaveBeenCalledWith(
      buildCalendarPortalHref({
        country: 'ke',
        academicYear: '2027',
        month: '1',
        level: 'senior-school',
        eventType: '',
        includeShared: true,
        view: 'list',
      }),
    );
    unmount();

    // Error state
    const { unmount: unmountErr } = render(
      React.createElement(CalendarPortalShell, {
        country: 'ke',
        initialData: { calendar: null, calendars: [], events: [] },
        eventTypes: sampleEventTypes,
        educationLevels: [],
        availableYears: ['2027'],
        academicYear: '2027',
        selectedMonth: '',
        selectedLevel: '',
        selectedEventType: '',
        includeShared: true,
        viewMode: 'list',
        hasError: true,
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Official calendar temporarily unavailable',
    );
    unmountErr();

    // Empty filtered state
    render(
      React.createElement(CalendarPortalShell, {
        country: 'ke',
        initialData: { calendar: null, calendars: [], events: [] },
        eventTypes: sampleEventTypes,
        educationLevels: [],
        availableYears: ['2027'],
        academicYear: '2027',
        selectedMonth: '12',
        selectedLevel: '',
        selectedEventType: '',
        includeShared: true,
        viewMode: 'list',
      }),
    );
    expect(screen.getByText('No official calendar events match this view')).toBeDefined();
  });

  it('renders CalendarEventDetailView safely without XSS or dangerouslySetInnerHTML across calendar modules', () => {
    const { container } = render(
      React.createElement(CalendarEventDetailView, {
        event: sampleEventDetail,
        country: 'ke',
      }),
    );

    const descBox = screen.getByTestId('calendar-event-description');
    expect(descBox).toHaveTextContent('<script>alert("xss")</script>');
    expect(descBox.querySelectorAll('script')).toHaveLength(0);
    expect(container.querySelector('h1')).toHaveTextContent('Term 1');
    expect(container).toHaveTextContent('Read-only');
    expect(container).toHaveTextContent('Kenya 2027 Academic Calendar — Senior School');

    const filesToAudit = [
      'src/components/calendar/calendar-event-card.tsx',
      'src/components/calendar/calendar-portal-shell.tsx',
      'src/components/calendar/calendar-event-detail-view.tsx',
      'src/app/[country]/calendar/page.tsx',
      'src/app/[country]/calendar/[eventId]/page.tsx',
    ];
    for (const relPath of filesToAudit) {
      const source = fs.readFileSync(path.join(WEB_ROOT, relPath), 'utf8');
      expect(source).not.toContain('dangerouslySetInnerHTML');
    }
    expect(
      fs.existsSync(path.join(WEB_ROOT, 'src/app/[country]/calendar/events')),
    ).toBe(false);
  });

  it('enforces SSR /ke/calendar and /ke/calendar/[eventId] contracts, month bounds, 404 guards, and escaped JSON-LD', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/calendar/event-types')) {
        return new Response(JSON.stringify({ data: sampleEventTypes }), { status: 200 });
      }
      if (url.includes(`/api/v1/calendar/official/events/${SENIOR_EVENT_ID}`)) {
        return new Response(
          JSON.stringify({
            data: {
              ...sampleEventDetail,
              title: 'Term 1 </script><script>alert(1)</script>',
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes(`/api/v1/calendar/official/events/${FOREIGN_EVENT_ID}`)) {
        return new Response(
          JSON.stringify({
            data: {
              ...sampleEventDetail,
              id: FOREIGN_EVENT_ID,
              country: { id: 'ug', name: 'Uganda', isoCode: 'UG', urlPrefix: 'ug' },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/calendar/official')) {
        return new Response(
          JSON.stringify({
            data: {
              calendar: sampleContainers[0],
              calendars: sampleContainers,
              events: [sampleSeniorTermEvent, sampleSharedCocurricularEvent],
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ error: { code: 'NOT_FOUND' } }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    // 1. /ke/calendar rejects non-ke country and passes month bounds for month=2&year=2027
    const portalModule = await import('@/app/[country]/calendar/page');
    await expect(
      portalModule.default({
        params: Promise.resolve({ country: 'ug' }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');

    const portalEl = await portalModule.default({
      params: Promise.resolve({ country: 'ke' }),
      searchParams: Promise.resolve({
        year: '2027',
        month: '2',
        level: 'senior-school',
        type: 'term-dates',
        includeShared: 'false',
      }),
    });
    expect(portalEl).toBeDefined();

    const officialCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes('academicYear=2027'),
    );
    expect(officialCall).toBeDefined();
    const callUrl = String(officialCall![0]);
    expect(callUrl).toContain('country=ke');
    expect(callUrl).toContain('educationLevel=senior-school');
    expect(callUrl).toContain('eventType=term-dates');
    expect(callUrl).toContain('includeShared=false');
    expect(callUrl).toContain('startDate=2027-02-01');
    expect(callUrl).toContain('endDate=2027-02-28');

    // 2. /ke/calendar/[eventId] renders KE official event with escaped Event JSON-LD
    const detailModule = await import('@/app/[country]/calendar/[eventId]/page');
    const detailMeta = await detailModule.generateMetadata({
      params: Promise.resolve({ country: 'ke', eventId: SENIOR_EVENT_ID }),
    });
    expect(detailMeta.alternates?.canonical).toBe(
      `/ke/calendar/${SENIOR_EVENT_ID}`,
    );
    expect(detailMeta.robots).toEqual({ index: true, follow: true });

    const detailEl = await detailModule.default({
      params: Promise.resolve({ country: 'ke', eventId: SENIOR_EVENT_ID }),
    });
    const { container: detailDom } = render(detailEl as React.ReactElement);
    const jsonLd = detailDom.querySelector('script[type="application/ld+json"]');
    expect(jsonLd).not.toBeNull();
    expect(jsonLd!.textContent).toContain('"@type":"Event"');
    expect(jsonLd!.textContent).toContain(`"url":"/ke/calendar/${SENIOR_EVENT_ID}"`);
    expect(jsonLd!.textContent).not.toContain('</script>');
    expect(jsonLd!.textContent).toContain('\\u003c/script\\u003e');

    // Rejects invalid UUID, non-ke country, and non-Kenyan event on /ke/calendar/[eventId]
    await expect(
      detailModule.default({
        params: Promise.resolve({ country: 'ke', eventId: 'not-a-uuid' }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');

    await expect(
      detailModule.default({
        params: Promise.resolve({ country: 'ug', eventId: SENIOR_EVENT_ID }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');

    await expect(
      detailModule.default({
        params: Promise.resolve({ country: 'ke', eventId: FOREIGN_EVENT_ID }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('links SiteHeader Calendar and SiteFooter Academic Calendar to /ke/calendar and calls public calendar endpoints via BrowserApiClient', async () => {
    const { unmount: unmountHeader } = render(
      <ThemeProvider>
        <AuthProvider initialUser={null}>
          <SiteHeader />
        </AuthProvider>
      </ThemeProvider>,
    );
    expect(screen.getByRole('link', { name: 'Calendar' })).toHaveAttribute(
      'href',
      '/ke/calendar',
    );
    unmountHeader();

    const { unmount: unmountFooter } = render(React.createElement(SiteFooter));
    expect(screen.getByRole('link', { name: 'Academic Calendar' })).toHaveAttribute(
      'href',
      '/ke/calendar',
    );
    unmountFooter();

    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const s = String(url);
      if (s.endsWith('/calendar/event-types')) {
        return new Response(JSON.stringify({ data: sampleEventTypes }), { status: 200 });
      }
      if (s.includes(`/calendar/official/events/${SENIOR_EVENT_ID}`)) {
        return new Response(JSON.stringify({ data: sampleEventDetail }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          data: {
            calendar: sampleContainers[0],
            calendars: sampleContainers,
            events: [sampleSeniorTermEvent],
          },
        }),
        { status: 200 },
      );
    });

    const client = new BrowserApiClient({
      basePath: '/api/v1',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const eventTypes = await client.getCalendarEventTypes();
    expect(eventTypes).toHaveLength(3);

    const official = await client.getOfficialCalendar({
      country: 'ke',
      academicYear: '2027',
      educationLevel: 'senior-school',
      includeShared: true,
    });
    expect(official.events).toHaveLength(1);
    const officialUrl = String(fetchMock.mock.calls[1][0]);
    expect(officialUrl).toContain('country=ke');
    expect(officialUrl).toContain('academicYear=2027');
    expect(officialUrl).toContain('educationLevel=senior-school');
    expect(officialUrl).toContain('includeShared=true');

    const detail = await client.getOfficialCalendarEventById(SENIOR_EVENT_ID);
    expect(detail.id).toBe(SENIOR_EVENT_ID);
  });
});
