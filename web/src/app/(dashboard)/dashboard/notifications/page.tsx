import 'server-only';

import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import React from 'react';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { LearnerNotificationsShell } from '@/components/dashboard/learner-notifications-shell';
import { getServerAuthenticatedUser } from '@/lib/auth/server-auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Notifications | ElimuPin',
  description:
    'Review your ElimuPin order receipts, account security alerts, and official Kenya education updates.',
  robots: {
    index: false,
    follow: false,
  },
};

function buildReturnPath(
  basePath: string,
  rawSearchParams?: Record<string, string | string[] | undefined>,
): string {
  if (!rawSearchParams) {
    return basePath;
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(rawSearchParams)) {
    if (typeof value === 'string') {
      params.append(key, value);
    } else if (Array.isArray(value)) {
      for (const entry of value) {
        params.append(key, entry);
      }
    }
  }
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

interface LearnerNotificationsPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function LearnerNotificationsPage({
  searchParams,
}: LearnerNotificationsPageProps = {}) {
  const user = await getServerAuthenticatedUser();
  if (!user) {
    const resolvedSearchParams = searchParams ? await searchParams : undefined;
    const returnPath = buildReturnPath('/dashboard/notifications', resolvedSearchParams);
    redirect(`/login?next=${encodeURIComponent(returnPath)}`);
    return null;
  }

  return (
    <>
      <LearnerDashboardNav activeSection="notifications" />
      <LearnerNotificationsShell />
    </>
  );
}
