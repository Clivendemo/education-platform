'use client';

import { useRouter } from 'next/navigation';
import React, { useEffect } from 'react';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { LearnerEntitlementsShell } from '@/components/dashboard/learner-entitlements-shell';
import { useAuth } from '@/lib/auth/auth-context';

function EntitlementsPageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8 space-y-6">
      <div className="h-28 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="h-52 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
        <div className="h-52 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
      </div>
    </div>
  );
}

export default function LearnerEntitlementsPage() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/login?next=%2Fdashboard%2Fentitlements');
    }
  }, [isAuthenticated, isLoading, router]);

  if (isLoading || !isAuthenticated || !user) {
    return <EntitlementsPageSkeleton />;
  }

  return (
    <>
      <LearnerDashboardNav activeSection="entitlements" />
      <LearnerEntitlementsShell />
    </>
  );
}
