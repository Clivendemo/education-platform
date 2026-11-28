'use client';

import { useRouter } from 'next/navigation';
import React, { useEffect } from 'react';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { TeacherProfileShell } from '@/components/profile/teacher-profile-shell';
import { useAuth } from '@/lib/auth/auth-context';

export default function TeacherProfilePage() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/login?next=%2Fdashboard%2Fprofile');
    }
  }, [isAuthenticated, isLoading, router]);

  if (isLoading || !isAuthenticated || !user) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="h-32 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] mb-6" />
        <div className="h-96 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
      </div>
    );
  }

  return (
    <>
      <LearnerDashboardNav activeSection="profile" />
      <TeacherProfileShell user={user} />
    </>
  );
}
