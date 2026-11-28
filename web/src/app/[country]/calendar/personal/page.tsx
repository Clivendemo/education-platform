import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import React from 'react';
import { PersonalCalendarShell } from '@/components/calendar/personal-calendar-shell';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ country: string }>;
}): Promise<Metadata> {
  const { country } = await params;
  if (country.toLowerCase().trim() !== 'ke') {
    return {
      title: 'Personal Calendar Not Found | ElimuPin',
    };
  }

  return {
    title: 'Kenya Personal Term Planner | ElimuPin',
    description:
      'Plan personal teaching and revision dates alongside Kenya official Ministry of Education calendar milestones and export a printable PDF.',
    alternates: {
      canonical: '/ke/calendar/personal',
    },
    robots: {
      index: false,
      follow: false,
    },
  };
}

export default async function AnonymousPersonalCalendarPage({
  params,
}: {
  params: Promise<{ country: string }>;
}) {
  const { country } = await params;
  if (country.toLowerCase().trim() !== 'ke') {
    notFound();
    return null;
  }

  return <PersonalCalendarShell mode="anonymous" country="ke" />;
}
