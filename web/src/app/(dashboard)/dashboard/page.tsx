'use client';

import { useRouter } from 'next/navigation';
import React, { useEffect } from 'react';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { LearnerDashboardShell } from '@/components/dashboard/learner-dashboard-shell';
import { useAuth } from '@/lib/auth/auth-context';

function DashboardPageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8 space-y-6">
      <div className="h-32 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="h-28 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
        <div className="h-28 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
        <div className="h-28 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="h-64 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
        <div className="h-64 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
      </div>
    </div>
  );
}

export default function LearnerDashboardPage() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/login?next=%2Fdashboard');
    }
  }, [isAuthenticated, isLoading, router]);

  if (isLoading || !isAuthenticated || !user) {
    return <DashboardPageSkeleton />;
  }

  return (
    <>
      <LearnerDashboardNav activeSection="overview" />
      <LearnerDashboardShell />
    </>
  );
}
