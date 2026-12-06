'use client';

import React, { useEffect, useRef, useState } from 'react';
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

/**
 * Backend catalogue/search endpoints filter CBC taxonomy strictly by code (case-insensitive)
 * or UUID. Never emit item.slug ahead of code/id.
 */
function getCanonicalTaxonomyValue(item: CurriculumTaxonomyItem): string {
  const code = typeof item.code === 'string' ? item.code.trim() : '';
  if (code.length > 0) {
    return code;
  }
  return typeof item.id === 'string' ? item.id.trim() : '';
}

function matchesTaxonomyParam(
  item: CurriculumTaxonomyItem,
  rawParam: string,
): boolean {
  const target = rawParam.trim().toLowerCase();
  if (!target) {
    return false;
  }
  if (typeof item.id === 'string' && item.id.trim().toLowerCase() === target) {
    return true;
  }
  if (typeof item.code === 'string' && item.code.trim().toLowerCase() === target) {
    return true;
  }
  return false;
}

interface CurriculumVersionItem {
  id: string;
  status?: string;
}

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

  // CBC taxonomy state fetched dynamically from API
  const [educationLevels, setEducationLevels] = useState<CurriculumTaxonomyItem[]>([]);
  const [selectedLevelId, setSelectedLevelId] = useState<string>('');
  const [grades, setGrades] = useState<CurriculumTaxonomyItem[]>([]);
  const [selectedGradeId, setSelectedGradeId] = useState<string>('');
  const [pathways, setPathways] = useState<CurriculumTaxonomyItem[]>([]);
  const [selectedPathwayId, setSelectedPathwayId] = useState<string>('');
  const [subjects, setSubjects] = useState<CurriculumTaxonomyItem[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [strands, setStrands] = useState<CurriculumTaxonomyItem[]>([]);
  const [selectedTopicId, setSelectedTopicId] = useState<string>('');
  const [isTaxonomyLoading, setIsTaxonomyLoading] = useState(false);

  // Per-instance caches to prevent redundant taxonomy calls across filter changes
  const curriculaCacheRef = useRef<Map<string, CurriculumTaxonomyItem[]>>(new Map());
  const versionCacheRef = useRef<Map<string, string>>(new Map());
  const levelsCacheRef = useRef<Map<string, CurriculumTaxonomyItem[]>>(new Map());
  const gradesCacheRef = useRef<Map<string, CurriculumTaxonomyItem[]>>(new Map());
  const pathwaysCacheRef = useRef<Map<string, CurriculumTaxonomyItem[]>>(new Map());
  const gradeSubjectsCacheRef = useRef<Map<string, CurriculumTaxonomyItem[]>>(new Map());
  const pathwaySubjectsCacheRef = useRef<Map<string, CurriculumTaxonomyItem[]>>(new Map());
  const topicsCacheRef = useRef<Map<string, CurriculumTaxonomyItem[]>>(new Map());
  const hydrationSeqRef = useRef<number>(0);

  useEffect(() => {
    let cancelled = false;
    const seq = ++hydrationSeqRef.current;
    const controller = new AbortController();

    const isStale = () => cancelled || hydrationSeqRef.current !== seq;

    async function fetchCachedList<T>(
      cache: Map<string, T[]>,
      key: string,
      url: string,
    ): Promise<T[]> {
      const cached = cache.get(key);
      if (cached) {
        return cached;
      }
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) {
        return [];
      }
      const json = await res.json();
      const rows = Array.isArray(json?.data) ? (json.data as T[]) : [];
      if (rows.length > 0 || res.ok) {
        cache.set(key, rows);
      }
      return rows;
    }

    async function getCurriculaForCountry(): Promise<CurriculumTaxonomyItem[]> {
      return fetchCachedList<CurriculumTaxonomyItem>(
        curriculaCacheRef.current,
        country,
        `/api/v1/curricula?country=${encodeURIComponent(country)}`,
      );
    }

    async function getCurrentVersionId(curriculumId: string): Promise<string | null> {
      const cached = versionCacheRef.current.get(curriculumId);
      if (cached) {
        return cached;
      }
      const res = await fetch(`/api/v1/curricula/${curriculumId}/versions`, {
        signal: controller.signal,
      });
      if (!res.ok) {
        return null;
      }
      const json = await res.json();
      const versions: CurriculumVersionItem[] = Array.isArray(json?.data) ? json.data : [];
      const currentVersion =
        versions.find((v) => v.status === 'CURRENT') || versions[0];
      if (!currentVersion?.id) {
        return null;
      }
      versionCacheRef.current.set(curriculumId, currentVersion.id);
      return currentVersion.id;
    }

    async function getLevels(versionId: string): Promise<CurriculumTaxonomyItem[]> {
      return fetchCachedList<CurriculumTaxonomyItem>(
        levelsCacheRef.current,
        versionId,
        `/api/v1/curriculum-versions/${versionId}/levels`,
      );
    }

    async function getGrades(levelId: string): Promise<CurriculumTaxonomyItem[]> {
      return fetchCachedList<CurriculumTaxonomyItem>(
        gradesCacheRef.current,
        levelId,
        `/api/v1/education-levels/${levelId}/grades`,
      );
    }

    async function getPathways(gradeId: string): Promise<CurriculumTaxonomyItem[]> {
      return fetchCachedList<CurriculumTaxonomyItem>(
        pathwaysCacheRef.current,
        gradeId,
        `/api/v1/grades/${gradeId}/pathways`,
      );
    }

    async function getGradeSubjects(gradeId: string): Promise<CurriculumTaxonomyItem[]> {
      return fetchCachedList<CurriculumTaxonomyItem>(
        gradeSubjectsCacheRef.current,
        gradeId,
        `/api/v1/grades/${gradeId}/subjects`,
      );
    }

    async function getPathwaySubjects(
      pathwayId: string,
    ): Promise<CurriculumTaxonomyItem[]> {
      return fetchCachedList<CurriculumTaxonomyItem>(
        pathwaySubjectsCacheRef.current,
        pathwayId,
        `/api/v1/pathways/${pathwayId}/subjects`,
      );
    }

    async function getTopics(subjectId: string): Promise<CurriculumTaxonomyItem[]> {
      return fetchCachedList<CurriculumTaxonomyItem>(
        topicsCacheRef.current,
        subjectId,
        `/api/v1/subjects/${subjectId}/topics`,
      );
    }

    async function hydrateTaxonomy() {
      try {
        setIsTaxonomyLoading(true);

        const curriculaList = await getCurriculaForCountry();
        if (isStale()) return;

        const chosenCurriculum =
          (activeCurriculum
            ? curriculaList.find((c) => matchesTaxonomyParam(c, activeCurriculum))
            : undefined) ||
          curriculaList.find(
            (c) =>
              c.code?.toUpperCase() === 'CBC' || c.slug?.toLowerCase() === 'cbc',
          ) ||
          curriculaList[0];

        if (!chosenCurriculum?.id) {
          if (!isStale()) {
            setEducationLevels([]);
            setSelectedLevelId('');
            setGrades([]);
            setSelectedGradeId('');
            setPathways([]);
            setSelectedPathwayId('');
            setSubjects([]);
            setSelectedSubjectId('');
            setStrands([]);
            setSelectedTopicId('');
          }
          return;
        }

        const versionId = await getCurrentVersionId(chosenCurriculum.id);
        if (isStale() || !versionId) return;

        const levelsList = await getLevels(versionId);
        if (isStale()) return;

        let nextLevelId = '';
        let nextGrades: CurriculumTaxonomyItem[] = [];
        let nextGradeId = '';
        let nextPathways: CurriculumTaxonomyItem[] = [];
        let nextPathwayId = '';
        let nextSubjects: CurriculumTaxonomyItem[] = [];
        let nextSubjectId = '';
        let nextStrands: CurriculumTaxonomyItem[] = [];
        let nextTopicId = '';

        if (activeEducationLevel) {
          // Parent educationLevel explicitly constrains valid child selections
          const matchedLevel = levelsList.find((l) =>
            matchesTaxonomyParam(l, activeEducationLevel),
          );
          if (matchedLevel) {
            nextLevelId = matchedLevel.id;
            nextGrades = await getGrades(matchedLevel.id);
            if (isStale()) return;

            if (activeGrade) {
              const matchedGrade = nextGrades.find((g) =>
                matchesTaxonomyParam(g, activeGrade),
              );
              if (matchedGrade) {
                nextGradeId = matchedGrade.id;
              }
            } else if (activePathway) {
              for (const candidateGrade of nextGrades) {
                const candidatePathways = await getPathways(candidateGrade.id);
                if (isStale()) return;
                const matchedPathway = candidatePathways.find((p) =>
                  matchesTaxonomyParam(p, activePathway),
                );
                if (matchedPathway) {
                  nextGradeId = candidateGrade.id;
                  nextPathways = candidatePathways;
                  nextPathwayId = matchedPathway.id;
                  break;
                }
              }
            } else if (activeSubject) {
              for (const candidateGrade of nextGrades) {
                const candidateSubjects = await getGradeSubjects(candidateGrade.id);
                if (isStale()) return;
                if (
                  candidateSubjects.some((s) =>
                    matchesTaxonomyParam(s, activeSubject),
                  )
                ) {
                  nextGradeId = candidateGrade.id;
                  nextSubjects = candidateSubjects;
                  break;
                }
                const candidatePathways = await getPathways(candidateGrade.id);
                if (isStale()) return;
                for (const candidatePathway of candidatePathways) {
                  const pSubjects = await getPathwaySubjects(candidatePathway.id);
                  if (isStale()) return;
                  if (pSubjects.some((s) => matchesTaxonomyParam(s, activeSubject))) {
                    nextGradeId = candidateGrade.id;
                    nextPathways = candidatePathways;
                    nextPathwayId = candidatePathway.id;
                    nextSubjects = pSubjects;
                    break;
                  }
                }
                if (nextGradeId) break;
              }
            }
          }
        } else if (activeGrade) {
          // Deep link starting at grade without educationLevel
          for (const lvl of levelsList) {
            const lvlGrades = await getGrades(lvl.id);
            if (isStale()) return;
            const matchedGrade = lvlGrades.find((g) =>
              matchesTaxonomyParam(g, activeGrade),
            );
            if (matchedGrade) {
              nextLevelId = lvl.id;
              nextGrades = lvlGrades;
              nextGradeId = matchedGrade.id;
              break;
            }
          }
        } else if (activePathway) {
          // Deep link starting at pathway without educationLevel or grade
          for (const lvl of levelsList) {
            const lvlGrades = await getGrades(lvl.id);
            if (isStale()) return;
            for (const candidateGrade of lvlGrades) {
              const candidatePathways = await getPathways(candidateGrade.id);
              if (isStale()) return;
              const matchedPathway = candidatePathways.find((p) =>
                matchesTaxonomyParam(p, activePathway),
              );
              if (matchedPathway) {
                nextLevelId = lvl.id;
                nextGrades = lvlGrades;
                nextGradeId = candidateGrade.id;
                nextPathways = candidatePathways;
                nextPathwayId = matchedPathway.id;
                break;
              }
            }
            if (nextGradeId) break;
          }
        } else if (activeSubject) {
          // Deep link starting at subject (e.g. shortcut card) without parent params
          for (const lvl of levelsList) {
            const lvlGrades = await getGrades(lvl.id);
            if (isStale()) return;
            for (const candidateGrade of lvlGrades) {
              const candidateSubjects = await getGradeSubjects(candidateGrade.id);
              if (isStale()) return;
              if (
                candidateSubjects.some((s) =>
                  matchesTaxonomyParam(s, activeSubject),
                )
              ) {
                nextLevelId = lvl.id;
                nextGrades = lvlGrades;
                nextGradeId = candidateGrade.id;
                nextSubjects = candidateSubjects;
                break;
              }
              const candidatePathways = await getPathways(candidateGrade.id);
              if (isStale()) return;
              for (const candidatePathway of candidatePathways) {
                const pSubjects = await getPathwaySubjects(candidatePathway.id);
                if (isStale()) return;
                if (pSubjects.some((s) => matchesTaxonomyParam(s, activeSubject))) {
                  nextLevelId = lvl.id;
                  nextGrades = lvlGrades;
                  nextGradeId = candidateGrade.id;
                  nextPathways = candidatePathways;
                  nextPathwayId = candidatePathway.id;
                  nextSubjects = pSubjects;
                  break;
                }
              }
              if (nextGradeId) break;
            }
            if (nextGradeId) break;
          }
        }

        // Hydrate pathways & subjects for the resolved grade
        if (nextGradeId) {
          const [loadedPathways, loadedGradeSubjects] = await Promise.all([
            nextPathways.length > 0 ? Promise.resolve(nextPathways) : getPathways(nextGradeId),
            nextSubjects.length > 0
              ? Promise.resolve(nextSubjects)
              : getGradeSubjects(nextGradeId),
          ]);
          if (isStale()) return;

          nextPathways = loadedPathways;
          nextSubjects = loadedGradeSubjects;

          if (activePathway) {
            const matchedPathway = nextPathways.find((p) =>
              matchesTaxonomyParam(p, activePathway),
            );
            if (matchedPathway) {
              nextPathwayId = matchedPathway.id;
              const pSubjects = await getPathwaySubjects(matchedPathway.id);
              if (isStale()) return;
              if (pSubjects.length > 0) {
                nextSubjects = pSubjects;
              }
            } else {
              // Explicitly incompatible pathway does not match child subject
              nextPathwayId = '';
              nextSubjects = [];
            }
          } else if (nextPathwayId) {
            const pSubjects = await getPathwaySubjects(nextPathwayId);
            if (isStale()) return;
            if (pSubjects.length > 0) {
              nextSubjects = pSubjects;
            }
          }

          if (activeSubject && (!activePathway || nextPathwayId)) {
            let matchedSubject = nextSubjects.find((s) =>
              matchesTaxonomyParam(s, activeSubject),
            );
            // If grade had pathways and activePathway wasn't given, check pathway subjects
            if (!matchedSubject && !activePathway && nextPathways.length > 0) {
              for (const p of nextPathways) {
                const pSubjects = await getPathwaySubjects(p.id);
                if (isStale()) return;
                const foundInPathway = pSubjects.find((s) =>
                  matchesTaxonomyParam(s, activeSubject),
                );
                if (foundInPathway) {
                  nextPathwayId = p.id;
                  nextSubjects = pSubjects;
                  matchedSubject = foundInPathway;
                  break;
                }
              }
            }
            if (matchedSubject) {
              nextSubjectId = matchedSubject.id;
            }
          }
        }

        // Hydrate top-level strands for resolved subject
        if (nextSubjectId) {
          const allTopics = await getTopics(nextSubjectId);
          if (isStale()) return;
          nextStrands = allTopics.filter((t) => !t.parentId);
          if (activeTopic) {
            const matchedTopic = nextStrands.find((t) =>
              matchesTaxonomyParam(t, activeTopic),
            );
            if (matchedTopic) {
              nextTopicId = matchedTopic.id;
            }
          }
        }

        if (!isStale()) {
          setEducationLevels(levelsList);
          setSelectedLevelId(nextLevelId);
          setGrades(nextGrades);
          setSelectedGradeId(nextGradeId);
          setPathways(nextPathways);
          setSelectedPathwayId(nextPathwayId);
          setSubjects(nextSubjects);
          setSelectedSubjectId(nextSubjectId);
          setStrands(nextStrands);
          setSelectedTopicId(nextTopicId);
        }
      } catch {
        // Ignore aborts and degrade neutrally on upstream errors
      } finally {
        if (!isStale()) {
          setIsTaxonomyLoading(false);
        }
      }
    }

    hydrateTaxonomy();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    country,
    activeCurriculum,
    activeEducationLevel,
    activeGrade,
    activePathway,
    activeSubject,
    activeTopic,
  ]);

  // Helper to update URL params cleanly while resetting pagination
  const updateQueryParam = (updates: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') {
        params.delete(key);
      } else {
        params.set(key, val);
      }
    }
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

  const handleLevelChange = (value: string) => {
    if (!value) {
      setSelectedLevelId('');
      setSelectedGradeId('');
      setSelectedPathwayId('');
      setSelectedSubjectId('');
      setSelectedTopicId('');
      updateQueryParam({
        educationLevel: null,
        grade: null,
        pathway: null,
        subject: null,
        topic: null,
      });
      return;
    }
    const found = educationLevels.find((l) => matchesTaxonomyParam(l, value));
    const canonicalValue = found ? getCanonicalTaxonomyValue(found) : value;
    if (found) setSelectedLevelId(found.id);
    setSelectedGradeId('');
    setSelectedPathwayId('');
    setSelectedSubjectId('');
    setSelectedTopicId('');
    updateQueryParam({
      educationLevel: canonicalValue,
      grade: null,
      pathway: null,
      subject: null,
      topic: null,
    });
  };

  const handleGradeChange = (value: string) => {
    if (!value) {
      setSelectedGradeId('');
      setSelectedPathwayId('');
      setSelectedSubjectId('');
      setSelectedTopicId('');
      updateQueryParam({
        grade: null,
        pathway: null,
        subject: null,
        topic: null,
      });
      return;
    }
    const found = grades.find((g) => matchesTaxonomyParam(g, value));
    const canonicalValue = found ? getCanonicalTaxonomyValue(found) : value;
    if (found) setSelectedGradeId(found.id);
    setSelectedPathwayId('');
    setSelectedSubjectId('');
    setSelectedTopicId('');
    updateQueryParam({
      grade: canonicalValue,
      pathway: null,
      subject: null,
      topic: null,
    });
  };

  const handlePathwayChange = (value: string) => {
    if (!value) {
      setSelectedPathwayId('');
      setSelectedSubjectId('');
      setSelectedTopicId('');
      updateQueryParam({ pathway: null, subject: null, topic: null });
      return;
    }
    const found = pathways.find((p) => matchesTaxonomyParam(p, value));
    const canonicalValue = found ? getCanonicalTaxonomyValue(found) : value;
    if (found) setSelectedPathwayId(found.id);
    setSelectedSubjectId('');
    setSelectedTopicId('');
    updateQueryParam({ pathway: canonicalValue, subject: null, topic: null });
  };

  const handleSubjectChange = (value: string) => {
    if (!value) {
      setSelectedSubjectId('');
      setSelectedTopicId('');
      updateQueryParam({ subject: null, topic: null });
      return;
    }
    const found = subjects.find((s) => matchesTaxonomyParam(s, value));
    const canonicalValue = found ? getCanonicalTaxonomyValue(found) : value;
    if (found) setSelectedSubjectId(found.id);
    setSelectedTopicId('');
    updateQueryParam({ subject: canonicalValue, topic: null });
  };

  const handleTopicChange = (value: string) => {
    if (!value) {
      setSelectedTopicId('');
      updateQueryParam({ topic: null });
      return;
    }
    const found = strands.find((t) => matchesTaxonomyParam(t, value));
    const canonicalValue = found ? getCanonicalTaxonomyValue(found) : value;
    if (found) setSelectedTopicId(found.id);
    updateQueryParam({ topic: canonicalValue });
  };

  const handleReset = () => {
    router.push(`/${country}/resources`);
  };

  const selectedLevelOption = educationLevels.find((l) => l.id === selectedLevelId);
  const levelSelectValue = selectedLevelOption
    ? getCanonicalTaxonomyValue(selectedLevelOption)
    : '';

  const selectedGradeOption = grades.find((g) => g.id === selectedGradeId);
  const gradeSelectValue = selectedGradeOption
    ? getCanonicalTaxonomyValue(selectedGradeOption)
    : '';

  const selectedPathwayOption = pathways.find((p) => p.id === selectedPathwayId);
  const pathwaySelectValue = selectedPathwayOption
    ? getCanonicalTaxonomyValue(selectedPathwayOption)
    : '';

  const selectedSubjectOption = subjects.find((s) => s.id === selectedSubjectId);
  const subjectSelectValue = selectedSubjectOption
    ? getCanonicalTaxonomyValue(selectedSubjectOption)
    : '';

  const selectedTopicOption = strands.find((t) => t.id === selectedTopicId);
  const topicSelectValue = selectedTopicOption
    ? getCanonicalTaxonomyValue(selectedTopicOption)
    : '';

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
              value={levelSelectValue}
              onChange={(e) => handleLevelChange(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All Levels</option>
              {educationLevels.map((lvl) => (
                <option key={lvl.id} value={getCanonicalTaxonomyValue(lvl)}>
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
              value={gradeSelectValue}
              onChange={(e) => handleGradeChange(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All Grades</option>
              {grades.map((g) => (
                <option key={g.id} value={getCanonicalTaxonomyValue(g)}>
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
              value={pathwaySelectValue}
              onChange={(e) => handlePathwayChange(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All Pathways</option>
              {pathways.map((p) => (
                <option key={p.id} value={getCanonicalTaxonomyValue(p)}>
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
              value={subjectSelectValue}
              onChange={(e) => handleSubjectChange(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All Subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={getCanonicalTaxonomyValue(s)}>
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
              value={topicSelectValue}
              onChange={(e) => handleTopicChange(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All Strands</option>
              {strands.map((t) => (
                <option key={t.id} value={getCanonicalTaxonomyValue(t)}>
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
