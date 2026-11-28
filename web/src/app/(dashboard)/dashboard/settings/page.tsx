'use client';

import { useRouter } from 'next/navigation';
import React, { useEffect } from 'react';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { AccountSettingsShell } from '@/components/settings/account-settings-shell';
import { useAuth } from '@/lib/auth/auth-context';

function SettingsPageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8 space-y-6">
      <div className="h-28 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
      <div className="h-52 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
      <div className="h-64 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
    </div>
  );
}

export default function AccountSettingsPage() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/login?next=%2Fdashboard%2Fsettings');
    }
  }, [isAuthenticated, isLoading, router]);

  if (isLoading || !isAuthenticated || !user) {
    return <SettingsPageSkeleton />;
  }

  return (
    <>
      <LearnerDashboardNav activeSection="settings" />
      <AccountSettingsShell />
    </>
  );
}
