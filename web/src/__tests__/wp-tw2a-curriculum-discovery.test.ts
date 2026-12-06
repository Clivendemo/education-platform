import { describe, expect, it } from 'vitest';
import type { AuthenticatedUserProfile } from '@/lib/api/types';
import {
  buildCurriculumDiscoveryPlan,
  buildGradeDiscoveryShortcut,
  buildSubjectDiscoveryShortcut,
} from '@/lib/profile/curriculum-discovery';

function makeProfileUser(
  profileOverrides: Partial<AuthenticatedUserProfile['profileData']> = {},
): AuthenticatedUserProfile {
  return {
    id: 'user-secret-uuid-999',
    email: 'private.teacher@elimupin.ke',
    displayName: 'Amina Otieno',
    phone: '+254799112233',
    status: 'ACTIVE',
    roles: ['standard_user'],
    permissions: ['resource.read'],
    school: {
      id: 'school-secret-uuid-777',
      name: 'Kibera Girls Academy',
      code: 'KGA-001',
      schoolType: 'SECONDARY',
      countyId: 'cnty-47',
    },
    profileData: {
      curriculum: 'CBC',
      selfDeclaredGrades: [],
      selfDeclaredSubjects: [],
      tscNumber: 'TSC-887766',
      schoolId: 'school-secret-uuid-777',
      countyId: 'cnty-47',
      subCountyId: null,
      wardId: null,
      bio: 'Private biography text',
      title: 'HOD',
      specialization: null,
      ...profileOverrides,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('WP-TW2A-B: Curriculum-Aware Discovery Helper', () => {
  it('maps verified minimal Kenya seed grades (Grade 1, Grade 10) to canonical curriculum + grade query params', () => {
    const g1 = buildGradeDiscoveryShortcut('Grade 1');
    expect(g1).toMatchObject({
      kind: 'canonical',
      isCanonical: true,
      matchedCode: 'G1',
      href: '/ke/resources?curriculum=CBC&grade=G1',
    });

    const g10 = buildGradeDiscoveryShortcut('Grade 10');
    expect(g10).toMatchObject({
      kind: 'canonical',
      isCanonical: true,
      matchedCode: 'G10',
      href: '/ke/resources?curriculum=CBC&grade=G10',
    });
  });

  it('maps verified subjects only when the matching grade context is unambiguous', () => {
    const unambiguousG10 = buildSubjectDiscoveryShortcut('Advanced Mathematics', ['Grade 10']);
    expect(unambiguousG10).toMatchObject({
      kind: 'canonical',
      isCanonical: true,
      matchedCode: 'G10-ADV-MATH',
      href: '/ke/resources?curriculum=CBC&grade=G10&subject=G10-ADV-MATH',
    });

    const unambiguousG1 = buildSubjectDiscoveryShortcut('Mathematical Activities', ['Grade 1']);
    expect(unambiguousG1).toMatchObject({
      kind: 'canonical',
      isCanonical: true,
      matchedCode: 'G1-MATH',
      href: '/ke/resources?curriculum=CBC&grade=G1&subject=G1-MATH',
    });

    // Ambiguous across multiple primary grades or missing Grade 1 -> safe text fallback, never guessed G1-MATH
    const ambiguousMath = buildSubjectDiscoveryShortcut('Mathematical Activities', ['Grade 1', 'Grade 2']);
    expect(ambiguousMath).toMatchObject({
      kind: 'fallback',
      isCanonical: false,
      matchedCode: null,
      href: '/ke/resources?q=Mathematical+Activities',
    });

    const unseededGradeMatch = buildSubjectDiscoveryShortcut('Advanced Mathematics', ['Grade 8']);
    expect(unseededGradeMatch).toMatchObject({
      kind: 'fallback',
      isCanonical: false,
      matchedCode: null,
      href: '/ke/resources?q=Advanced+Mathematics',
    });
  });

  it('falls back safely to q= for unseeded CBC grades without inventing taxonomy codes', () => {
    const g7 = buildGradeDiscoveryShortcut('Grade 7');
    expect(g7).toMatchObject({
      kind: 'fallback',
      isCanonical: false,
      matchedCode: null,
      href: '/ke/resources?q=Grade+7',
    });
    expect(g7?.href).not.toContain('grade=');
    expect(g7?.href).not.toContain('G7');

    const pp1 = buildGradeDiscoveryShortcut('PP1');
    expect(pp1).toMatchObject({
      kind: 'fallback',
      isCanonical: false,
      matchedCode: null,
      href: '/ke/resources?q=PP1',
    });
  });

  it('falls back safely for unknown or free-text subjects with proper query encoding', () => {
    const subj = buildSubjectDiscoveryShortcut('C.R.E. & Life Skills', ['Grade 7']);
    expect(subj).toMatchObject({
      kind: 'fallback',
      isCanonical: false,
      matchedCode: null,
    });
    const parsed = new URL(subj!.href, 'https://elimupin.ke');
    expect(parsed.pathname).toBe('/ke/resources');
    expect(parsed.searchParams.get('q')).toBe('C.R.E. & Life Skills');
    expect(parsed.searchParams.has('subject')).toBe(false);
  });

  it('handles transitional Form 4 via safe keyword fallback without inventing 8-4-4 or CBC taxonomy codes', () => {
    const form4 = buildGradeDiscoveryShortcut('Form 4');
    expect(form4).toMatchObject({
      kind: 'transitional',
      isCanonical: false,
      matchedCode: null,
      href: '/ke/resources?q=Form+4',
    });
    expect(form4?.href).not.toContain('curriculum=CBC');
    expect(form4?.href).not.toContain('8-4-4');
    expect(form4?.href).not.toContain('grade=');
  });

  it('avoids duplicate query parameters and omits all private/sensitive user fields from generated URLs', () => {
    const user = makeProfileUser({
      selfDeclaredGrades: ['Grade 10', 'grade 10', 'Grade 7', 'Form 4'],
      selfDeclaredSubjects: ['Advanced Mathematics', 'Kiswahili', 'kiswahili'],
    });

    const plan = buildCurriculumDiscoveryPlan(user);
    expect(plan.hasProfilePreferences).toBe(true);
    expect(plan.gradeShortcuts).toHaveLength(3);
    expect(plan.subjectShortcuts).toHaveLength(2);

    const allLinks = [
      plan.primaryShortcut,
      ...plan.gradeShortcuts,
      ...plan.subjectShortcuts,
    ];

    for (const shortcut of allLinks) {
      const url = new URL(shortcut.href, 'https://elimupin.ke');
      expect(url.pathname).toBe('/ke/resources');

      // No duplicate parameter keys
      const keys = Array.from(url.searchParams.keys());
      expect(new Set(keys).size).toBe(keys.length);

      // Zero leakage of private profile or account details
      expect(shortcut.href).not.toContain('TSC-887766');
      expect(shortcut.href).not.toContain('254799112233');
      expect(shortcut.href).not.toContain('private.teacher');
      expect(shortcut.href).not.toContain('school-secret-uuid-777');
      expect(shortcut.href).not.toContain('Kibera');
      expect(shortcut.href).not.toContain('user-secret-uuid-999');
      expect(shortcut.href).not.toContain('HOD');
    }
  });

  it('returns default /ke/resources CTA cleanly when user has empty preferences', () => {
    const plan = buildCurriculumDiscoveryPlan(makeProfileUser());
    expect(plan.hasProfilePreferences).toBe(false);
    expect(plan.gradeShortcuts).toEqual([]);
    expect(plan.subjectShortcuts).toEqual([]);
    expect(plan.primaryShortcut.href).toBe('/ke/resources');
  });
});
