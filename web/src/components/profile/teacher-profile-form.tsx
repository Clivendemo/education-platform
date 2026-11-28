'use client';

import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { GeographySelector } from '@/components/profile/geography-selector';
import { SchoolCombobox } from '@/components/profile/school-combobox';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type SchoolSummaryDto,
  type TeacherSpecializationLevel,
} from '@/lib/api/types';
import { useAuth } from '@/lib/auth/auth-context';

export const CANONICAL_CBC_GRADE_OPTIONS = [
  'PP1',
  'PP2',
  'Grade 1',
  'Grade 2',
  'Grade 3',
  'Grade 4',
  'Grade 5',
  'Grade 6',
  'Grade 7',
  'Grade 8',
  'Grade 9',
  'Grade 10',
  'Grade 11',
  'Grade 12',
] as const;

export const TRANSITIONAL_GRADE_OPTION = 'Form 4' as const;

const SPECIALIZATION_OPTIONS: ReadonlyArray<{
  value: TeacherSpecializationLevel;
  label: string;
}> = [
  { value: 'early_years', label: 'Early Years Education (PP1–Grade 3)' },
  { value: 'primary', label: 'Primary School (Grade 4–6)' },
  { value: 'junior_secondary', label: 'Junior School (Grade 7–9)' },
  { value: 'senior_secondary', label: 'Senior School (Grade 10–12)' },
  { value: 'special_needs', label: 'Special Needs Education (SNE)' },
  { value: 'tertiary', label: 'Tertiary / Teacher Training' },
];

export type ProfileFormSection = 'all' | 'personal' | 'school' | 'specializations';

export interface TeacherProfileFormProps {
  user: AuthenticatedUserProfile;
  activeSection?: ProfileFormSection;
  onSaved?: (updatedUser: AuthenticatedUserProfile) => void;
}

export function TeacherProfileForm({
  user,
  activeSection = 'all',
  onSaved,
}: TeacherProfileFormProps) {
  const { updateProfile } = useAuth();

  const [displayName, setDisplayName] = useState(user.displayName ?? '');
  const [phone, setPhone] = useState(user.phone ?? '');
  const [title, setTitle] = useState(user.profileData?.title ?? '');
  const [tscNumber, setTscNumber] = useState(user.profileData?.tscNumber ?? '');
  const [bio, setBio] = useState(user.profileData?.bio ?? '');
  const [specialization, setSpecialization] = useState<TeacherSpecializationLevel | ''>(
    user.profileData?.specialization ?? '',
  );

  const [countyId, setCountyId] = useState<string | null>(
    user.profileData?.countyId ?? null,
  );
  const [subCountyId, setSubCountyId] = useState<string | null>(
    user.profileData?.subCountyId ?? null,
  );
  const [wardId, setWardId] = useState<string | null>(user.profileData?.wardId ?? null);
  const [schoolId, setSchoolId] = useState<string | null>(
    user.profileData?.schoolId ?? null,
  );
  const [selectedSchool, setSelectedSchool] = useState<SchoolSummaryDto | null>(
    user.school ?? null,
  );

  const [selectedGrades, setSelectedGrades] = useState<string[]>(
    user.profileData?.selfDeclaredGrades ?? [],
  );
  const [subjects, setSubjects] = useState<string[]>(
    user.profileData?.selfDeclaredSubjects ?? [],
  );
  const [subjectInput, setSubjectInput] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Sync form state if upstream user changes
  useEffect(() => {
    setDisplayName(user.displayName ?? '');
    setPhone(user.phone ?? '');
    setTitle(user.profileData?.title ?? '');
    setTscNumber(user.profileData?.tscNumber ?? '');
    setBio(user.profileData?.bio ?? '');
    setSpecialization(user.profileData?.specialization ?? '');
    setCountyId(user.profileData?.countyId ?? null);
    setSubCountyId(user.profileData?.subCountyId ?? null);
    setWardId(user.profileData?.wardId ?? null);
    setSchoolId(user.profileData?.schoolId ?? null);
    setSelectedSchool(user.school ?? null);
    setSelectedGrades(user.profileData?.selfDeclaredGrades ?? []);
    setSubjects(user.profileData?.selfDeclaredSubjects ?? []);
  }, [user]);

  const toggleGrade = (grade: string) => {
    setSuccessMessage(null);
    setSelectedGrades((prev) =>
      prev.includes(grade) ? prev.filter((item) => item !== grade) : [...prev, grade],
    );
  };

  const handleAddSubject = () => {
    const trimmed = subjectInput.trim();
    if (trimmed.length < 2 || trimmed.length > 100) return;
    if (subjects.length >= 20) return;

    const exists = subjects.some((s) => s.toLowerCase() === trimmed.toLowerCase());
    if (!exists) {
      setSubjects((prev) => [...prev, trimmed]);
    }
    setSubjectInput('');
    setSuccessMessage(null);
  };

  const handleRemoveSubject = (target: string) => {
    setSubjects((prev) => prev.filter((s) => s !== target));
    setSuccessMessage(null);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!displayName.trim()) {
      setErrorMessage('Display name is required.');
      return;
    }

    setIsSaving(true);
    try {
      const updated = await updateProfile({
        displayName: displayName.trim(),
        phone: phone.trim() || null,
        title: title.trim() || null,
        tscNumber: tscNumber.trim() || null,
        bio: bio.trim() || null,
        specialization: specialization || null,
        schoolId,
        countyId,
        subCountyId,
        wardId,
        curriculum: 'CBC',
        selfDeclaredGrades: selectedGrades,
        selfDeclaredSubjects: subjects,
      });
      setSuccessMessage('Teacher profile saved successfully.');
      onSaved?.(updated);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Unable to save profile updates. Please try again.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const showPersonal = activeSection === 'all' || activeSection === 'personal';
  const showSchool = activeSection === 'all' || activeSection === 'school';
  const showSpecializations =
    activeSection === 'all' || activeSection === 'specializations';

  return (
    <form onSubmit={handleSubmit} className="space-y-8" noValidate>
      {errorMessage ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-3 text-sm text-[var(--status-error-text)]"
        >
          {errorMessage}
        </div>
      ) : null}

      {successMessage ? (
        <div
          role="status"
          className="rounded-lg border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-4 py-3 text-sm text-[var(--status-ok-text)]"
        >
          {successMessage}
        </div>
      ) : null}

      {/* Section 1: Personal & Professional Details */}
      <section
        aria-label="Personal details"
        className={showPersonal ? 'space-y-5' : 'hidden'}
      >
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            Personal &amp; Educator Identity
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Update how your name and professional details appear on your teacher account.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="profile-display-name"
              className="block text-sm font-medium text-[var(--text-primary)]"
            >
              Display name
            </label>
            <input
              id="profile-display-name"
              name="displayName"
              type="text"
              required
              maxLength={100}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="profile-phone"
              className="block text-sm font-medium text-[var(--text-primary)]"
            >
              Phone number
            </label>
            <input
              id="profile-phone"
              name="phone"
              type="tel"
              maxLength={30}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+254 712 345 678"
              className="h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="profile-title"
              className="block text-sm font-medium text-[var(--text-primary)]"
            >
              Role / Title
            </label>
            <input
              id="profile-title"
              name="title"
              type="text"
              maxLength={50}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Senior Mathematics Teacher"
              className="h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="profile-tsc-number"
              className="block text-sm font-medium text-[var(--text-primary)]"
            >
              TSC Number (Optional)
            </label>
            <input
              id="profile-tsc-number"
              name="tscNumber"
              type="text"
              maxLength={50}
              value={tscNumber}
              onChange={(e) => setTscNumber(e.target.value)}
              placeholder="e.g. TSC-512345"
              className="h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="profile-bio"
            className="block text-sm font-medium text-[var(--text-primary)]"
          >
            Educator Bio
          </label>
          <textarea
            id="profile-bio"
            name="bio"
            rows={3}
            maxLength={1000}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Share your teaching focus, school clubs, or curriculum interests..."
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
          />
        </div>
      </section>

      {/* Section 2: School & Geography */}
      <section
        aria-label="School and location"
        className={showSchool ? 'space-y-5' : 'hidden'}
      >
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            School &amp; Administrative Location
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Link your Kenyan county, sub-county, ward, and active school institution.
          </p>
        </div>

        <GeographySelector
          value={{ countyId, subCountyId, wardId }}
          onChange={(next) => {
            setCountyId(next.countyId);
            setSubCountyId(next.subCountyId);
            setWardId(next.wardId);
          }}
          disabled={isSaving}
        />

        <SchoolCombobox
          selectedSchool={selectedSchool}
          schoolId={schoolId}
          countyId={countyId}
          onSelect={(school) => {
            setSelectedSchool(school);
            setSchoolId(school?.id ?? null);
          }}
          disabled={isSaving}
        />
      </section>

      {/* Section 3: CBC Curriculum Specializations & Form 4 Transitional Exception */}
      <section
        aria-label="CBC teaching specializations"
        className={showSpecializations ? 'space-y-6' : 'hidden'}
      >
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            CBC Grade Levels &amp; Subjects
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            ElimuPin is built around Kenya&apos;s Competency-Based Curriculum (CBC). Select
            the levels and subjects you teach.
          </p>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="profile-specialization"
            className="block text-sm font-medium text-[var(--text-primary)]"
          >
            Primary Teaching Track
          </label>
          <select
            id="profile-specialization"
            name="specialization"
            value={specialization}
            onChange={(e) =>
              setSpecialization((e.target.value as TeacherSpecializationLevel) || '')
            }
            className="h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
          >
            <option value="">Select primary level</option>
            {SPECIALIZATION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Canonical CBC Grade Selector */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-[var(--text-primary)]">
              Canonical CBC Grades (PP1–Grade 12)
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              {selectedGrades.length} selected
            </span>
          </div>

          <div
            role="group"
            aria-label="Canonical CBC grades"
            className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-7"
          >
            {CANONICAL_CBC_GRADE_OPTIONS.map((grade) => {
              const isSelected = selectedGrades.includes(grade);
              return (
                <button
                  key={grade}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => toggleGrade(grade)}
                  className={`min-h-10 rounded-lg border px-3 text-sm font-medium transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  {grade}
                </button>
              );
            })}
          </div>
        </div>

        {/* Temporary Form 4 Transitional Exception */}
        <div className="rounded-xl border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-[var(--status-warn-text)]">
                Transitional 8-4-4 Candidate Support
              </p>
              <p className="text-xs text-[var(--status-warn-text)]">
                Form 4 is temporarily supported alongside CBC until the December 2027 KCSE
                transition completes. Legacy Form 1–3 and Standard 1–8 classes are not
                supported.
              </p>
            </div>
            <span className="rounded-md border border-[var(--status-warn-border)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--status-warn-text)]">
              Temporary until 2027
            </span>
          </div>

          <div>
            <button
              type="button"
              aria-pressed={selectedGrades.includes(TRANSITIONAL_GRADE_OPTION)}
              onClick={() => toggleGrade(TRANSITIONAL_GRADE_OPTION)}
              className={`min-h-10 rounded-lg border px-4 text-sm font-semibold transition-colors cursor-pointer ${
                selectedGrades.includes(TRANSITIONAL_GRADE_OPTION)
                  ? 'border-[var(--accent-secondary)] bg-[var(--accent-secondary)] text-white'
                  : 'border-[var(--status-warn-border)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              {TRANSITIONAL_GRADE_OPTION}
            </button>
          </div>
        </div>

        {/* Subjects */}
        <div className="space-y-3">
          <label
            htmlFor="profile-subject-input"
            className="block text-sm font-medium text-[var(--text-primary)]"
          >
            Teaching Subjects (up to 20)
          </label>
          <div className="flex gap-2">
            <input
              id="profile-subject-input"
              type="text"
              maxLength={100}
              value={subjectInput}
              onChange={(e) => setSubjectInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddSubject();
                }
              }}
              placeholder="e.g. Mathematics, Integrated Science, Kiswahili"
              className="h-11 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            />
            <Button
              type="button"
              variant="secondary"
              onClick={handleAddSubject}
              disabled={subjectInput.trim().length < 2 || subjects.length >= 20}
            >
              Add Subject
            </Button>
          </div>

          {subjects.length > 0 ? (
            <ul className="flex flex-wrap gap-2" aria-label="Selected subjects">
              {subjects.map((subject) => (
                <li
                  key={subject}
                  className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-1.5 text-sm text-[var(--text-primary)]"
                >
                  <span>{subject}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${subject}`}
                    onClick={() => handleRemoveSubject(subject)}
                    className="text-xs font-bold text-[var(--text-muted)] hover:text-[var(--status-error-text)] cursor-pointer"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              No subjects added yet. Add the learning areas or subjects you teach.
            </p>
          )}
        </div>
      </section>

      <div className="flex items-center justify-end gap-3 border-t border-[var(--border-hairline)] pt-5">
        <Button type="submit" size="lg" disabled={isSaving}>
          {isSaving ? 'Saving Profile...' : 'Save Teacher Profile'}
        </Button>
      </div>
    </form>
  );
}
