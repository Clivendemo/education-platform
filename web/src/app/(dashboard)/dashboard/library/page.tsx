'use client';

import { useRouter } from 'next/navigation';
import React, { Suspense, useEffect } from 'react';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { TeacherLibraryShell } from '@/components/library/teacher-library-shell';
import { useAuth } from '@/lib/auth/auth-context';

function LibraryPageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-6 h-32 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="h-52 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
        <div className="h-52 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
      </div>
    </div>
  );
}

export default function TeacherLibraryPage() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/login?next=%2Fdashboard%2Flibrary');
    }
  }, [isAuthenticated, isLoading, router]);

  if (isLoading || !isAuthenticated || !user) {
    return <LibraryPageSkeleton />;
  }

  return (
    <>
      <LearnerDashboardNav activeSection="library" />
      <Suspense fallback={<LibraryPageSkeleton />}>
        <TeacherLibraryShell />
      </Suspense>
    </>
  );
}
