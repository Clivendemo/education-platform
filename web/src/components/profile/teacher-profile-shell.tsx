'use client';

import Link from 'next/link';
import React, { useState } from 'react';
import {
  TeacherProfileForm,
  type ProfileFormSection,
} from '@/components/profile/teacher-profile-form';
import type { AuthenticatedUserProfile } from '@/lib/api/types';

export interface TeacherProfileShellProps {
  user: AuthenticatedUserProfile;
}

const PROFILE_TABS: ReadonlyArray<{
  id: Exclude<ProfileFormSection, 'all'>;
  label: string;
}> = [
  { id: 'personal', label: 'Personal Details' },
  { id: 'school', label: 'School & Location' },
  { id: 'specializations', label: 'CBC Specializations' },
];

export function TeacherProfileShell({ user }: TeacherProfileShellProps) {
  const [activeTab, setActiveTab] =
    useState<Exclude<ProfileFormSection, 'all'>>('personal');

  const gradeCount = user.profileData?.selfDeclaredGrades?.length ?? 0;
  const subjectCount = user.profileData?.selfDeclaredSubjects?.length ?? 0;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header Summary */}
      <div className="mb-6 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              Teacher Profile &amp; CBC Preferences
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              {user.displayName?.trim() || user.email}
            </h1>
            <p className="text-sm text-[var(--text-secondary)]">
              {user.email}
              {user.school ? ` · ${user.school.name}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-[var(--text-secondary)]">
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2">
              Curriculum: <span className="font-semibold text-[var(--text-primary)]">CBC</span>
            </div>
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2">
              Grades: <span className="font-semibold text-[var(--text-primary)]">{gradeCount}</span>
            </div>
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2">
              Subjects: <span className="font-semibold text-[var(--text-primary)]">{subjectCount}</span>
            </div>
            <Link
              href="/dashboard/settings"
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Account Settings
            </Link>
          </div>
        </div>
      </div>

      {/* Tabbed Workspace */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-xs">
        <div
          role="tablist"
          aria-label="Teacher profile sections"
          className="flex flex-wrap gap-1 border-b border-[var(--border-hairline)] px-4 pt-3 sm:px-6"
        >
          {PROFILE_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-11 border-b-2 px-4 text-sm font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="p-6 sm:p-8">
          <TeacherProfileForm user={user} activeSection={activeTab} />
        </div>
      </div>
    </div>
  );
}
