'use client';

import React, { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { CurriculumTaxonomyItem } from '@/lib/api/types';

export interface DiscoveryFiltersProps {
  country?: string;
  className?: string;
}

const CANONICAL_PILLARS = [
  { code: 'past_papers', label: 'Past Papers' },
  { code: 'lesson_plans', label: 'Lesson Plans' },
  { code: 'schemes_of_work', label: 'Schemes of Work' },
  { code: 'notes_revision', label: 'Notes & Revision' },
  { code: 'school_documents', label: 'School Documents' },
  { code: 'academic_calendar', label: 'Academic Calendar' },
  { code: 'education_updates', label: 'Education Updates' },
  { code: 'teacher_resources', label: 'Teacher Resources' },
] as const;

export function DiscoveryFilters({
  country = 'ke',
  className = '',
}: DiscoveryFiltersProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Active filter values from URL
  const activePillar = searchParams.get('pillar') || '';
  const activeQuality = searchParams.get('quality') || '';
  const activeSort = searchParams.get('sort') || 'newest';
  const activeCurriculum = searchParams.get('curriculum') || '';
  const activeEducationLevel = searchParams.get('educationLevel') || '';
  const activeGrade = searchParams.get('grade') || '';
  const activePathway = searchParams.get('pathway') || '';
  const activeSubject = searchParams.get('subject') || '';
  const activeTopic = searchParams.get('topic') || '';
  const activeSubTopic = searchParams.get('subTopic') || '';

  // CBC taxonomy state fetched dynamically from API
  const [curricula, setCurricula] = useState<CurriculumTaxonomyItem[]>([]);
  const [selectedCurriculumId, setSelectedCurriculumId] = useState<string>('');
  const [educationLevels, setEducationLevels] = useState<CurriculumTaxonomyItem[]>([]);
  const [selectedLevelId, setSelectedLevelId] = useState<string>('');
  const [grades, setGrades] = useState<CurriculumTaxonomyItem[]>([]);
  const [selectedGradeId, setSelectedGradeId] = useState<string>('');
  const [pathways, setPathways] = useState<CurriculumTaxonomyItem[]>([]);
  const [selectedPathwayId, setSelectedPathwayId] = useState<string>('');
  const [subjects, setSubjects] = useState<CurriculumTaxonomyItem[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [strands, setStrands] = useState<CurriculumTaxonomyItem[]>([]);
  const [subStrands, setSubStrands] = useState<CurriculumTaxonomyItem[]>([]);
  const [isTaxonomyLoading, setIsTaxonomyLoading] = useState(false);

  // 1. Fetch Curricula for country
  useEffect(() => {
    let active = true;
    async function loadCurricula() {
      try {
        const res = await fetch(`/api/v1/curricula?country=${encodeURIComponent(country)}`);
        if (!res.ok) return;
        const json = await res.json();
        if (active && Array.isArray(json.data)) {
          setCurricula(json.data);
          // Auto-select CBC if active or default
          const defaultCbc = json.data.find(
            (c: CurriculumTaxonomyItem) =>
              c.code?.toUpperCase() === 'CBC' ||
              c.slug?.toLowerCase() === 'cbc' ||
              c.slug?.toLowerCase() === activeCurriculum.toLowerCase(),
          );
          if (defaultCbc) {
            setSelectedCurriculumId(defaultCbc.id);
          } else if (json.data.length > 0) {
            setSelectedCurriculumId(json.data[0].id);
          }
        }
      } catch {
        // Neutral fallback
      }
    }
    loadCurricula();
    return () => {
      active = false;
    };
  }, [country, activeCurriculum]);

  // 2. Fetch versions -> education levels for curriculum
  useEffect(() => {
    if (!selectedCurriculumId) return;
    let active = true;
    async function loadLevels() {
      try {
        setIsTaxonomyLoading(true);
        // First get version
        const vRes = await fetch(`/api/v1/curricula/${selectedCurriculumId}/versions`);
        if (!vRes.ok) return;
        const vJson = await vRes.json();
        const versions = vJson.data || [];
        const currentVersion = versions.find((v: any) => v.status === 'CURRENT') || versions[0];
        if (!currentVersion) return;

        // Then get education levels
        const lRes = await fetch(`/api/v1/curriculum-versions/${currentVersion.id}/levels`);
        if (!lRes.ok) return;
        const lJson = await lRes.json();
        if (active && Array.isArray(lJson.data)) {
          setEducationLevels(lJson.data);
          const matched = lJson.data.find(
            (l: CurriculumTaxonomyItem) =>
              l.code?.toLowerCase() === activeEducationLevel.toLowerCase() ||
              l.slug?.toLowerCase() === activeEducationLevel.toLowerCase(),
          );
          if (matched) {
            setSelectedLevelId(matched.id);
          }
        }
      } catch {
        // Neutral fallback
      } finally {
        if (active) setIsTaxonomyLoading(false);
      }
    }
    loadLevels();
    return () => {
      active = false;
    };
  }, [selectedCurriculumId, activeEducationLevel]);

  // 3. Fetch grades for education level
  useEffect(() => {
    if (!selectedLevelId) {
      setGrades([]);
      return;
    }
    let active = true;
    async function loadGrades() {
      try {
        const res = await fetch(`/api/v1/education-levels/${selectedLevelId}/grades`);
        if (!res.ok) return;
        const json = await res.json();
        if (active && Array.isArray(json.data)) {
          setGrades(json.data);
          const matched = json.data.find(
            (g: CurriculumTaxonomyItem) =>
              g.code?.toLowerCase() === activeGrade.toLowerCase() ||
              g.slug?.toLowerCase() === activeGrade.toLowerCase(),
          );
          if (matched) {
            setSelectedGradeId(matched.id);
          }
        }
      } catch {
        // Neutral fallback
      }
    }
    loadGrades();
    return () => {
      active = false;
    };
  }, [selectedLevelId, activeGrade]);

  // 4. Fetch pathways & subjects for grade
  useEffect(() => {
    if (!selectedGradeId) {
      setPathways([]);
      setSubjects([]);
      return;
    }
    let active = true;
    async function loadGradeData() {
      try {
        // Check pathways
        const pRes = await fetch(`/api/v1/grades/${selectedGradeId}/pathways`);
        if (pRes.ok) {
          const pJson = await pRes.json();
          if (active && Array.isArray(pJson.data)) {
            setPathways(pJson.data);
            const matchedP = pJson.data.find(
              (p: CurriculumTaxonomyItem) =>
                p.code?.toLowerCase() === activePathway.toLowerCase() ||
                p.slug?.toLowerCase() === activePathway.toLowerCase(),
            );
            if (matchedP) {
              setSelectedPathwayId(matchedP.id);
            }
          }
        }

        // Check subjects
        const sRes = await fetch(`/api/v1/grades/${selectedGradeId}/subjects`);
        if (sRes.ok) {
          const sJson = await sRes.json();
          if (active && Array.isArray(sJson.data)) {
            setSubjects(sJson.data);
            const matchedS = sJson.data.find(
              (s: CurriculumTaxonomyItem) =>
                s.code?.toLowerCase() === activeSubject.toLowerCase() ||
                s.slug?.toLowerCase() === activeSubject.toLowerCase(),
            );
            if (matchedS) {
              setSelectedSubjectId(matchedS.id);
            }
          }
        }
      } catch {
        // Neutral fallback
      }
    }
    loadGradeData();
    return () => {
      active = false;
    };
  }, [selectedGradeId, activePathway, activeSubject]);

  // 5. If pathway selected, load pathway-specific subjects
  useEffect(() => {
    if (!selectedPathwayId) return;
    let active = true;
    async function loadPathwaySubjects() {
      try {
        const res = await fetch(`/api/v1/pathways/${selectedPathwayId}/subjects`);
        if (!res.ok) return;
        const json = await res.json();
        if (active && Array.isArray(json.data) && json.data.length > 0) {
          setSubjects(json.data);
        }
      } catch {
        // Neutral fallback
      }
    }
    loadPathwaySubjects();
    return () => {
      active = false;
    };
  }, [selectedPathwayId]);

  // 6. Load topics (Strands & Sub-strands) for subject
  useEffect(() => {
    if (!selectedSubjectId) {
      setStrands([]);
      setSubStrands([]);
      return;
    }
    let active = true;
    async function loadTopics() {
      try {
        const res = await fetch(`/api/v1/subjects/${selectedSubjectId}/topics`);
        if (!res.ok) return;
        const json = await res.json();
        if (active && Array.isArray(json.data)) {
          // Strands: parentId === null
          const topLevel = json.data.filter((t: CurriculumTaxonomyItem) => !t.parentId);
          // Sub-strands: parentId !== null
          const childLevel = json.data.filter((t: CurriculumTaxonomyItem) => Boolean(t.parentId));
          setStrands(topLevel);
          setSubStrands(childLevel);
        }
      } catch {
        // Neutral fallback
      }
    }
    loadTopics();
    return () => {
      active = false;
    };
  }, [selectedSubjectId]);

  // Helper to update URL params
  const updateQueryParam = (updates: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') {
        params.delete(key);
      } else {
        params.set(key, val);
      }
    }
    // Always reset page to 1 on filter update
    params.delete('page');

    const qs = params.toString();
    router.push(`/${country}/resources${qs ? `?${qs}` : ''}`);
  };

  const handlePillarChange = (pillarCode: string) => {
    if (activePillar === pillarCode) {
      updateQueryParam({ pillar: null });
    } else {
      updateQueryParam({ pillar: pillarCode });
    }
  };

  const handleQualityChange = (quality: string) => {
    updateQueryParam({ quality: quality === 'ALL' ? null : quality });
  };

  const handleSortChange = (sort: string) => {
    updateQueryParam({ sort: sort === 'newest' ? null : sort });
  };

  const handleLevelChange = (slugOrCode: string) => {
    if (!slugOrCode) {
      setSelectedLevelId('');
      setSelectedGradeId('');
      setSelectedPathwayId('');
      setSelectedSubjectId('');
      updateQueryParam({
        educationLevel: null,
        grade: null,
        pathway: null,
        subject: null,
        topic: null,
      });
      return;
    }
    const found = educationLevels.find((l) => l.slug === slugOrCode || l.code === slugOrCode);
    if (found) setSelectedLevelId(found.id);
    updateQueryParam({
      educationLevel: slugOrCode,
      grade: null,
      pathway: null,
      subject: null,
      topic: null,
    });
  };

  const handleGradeChange = (slugOrCode: string) => {
    if (!slugOrCode) {
      setSelectedGradeId('');
      setSelectedPathwayId('');
      setSelectedSubjectId('');
      updateQueryParam({
        grade: null,
        pathway: null,
        subject: null,
        topic: null,
      });
      return;
    }
    const found = grades.find((g) => g.slug === slugOrCode || g.code === slugOrCode);
    if (found) setSelectedGradeId(found.id);
    updateQueryParam({
      grade: slugOrCode,
      pathway: null,
      subject: null,
      topic: null,
    });
  };

  const handlePathwayChange = (slugOrCode: string) => {
    if (!slugOrCode) {
      setSelectedPathwayId('');
      setSelectedSubjectId('');
      updateQueryParam({ pathway: null, subject: null, topic: null });
      return;
    }
    const found = pathways.find((p) => p.slug === slugOrCode || p.code === slugOrCode);
    if (found) setSelectedPathwayId(found.id);
    updateQueryParam({ pathway: slugOrCode, subject: null, topic: null });
  };

  const handleSubjectChange = (slugOrCode: string) => {
    if (!slugOrCode) {
      setSelectedSubjectId('');
      updateQueryParam({ subject: null, topic: null });
      return;
    }
    const found = subjects.find((s) => s.slug === slugOrCode || s.code === slugOrCode);
    if (found) setSelectedSubjectId(found.id);
    updateQueryParam({ subject: slugOrCode, topic: null });
  };

  const handleTopicChange = (slugOrCode: string) => {
    updateQueryParam({ topic: slugOrCode || null });
  };

  const handleReset = () => {
    router.push(`/${country}/resources`);
  };

  return (
    <aside
      data-testid="discovery-filters"
      aria-label="Filter resources"
      className={`flex flex-col gap-6 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-xs ${className}`.trim()}
    >
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
        <h2 className="text-sm font-bold tracking-tight text-[var(--text-primary)] uppercase">
          Filters
        </h2>
        <button
          type="button"
          onClick={handleReset}
          className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
        >
          Reset All
        </button>
      </div>

      {/* Section 1: Canonical Resource Pillars */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Resource Pillars
        </h3>
        <div className="flex flex-col gap-1">
          {CANONICAL_PILLARS.map((p) => {
            const isSelected =
              activePillar.toLowerCase() === p.code.toLowerCase() ||
              activePillar.toLowerCase() === p.code.replace(/_/g, '-').toLowerCase();
            return (
              <button
                key={p.code}
                type="button"
                onClick={() => handlePillarChange(p.code)}
                data-testid={`filter-pillar-${p.code}`}
                aria-pressed={isSelected}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  isSelected
                    ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{p.label}</span>
                {isSelected ? (
                  <span className="text-[10px] font-bold">✓</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 2: CBC Taxonomy Dynamic Hierarchy */}
      <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Kenyan Curriculum (CBC)
        </h3>

        {/* Education Level */}
        {educationLevels.length > 0 ? (
          <div className="space-y-1">
            <label
              htmlFor="filter-level-select"
              className="text-xs text-[var(--text-muted)] font-medium"
            >
              Education Level
            </label>
            <select
              id="filter-level-select"
              value={activeEducationLevel}
              onChange={(e) => handleLevelChange(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All Levels</option>
              {educationLevels.map((lvl) => (
                <option key={lvl.id} value={lvl.slug || lvl.code || lvl.id}>
                  {lvl.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {/* Grade */}
        {grades.length > 0 ? (
          <div className="space-y-1">
            <label
              htmlFor="filter-grade-select"
              className="text-xs text-[var(--text-muted)] font-medium"
            >
              Grade
            </label>
            <select
              id="filter-grade-select"
              value={activeGrade}
              onChange={(e) => handleGradeChange(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All Grades</option>
              {grades.map((g) => (
                <option key={g.id} value={g.slug || g.code || g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {/* Pathway (Senior School STEM / Social Sciences / Arts) */}
        {pathways.length > 0 ? (
          <div className="space-y-1">
            <label
              htmlFor="filter-pathway-select"
              className="text-xs text-[var(--text-muted)] font-medium"
            >
              Pathway
            </label>
            <select
              id="filter-pathway-select"
              value={activePathway}
              onChange={(e) => handlePathwayChange(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All Pathways</option>
              {pathways.map((p) => (
                <option key={p.id} value={p.slug || p.code || p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {/* Subject */}
        {subjects.length > 0 ? (
          <div className="space-y-1">
            <label
              htmlFor="filter-subject-select"
              className="text-xs text-[var(--text-muted)] font-medium"
            >
              Subject
            </label>
            <select
              id="filter-subject-select"
              value={activeSubject}
              onChange={(e) => handleSubjectChange(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All Subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.slug || s.code || s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {/* Strand (Top-level topics) */}
        {strands.length > 0 ? (
          <div className="space-y-1">
            <label
              htmlFor="filter-strand-select"
              className="text-xs text-[var(--text-muted)] font-medium"
            >
              CBC Strand
            </label>
            <select
              id="filter-strand-select"
              value={activeTopic}
              onChange={(e) => handleTopicChange(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All Strands</option>
              {strands.map((t) => (
                <option key={t.id} value={t.slug || t.code || t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {/* Sub-strand (Child topics) */}
        {subStrands.length > 0 ? (
          <div className="space-y-1">
            <label
              htmlFor="filter-substrand-select"
              className="text-xs text-[var(--text-muted)] font-medium"
            >
              CBC Sub-strand
            </label>
            <select
              id="filter-substrand-select"
              value={activeSubTopic}
              onChange={(e) => updateQueryParam({ subTopic: e.target.value || null })}
              className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All Sub-strands</option>
              {subStrands.map((t) => (
                <option key={t.id} value={t.slug || t.code || t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {isTaxonomyLoading ? (
          <p className="text-[11px] text-[var(--text-muted)] italic">
            Updating curriculum hierarchy…
          </p>
        ) : null}
      </div>

      {/* Section 3: Quality Governance */}
      <div className="space-y-2 border-t border-[var(--border-hairline)] pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Quality Level
        </h3>
        <div className="flex flex-col gap-1">
          {[
            { key: 'ALL', label: 'All Quality Tiers' },
            { key: 'VERIFIED', label: 'Verified Resources Only' },
            { key: 'PREMIUM', label: 'Premium Resources' },
            { key: 'STANDARD', label: 'Standard Community' },
          ].map((q) => {
            const isSelected =
              q.key === 'ALL' ? !activeQuality : activeQuality === q.key;
            return (
              <button
                key={q.key}
                type="button"
                onClick={() => handleQualityChange(q.key)}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  isSelected
                    ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-secondary)]'
                }`}
              >
                <span>{q.label}</span>
                {isSelected ? <span>✓</span> : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 4: Sort Order (Only applicable in catalogue browse mode) */}
      {!searchParams.get('q') ? (
        <div className="space-y-1.5 border-t border-[var(--border-hairline)] pt-4">
          <label
            htmlFor="filter-sort-select"
            className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
          >
            Sort By
          </label>
          <select
            id="filter-sort-select"
            value={activeSort}
            onChange={(e) => handleSortChange(e.target.value)}
            className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="title">Alphabetical (A–Z)</option>
          </select>
        </div>
      ) : (
        <div className="border-t border-[var(--border-hairline)] pt-3 text-[11px] text-[var(--text-muted)]">
          Ordered by PostgreSQL full-text search relevance.
        </div>
      )}
    </aside>
  );
}
