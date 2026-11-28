'use client';

import React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

export interface ActiveFilterItem {
  key: string;
  label: string;
  value: string;
  displayValue: string;
}

export interface DiscoveryActiveChipsProps {
  country?: string;
  onRemoveFilter?: (key: string) => void;
  onClearAll?: () => void;
}

const PILLAR_LABELS: Record<string, string> = {
  PAST_PAPERS: 'Past Papers',
  LESSON_PLANS: 'Lesson Plans',
  SCHEMES_OF_WORK: 'Schemes of Work',
  NOTES_REVISION: 'Notes & Revision',
  SCHOOL_DOCUMENTS: 'School Documents',
  ACADEMIC_CALENDAR: 'Academic Calendar',
  EDUCATION_UPDATES: 'Education Updates',
  TEACHER_RESOURCES: 'Teacher Resources',
};

export function DiscoveryActiveChips({
  country = 'ke',
  onRemoveFilter,
  onClearAll,
}: DiscoveryActiveChipsProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const activeFilters: ActiveFilterItem[] = [];

  const q = searchParams.get('q');
  if (q && q.trim().length > 0) {
    activeFilters.push({
      key: 'q',
      label: 'Search',
      value: q,
      displayValue: `"${q}"`,
    });
  }

  const pillar = searchParams.get('pillar');
  if (pillar) {
    const normalizedKey = pillar.trim().toUpperCase().replace(/[-\s]+/g, '_');
    activeFilters.push({
      key: 'pillar',
      label: 'Pillar',
      value: pillar,
      displayValue: PILLAR_LABELS[normalizedKey] || pillar,
    });
  }

  const quality = searchParams.get('quality');
  if (quality) {
    activeFilters.push({
      key: 'quality',
      label: 'Quality',
      value: quality,
      displayValue: quality,
    });
  }

  const grade = searchParams.get('grade');
  if (grade) {
    activeFilters.push({
      key: 'grade',
      label: 'Grade',
      value: grade,
      displayValue: grade,
    });
  }

  const subject = searchParams.get('subject');
  if (subject) {
    activeFilters.push({
      key: 'subject',
      label: 'Subject',
      value: subject,
      displayValue: subject,
    });
  }

  const curriculum = searchParams.get('curriculum');
  if (curriculum) {
    activeFilters.push({
      key: 'curriculum',
      label: 'Curriculum',
      value: curriculum,
      displayValue: curriculum.toUpperCase(),
    });
  }

  const educationLevel = searchParams.get('educationLevel');
  if (educationLevel) {
    activeFilters.push({
      key: 'educationLevel',
      label: 'Level',
      value: educationLevel,
      displayValue: educationLevel,
    });
  }

  const pathway = searchParams.get('pathway');
  if (pathway) {
    activeFilters.push({
      key: 'pathway',
      label: 'Pathway',
      value: pathway,
      displayValue: pathway,
    });
  }

  const topic = searchParams.get('topic');
  if (topic) {
    activeFilters.push({
      key: 'topic',
      label: 'Topic',
      value: topic,
      displayValue: topic,
    });
  }

  const sort = searchParams.get('sort');
  if (sort && sort !== 'newest') {
    activeFilters.push({
      key: 'sort',
      label: 'Sort',
      value: sort,
      displayValue: sort === 'oldest' ? 'Oldest first' : 'Alphabetical',
    });
  }

  if (activeFilters.length === 0) {
    return null;
  }

  const handleRemove = (key: string) => {
    if (onRemoveFilter) {
      onRemoveFilter(key);
      return;
    }

    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete(key);
    nextParams.delete('page'); // Reset pagination to page 1

    const qs = nextParams.toString();
    router.push(`/${country}/resources${qs ? `?${qs}` : ''}`);
  };

  const handleClear = () => {
    if (onClearAll) {
      onClearAll();
      return;
    }
    router.push(`/${country}/resources`);
  };

  return (
    <div
      data-testid="discovery-active-chips"
      aria-label="Active filters"
      className="flex flex-wrap items-center gap-2 pt-1 pb-3"
    >
      <span className="text-xs font-medium text-[var(--text-muted)]">
        Active Filters:
      </span>

      {activeFilters.map((filter) => (
        <span
          key={filter.key}
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
        >
          <span className="font-semibold text-[var(--text-secondary)]">
            {filter.label}:
          </span>
          <span className="font-medium">{filter.displayValue}</span>
          <button
            type="button"
            onClick={() => handleRemove(filter.key)}
            aria-label={`Remove ${filter.label} filter`}
            className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded hover:bg-[var(--bg-surface)] hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
          >
            <svg
              className="h-3 w-3 stroke-current"
              viewBox="0 0 24 24"
              fill="none"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </span>
      ))}

      {activeFilters.length > 1 ? (
        <button
          type="button"
          onClick={handleClear}
          className="text-xs font-medium text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
        >
          Clear all
        </button>
      ) : null}
    </div>
  );
}
