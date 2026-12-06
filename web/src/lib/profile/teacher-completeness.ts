import type { AuthenticatedUserProfile } from '@/lib/api/types';

export type ProfileCompletenessSection = 'personal' | 'school' | 'specializations';

export type ProfileDimensionId =
  | 'basic_profile'
  | 'curriculum_focus'
  | 'grades'
  | 'subjects'
  | 'teaching_context';

export type ProfileDimensionStatus = 'complete' | 'missing' | 'unconfirmed';

export interface ProfileCompletenessDimension {
  readonly id: ProfileDimensionId;
  readonly label: string;
  readonly weight: 20;
  readonly status: ProfileDimensionStatus;
  readonly isComplete: boolean;
  readonly summary: string;
  readonly actionLabel: string;
  readonly targetSection: ProfileCompletenessSection;
  readonly href: string;
}

export interface TeacherProfileCompletenessSummary {
  readonly percentage: number;
  readonly completedCount: number;
  readonly totalDimensions: 5;
  readonly hasUnconfirmedCurriculum: boolean;
  readonly missingActionableCount: number;
  readonly nextIncompleteDimension: ProfileCompletenessDimension | null;
  readonly dimensions: readonly ProfileCompletenessDimension[];
  readonly statusMessage: string;
  readonly roleNotice: string;
  readonly privacyNotice: string;
}

const VALID_DECLARED_GRADE_SET = new Set<string>([
  'pp1',
  'pp2',
  'grade 1',
  'grade 2',
  'grade 3',
  'grade 4',
  'grade 5',
  'grade 6',
  'grade 7',
  'grade 8',
  'grade 9',
  'grade 10',
  'grade 11',
  'grade 12',
  'form 4',
]);

export const PROFILE_COMPLETENESS_ROLE_NOTICE =
  'Profile completeness organizes your workspace and resource links. It does not change your account role or permissions.';

export const PROFILE_COMPLETENESS_PRIVACY_NOTICE =
  'Phone number and TSC number are optional, private account details. They never affect completeness and are never shared in resource searches.';

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function isValidDeclaredGrade(grade: string): boolean {
  return VALID_DECLARED_GRADE_SET.has(grade.trim().toLowerCase());
}

function hasNonEmptyCanonicalPreferences(rawProfile: Record<string, unknown>, keys: readonly string[]): boolean {
  for (const key of keys) {
    const val = rawProfile[key];
    if (Array.isArray(val) && val.some((item) => typeof item === 'string' && item.trim().length > 0)) {
      return true;
    }
    if (typeof val === 'string' && val.trim().length > 0) {
      return true;
    }
  }
  return false;
}

/**
 * Computes a non-punitive, five-dimension Teacher Profile completeness summary
 * from currently available account and profile fields.
 *
 * Weighting: 5 equal dimensions × 20% each = 100%.
 * - Hardcoded platform default `curriculum: 'CBC'` is treated as platform context,
 *   not proof of explicit user curriculum confirmation.
 * - Optional phone, title, and TSC number never affect completeness.
 */
export function assessTeacherProfileCompleteness(
  user: AuthenticatedUserProfile | null | undefined,
): TeacherProfileCompletenessSummary {
  const profileData = user?.profileData;
  const rawProfile = (profileData ?? {}) as unknown as Record<string, unknown>;

  const hasDisplayName =
    typeof user?.displayName === 'string' && user.displayName.trim().length > 0;

  const validGrades = readStringArray(profileData?.selfDeclaredGrades).filter(isValidDeclaredGrade);
  const hasCanonicalGrades = hasNonEmptyCanonicalPreferences(rawProfile, [
    'preferredGradeIds',
    'preferredGradeCodes',
  ]);
  const hasGrades = validGrades.length > 0 || hasCanonicalGrades;

  const validSubjects = readStringArray(profileData?.selfDeclaredSubjects).filter(
    (subject) => subject.length >= 2,
  );
  const hasCanonicalSubjects = hasNonEmptyCanonicalPreferences(rawProfile, [
    'preferredSubjectIds',
    'preferredSubjectCodes',
  ]);
  const hasSubjects = validSubjects.length > 0 || hasCanonicalSubjects;

  const hasBio = typeof profileData?.bio === 'string' && profileData.bio.trim().length > 0;
  const hasSchool =
    Boolean(user?.school?.id && user.school.id.trim().length > 0) ||
    (typeof profileData?.schoolId === 'string' && profileData.schoolId.trim().length > 0);
  const hasSpecialization =
    typeof profileData?.specialization === 'string' &&
    profileData.specialization.trim().length > 0;
  const hasTeachingContext = hasBio || hasSchool || hasSpecialization;

  // Hardcoded 'CBC' in profileData is platform context, not explicit user confirmation.
  const hasExplicitCurriculumConfirmation = false;

  const dimensions: ProfileCompletenessDimension[] = [
    {
      id: 'basic_profile',
      label: 'Basic profile details',
      weight: 20,
      status: hasDisplayName ? 'complete' : 'missing',
      isComplete: hasDisplayName,
      summary: hasDisplayName
        ? 'Display name is set on your profile.'
        : 'Add your display name. Phone, title, and TSC number are optional.',
      actionLabel: hasDisplayName ? 'Edit personal details' : 'Add display name',
      targetSection: 'personal',
      href: '/dashboard/profile#personal',
    },
    {
      id: 'curriculum_focus',
      label: 'Curriculum focus',
      weight: 20,
      status: hasExplicitCurriculumConfirmation ? 'complete' : 'unconfirmed',
      isComplete: hasExplicitCurriculumConfirmation,
      summary:
        'CBC is active as platform context, but an explicit curriculum preference is not separately recorded yet.',
      actionLabel: 'Review CBC specializations',
      targetSection: 'specializations',
      href: '/dashboard/profile#specializations',
    },
    {
      id: 'grades',
      label: 'Grades & classes',
      weight: 20,
      status: hasGrades ? 'complete' : 'missing',
      isComplete: hasGrades,
      summary: hasGrades
        ? `${validGrades.length > 0 ? validGrades.length : 1} ${validGrades.length === 1 ? 'class' : 'classes'} selected.`
        : 'Select the CBC grades or Form 4 classes you teach.',
      actionLabel: hasGrades ? 'Update grades' : 'Select grades',
      targetSection: 'specializations',
      href: '/dashboard/profile#specializations',
    },
    {
      id: 'subjects',
      label: 'Subjects & learning areas',
      weight: 20,
      status: hasSubjects ? 'complete' : 'missing',
      isComplete: hasSubjects,
      summary: hasSubjects
        ? `${validSubjects.length > 0 ? validSubjects.length : 1} ${validSubjects.length === 1 ? 'subject' : 'subjects'} added.`
        : 'Add your teaching subjects or learning areas.',
      actionLabel: hasSubjects ? 'Update subjects' : 'Add subjects',
      targetSection: 'specializations',
      href: '/dashboard/profile#specializations',
    },
    {
      id: 'teaching_context',
      label: 'Teaching context & biography',
      weight: 20,
      status: hasTeachingContext ? 'complete' : 'missing',
      isComplete: hasTeachingContext,
      summary: hasTeachingContext
        ? 'School, CBC level, or short teaching biography is recorded.'
        : 'Add a short biography, select your school, or choose a CBC specialization.',
      actionLabel: hasTeachingContext ? 'Update teaching context' : 'Add school or bio',
      targetSection: hasBio || hasSpecialization ? 'personal' : 'school',
      href: hasBio || hasSpecialization ? '/dashboard/profile#personal' : '/dashboard/profile#school',
    },
  ];

  const completedCount = dimensions.filter((item) => item.isComplete).length;
  const percentage = completedCount * 20;
  const missingActionable = dimensions.filter((item) => item.status === 'missing');
  const nextIncompleteDimension = missingActionable[0] ?? null;
  const hasUnconfirmedCurriculum = dimensions.some((item) => item.status === 'unconfirmed');

  const statusMessage =
    missingActionable.length === 0
      ? 'All currently editable teaching details are filled in; curriculum focus remains unconfirmed platform context.'
      : `${missingActionable.length} optional ${missingActionable.length === 1 ? 'area can' : 'areas can'} be completed when ready.`;

  return {
    percentage,
    completedCount,
    totalDimensions: 5,
    hasUnconfirmedCurriculum,
    missingActionableCount: missingActionable.length,
    nextIncompleteDimension,
    dimensions,
    statusMessage,
    roleNotice: PROFILE_COMPLETENESS_ROLE_NOTICE,
    privacyNotice: PROFILE_COMPLETENESS_PRIVACY_NOTICE,
  };
}
