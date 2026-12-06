import type { AuthenticatedUserProfile } from '@/lib/api/types';

export interface CanonicalGradeMapping {
  readonly displayName: string;
  readonly code: string;
  readonly curriculumCode: 'CBC';
  readonly educationLevelCode: 'PP' | 'PRI' | 'JS' | 'SS';
}

export interface CanonicalSubjectMapping {
  readonly displayName: string;
  readonly code: string;
  readonly curriculumCode: 'CBC';
  readonly requiredGradeCode?: string;
  readonly conflictingGradeKeys?: ReadonlyArray<string>;
}

export interface VerifiedDiscoveryTaxonomy {
  readonly grades?: ReadonlyMap<string, CanonicalGradeMapping>;
  readonly subjects?: ReadonlyMap<string, CanonicalSubjectMapping>;
}

export type DiscoveryShortcutKind = 'canonical' | 'fallback' | 'transitional';

export interface CurriculumDiscoveryShortcut {
  readonly id: string;
  readonly kind: DiscoveryShortcutKind;
  readonly category: 'primary' | 'grade' | 'subject';
  readonly label: string;
  readonly description: string;
  readonly href: string;
  readonly isCanonical: boolean;
  readonly matchedCode: string | null;
}

export interface CurriculumDiscoveryPlan {
  readonly primaryShortcut: CurriculumDiscoveryShortcut;
  readonly gradeShortcuts: readonly CurriculumDiscoveryShortcut[];
  readonly subjectShortcuts: readonly CurriculumDiscoveryShortcut[];
  readonly hasProfilePreferences: boolean;
}

/**
 * Strictly verified grade codes present in the repository's minimal Kenya curriculum seed
 * (`src/db/seeds/kenya-curriculum.ts`). Never invent or guess unseeded codes (e.g. G7, FORM_4).
 */
export const VERIFIED_KENYA_GRADE_MAPPINGS: ReadonlyMap<string, CanonicalGradeMapping> =
  new Map<string, CanonicalGradeMapping>([
    [
      'grade 1',
      {
        displayName: 'Grade 1',
        code: 'G1',
        curriculumCode: 'CBC',
        educationLevelCode: 'PRI',
      },
    ],
    [
      'grade 10',
      {
        displayName: 'Grade 10',
        code: 'G10',
        curriculumCode: 'CBC',
        educationLevelCode: 'SS',
      },
    ],
  ]);

/**
 * Strictly verified subject codes present in the repository's minimal Kenya curriculum seed
 * (`src/db/seeds/kenya-curriculum.ts`), scoped so multi-grade ambiguity falls back to text search.
 */
export const VERIFIED_KENYA_SUBJECT_MAPPINGS: ReadonlyMap<string, CanonicalSubjectMapping> =
  new Map<string, CanonicalSubjectMapping>([
    [
      'mathematical activities',
      {
        displayName: 'Mathematical Activities',
        code: 'G1-MATH',
        curriculumCode: 'CBC',
        requiredGradeCode: 'G1',
        conflictingGradeKeys: ['pp1', 'pp2', 'grade 2', 'grade 3'],
      },
    ],
    [
      'advanced mathematics',
      {
        displayName: 'Advanced Mathematics',
        code: 'G10-ADV-MATH',
        curriculumCode: 'CBC',
        requiredGradeCode: 'G10',
        conflictingGradeKeys: ['grade 11', 'grade 12'],
      },
    ],
  ]);

const BASE_DISCOVERY_PATH = '/ke/resources';

function normalizeKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function buildResourcesHref(paramsObj: {
  curriculum?: string | null;
  grade?: string | null;
  subject?: string | null;
  q?: string | null;
}): string {
  const params = new URLSearchParams();

  if (paramsObj.curriculum && paramsObj.curriculum.trim().length > 0) {
    params.set('curriculum', paramsObj.curriculum.trim());
  }
  if (paramsObj.grade && paramsObj.grade.trim().length > 0) {
    params.set('grade', paramsObj.grade.trim());
  }
  if (paramsObj.subject && paramsObj.subject.trim().length > 0) {
    params.set('subject', paramsObj.subject.trim());
  }
  if (paramsObj.q && paramsObj.q.trim().length > 0) {
    params.set('q', paramsObj.q.trim());
  }

  const query = params.toString();
  return query.length > 0 ? `${BASE_DISCOVERY_PATH}?${query}` : BASE_DISCOVERY_PATH;
}

function resolveCanonicalGrade(
  rawGrade: string,
  taxonomy: VerifiedDiscoveryTaxonomy,
): CanonicalGradeMapping | null {
  const map = taxonomy.grades ?? VERIFIED_KENYA_GRADE_MAPPINGS;
  return map.get(normalizeKey(rawGrade)) ?? null;
}

function resolveCanonicalSubject(
  rawSubject: string,
  selectedGradeKeys: ReadonlySet<string>,
  resolvedGradeCodes: ReadonlySet<string>,
  taxonomy: VerifiedDiscoveryTaxonomy,
): CanonicalSubjectMapping | null {
  const map = taxonomy.subjects ?? VERIFIED_KENYA_SUBJECT_MAPPINGS;
  const candidate = map.get(normalizeKey(rawSubject));
  if (!candidate) {
    return null;
  }

  if (candidate.requiredGradeCode) {
    if (!resolvedGradeCodes.has(candidate.requiredGradeCode)) {
      return null;
    }
  }

  if (candidate.conflictingGradeKeys) {
    for (const conflict of candidate.conflictingGradeKeys) {
      if (selectedGradeKeys.has(conflict)) {
        return null;
      }
    }
  }

  return candidate;
}

function dedupeStrings(values: unknown): string[] {
  if (!Array.isArray(values)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of values) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().replace(/\s+/g, ' ');
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }

  return result;
}

export function buildGradeDiscoveryShortcut(
  rawGrade: string,
  taxonomy: VerifiedDiscoveryTaxonomy = {},
): CurriculumDiscoveryShortcut | null {
  const cleanGrade = rawGrade.trim().replace(/\s+/g, ' ');
  if (!cleanGrade) {
    return null;
  }

  const key = normalizeKey(cleanGrade);
  const canonical = resolveCanonicalGrade(cleanGrade, taxonomy);

  if (canonical) {
    return {
      id: `grade-${canonical.code.toLowerCase()}`,
      kind: 'canonical',
      category: 'grade',
      label: `${canonical.displayName} resources`,
      description: `Filtered using verified ${canonical.curriculumCode} grade code ${canonical.code}.`,
      href: buildResourcesHref({
        curriculum: canonical.curriculumCode,
        grade: canonical.code,
      }),
      isCanonical: true,
      matchedCode: canonical.code,
    };
  }

  if (key === 'form 4') {
    return {
      id: 'grade-form-4-transitional',
      kind: 'transitional',
      category: 'grade',
      label: 'Form 4 resources',
      description: 'Text search for transitional Form 4 (until 2027) materials.',
      href: buildResourcesHref({ q: 'Form 4' }),
      isCanonical: false,
      matchedCode: null,
    };
  }

  return {
    id: `grade-fallback-${key.replace(/[^a-z0-9]+/g, '-')}`,
    kind: 'fallback',
    category: 'grade',
    label: `${cleanGrade} resources`,
    description: 'Keyword search fallback for grades without a seeded taxonomy code.',
    href: buildResourcesHref({ q: cleanGrade }),
    isCanonical: false,
    matchedCode: null,
  };
}

export function buildSubjectDiscoveryShortcut(
  rawSubject: string,
  selectedGrades: ReadonlyArray<string> = [],
  taxonomy: VerifiedDiscoveryTaxonomy = {},
): CurriculumDiscoveryShortcut | null {
  const cleanSubject = rawSubject.trim().replace(/\s+/g, ' ');
  if (cleanSubject.length < 2) {
    return null;
  }

  const selectedGradeKeys = new Set(selectedGrades.map(normalizeKey));
  const resolvedGradeCodes = new Set<string>();
  for (const grade of selectedGrades) {
    const matched = resolveCanonicalGrade(grade, taxonomy);
    if (matched) {
      resolvedGradeCodes.add(matched.code);
    }
  }

  const canonical = resolveCanonicalSubject(
    cleanSubject,
    selectedGradeKeys,
    resolvedGradeCodes,
    taxonomy,
  );

  if (canonical) {
    return {
      id: `subject-${canonical.code.toLowerCase()}`,
      kind: 'canonical',
      category: 'subject',
      label: `${canonical.displayName} resources`,
      description: `Filtered using verified ${canonical.curriculumCode} subject code ${canonical.code}.`,
      href: buildResourcesHref({
        curriculum: canonical.curriculumCode,
        grade: canonical.requiredGradeCode ?? null,
        subject: canonical.code,
      }),
      isCanonical: true,
      matchedCode: canonical.code,
    };
  }

  const key = normalizeKey(cleanSubject);
  return {
    id: `subject-fallback-${key.replace(/[^a-z0-9]+/g, '-')}`,
    kind: 'fallback',
    category: 'subject',
    label: `${cleanSubject} resources`,
    description: 'Keyword search fallback across published Kenya resources.',
    href: buildResourcesHref({ q: cleanSubject }),
    isCanonical: false,
    matchedCode: null,
  };
}

/**
 * Builds safe, explicit, user-initiated links to `/ke/resources` using ONLY
 * declared grade and subject preferences — never `tscNumber`, `phone`, `email`,
 * `school`, `schoolId`, `userId`, or private profile fields.
 */
export function buildCurriculumDiscoveryPlan(
  user: Pick<AuthenticatedUserProfile, 'profileData'> | null | undefined,
  taxonomy: VerifiedDiscoveryTaxonomy = {},
): CurriculumDiscoveryPlan {
  const declaredGrades = dedupeStrings(user?.profileData?.selfDeclaredGrades);
  const declaredSubjects = dedupeStrings(user?.profileData?.selfDeclaredSubjects);

  const gradeShortcuts = declaredGrades
    .map((grade) => buildGradeDiscoveryShortcut(grade, taxonomy))
    .filter((item): item is CurriculumDiscoveryShortcut => Boolean(item));

  const subjectShortcuts = declaredSubjects
    .map((subject) => buildSubjectDiscoveryShortcut(subject, declaredGrades, taxonomy))
    .filter((item): item is CurriculumDiscoveryShortcut => Boolean(item));

  const canonicalSubjects = subjectShortcuts.filter((s) => s.isCanonical);
  const canonicalGrades = gradeShortcuts.filter((g) => g.isCanonical);

  let primaryShortcut: CurriculumDiscoveryShortcut;

  if (canonicalSubjects.length === 1) {
    const chosen = canonicalSubjects[0];
    primaryShortcut = {
      ...chosen,
      id: 'primary-matching-resources',
      category: 'primary',
      label: 'Browse matching resources',
    };
  } else if (canonicalGrades.length === 1 && gradeShortcuts.length === 1 && subjectShortcuts.length === 0) {
    const chosen = canonicalGrades[0];
    primaryShortcut = {
      ...chosen,
      id: 'primary-matching-resources',
      category: 'primary',
      label: 'Browse matching resources',
    };
  } else if (subjectShortcuts.length > 0) {
    const firstSubject = subjectShortcuts[0];
    primaryShortcut = {
      ...firstSubject,
      id: 'primary-matching-resources',
      category: 'primary',
      label: 'Browse resources for your subject',
    };
  } else if (gradeShortcuts.length > 0) {
    const firstGrade = gradeShortcuts[0];
    primaryShortcut = {
      ...firstGrade,
      id: 'primary-matching-resources',
      category: 'primary',
      label: 'Browse resources for your grade',
    };
  } else {
    primaryShortcut = {
      id: 'primary-catalogue-default',
      kind: 'fallback',
      category: 'primary',
      label: 'Browse Kenya catalogue',
      description: 'Explore published Kenya teaching and revision resources.',
      href: BASE_DISCOVERY_PATH,
      isCanonical: false,
      matchedCode: null,
    };
  }

  return {
    primaryShortcut,
    gradeShortcuts,
    subjectShortcuts,
    hasProfilePreferences: gradeShortcuts.length > 0 || subjectShortcuts.length > 0,
  };
}
