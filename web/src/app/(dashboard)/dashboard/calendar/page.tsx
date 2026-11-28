import 'server-only';

import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import React from 'react';
import { PersonalCalendarShell } from '@/components/calendar/personal-calendar-shell';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { getServerAuthenticatedUser } from '@/lib/auth/server-auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'My Term Calendar | ElimuPin',
  description:
    'Manage your personal academic term calendar, study reminders, and official Kenya Ministry of Education overlay dates.',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function DashboardCalendarPage() {
  const user = await getServerAuthenticatedUser();
  if (!user) {
    redirect('/login?next=%2Fdashboard%2Fcalendar');
    return null;
  }

  return (
    <>
      <LearnerDashboardNav activeSection="calendar" />
      <PersonalCalendarShell mode="authenticated" country="ke" />
    </>
  );
}
