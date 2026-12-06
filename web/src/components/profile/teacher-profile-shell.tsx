'use client';

import Link from 'next/link';
import React, { useEffect, useMemo, useState } from 'react';
import {
  TeacherProfileForm,
  type ProfileFormSection,
} from '@/components/profile/teacher-profile-form';
import type { AuthenticatedUserProfile } from '@/lib/api/types';
import { getStatusToneClasses } from '@/lib/learner/learner-commerce';
import { buildCurriculumDiscoveryPlan } from '@/lib/profile/curriculum-discovery';
import {
  assessTeacherProfileCompleteness,
  type ProfileDimensionStatus,
} from '@/lib/profile/teacher-completeness';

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

function getDimensionBadge(status: ProfileDimensionStatus): {
  label: string;
  tone: 'ok' | 'warn' | 'neutral';
} {
  switch (status) {
    case 'complete':
      return { label: 'Complete', tone: 'ok' };
    case 'unconfirmed':
      return { label: 'Not explicitly confirmed', tone: 'warn' };
    case 'missing':
    default:
      return { label: 'Not set', tone: 'neutral' };
  }
}

function parseHashSection(hash: string): Exclude<ProfileFormSection, 'all'> | null {
  const clean = hash.replace(/^#/, '').trim();
  if (clean === 'personal' || clean === 'school' || clean === 'specializations') {
    return clean;
  }
  return null;
}

export function TeacherProfileShell({ user }: TeacherProfileShellProps) {
  const [activeTab, setActiveTab] =
    useState<Exclude<ProfileFormSection, 'all'>>('personal');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const section = parseHashSection(window.location.hash);
    if (section) {
      setActiveTab(section);
    }
  }, []);

  const gradeCount = user.profileData?.selfDeclaredGrades?.length ?? 0;
  const subjectCount = user.profileData?.selfDeclaredSubjects?.length ?? 0;

  const completeness = useMemo(() => assessTeacherProfileCompleteness(user), [user]);
  const discoveryPlan = useMemo(() => buildCurriculumDiscoveryPlan(user), [user]);

  const handleActivateSection = (
    event: React.MouseEvent<HTMLAnchorElement>,
    section: Exclude<ProfileFormSection, 'all'>,
  ) => {
    event.preventDefault();
    setActiveTab(section);
    if (typeof window !== 'undefined' && typeof window.history?.replaceState === 'function') {
      window.history.replaceState(null, '', `/dashboard/profile#${section}`);
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      {/* Header Summary */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs">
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

      {/* Profile Completeness & Privacy Guidance */}
      <section
        aria-labelledby="profile-completeness-heading"
        data-testid="profile-completeness-section"
        className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <h2
              id="profile-completeness-heading"
              className="text-base font-bold text-[var(--text-primary)]"
            >
              Profile Completeness
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {completeness.statusMessage}
            </p>
          </div>
          <div className="text-left sm:text-right">
            <p
              data-testid="profile-completeness-percentage"
              className="font-mono-tabular text-2xl font-bold text-[var(--text-primary)]"
            >
              {completeness.percentage}%
            </p>
            <p className="font-mono-tabular text-xs text-[var(--text-muted)]">
              {completeness.completedCount} of {completeness.totalDimensions} areas confirmed
            </p>
          </div>
        </div>

        <div
          role="progressbar"
          aria-label="Teacher profile completeness"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={completeness.percentage}
          className="h-2 w-full overflow-hidden rounded-sm bg-[var(--bg-subtle)] border border-[var(--border-hairline)]"
        >
          <div
            className="h-full bg-[var(--accent-primary)] transition-[width] duration-200"
            style={{ width: `${completeness.percentage}%` }}
          />
        </div>

        <ul
          data-testid="profile-completeness-checklist"
          className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]"
        >
          {completeness.dimensions.map((dimension) => {
            const badge = getDimensionBadge(dimension.status);
            return (
              <li
                key={dimension.id}
                data-testid={`completeness-dimension-${dimension.id}`}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {dimension.label}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${getStatusToneClasses(badge.tone)}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {dimension.summary}
                  </p>
                </div>

                {!dimension.isComplete ? (
                  <a
                    href={dimension.href}
                    onClick={(event) => handleActivateSection(event, dimension.targetSection)}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    {dimension.actionLabel}
                  </a>
                ) : null}
              </li>
            );
          })}
        </ul>

        <div className="space-y-1 text-xs text-[var(--text-muted)]">
          <p>{completeness.privacyNotice}</p>
          <p>{completeness.roleNotice}</p>
        </div>
      </section>

      {/* Curriculum-Aware Discovery Shortcuts */}
      <section
        aria-labelledby="profile-discovery-heading"
        data-testid="profile-discovery-shortcuts"
        className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h2
              id="profile-discovery-heading"
              className="text-base font-bold text-[var(--text-primary)]"
            >
              Resource Discovery Shortcuts
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {discoveryPlan.hasProfilePreferences
                ? 'Open the Kenya catalogue filtered safely from your declared grades and subjects.'
                : 'Select grades or subjects below to generate tailored shortcuts to Kenya teaching resources.'}
            </p>
          </div>
          <Link
            href={discoveryPlan.primaryShortcut.href}
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            {discoveryPlan.primaryShortcut.label}
          </Link>
        </div>

        {discoveryPlan.gradeShortcuts.length > 0 || discoveryPlan.subjectShortcuts.length > 0 ? (
          <div className="flex flex-wrap gap-2.5 pt-1">
            {[...discoveryPlan.gradeShortcuts, ...discoveryPlan.subjectShortcuts].map((shortcut) => (
              <Link
                key={shortcut.id}
                href={shortcut.href}
                title={shortcut.description}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                <span>{shortcut.label}</span>
                <span className="text-[11px] font-normal text-[var(--text-muted)]">
                  {shortcut.isCanonical ? `· ${shortcut.matchedCode}` : '· Search'}
                </span>
              </Link>
            ))}
          </div>
        ) : null}
      </section>

      {/* Tabbed Workspace */}
      <div
        id="profile-editor-tabs"
        className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-xs"
      >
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
