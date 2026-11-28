import 'server-only';

import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getServerEnv } from '@/config/server-env';
import { CalendarEventDetailView } from '@/components/calendar/calendar-event-detail-view';
import { formatCalendarDateRange } from '@/components/calendar/calendar-event-card';
import type { OfficialCalendarEventDetailDto } from '@/lib/api/types';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function serializeSafeJsonLd(payload: Record<string, unknown>): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

async function fetchOfficialEventById(
  eventId: string,
): Promise<OfficialCalendarEventDetailDto | null> {
  const cleanId = eventId.trim();
  if (!UUID_REGEX.test(cleanId)) {
    return null;
  }

  const { FASTIFY_INTERNAL_URL } = getServerEnv();
  try {
    const res = await fetch(
      `${FASTIFY_INTERNAL_URL}/api/v1/calendar/official/events/${encodeURIComponent(cleanId)}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      },
    );

    if (!res.ok) {
      return null;
    }

    const json = await res.json();
    return (json?.data as OfficialCalendarEventDetailDto) || null;
  } catch {
    return null;
  }
}

interface CountryCalendarEventDetailPageProps {
  params: Promise<{ country: string; eventId: string }>;
}

export async function generateMetadata({
  params,
}: CountryCalendarEventDetailPageProps): Promise<Metadata> {
  const { country, eventId } = await params;
  const normalizedCountry = country.toLowerCase().trim();

  if (normalizedCountry !== 'ke' || !UUID_REGEX.test(eventId.trim())) {
    return {
      title: 'Calendar Event Not Found | ElimuPin',
      robots: { index: false, follow: false },
    };
  }

  const event = await fetchOfficialEventById(eventId);
  if (
    !event ||
    !event.country ||
    event.country.urlPrefix.toLowerCase() !== normalizedCountry
  ) {
    return {
      title: 'Calendar Event Not Found | ElimuPin Kenya',
      robots: { index: false, follow: false },
    };
  }

  const dateRange = formatCalendarDateRange(event.startDate, event.endDate);
  const title = `${event.title} (${dateRange}) | ElimuPin Kenya Calendar`;
  const description =
    event.description ||
    `Official Kenyan ${event.eventTypeName.toLowerCase()} schedule for ${event.title} (${dateRange}).`;
  const canonicalUrl = `/${normalizedCountry}/calendar/${encodeURIComponent(event.id)}`;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      type: 'article',
      siteName: 'ElimuPin',
      locale: 'en_KE',
    },
    twitter: {
      card: 'summary',
      title,
      description,
    },
    robots: { index: true, follow: true },
  };
}

export default async function CountryCalendarEventDetailPage({
  params,
}: CountryCalendarEventDetailPageProps) {
  const { country, eventId } = await params;
  const normalizedCountry = country.toLowerCase().trim();

  if (normalizedCountry !== 'ke' || !UUID_REGEX.test(eventId.trim())) {
    notFound();
    return null;
  }

  const event = await fetchOfficialEventById(eventId);
  if (
    !event ||
    !event.country ||
    event.country.urlPrefix.toLowerCase() !== normalizedCountry
  ) {
    notFound();
    return null;
  }

  const canonicalUrl = `/${normalizedCountry}/calendar/${encodeURIComponent(event.id)}`;
  const jsonLdPayload: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: event.title,
    description:
      event.description ||
      `Official ${event.eventTypeName} scheduled on Kenya Academic Calendar.`,
    startDate: event.startDate,
    endDate: event.endDate ?? event.startDate,
    eventStatus: 'https://schema.org/EventScheduled',
    url: canonicalUrl,
    organizer: {
      '@type': 'Organization',
      name: 'Ministry of Education (Kenya) / ElimuPin',
    },
    location: event.location
      ? {
          '@type': 'Place',
          name: event.location,
        }
      : {
          '@type': 'Country',
          name: event.country.name,
        },
  };

  return (
    <>
      <script type="application/ld+json">{serializeSafeJsonLd(jsonLdPayload)}</script>
      <CalendarEventDetailView event={event} country={normalizedCountry} />
    </>
  );
}
