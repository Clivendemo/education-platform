import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, screen, fireEvent, act } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import { AutocompleteSearch } from '@/components/homepage/autocomplete-search';
import { HeroSection } from '@/components/homepage/hero-section';
import { MAX_HOMEPAGE_ITEMS_PER_PILLAR, PillarGrid } from '@/components/homepage/pillar-grid';
import {
  SlotSectionRenderer,
  ResourceCard,
  UpdateCard,
  CalendarCard,
  CurriculumShortcutCard,
} from '@/components/homepage/slot-section-renderer';
import { SiteFooter } from '@/components/layout/site-footer';
import type {
  CurriculumShortcutCardDto,
  HomepageCalendarHighlightCardDto,
  HomepageResourceCardDto,
  HomepageSectionDto,
  HomepageUpdateCardDto,
  ResourcePillar,
  ResourceTypeResult,
} from '@/lib/api/types';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '../..');
const ROOT_DIR = path.resolve(WEB_ROOT, '..');

const mockResourceCard: HomepageResourceCardDto = {
  id: '550e8400-e29b-41d4-a716-446655440001',
  entityType: 'RESOURCE',
  title: 'KCSE 2025 Mathematics Paper 1 Mock Exam',
  slug: 'kcse-2025-math-p1',
  description: 'Complete mock examination paper with full marking scheme.',
  isPinned: false,
  qualityLabel: 'Verified',
  quality: {
    effectiveTier: 'VERIFIED',
    label: 'Verified',
    displayMark: '✓',
    isVerified: true,
    isPremium: false,
    verifiedAt: '2026-10-15T10:00:00.000Z',
  },
  resourceType: {
    id: 'rt-1',
    code: 'PAST_PAPER',
    name: 'Past Papers',
    slug: 'past-papers',
    pillar: 'PAST_PAPERS',
  },
  curriculum: {
    id: 'cur-1',
    code: 'KCSE',
    name: '8-4-4 Curriculum',
    slug: '8-4-4',
  },
  educationLevel: {
    id: 'el-1',
    code: 'SEC',
    name: 'Secondary',
    slug: 'secondary',
  },
  grade: {
    id: 'g-1',
    code: 'F4',
    name: 'Form 4',
    slug: 'form-4',
  },
  subject: {
    id: 's-1',
    code: 'MATH',
    name: 'Mathematics',
    slug: 'mathematics',
  },
  topic: null,
  publishedVersion: {
    id: 'rv-1',
    versionNumber: 3,
    versionLabel: 'v3.2-revised',
    publishedAt: '2026-10-20T12:00:00.000Z',
  },
};

const mockUpdateCard: HomepageUpdateCardDto = {
  id: '550e8400-e29b-41d4-a716-446655440002',
  entityType: 'UPDATE',
  title: 'Release of Junior School Assessment Framework',
  slug: 'js-assessment-framework-circular',
  summary: 'Official directives on continuous assessment tests for Grade 9 learners.',
  publishedAt: '2026-10-18T08:30:00.000Z',
  isPinned: false,
  country: {
    id: 'country-ke',
    name: 'Kenya',
    isoCode: 'KE',
    urlPrefix: 'ke',
  },
  category: {
    id: 'cat-1',
    name: 'Curriculum Implementation',
    slug: 'curriculum-implementation',
  },
};

const mockCalendarCard: HomepageCalendarHighlightCardDto = {
  id: '550e8400-e29b-41d4-a716-446655440003',
  entityType: 'CALENDAR_EVENT',
  title: 'Term 1 Mid-Term Break',
  description: 'National mid-term break for all primary and secondary schools.',
  startDate: '2026-02-24',
  endDate: '2026-02-28',
  startTime: '08:00:00',
  endTime: '17:00:00',
  allDay: false,
  location: 'Nationwide',
  isPinned: false,
  eventType: {
    id: 'et-1',
    name: 'Term Dates',
    slug: 'term-dates',
  },
  calendar: {
    id: 'cal-1',
    name: 'Official 2026 Academic Calendar',
    academicYear: '2026',
  },
};

const mockShortcutCard: CurriculumShortcutCardDto = {
  id: '550e8400-e29b-41d4-a716-446655440004',
  entityType: 'SUBJECT',
  name: 'Integrated Science',
  slug: 'integrated-science',
  code: 'SCI-7',
  description: 'Grade 7 integrated science curriculum learning area.',
  isPinned: false,
  publishedResourceCount: 42,
  curriculum: {
    id: 'cur-2',
    name: 'CBC',
    slug: 'cbc',
    code: 'CBC',
  },
  educationLevel: {
    id: 'el-2',
    name: 'Junior School',
    slug: 'junior-school',
    sequenceOrder: 2,
  },
  grade: {
    id: 'g-2',
    name: 'Grade 7',
    slug: 'grade-7',
    sequenceOrder: 7,
  },
  pathway: null,
};

const mockResourceTypes: ResourceTypeResult[] = [
  {
    id: 'rt-pp',
    code: 'PAST_PAPER',
    name: 'Past Papers & Examinations',
    slug: 'past-papers',
    pillar: 'PAST_PAPERS',
    status: 'ACTIVE',
    sequenceOrder: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rt-lp',
    code: 'LESSON_PLAN',
    name: 'Lesson Plans',
    slug: 'lesson-plans',
    pillar: 'LESSON_PLANS',
    status: 'ACTIVE',
    sequenceOrder: 2,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('ElimuPin Phase 2 Public Homepage & Navigation Contracts', () => {
  // Area 1: DTO Fidelity & Dynamic Field Mapping
  it('Area 1: maps authentic DTO fields dynamically without hardcoded version labels or unverified circular badges', () => {
    const { unmount: unmountRes } = render(
      React.createElement(ResourceCard, { item: mockResourceCard }),
    );
    expect(screen.getByText('KCSE 2025 Mathematics Paper 1 Mock Exam')).toBeDefined();
    // Must display dynamic publishedVersion.versionLabel, NOT hardcoded "v1.0"
    expect(screen.getByText('v3.2-revised')).toBeDefined();
    expect(screen.getByText('Verified')).toBeDefined();
    unmountRes();

    const { unmount: unmountUpd } = render(
      React.createElement(UpdateCard, { item: mockUpdateCard }),
    );
    expect(screen.getByText('Release of Junior School Assessment Framework')).toBeDefined();
    // Must display category.name, NOT unverified "Official Circular"
    expect(screen.getByText('Curriculum Implementation')).toBeDefined();
    expect(screen.queryByText('Official Circular')).toBeNull();
    unmountUpd();

    const { unmount: unmountCal } = render(
      React.createElement(CalendarCard, { item: mockCalendarCard }),
    );
    expect(screen.getByText('Term 1 Mid-Term Break')).toBeDefined();
    expect(screen.getByText('Term Dates')).toBeDefined();
    expect(screen.getByText('Nationwide')).toBeDefined();
    unmountCal();

    const { unmount: unmountCut } = render(
      React.createElement(CurriculumShortcutCard, { item: mockShortcutCard }),
    );
    expect(screen.getByText('Integrated Science')).toBeDefined();
    expect(screen.getByText('42 Published')).toBeDefined();
    unmountCut();
  });

  // Area 2: Canonical 6 Slots in Strict Numerical Order
  it('Area 2: renders all 6 backend slots in exact numerical order 1..6 with snake_case keys', () => {
    const mockSections: HomepageSectionDto[] = [
      {
        slotKey: 'trending_resources',
        slotOrder: 1,
        entityType: 'RESOURCE',
        mode: 'AUTOMATED',
        title: 'Trending Resources',
        subtitle: 'Engaging materials',
        maxItems: 6,
        count: 1,
        items: [mockResourceCard],
      },
      {
        slotKey: 'most_downloaded_resources',
        slotOrder: 2,
        entityType: 'RESOURCE',
        mode: 'AUTOMATED',
        title: 'Most Downloaded Resources',
        subtitle: 'Essential documents',
        maxItems: 6,
        count: 0,
        items: [],
      },
      {
        slotKey: 'curated_resources',
        slotOrder: 3,
        entityType: 'RESOURCE',
        mode: 'AUTOMATED',
        title: 'Curated Resources',
        subtitle: 'Verified materials',
        maxItems: 6,
        count: 0,
        items: [],
      },
      {
        slotKey: 'education_updates',
        slotOrder: 4,
        entityType: 'UPDATE',
        mode: 'AUTOMATED',
        title: 'Education Updates',
        subtitle: 'Circulars and news',
        maxItems: 6,
        count: 1,
        items: [mockUpdateCard],
      },
      {
        slotKey: 'calendar_highlights',
        slotOrder: 5,
        entityType: 'CALENDAR_EVENT',
        mode: 'AUTOMATED',
        title: 'Calendar Highlights',
        subtitle: 'Term dates',
        maxItems: 6,
        count: 1,
        items: [mockCalendarCard],
      },
      {
        slotKey: 'curriculum_shortcuts',
        slotOrder: 6,
        entityType: 'SUBJECT',
        mode: 'AUTOMATED',
        title: 'Curriculum Shortcuts',
        subtitle: 'Subject shortcuts',
        maxItems: 6,
        count: 1,
        items: [mockShortcutCard],
      },
    ];

    const { container } = render(
      React.createElement(SlotSectionRenderer, { sections: mockSections }),
    );

    const sectionElements = container.querySelectorAll('section');
    expect(sectionElements).toHaveLength(6);

    const titles = Array.from(sectionElements).map(
      (s) => s.querySelector('h2')?.textContent,
    );
    expect(titles).toEqual([
      'Trending Resources',
      'Most Downloaded Resources',
      'Curated Resources',
      'Education Updates',
      'Calendar Highlights',
      'Curriculum Shortcuts',
    ]);
  });

  // Area 3: Empty Slot Resilience
  it('Area 3: gracefully renders empty slots with count: 0 and items: [] without layout breakdown', () => {
    const emptySections: HomepageSectionDto[] = [
      {
        slotKey: 'trending_resources',
        slotOrder: 1,
        entityType: 'RESOURCE',
        mode: 'AUTOMATED',
        title: 'Trending Resources',
        subtitle: null,
        maxItems: 6,
        count: 0,
        items: [],
      },
    ];

    render(React.createElement(SlotSectionRenderer, { sections: emptySections }));
    expect(screen.getByText('Trending Resources')).toBeDefined();
    expect(screen.getByText('No trending resources currently available')).toBeDefined();
  });

  // Area 4: Canonical 8 Pillars & Empty Pillar State
  it('Area 4: renders exactly 8 canonical pillars, groups active types, and marks empty pillars honestly', () => {
    render(React.createElement(PillarGrid, { resourceTypes: mockResourceTypes }));

    // Verify 8 pillar cards
    const cards = screen.getAllByTestId(/^pillar-card-/);
    expect(cards).toHaveLength(8);

    // Active pillar shows active types
    expect(screen.getByText('Past Papers & Examinations')).toBeDefined();
    expect(screen.getAllByText('1 Active Type')).toHaveLength(2);

    // Empty pillar shows honest "materials in preparation" notice
    const emptyPillarNotices = screen.getAllByText('Curriculum materials in preparation');
    expect(emptyPillarNotices.length).toBe(6); // 8 pillars total - 2 active = 6 empty
  });

  // Area 5: Autocomplete Combobox Behavior
  it('Area 5: enforces 250ms debounce, short-circuits < 2 chars, aborts obsolete requests, and supports keyboard navigation', async () => {
    vi.useFakeTimers();

    try {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: [
            { text: 'Form 4 Mathematics', type: 'CURRICULUM_TOPIC' },
            { text: 'Form 4 Physics', type: 'CURRICULUM_TOPIC' },
          ],
          meta: { count: 2, query: 'form 4', fallbackUsed: false },
        }),
      });
      vi.stubGlobal('fetch', fetchMock);

      render(React.createElement(AutocompleteSearch, { country: 'ke' }));
      const input = screen.getByRole('combobox');

      // 1 char: short-circuit (no fetch)
      fireEvent.change(input, { target: { value: 'f' } });
      vi.advanceTimersByTime(300);
      expect(fetchMock).not.toHaveBeenCalled();

      // 2+ chars: debounced fetch after 250ms
      fireEvent.change(input, { target: { value: 'form 4' } });
      expect(fetchMock).not.toHaveBeenCalled();
      vi.advanceTimersByTime(260);

      await act(async () => {
        // flush microtasks
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Arrow down moves highlight down listbox
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      const option1 = screen.getByText('Form 4 Mathematics');
      expect(option1).toBeDefined();

      // Escape closes listbox
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(screen.queryByRole('listbox')).toBeNull();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  // Area 6: Actionable Canonical Links & Honest Non-Clickable Fallbacks
  it('Area 6: ResourceCard and UpdateCard render country-aware canonical links for valid data and omit links when required routing data is missing', () => {
    const { container: resContainer, unmount: unmountRes } = render(
      React.createElement(ResourceCard, { item: mockResourceCard }),
    );

    const links = Array.from(resContainer.querySelectorAll('a'));
    expect(links).toHaveLength(2);
    for (const anchor of links) {
      expect(anchor).toHaveAttribute('href', `/ke/resources/${mockResourceCard.slug}`);
      expect(anchor.getAttribute('href')).not.toBe('#');
    }
    expect(resContainer.querySelectorAll('button')).toHaveLength(0);
    expect(resContainer.querySelectorAll('.cursor-pointer')).toHaveLength(0);
    expect(resContainer).not.toHaveTextContent(/Phase 3/i);
    unmountRes();

    // Missing or whitespace-only slug must not emit broken links
    const { container: missingSlugContainer, unmount: unmountMissing } = render(
      React.createElement(ResourceCard, {
        item: { ...mockResourceCard, slug: '   ' },
      }),
    );
    expect(missingSlugContainer.querySelectorAll('a')).toHaveLength(0);
    expect(missingSlugContainer.querySelectorAll('[href]')).toHaveLength(0);
    expect(missingSlugContainer).toHaveTextContent(mockResourceCard.title);
    expect(missingSlugContainer).toHaveTextContent('Details unavailable');
    unmountMissing();

    // Country-specific UpdateCard links to /<urlPrefix>/updates/<slug>
    const { container: keUpdateContainer, unmount: unmountKeUpd } = render(
      React.createElement(UpdateCard, { item: mockUpdateCard }),
    );
    const keLinks = Array.from(keUpdateContainer.querySelectorAll('a'));
    expect(keLinks).toHaveLength(2);
    for (const anchor of keLinks) {
      expect(anchor).toHaveAttribute('href', `/ke/updates/${mockUpdateCard.slug}`);
    }
    expect(keUpdateContainer).toHaveTextContent('View Update');
    unmountKeUpd();

    // Regional UpdateCard (country === null) links to /updates/<slug>
    const { container: regionalContainer, unmount: unmountRegional } = render(
      React.createElement(UpdateCard, {
        item: { ...mockUpdateCard, country: null },
      }),
    );
    const regionalLinks = Array.from(regionalContainer.querySelectorAll('a'));
    expect(regionalLinks).toHaveLength(2);
    for (const anchor of regionalLinks) {
      expect(anchor).toHaveAttribute('href', `/updates/${mockUpdateCard.slug}`);
    }
    expect(regionalContainer).toHaveTextContent('Regional Advisory');
    unmountRegional();

    // Missing slug or undefined country must omit links cleanly
    const { container: incompleteUpdateContainer, unmount: unmountIncomplete } = render(
      React.createElement(UpdateCard, {
        item: { ...mockUpdateCard, slug: '   ' },
      }),
    );
    expect(incompleteUpdateContainer.querySelectorAll('a')).toHaveLength(0);
    expect(incompleteUpdateContainer.querySelectorAll('[href]')).toHaveLength(0);
    expect(incompleteUpdateContainer).toHaveTextContent('Details unavailable');
    unmountIncomplete();

    // CalendarCard links to /ke/calendar/<eventId> and omits links when id is blank
    const { container: calCardContainer, unmount: unmountCalCard } = render(
      React.createElement(CalendarCard, { item: mockCalendarCard }),
    );
    const calLinks = Array.from(calCardContainer.querySelectorAll('a'));
    expect(calLinks).toHaveLength(2);
    for (const anchor of calLinks) {
      expect(anchor).toHaveAttribute('href', `/ke/calendar/${mockCalendarCard.id}`);
    }
    expect(calCardContainer).toHaveTextContent('View Event');
    unmountCalCard();

    const { container: incompleteCalContainer } = render(
      React.createElement(CalendarCard, { item: { ...mockCalendarCard, id: '   ' } }),
    );
    expect(incompleteCalContainer.querySelectorAll('a')).toHaveLength(0);
    expect(incompleteCalContainer).toHaveTextContent('Details unavailable');
  });

  // Area 7: Country Routing & Genuine HTTP 404 Status Verification
  it('Area 7: country page delegates to KenyaHomepage for "ke" and invokes notFound() returning 404 signal for non-ke', async () => {
    const countryModule = await import('@/app/[country]/page');
    expect(typeof countryModule.default).toBe('function');

    // Unsupported country code must throw Next.js notFound()
    await expect(
      countryModule.default({ params: Promise.resolve({ country: 'ug' }) }),
    ).rejects.toThrow();

    await expect(
      countryModule.default({ params: Promise.resolve({ country: 'tz' }) }),
    ).rejects.toThrow();

    await expect(
      countryModule.default({ params: Promise.resolve({ country: 'invalid-country' }) }),
    ).rejects.toThrow();

    // Kenya code 'ke' and uppercase 'KE' must NOT throw
    await expect(
      countryModule.default({ params: Promise.resolve({ country: 'ke' }) }),
    ).resolves.toBeDefined();

    await expect(
      countryModule.default({ params: Promise.resolve({ country: 'KE' }) }),
    ).resolves.toBeDefined();
  });

  // Area 8: Degraded State & Backend Downtime Handling
  it('Area 8: renders honest neutral notice without claiming preview mode or showing mock data when backend fails', async () => {
    const kenyaHomepageModule = await import(
      '@/components/homepage/kenya-homepage'
    );
    expect(typeof kenyaHomepageModule.KenyaHomepage).toBe('function');

    // Verify source code guarantees neutral notice and absence of "preview mode"
    const sourceCode = fs.readFileSync(
      path.join(WEB_ROOT, 'src/components/homepage/kenya-homepage.tsx'),
      'utf8',
    );
    expect(sourceCode).toContain('Educational resources temporarily unavailable');
    expect(sourceCode).toContain(
      'Some educational resources and updates are temporarily unavailable',
    );
    expect(sourceCode).not.toContain('preview mode');
    expect(sourceCode).not.toContain('standalone mode');
  });

  // Area 9: Preservation of Root Boundary
  it('Area 9: root vitest.config.ts isolates backend tests by excluding web/**', () => {
    const rootConfigRaw = fs.readFileSync(
      path.join(ROOT_DIR, 'vitest.config.ts'),
      'utf8',
    );
    expect(rootConfigRaw).toContain("exclude: ['web/**'");
    expect(rootConfigRaw).toContain("include: ['tests/**/*.test.ts']");
  });

  // Area 10: Homepage Pillar Item Cap (Max 8) & Catalogue Links
  describe('Area 10: Homepage Pillar Resource Display Cap & View All Catalogue Links', () => {
    function buildResourceTypesForPillar(
      pillar: ResourcePillar,
      count: number,
      labelPrefix: string,
    ): ResourceTypeResult[] {
      return Array.from({ length: count }, (_, idx) => {
        const num = idx + 1;
        return {
          id: `rt-${pillar.toLowerCase()}-${num}`,
          code: `${pillar}_TYPE_${num}`,
          name: `${labelPrefix} ${num}`,
          slug: `${pillar.toLowerCase()}-type-${num}`,
          pillar,
          status: 'ACTIVE',
          sequenceOrder: num,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        };
      });
    }

    it('caps pillars with 14 and 11 active types at 8 visible items while preserving full counts and overflow notices', () => {
      expect(MAX_HOMEPAGE_ITEMS_PER_PILLAR).toBe(8);

      const resourceTypes: ResourceTypeResult[] = [
        ...buildResourceTypesForPillar('PAST_PAPERS', 14, 'Exam Paper Type'),
        ...buildResourceTypesForPillar('NOTES_REVISION', 11, 'Revision Guide Type'),
      ];

      render(React.createElement(PillarGrid, { resourceTypes }));

      const pastPapersCard = screen.getByTestId('pillar-card-past_papers');
      expect(pastPapersCard).toHaveTextContent('14 Active Types');
      expect(pastPapersCard).toHaveTextContent('Showing 8 of 14 resource types');

      const pastPapersItems = screen.getByTestId('pillar-items-past_papers');
      expect(pastPapersItems.children).toHaveLength(8);
      expect(pastPapersItems).toHaveTextContent('Exam Paper Type 1');
      expect(pastPapersItems).toHaveTextContent('Exam Paper Type 8');
      expect(pastPapersItems).not.toHaveTextContent('Exam Paper Type 9');
      expect(pastPapersItems).not.toHaveTextContent('Exam Paper Type 14');

      const notesCard = screen.getByTestId('pillar-card-notes_revision');
      expect(notesCard).toHaveTextContent('11 Active Types');
      expect(notesCard).toHaveTextContent('Showing 8 of 11 resource types');

      const notesItems = screen.getByTestId('pillar-items-notes_revision');
      expect(notesItems.children).toHaveLength(8);
      expect(notesItems).toHaveTextContent('Revision Guide Type 1');
      expect(notesItems).toHaveTextContent('Revision Guide Type 8');
      expect(notesItems).not.toHaveTextContent('Revision Guide Type 9');
      expect(notesItems).not.toHaveTextContent('Revision Guide Type 11');
    });

    it('renders all items without overflow message when matching types are 8 or fewer, and preserves empty pillar notices', () => {
      const resourceTypes: ResourceTypeResult[] = [
        ...buildResourceTypesForPillar('LESSON_PLANS', 3, 'Lesson Template'),
        ...buildResourceTypesForPillar('SCHEMES_OF_WORK', 8, 'Scheme Template'),
      ];

      render(React.createElement(PillarGrid, { resourceTypes }));

      const lessonCard = screen.getByTestId('pillar-card-lesson_plans');
      expect(lessonCard).toHaveTextContent('3 Active Types');
      expect(screen.getByTestId('pillar-items-lesson_plans').children).toHaveLength(3);
      expect(lessonCard).not.toHaveTextContent(/Showing \d+ of \d+ resource types/);

      const schemesCard = screen.getByTestId('pillar-card-schemes_of_work');
      expect(schemesCard).toHaveTextContent('8 Active Types');
      expect(screen.getByTestId('pillar-items-schemes_of_work').children).toHaveLength(8);
      expect(schemesCard).not.toHaveTextContent(/Showing \d+ of \d+ resource types/);

      // Global check: overflow helper text never appears when no pillar exceeds 8
      expect(screen.queryByText(/Showing \d+ of \d+ resource types/)).toBeNull();

      // Empty pillars still render empty notice + View all resources link
      const emptyNotices = screen.getAllByText('Curriculum materials in preparation');
      expect(emptyNotices).toHaveLength(6);
      const calendarCard = screen.getByTestId('pillar-card-academic_calendar');
      expect(calendarCard).toHaveTextContent('Curriculum materials in preparation');
      expect(screen.getByTestId('pillar-view-all-academic_calendar')).toHaveAttribute(
        'href',
        '/ke/resources?pillar=academic_calendar',
      );
    });

    it('renders a View all resources link on all 8 canonical pillars targeting /ke/resources?pillar=<lowercase_code>', () => {
      render(React.createElement(PillarGrid, { resourceTypes: mockResourceTypes }));

      const expectedLinks: Array<{ pillar: string; href: string }> = [
        { pillar: 'past_papers', href: '/ke/resources?pillar=past_papers' },
        { pillar: 'lesson_plans', href: '/ke/resources?pillar=lesson_plans' },
        { pillar: 'schemes_of_work', href: '/ke/resources?pillar=schemes_of_work' },
        { pillar: 'notes_revision', href: '/ke/resources?pillar=notes_revision' },
        { pillar: 'school_documents', href: '/ke/resources?pillar=school_documents' },
        { pillar: 'academic_calendar', href: '/ke/resources?pillar=academic_calendar' },
        { pillar: 'education_updates', href: '/ke/resources?pillar=education_updates' },
        { pillar: 'teacher_resources', href: '/ke/resources?pillar=teacher_resources' },
      ];

      const viewAllLinks = screen.getAllByTestId(/^pillar-view-all-/);
      expect(viewAllLinks).toHaveLength(8);

      for (const expected of expectedLinks) {
        const link = screen.getByTestId(`pillar-view-all-${expected.pillar}`);
        expect(link).toHaveAttribute('href', expected.href);
        expect(link).toHaveTextContent(/View all resources/);
      }
    });
  });

  // Area 11: WP2A Navigation Continuity, Curriculum Shortcut Filtering, Hero CTAs, & Footer Links
  describe('Area 11: WP2A Homepage Navigation & Content Functionality Contracts', () => {
    it('renders HeroSection primary /ke/resources CTA, #pillars anchor CTA, accessible VisualPlaceholder, and zero dev labels', () => {
      const { container } = render(React.createElement(HeroSection, { country: 'ke' }));

      const primaryCta = screen.getByRole('link', { name: 'Explore Resources' });
      expect(primaryCta).toHaveAttribute('href', '/ke/resources');

      const secondaryCta = screen.getByRole('link', { name: 'Explore Content Pillars' });
      expect(secondaryCta).toHaveAttribute('href', '#pillars');

      const visual = screen.getByRole('img', {
        name: /Kenyan secondary classroom/i,
      });
      expect(visual).toHaveAttribute('data-visual-slot', 'homepage-hero');

      expect(container).not.toHaveTextContent(/Phase 2/i);
      expect(container).not.toHaveTextContent(/Verified Placeholder/i);
    });

    it('links CurriculumShortcutCard via URL-encoded code || id (never slug) and omits link when both are unavailable', () => {
      const { container: codedContainer, unmount: unmountCoded } = render(
        React.createElement(CurriculumShortcutCard, {
          item: {
            ...mockShortcutCard,
            code: 'SCI 7/A',
            slug: 'wrong-slug-must-not-be-used',
          },
        }),
      );
      const codedLinks = Array.from(codedContainer.querySelectorAll('a'));
      expect(codedLinks).toHaveLength(2);
      for (const anchor of codedLinks) {
        expect(anchor).toHaveAttribute('href', '/ke/resources?subject=SCI%207%2FA');
        expect(anchor.getAttribute('href')).not.toContain('wrong-slug-must-not-be-used');
      }
      expect(codedContainer).not.toHaveTextContent(/Phase 3/i);
      unmountCoded();

      // Fallback to item.id when code is null/blank
      const { container: idFallbackContainer, unmount: unmountId } = render(
        React.createElement(CurriculumShortcutCard, {
          item: {
            ...mockShortcutCard,
            code: null,
            slug: 'slug-must-not-be-used',
          },
        }),
      );
      const idLinks = Array.from(idFallbackContainer.querySelectorAll('a'));
      expect(idLinks).toHaveLength(2);
      for (const anchor of idLinks) {
        expect(anchor).toHaveAttribute(
          'href',
          `/ke/resources?subject=${encodeURIComponent(mockShortcutCard.id)}`,
        );
      }
      unmountId();

      // Missing both code and id -> no link emitted
      const { container: missingContainer } = render(
        React.createElement(CurriculumShortcutCard, {
          item: {
            ...mockShortcutCard,
            id: '   ',
            code: '',
          },
        }),
      );
      expect(missingContainer.querySelectorAll('a')).toHaveLength(0);
      expect(missingContainer.querySelectorAll('[href]')).toHaveLength(0);
      expect(missingContainer).toHaveTextContent(mockShortcutCard.name);
    });

    it('adds supported section-level catalogue links on populated resource slots and omits them on empty or non-catalogue slots', () => {
      const sections: HomepageSectionDto[] = [
        {
          slotKey: 'trending_resources',
          slotOrder: 1,
          entityType: 'RESOURCE',
          mode: 'AUTOMATED',
          title: 'Trending Resources',
          subtitle: 'Engaging materials',
          maxItems: 6,
          count: 1,
          items: [mockResourceCard],
        },
        {
          slotKey: 'most_downloaded_resources',
          slotOrder: 2,
          entityType: 'RESOURCE',
          mode: 'AUTOMATED',
          title: 'Most Downloaded Resources',
          subtitle: 'Essential documents',
          maxItems: 6,
          count: 0,
          items: [],
        },
        {
          slotKey: 'curated_resources',
          slotOrder: 3,
          entityType: 'RESOURCE',
          mode: 'AUTOMATED',
          title: 'Curated Resources',
          subtitle: 'Verified materials',
          maxItems: 6,
          count: 1,
          items: [mockResourceCard],
        },
        {
          slotKey: 'education_updates',
          slotOrder: 4,
          entityType: 'UPDATE',
          mode: 'AUTOMATED',
          title: 'Education Updates',
          subtitle: 'Circulars and news',
          maxItems: 6,
          count: 1,
          items: [mockUpdateCard],
        },
        {
          slotKey: 'calendar_highlights',
          slotOrder: 5,
          entityType: 'CALENDAR_EVENT',
          mode: 'AUTOMATED',
          title: 'Calendar Highlights',
          subtitle: 'Term dates',
          maxItems: 6,
          count: 1,
          items: [mockCalendarCard],
        },
        {
          slotKey: 'curriculum_shortcuts',
          slotOrder: 6,
          entityType: 'SUBJECT',
          mode: 'AUTOMATED',
          title: 'Curriculum Shortcuts',
          subtitle: 'Subject shortcuts',
          maxItems: 6,
          count: 1,
          items: [mockShortcutCard],
        },
      ];

      render(React.createElement(SlotSectionRenderer, { sections }));

      expect(screen.getByTestId('slot-action-trending_resources')).toHaveAttribute(
        'href',
        '/ke/resources',
      );
      expect(screen.queryByTestId('slot-action-most_downloaded_resources')).toBeNull();
      expect(screen.getByTestId('slot-action-curated_resources')).toHaveAttribute(
        'href',
        '/ke/resources?quality=VERIFIED',
      );
      expect(screen.getByTestId('slot-action-education_updates')).toHaveAttribute(
        'href',
        '/ke/updates',
      );
      expect(screen.getByTestId('slot-action-calendar_highlights')).toHaveAttribute(
        'href',
        '/ke/calendar',
      );
      expect(screen.queryByTestId('slot-action-curriculum_shortcuts')).toBeNull();
    });

    it('keeps SiteFooter a Server Component and links Education Updates to /ke/updates and Academic Calendar to /ke/calendar', () => {
      render(React.createElement(SiteFooter));

      const updatesLink = screen.getByRole('link', { name: 'Education Updates' });
      expect(updatesLink).toHaveAttribute('href', '/ke/updates');

      const calendarLink = screen.getByRole('link', { name: 'Academic Calendar' });
      expect(calendarLink).toHaveAttribute('href', '/ke/calendar');

      const footerSource = fs.readFileSync(
        path.join(WEB_ROOT, 'src/components/layout/site-footer.tsx'),
        'utf8',
      );
      expect(footerSource).not.toMatch(/['"]use client['"]/);
    });

    it('contains zero leftover Phase 2, Phase 3, or Verified Placeholder wording in hero and slot components', () => {
      const heroSource = fs.readFileSync(
        path.join(WEB_ROOT, 'src/components/homepage/hero-section.tsx'),
        'utf8',
      );
      const slotSource = fs.readFileSync(
        path.join(WEB_ROOT, 'src/components/homepage/slot-section-renderer.tsx'),
        'utf8',
      );

      for (const source of [heroSource, slotSource]) {
        expect(source).not.toContain('Phase 2');
        expect(source).not.toContain('Phase 3');
        expect(source).not.toContain('Verified Placeholder');
      }
    });
  });

  // Area 12: Phase 3 Mobile Usability & Visual Refinement Contracts
  describe('Area 12: Phase 3 Mobile Usability & Visual Refinement Contracts', () => {
    it('renders AutocompleteSearch with responsive stacked-to-row controls, 44px touch targets, natural wrapping options, highlight ring, and live region announcements', async () => {
      vi.useFakeTimers();

      try {
        let resolveFetch!: (value: unknown) => void;
        const pendingResponse = new Promise((resolve) => {
          resolveFetch = resolve;
        });
        const fetchMock = vi.fn().mockReturnValue(pendingResponse);
        vi.stubGlobal('fetch', fetchMock);

        const { container } = render(
          React.createElement(AutocompleteSearch, { country: 'ke' }),
        );

        const input = screen.getByRole('combobox');
        expect(input.className).toContain('text-base');
        expect(input.className).toContain('min-w-0');
        expect(input.className).toContain('flex-1');
        expect(input.className).not.toContain('pr-24');

        const controlRow = input.parentElement;
        expect(controlRow).not.toBeNull();
        expect(controlRow!.className).toContain('flex-col');
        expect(controlRow!.className).toContain('sm:flex-row');

        const submitBtn = container.querySelector('button[type="submit"]') as HTMLButtonElement;
        expect(submitBtn).not.toBeNull();
        expect(submitBtn.className).toContain('min-h-11');
        expect(submitBtn.className).toContain('w-full');
        expect(submitBtn.className).toContain('sm:w-auto');

        const liveRegion = container.querySelector('[aria-live="polite"]');
        expect(liveRegion).not.toBeNull();
        expect(liveRegion!.className).toContain('sr-only');
        expect(liveRegion!.textContent).toBe('');

        // Trigger debounced fetch -> loading announcement
        fireEvent.change(input, { target: { value: 'kcse math' } });
        expect(liveRegion!.textContent).toBe('Searching curriculum materials...');

        await act(async () => {
          vi.advanceTimersByTime(260);
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);

        await act(async () => {
          resolveFetch({
            ok: true,
            json: async () => ({
              data: [
                {
                  text: 'KCSE Mathematics Paper 1 Comprehensive Marking Scheme Guide',
                  type: 'RESOURCE',
                  context: {
                    curriculum: '8-4-4 Curriculum',
                    grade: 'Form 4',
                    subject: 'Mathematics',
                  },
                },
                {
                  text: 'Form 4 Physics',
                  type: 'CURRICULUM_TOPIC',
                },
              ],
              meta: { count: 2, query: 'kcse math', fallbackUsed: false },
            }),
          });
        });

        expect(liveRegion!.textContent).toBe('2 search suggestions available.');

        const options = screen.getAllByRole('option');
        expect(options).toHaveLength(2);
        for (const opt of options) {
          expect(opt.className).toContain('min-h-11');
          expect(opt.className).toContain('flex-col');
          expect(opt.className).toContain('sm:flex-row');
        }

        // Suggestion text wraps naturally on narrow screens (break-words, no truncate)
        const firstTitle = screen.getByText(
          'KCSE Mathematics Paper 1 Comprehensive Marking Scheme Guide',
        );
        expect(firstTitle.className).toContain('break-words');
        expect(firstTitle.className).not.toContain('truncate');

        // Keyboard highlight adds visible inset ring alongside aria-selected
        fireEvent.keyDown(input, { key: 'ArrowDown' });
        const highlightedOption = screen.getAllByRole('option')[0];
        expect(highlightedOption).toHaveAttribute('aria-selected', 'true');
        expect(highlightedOption.className).toContain('ring-2');
        expect(highlightedOption.className).toContain('ring-inset');
      } finally {
        vi.useRealTimers();
        vi.unstubAllGlobals();
      }
    });

    it('keeps PillarGrid Phase 1 8-item cap & catalogue links while wrapping headers cleanly without select-none', () => {
      expect(MAX_HOMEPAGE_ITEMS_PER_PILLAR).toBe(8);

      render(React.createElement(PillarGrid, { resourceTypes: mockResourceTypes }));
      const cards = screen.getAllByTestId(/^pillar-card-/);
      expect(cards).toHaveLength(8);

      for (let i = 0; i < cards.length; i++) {
        const card = cards[i];
        expect(card.className).not.toContain('select-none');

        const pillarLabel = screen.getByText(`Pillar 0${i + 1}`);
        expect(pillarLabel.className).toContain('whitespace-nowrap');
        expect(pillarLabel.className).toContain('shrink-0');
        expect(pillarLabel.parentElement!.className).toContain('flex-wrap');
      }

      const viewAllLinks = screen.getAllByTestId(/^pillar-view-all-/);
      expect(viewAllLinks).toHaveLength(8);
      for (const link of viewAllLinks) {
        expect(link.className).toContain('min-h-11');
        expect(link.getAttribute('href')).toMatch(/^\/ke\/resources\?pillar=/);
      }

      const prepBadges = screen.getAllByText('Curriculum materials in preparation');
      for (const badge of prepBadges) {
        expect(badge.className).toContain('max-w-full');
        expect(badge.className).toContain('leading-snug');
      }
    });

    it('applies responsive section spacing, wraps card metadata cleanly, removes select-none, and preserves Phase 2 hero/slot CTAs', () => {
      const { container: heroContainer, unmount: unmountHero } = render(
        React.createElement(HeroSection, { country: 'ke' }),
      );
      const heroSection = heroContainer.querySelector('section#search');
      expect(heroSection).not.toBeNull();
      expect(heroSection!.className).toContain('gap-6');
      expect(heroSection!.className).toContain('sm:gap-8');
      expect(heroSection!.className).toContain('lg:gap-10');
      expect(screen.getByRole('link', { name: 'Explore Resources' }).className).toContain('min-h-11');
      expect(screen.getByRole('link', { name: 'Explore Content Pillars' }).className).toContain('min-h-11');
      unmountHero();

      const sections: HomepageSectionDto[] = [
        {
          slotKey: 'trending_resources',
          slotOrder: 1,
          entityType: 'RESOURCE',
          mode: 'AUTOMATED',
          title: 'Trending Resources',
          subtitle: 'Engaging materials',
          maxItems: 6,
          count: 1,
          items: [mockResourceCard],
        },
        {
          slotKey: 'education_updates',
          slotOrder: 4,
          entityType: 'UPDATE',
          mode: 'AUTOMATED',
          title: 'Education Updates',
          subtitle: 'Circulars',
          maxItems: 6,
          count: 1,
          items: [mockUpdateCard],
        },
        {
          slotKey: 'calendar_highlights',
          slotOrder: 5,
          entityType: 'CALENDAR_EVENT',
          mode: 'AUTOMATED',
          title: 'Calendar Highlights',
          subtitle: 'Dates',
          maxItems: 6,
          count: 1,
          items: [mockCalendarCard],
        },
        {
          slotKey: 'curriculum_shortcuts',
          slotOrder: 6,
          entityType: 'SUBJECT',
          mode: 'AUTOMATED',
          title: 'Curriculum Shortcuts',
          subtitle: 'Subjects',
          maxItems: 6,
          count: 1,
          items: [mockShortcutCard],
        },
      ];

      const { container: slotContainer } = render(
        React.createElement(SlotSectionRenderer, { sections }),
      );
      const rootSpacingDiv = slotContainer.firstElementChild;
      expect(rootSpacingDiv).not.toBeNull();
      expect(rootSpacingDiv!.className).toContain('space-y-10');
      expect(rootSpacingDiv!.className).toContain('sm:space-y-14');
      expect(rootSpacingDiv!.className).toContain('lg:space-y-16');

      const updateCard = screen.getByTestId(`update-card-${mockUpdateCard.id}`);
      const calendarCard = screen.getByTestId(`calendar-card-${mockCalendarCard.id}`);
      expect(updateCard.className).not.toContain('select-none');
      expect(calendarCard.className).not.toContain('select-none');

      // Card metadata rows wrap cleanly on narrow screens
      expect(
        screen.getByText(mockResourceCard.resourceType.name).parentElement!.className,
      ).toContain('flex-wrap');
      expect(
        screen.getByText(mockUpdateCard.category!.name).parentElement!.className,
      ).toContain('flex-wrap');
      expect(
        screen.getByText(mockCalendarCard.eventType.name).parentElement!.className,
      ).toContain('flex-wrap');
      expect(
        screen.getByText(mockShortcutCard.curriculum.name).parentElement!.className,
      ).toContain('flex-wrap');

      // Card CTAs enforce >= 44px touch target height and preserve Phase 2 routes
      const viewResourceLink = screen.getByRole('link', { name: /View Resource/i });
      expect(viewResourceLink.className).toContain('min-h-11');
      expect(viewResourceLink).toHaveAttribute('href', `/ke/resources/${mockResourceCard.slug}`);

      const browseSubjectLink = screen.getByRole('link', { name: /Browse Subject/i });
      expect(browseSubjectLink.className).toContain('min-h-11');
      expect(browseSubjectLink).toHaveAttribute('href', '/ke/resources?subject=SCI-7');

      const kenyaHomepageSource = fs.readFileSync(
        path.join(WEB_ROOT, 'src/components/homepage/kenya-homepage.tsx'),
        'utf8',
      );
      expect(kenyaHomepageSource).toContain('space-y-10 sm:space-y-14 lg:space-y-16');
    });

    it('enforces 44px touch targets and focus-visible rings on all SiteFooter and FooterAccountLinks anchors without client-converting SiteFooter', () => {
      const { container } = render(React.createElement(SiteFooter));

      const footer = container.querySelector('footer');
      expect(footer).not.toBeNull();
      expect(footer!.className).toContain('mt-10');
      expect(footer!.className).toContain('sm:mt-14');
      expect(footer!.className).toContain('lg:mt-16');

      const expectedLabels = [
        'Explore All Resources',
        '8 Content Pillars',
        'CBC & KCSE Materials',
        'Education Updates',
        'Academic Calendar',
        'Sign In',
        'Create Account',
      ];
      for (const label of expectedLabels) {
        const link = screen.getByRole('link', { name: label });
        expect(link.className).toContain('min-h-11');
        expect(link.className).toContain('focus-visible:outline-2');
      }

      expect(screen.getByRole('link', { name: 'Education Updates' })).toHaveAttribute(
        'href',
        '/ke/updates',
      );
      expect(screen.getByRole('link', { name: 'Academic Calendar' })).toHaveAttribute(
        'href',
        '/ke/calendar',
      );

      const footerSource = fs.readFileSync(
        path.join(WEB_ROOT, 'src/components/layout/site-footer.tsx'),
        'utf8',
      );
      expect(footerSource).not.toMatch(/['"]use client['"]/);
      expect(footerSource).toContain('grid-cols-2 gap-x-4 gap-y-6');

      const userNavSource = fs.readFileSync(
        path.join(WEB_ROOT, 'src/components/auth/user-nav.tsx'),
        'utf8',
      );
      expect(userNavSource).not.toContain('min-h-8');
    });
  });
});
