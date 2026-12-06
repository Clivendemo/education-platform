import { describe, expect, it } from 'vitest';
import type { AuthenticatedUserProfile } from '@/lib/api/types';
import {
  assessTeacherProfileCompleteness,
  PROFILE_COMPLETENESS_PRIVACY_NOTICE,
  PROFILE_COMPLETENESS_ROLE_NOTICE,
} from '@/lib/profile/teacher-completeness';

function makeUser(
  overrides: Partial<AuthenticatedUserProfile> = {},
  profileOverrides: Partial<AuthenticatedUserProfile['profileData']> = {},
): AuthenticatedUserProfile {
  return {
    id: 'u-tw2a-1',
    email: 'teacher@elimupin.ke',
    displayName: null,
    phone: null,
    status: 'ACTIVE',
    roles: ['standard_user'],
    permissions: ['resource.read'],
    school: null,
    profileData: {
      curriculum: 'CBC',
      selfDeclaredGrades: [],
      selfDeclaredSubjects: [],
      tscNumber: null,
      schoolId: null,
      countyId: null,
      subCountyId: null,
      wardId: null,
      bio: null,
      title: null,
      specialization: null,
      ...profileOverrides,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('WP-TW2A-A: Teacher Profile Completeness Helper', () => {
  it('scores an empty newly registered profile at 0% and treats default CBC as unconfirmed platform context', () => {
    const summary = assessTeacherProfileCompleteness(makeUser());

    expect(summary.percentage).toBe(0);
    expect(summary.completedCount).toBe(0);
    expect(summary.totalDimensions).toBe(5);
    expect(summary.hasUnconfirmedCurriculum).toBe(true);
    expect(summary.missingActionableCount).toBe(4);
    expect(summary.nextIncompleteDimension?.id).toBe('basic_profile');

    const curriculumDim = summary.dimensions.find((d) => d.id === 'curriculum_focus');
    expect(curriculumDim).toMatchObject({
      isComplete: false,
      status: 'unconfirmed',
      weight: 20,
    });

    // Email is account-level and must not be demanded as a missing profile field
    const basicDim = summary.dimensions.find((d) => d.id === 'basic_profile');
    expect(basicDim?.summary.toLowerCase()).not.toContain('email');
  });

  it('degrades safely when user is null or undefined', () => {
    expect(assessTeacherProfileCompleteness(null).percentage).toBe(0);
    expect(assessTeacherProfileCompleteness(undefined).percentage).toBe(0);
  });

  it('awards 20% when displayName is present without requiring optional phone, tscNumber, or title', () => {
    const withNameOnly = assessTeacherProfileCompleteness(
      makeUser({ displayName: 'Wanjiku Kamau' }),
    );
    expect(withNameOnly.percentage).toBe(20);
    expect(withNameOnly.completedCount).toBe(1);
    expect(withNameOnly.dimensions.find((d) => d.id === 'basic_profile')?.isComplete).toBe(true);
  });

  it('never improves completeness from optional phone, tscNumber, or title', () => {
    const withOptionalSensitiveFields = assessTeacherProfileCompleteness(
      makeUser(
        { displayName: null, phone: '+254712345678' },
        { tscNumber: 'TSC-123456', title: 'Senior Teacher' },
      ),
    );

    expect(withOptionalSensitiveFields.percentage).toBe(0);
    expect(withOptionalSensitiveFields.completedCount).toBe(0);
  });

  it('counts valid selfDeclaredGrades and selfDeclaredSubjects (and ignores blank/invalid entries)', () => {
    const invalidOnly = assessTeacherProfileCompleteness(
      makeUser(
        { displayName: 'Amina' },
        {
          selfDeclaredGrades: ['Form 2', 'Standard 8', '   '],
          selfDeclaredSubjects: ['X', '   '],
        },
      ),
    );
    expect(invalidOnly.percentage).toBe(20);

    const withGradesAndSubjects = assessTeacherProfileCompleteness(
      makeUser(
        { displayName: 'Amina' },
        {
          selfDeclaredGrades: ['Grade 7', 'Form 4'],
          selfDeclaredSubjects: ['Mathematics', 'Kiswahili'],
        },
      ),
    );
    expect(withGradesAndSubjects.percentage).toBe(60);
    expect(withGradesAndSubjects.dimensions.find((d) => d.id === 'grades')?.isComplete).toBe(true);
    expect(withGradesAndSubjects.dimensions.find((d) => d.id === 'subjects')?.isComplete).toBe(true);
  });

  it('accepts existing canonical preference fields if present without persisting new fields', () => {
    const userWithCanonical = makeUser(
      { displayName: 'Amina' },
      {
        selfDeclaredGrades: [],
        selfDeclaredSubjects: [],
      },
    ) as AuthenticatedUserProfile & {
      profileData: AuthenticatedUserProfile['profileData'] & Record<string, unknown>;
    };
    userWithCanonical.profileData.preferredGradeCodes = ['G10'];
    userWithCanonical.profileData.preferredSubjectCodes = ['G10-ADV-MATH'];

    const summary = assessTeacherProfileCompleteness(userWithCanonical);
    expect(summary.percentage).toBe(60);
  });

  it('satisfies teaching context via any one of bio, school, or specialization', () => {
    const viaBio = assessTeacherProfileCompleteness(
      makeUser({}, { bio: 'Senior school STEM teacher.' }),
    );
    expect(viaBio.percentage).toBe(20);
    expect(viaBio.dimensions.find((d) => d.id === 'teaching_context')?.isComplete).toBe(true);

    const viaSchoolObj = assessTeacherProfileCompleteness(
      makeUser({
        school: {
          id: 'sch-1',
          name: 'Alliance High School',
          code: 'AHS',
          schoolType: 'SECONDARY',
          countyId: 'cnty-22',
        },
      }),
    );
    expect(viaSchoolObj.percentage).toBe(20);

    const viaSpecialization = assessTeacherProfileCompleteness(
      makeUser({}, { specialization: 'junior_secondary' }),
    );
    expect(viaSpecialization.percentage).toBe(20);
  });

  it('produces 80% when all currently editable profile areas are filled while keeping curriculum honest at unconfirmed', () => {
    const fullEditable = assessTeacherProfileCompleteness(
      makeUser(
        {
          displayName: 'Grace Wanjiku',
          school: {
            id: 'sch-1',
            name: 'Alliance High School',
            code: 'AHS001',
            schoolType: 'SECONDARY',
            countyId: 'cnty-22',
          },
        },
        {
          curriculum: 'CBC',
          selfDeclaredGrades: ['Grade 10'],
          selfDeclaredSubjects: ['Advanced Mathematics'],
          bio: 'Teaching Grade 10 STEM mathematics.',
          schoolId: 'sch-1',
          specialization: 'senior_secondary',
        },
      ),
    );

    expect(fullEditable.completedCount).toBe(4);
    expect(fullEditable.percentage).toBe(80);
    expect(fullEditable.missingActionableCount).toBe(0);
    expect(fullEditable.nextIncompleteDimension).toBeNull();
    expect(fullEditable.hasUnconfirmedCurriculum).toBe(true);
    expect(fullEditable.dimensions.find((d) => d.id === 'curriculum_focus')?.status).toBe(
      'unconfirmed',
    );
  });

  it('uses non-verification wording and never uses verified, approved, certified, or qualified claims', () => {
    const summary = assessTeacherProfileCompleteness(makeUser({ displayName: 'Teacher' }));
    const combinedText = [
      summary.statusMessage,
      summary.roleNotice,
      summary.privacyNotice,
      PROFILE_COMPLETENESS_ROLE_NOTICE,
      PROFILE_COMPLETENESS_PRIVACY_NOTICE,
      ...summary.dimensions.map((d) => `${d.label} ${d.summary} ${d.actionLabel}`),
    ]
      .join(' ')
      .toLowerCase();

    expect(combinedText).not.toMatch(/\b(verified|approved|certified|qualified)\b/);
  });
});
