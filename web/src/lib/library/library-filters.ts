import type { CatalogueResourceItemDto, LibraryFacetsDto } from '@/lib/api/types';

export interface LibraryFilterState {
  searchQuery: string;
  pillar: string;
  subject: string;
  grade: string;
}

export interface LibraryFilterOption {
  value: string;
  label: string;
}

export interface LibraryPageFilterOptions {
  pillars: LibraryFilterOption[];
  subjects: LibraryFilterOption[];
  grades: LibraryFilterOption[];
}

export const INITIAL_LIBRARY_FILTER_STATE: LibraryFilterState = {
  searchQuery: '',
  pillar: '',
  subject: '',
  grade: '',
};

export const LIBRARY_PILLAR_DISPLAY_NAMES: Record<string, string> = {
  PAST_PAPERS: 'Past Papers',
  LESSON_PLANS: 'Lesson Plans',
  SCHEMES_OF_WORK: 'Schemes of Work',
  NOTES_REVISION: 'Notes & Revision',
  SCHOOL_DOCUMENTS: 'School Documents',
  ACADEMIC_CALENDAR: 'Academic Calendar',
  EDUCATION_UPDATES: 'Education Updates',
  TEACHER_RESOURCES: 'Teacher Resources',
};

export function getLibraryPillarDisplayName(pillar?: string | null): string {
  const normalized = typeof pillar === 'string' ? pillar.trim() : '';
  if (!normalized) {
    return '';
  }
  return LIBRARY_PILLAR_DISPLAY_NAMES[normalized] || normalized;
}

export function extractLibraryFilterOptions(
  items: readonly CatalogueResourceItemDto[],
): LibraryPageFilterOptions {
  const pillarMap = new Map<string, string>();
  const subjectSet = new Set<string>();
  const gradeSet = new Set<string>();

  for (const item of items) {
    const rawPillar = item.resourceType?.pillar?.trim();
    if (rawPillar && !pillarMap.has(rawPillar)) {
      const label =
        LIBRARY_PILLAR_DISPLAY_NAMES[rawPillar] ||
        item.resourceType?.name?.trim() ||
        rawPillar;
      pillarMap.set(rawPillar, label);
    }

    const rawSubject = item.subject?.name?.trim();
    if (rawSubject) {
      subjectSet.add(rawSubject);
    }

    const rawGrade = item.grade?.name?.trim();
    if (rawGrade) {
      gradeSet.add(rawGrade);
    }
  }

  const pillars: LibraryFilterOption[] = Array.from(pillarMap.entries())
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'en'));

  const subjects: LibraryFilterOption[] = Array.from(subjectSet)
    .sort((a, b) => a.localeCompare(b, 'en'))
    .map((name) => ({ value: name, label: name }));

  const grades: LibraryFilterOption[] = Array.from(gradeSet)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((name) => ({ value: name, label: name }));

  return { pillars, subjects, grades };
}

export function extractCanonicalLibraryFilterOptions(
  items: readonly CatalogueResourceItemDto[],
): LibraryPageFilterOptions {
  const pillarMap = new Map<string, string>();
  const subjectMap = new Map<string, string>();
  const gradeMap = new Map<string, string>();

  for (const item of items) {
    const rawPillar = item.resourceType?.pillar?.trim();
    if (rawPillar && !pillarMap.has(rawPillar)) {
      const label =
        LIBRARY_PILLAR_DISPLAY_NAMES[rawPillar] ||
        item.resourceType?.name?.trim() ||
        rawPillar;
      pillarMap.set(rawPillar, label);
    }

    const subjectName = item.subject?.name?.trim();
    const subjectValue = item.subject?.id?.trim() || subjectName || '';
    if (subjectValue && subjectName && !subjectMap.has(subjectValue)) {
      subjectMap.set(subjectValue, subjectName);
    }

    const gradeName = item.grade?.name?.trim();
    const gradeValue = item.grade?.id?.trim() || gradeName || '';
    if (gradeValue && gradeName && !gradeMap.has(gradeValue)) {
      gradeMap.set(gradeValue, gradeName);
    }
  }

  const pillars: LibraryFilterOption[] = Array.from(pillarMap.entries())
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'en'));

  const subjects: LibraryFilterOption[] = Array.from(subjectMap.entries())
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));

  const grades: LibraryFilterOption[] = Array.from(gradeMap.entries())
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));

  return { pillars, subjects, grades };
}

export function resolveLibraryFilterOptions(
  facets: LibraryFacetsDto | null | undefined,
  fallbackItems: readonly CatalogueResourceItemDto[],
): LibraryPageFilterOptions {
  if (facets) {
    return {
      pillars: facets.pillars.map((opt) => ({
        value: opt.value,
        label: opt.label,
      })),
      subjects: facets.subjects.map((opt) => ({
        value: opt.value,
        label: opt.label,
      })),
      grades: facets.grades.map((opt) => ({
        value: opt.value,
        label: opt.label,
      })),
    };
  }

  return extractCanonicalLibraryFilterOptions(fallbackItems);
}

export function reconcileLibraryFiltersWithOptions(
  filters: LibraryFilterState,
  options: LibraryPageFilterOptions,
): LibraryFilterState {
  const nextPillar =
    filters.pillar && options.pillars.some((opt) => opt.value === filters.pillar)
      ? filters.pillar
      : '';
  const nextSubject =
    filters.subject && options.subjects.some((opt) => opt.value === filters.subject)
      ? filters.subject
      : '';
  const nextGrade =
    filters.grade && options.grades.some((opt) => opt.value === filters.grade)
      ? filters.grade
      : '';

  if (
    nextPillar === filters.pillar &&
    nextSubject === filters.subject &&
    nextGrade === filters.grade
  ) {
    return filters;
  }

  return {
    ...filters,
    pillar: nextPillar,
    subject: nextSubject,
    grade: nextGrade,
  };
}

export function hasActiveLibraryFilters(filters: LibraryFilterState): boolean {
  return (
    filters.searchQuery.trim().length > 0 ||
    filters.pillar.trim().length > 0 ||
    filters.subject.trim().length > 0 ||
    filters.grade.trim().length > 0
  );
}

export function parseLibraryFiltersFromSearchParams(searchParams: {
  get(name: string): string | null;
}): LibraryFilterState {
  return {
    searchQuery: (searchParams.get('q') ?? '').trim(),
    pillar: (searchParams.get('pillar') ?? '').trim(),
    subject: (searchParams.get('subject') ?? '').trim(),
    grade: (searchParams.get('grade') ?? '').trim(),
  };
}

export function buildLibraryDashboardHref(
  page: number,
  filters: LibraryFilterState = INITIAL_LIBRARY_FILTER_STATE,
): string {
  const qs = new URLSearchParams();
  const q = filters.searchQuery.trim();
  const pillar = filters.pillar.trim();
  const subject = filters.subject.trim();
  const grade = filters.grade.trim();

  if (q.length > 0) {
    qs.set('q', q);
  }
  if (pillar.length > 0) {
    qs.set('pillar', pillar);
  }
  if (subject.length > 0) {
    qs.set('subject', subject);
  }
  if (grade.length > 0) {
    qs.set('grade', grade);
  }
  if (page > 1) {
    qs.set('page', String(page));
  }

  const queryString = qs.toString();
  return queryString ? `/dashboard/library?${queryString}` : '/dashboard/library';
}

export function buildLibraryApiRequestPath(
  page: number,
  pageSize: number,
  filters: LibraryFilterState = INITIAL_LIBRARY_FILTER_STATE,
): string {
  const qs = new URLSearchParams();
  qs.set('page', String(Math.max(1, page)));
  qs.set('pageSize', String(Math.max(1, pageSize)));

  const q = filters.searchQuery.trim();
  const pillar = filters.pillar.trim();
  const subject = filters.subject.trim();
  const grade = filters.grade.trim();

  if (q.length > 0) {
    qs.set('q', q);
  }
  if (pillar.length > 0) {
    qs.set('pillar', pillar);
  }
  if (subject.length > 0) {
    qs.set('subject', subject);
  }
  if (grade.length > 0) {
    qs.set('grade', grade);
  }

  return `/library/resources?${qs.toString()}`;
}

export function filterLibraryPageItems(
  items: readonly CatalogueResourceItemDto[],
  filters: LibraryFilterState,
): CatalogueResourceItemDto[] {
  const normalizedQuery = filters.searchQuery.trim().toLowerCase();
  const normalizedPillar = filters.pillar.trim();
  const normalizedSubject = filters.subject.trim();
  const normalizedGrade = filters.grade.trim();

  if (!normalizedQuery && !normalizedPillar && !normalizedSubject && !normalizedGrade) {
    return [...items];
  }

  return items.filter((item) => {
    if (normalizedPillar && (item.resourceType?.pillar?.trim() || '') !== normalizedPillar) {
      return false;
    }
    if (normalizedSubject && (item.subject?.name?.trim() || '') !== normalizedSubject) {
      return false;
    }
    if (normalizedGrade && (item.grade?.name?.trim() || '') !== normalizedGrade) {
      return false;
    }
    if (normalizedQuery) {
      const searchableParts = [
        item.title,
        item.description,
        item.resourceType?.name,
        getLibraryPillarDisplayName(item.resourceType?.pillar),
        item.subject?.name,
        item.grade?.name,
        item.curriculum?.name,
        item.topic?.name,
        item.pathway?.name,
        item.publishedVersion?.versionLabel,
      ];

      const matchesQuery = searchableParts.some(
        (part) => typeof part === 'string' && part.toLowerCase().includes(normalizedQuery),
      );
      if (!matchesQuery) {
        return false;
      }
    }

    return true;
  });
}
