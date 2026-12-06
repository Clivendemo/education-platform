import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  DefaultLibraryService,
  escapeLikePattern,
  ResourceVersionNotFoundError,
  ResourceVersionNotEligibleError,
} from '../../src/services/library.service.js';

describe('LibraryService Unit Tests', () => {
  let mockDb: any;
  let service: DefaultLibraryService;

  beforeEach(() => {
    mockDb = {
      select: vi.fn(),
      execute: vi.fn(),
    };
    service = new DefaultLibraryService(mockDb);
  });

  describe('Validation & Eligibility Checks', () => {
    it('throws ResourceVersionNotFoundError when resourceVersionId is not a valid UUID', async () => {
      await expect(
        service.saveResourceVersion('00000000-0000-0000-0000-000000000001', 'invalid-uuid'),
      ).rejects.toThrow(ResourceVersionNotFoundError);
    });

    it('throws ResourceVersionNotFoundError when version does not exist in database', async () => {
      const selectChain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([]),
      };
      mockDb.select.mockReturnValue(selectChain);

      await expect(
        service.saveResourceVersion(
          '00000000-0000-0000-0000-000000000001',
          '11111111-1111-1111-1111-111111111111',
        ),
      ).rejects.toThrow(ResourceVersionNotFoundError);
    });

    it('throws ResourceVersionNotEligibleError when parent resource is REJECTED', async () => {
      const selectChain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([
          {
            versionId: '11111111-1111-1111-1111-111111111111',
            versionStatus: 'PUBLISHED',
            resourceId: '22222222-2222-2222-2222-222222222222',
            resourceStatus: 'REJECTED',
          },
        ]),
      };
      mockDb.select.mockReturnValue(selectChain);

      await expect(
        service.saveResourceVersion(
          '00000000-0000-0000-0000-000000000001',
          '11111111-1111-1111-1111-111111111111',
        ),
      ).rejects.toThrow(ResourceVersionNotEligibleError);
    });

    it('throws ResourceVersionNotEligibleError when version is DRAFT', async () => {
      const selectChain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([
          {
            versionId: '11111111-1111-1111-1111-111111111111',
            versionStatus: 'DRAFT',
            resourceId: '22222222-2222-2222-2222-222222222222',
            resourceStatus: 'PUBLISHED',
            deletedAt: null,
          },
        ]),
      };
      mockDb.select.mockReturnValue(selectChain);

      await expect(
        service.saveResourceVersion(
          '00000000-0000-0000-0000-000000000001',
          '11111111-1111-1111-1111-111111111111',
        ),
      ).rejects.toThrow(ResourceVersionNotEligibleError);
    });

    it('throws ResourceVersionNotEligibleError when version is IN_REVIEW', async () => {
      const selectChain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([
          {
            versionId: '11111111-1111-1111-1111-111111111111',
            versionStatus: 'IN_REVIEW',
            resourceId: '22222222-2222-2222-2222-222222222222',
            resourceStatus: 'IN_REVIEW',
            deletedAt: null,
          },
        ]),
      };
      mockDb.select.mockReturnValue(selectChain);

      await expect(
        service.saveResourceVersion(
          '00000000-0000-0000-0000-000000000001',
          '11111111-1111-1111-1111-111111111111',
        ),
      ).rejects.toThrow(ResourceVersionNotEligibleError);
    });

    it('throws ResourceVersionNotEligibleError when version is ARCHIVED or parent is ARCHIVED', async () => {
      const selectChain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([
          {
            versionId: '11111111-1111-1111-1111-111111111111',
            versionStatus: 'PUBLISHED',
            resourceId: '22222222-2222-2222-2222-222222222222',
            resourceStatus: 'ARCHIVED',
            deletedAt: null,
          },
        ]),
      };
      mockDb.select.mockReturnValue(selectChain);

      await expect(
        service.saveResourceVersion(
          '00000000-0000-0000-0000-000000000001',
          '11111111-1111-1111-1111-111111111111',
        ),
      ).rejects.toThrow(ResourceVersionNotEligibleError);
    });
  });

  describe('Check Saved Status', () => {
    it('returns isSaved: false for invalid UUID format', async () => {
      const res = await service.isResourceVersionSaved(
        '00000000-0000-0000-0000-000000000001',
        'not-a-uuid',
      );
      expect(res.isSaved).toBe(false);
      expect(res.resourceVersionId).toBe('not-a-uuid');
      expect(mockDb.execute).not.toHaveBeenCalled();
    });

    it('returns true when resource version is present in user array', async () => {
      const selectChain = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([
          {
            savedIds: ['11111111-1111-1111-1111-111111111111'],
          },
        ]),
      };
      mockDb.select.mockReturnValue(selectChain);

      const res = await service.isResourceVersionSaved(
        '00000000-0000-0000-0000-000000000001',
        '11111111-1111-1111-1111-111111111111',
      );
      expect(res.isSaved).toBe(true);
      expect(res.resourceVersionId).toBe('11111111-1111-1111-1111-111111111111');
    });

    it('returns false when resource version is not present in user array', async () => {
      const selectChain = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([
          {
            savedIds: ['22222222-2222-2222-2222-222222222222'],
          },
        ]),
      };
      mockDb.select.mockReturnValue(selectChain);

      const res = await service.isResourceVersionSaved(
        '00000000-0000-0000-0000-000000000001',
        '11111111-1111-1111-1111-111111111111',
      );
      expect(res.isSaved).toBe(false);
    });
  });

  describe('Remove Saved Status (Idempotency)', () => {
    it('returns removed: true for invalid UUID without failing', async () => {
      const res = await service.removeResourceVersion(
        '00000000-0000-0000-0000-000000000001',
        'not-a-uuid',
      );
      expect(res.removed).toBe(true);
      expect(mockDb.execute).not.toHaveBeenCalled();
    });

    it('executes atomic array_remove query on valid UUID', async () => {
      mockDb.execute.mockResolvedValueOnce([]);
      const res = await service.removeResourceVersion(
        '00000000-0000-0000-0000-000000000001',
        '11111111-1111-1111-1111-111111111111',
      );
      expect(res.removed).toBe(true);
      expect(mockDb.execute).toHaveBeenCalled();
    });
  });

  describe('Listing Saved Resources', () => {
    it('returns empty list when user has empty savedResourceVersionIds array', async () => {
      const selectChain = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([
          {
            savedIds: [],
          },
        ]),
      };
      mockDb.select.mockReturnValue(selectChain);

      const res = await service.listSavedResources('00000000-0000-0000-0000-000000000001');
      expect(res.data).toEqual([]);
      expect(res.pagination.total).toBe(0);
      expect(res.pagination.hasMore).toBe(false);
    });

    it('returns empty list when user is not found', async () => {
      const selectChain = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([]),
      };
      mockDb.select.mockReturnValue(selectChain);

      const res = await service.listSavedResources('00000000-0000-0000-0000-000000000001');
      expect(res.data).toEqual([]);
      expect(res.pagination.total).toBe(0);
      expect(res.facets).toEqual({
        totalSaved: 0,
        pillars: [],
        subjects: [],
        grades: [],
      });
    });

    it('escapes LIKE wildcard metacharacters (\\, %, _) cleanly', () => {
      expect(escapeLikePattern('100%_test\\path')).toBe('100\\%\\_test\\\\path');
      expect(escapeLikePattern('algebra')).toBe('algebra');
    });

    it('computes canonical UUID facets before active filtering and disambiguates colliding subject names by grade', async () => {
      const subBioId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
      const subSci7Id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
      const subSci8Id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
      const grade7Id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb7';
      const grade8Id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb8';
      const ver1Id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
      const ver2Id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
      const ver3Id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';

      const capturedWhereClauses: any[] = [];
      const pgDialect = new PgDialect();

      // Call 1: user savedIds
      const userSelect = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([{ savedIds: [ver1Id, ver2Id, ver3Id] }]),
      };

      // Call 2: facetRows (includes a duplicate row for ver1Id to verify deduplication)
      const facetSelect = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        leftJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockImplementation((clause) => {
          capturedWhereClauses.push(pgDialect.sqlToQuery(clause));
          return Promise.resolve([
            {
              versionId: ver1Id,
              typePillar: 'PAST_PAPERS',
              typeName: 'Past Papers',
              subjectId: subBioId,
              subjectName: 'Biology',
              gradeId: grade8Id,
              gradeName: 'Grade 8',
            },
            // Duplicate join row for same versionId must not increment totalSaved
            {
              versionId: ver1Id,
              typePillar: 'PAST_PAPERS',
              typeName: 'Past Papers',
              subjectId: subBioId,
              subjectName: 'Biology',
              gradeId: grade8Id,
              gradeName: 'Grade 8',
            },
            {
              versionId: ver2Id,
              typePillar: 'NOTES_REVISION',
              typeName: 'Revision Notes',
              subjectId: subSci7Id,
              subjectName: 'Integrated Science',
              gradeId: grade7Id,
              gradeName: 'Grade 7',
            },
            {
              versionId: ver3Id,
              typePillar: 'LESSON_PLANS',
              typeName: 'Lesson Plans',
              subjectId: subSci8Id,
              subjectName: 'Integrated Science',
              gradeId: grade8Id,
              gradeName: 'Grade 8',
            },
          ]);
        }),
      };

      // Call 3: count query (returns 0 filtered matches to verify facets are still returned)
      const countSelect = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        leftJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockImplementation((clause) => {
          capturedWhereClauses.push(pgDialect.sqlToQuery(clause));
          return Promise.resolve([{ total: 0 }]);
        }),
      };

      mockDb.select
        .mockReturnValueOnce(userSelect)
        .mockReturnValueOnce(facetSelect)
        .mockReturnValueOnce(countSelect);

      const res = await service.listSavedResources('00000000-0000-0000-0000-000000000001', {
        page: 1,
        pageSize: 20,
        q: '100% _chemistry',
        pillar: 'notes-revision',
        subject: subBioId,
        grade: 'GRADE_8',
      });

      expect(res.data).toEqual([]);
      expect(res.pagination).toEqual({
        page: 1,
        pageSize: 20,
        total: 0,
        hasMore: false,
      });

      // Facets must be computed from the complete eligible saved library BEFORE active filters
      expect(res.facets).toEqual({
        totalSaved: 3,
        pillars: [
          { value: 'LESSON_PLANS', label: 'Lesson Plans' },
          { value: 'NOTES_REVISION', label: 'Notes & Revision' },
          { value: 'PAST_PAPERS', label: 'Past Papers' },
        ],
        subjects: [
          { value: subBioId, label: 'Biology' },
          { value: subSci7Id, label: 'Integrated Science (Grade 7)' },
          { value: subSci8Id, label: 'Integrated Science (Grade 8)' },
        ],
        grades: [
          { value: grade7Id, label: 'Grade 7' },
          { value: grade8Id, label: 'Grade 8' },
        ],
      });

      // Verify compiled WHERE clause includes normalized pillar, UUID subject, lowered grade, and escaped multi-token q
      const filterSql = capturedWhereClauses[1];
      expect(filterSql.params).toContain('NOTES_REVISION');
      expect(filterSql.params).toContain(subBioId);
      expect(filterSql.params).toContain('grade_8');
      expect(filterSql.params).toContain('%100\\%%');
      expect(filterSql.params).toContain('%\\_chemistry%');
    });

    it('rejects unknown pillar safely (1 = 0) while preserving facets across all saved resources', async () => {
      const ver1Id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
      const pgDialect = new PgDialect();
      let capturedFilterSql = '';

      const userSelect = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([{ savedIds: [ver1Id] }]),
      };
      const facetSelect = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        leftJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([
          {
            versionId: ver1Id,
            typePillar: 'PAST_PAPERS',
            typeName: 'Past Papers',
            subjectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
            subjectName: 'Biology',
            gradeId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb8',
            gradeName: 'Grade 8',
          },
        ]),
      };
      const countSelect = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        leftJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockImplementation((clause) => {
          capturedFilterSql = pgDialect.sqlToQuery(clause).sql;
          return Promise.resolve([{ total: 0 }]);
        }),
      };

      mockDb.select
        .mockReturnValueOnce(userSelect)
        .mockReturnValueOnce(facetSelect)
        .mockReturnValueOnce(countSelect);

      const res = await service.listSavedResources('00000000-0000-0000-0000-000000000001', {
        pillar: 'NON_EXISTENT_PILLAR',
      });

      expect(res.data).toEqual([]);
      expect(res.pagination.total).toBe(0);
      expect(res.facets?.totalSaved).toBe(1);
      expect(res.facets?.pillars).toEqual([{ value: 'PAST_PAPERS', label: 'Past Papers' }]);
      expect(capturedFilterSql).toContain('1 = 0');
    });

    it('returns paginated filtered results with exact total and hasMore flags across multiple pages', async () => {
      const ver1Id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
      const ver2Id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
      const res1Id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
      const subId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
      const gradeId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

      const publishedAt = new Date('2026-02-10T10:00:00.000Z');
      let capturedLimit = 0;
      let capturedOffset = -1;

      const userSelect = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([{ savedIds: [ver1Id, ver2Id] }]),
      };
      const facetSelect = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        leftJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([
          {
            versionId: ver1Id,
            typePillar: 'PAST_PAPERS',
            typeName: 'Past Papers',
            subjectId: subId,
            subjectName: 'Mathematics',
            gradeId,
            gradeName: 'Grade 10',
          },
          {
            versionId: ver2Id,
            typePillar: 'PAST_PAPERS',
            typeName: 'Past Papers',
            subjectId: subId,
            subjectName: 'Mathematics',
            gradeId,
            gradeName: 'Grade 10',
          },
        ]),
      };
      const countSelect = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        leftJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([{ total: 3 }]),
      };
      const rowsSelect = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        leftJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        limit: vi.fn().mockImplementation((val: number) => {
          capturedLimit = val;
          return rowsSelect;
        }),
        offset: vi.fn().mockImplementation((val: number) => {
          capturedOffset = val;
          return Promise.resolve([
            {
              resourceId: res1Id,
              resourceTitle: 'KCSE Mathematics Paper 2',
              resourceSlug: 'kcse-math-paper-2',
              resourceDescription: 'Algebra and calculus paper',
              resourceQualityLabel: 'VERIFIED',
              academicYear: 2026,
              term: 1,
              typeId: 'rt-1',
              typeCode: 'PAST_PAPERS',
              typeName: 'Past Papers',
              typeSlug: 'past-papers',
              typePillar: 'PAST_PAPERS',
              countryId: 'c-ke',
              countryName: 'Kenya',
              countryIsoCode: 'KE',
              countryUrlPrefix: 'ke',
              schoolId: null,
              schoolName: null,
              schoolCode: null,
              curriculumId: null,
              curriculumCode: null,
              curriculumName: null,
              curriculumVersionId: null,
              curriculumVersionName: null,
              curriculumVersionCode: null,
              curriculumVersionSlug: null,
              educationLevelId: null,
              educationLevelCode: null,
              educationLevelName: null,
              gradeId,
              gradeCode: 'GRADE_10',
              gradeName: 'Grade 10',
              pathwayId: null,
              pathwayCode: null,
              pathwayName: null,
              subjectId: subId,
              subjectCode: 'MATH',
              subjectName: 'Mathematics',
              topicId: null,
              topicCode: null,
              topicName: null,
              versionId: ver2Id,
              versionNumber: 1,
              versionLabel: 'v1.0',
              versionTitle: 'Version 1.0',
              versionPublishedAt: publishedAt,
            },
          ]);
        }),
      };
      const filesSelect = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockResolvedValue([]),
      };

      mockDb.select
        .mockReturnValueOnce(userSelect)
        .mockReturnValueOnce(facetSelect)
        .mockReturnValueOnce(countSelect)
        .mockReturnValueOnce(rowsSelect)
        .mockReturnValueOnce(filesSelect);

      const res = await service.listSavedResources('00000000-0000-0000-0000-000000000001', {
        page: 2,
        pageSize: 1,
        q: 'Mathematics',
        subject: 'MATH',
      });

      expect(capturedLimit).toBe(1);
      expect(capturedOffset).toBe(1);
      expect(res.data).toHaveLength(1);
      expect(res.data[0].publishedVersion.id).toBe(ver2Id);
      expect(res.pagination).toEqual({
        page: 2,
        pageSize: 1,
        total: 3,
        hasMore: true,
      });
    });

    it('skips count/data queries when all saved IDs are ineligible (totalSaved === 0)', async () => {
      const userSelect = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([{ savedIds: ['cccccccc-cccc-4ccc-8ccc-ccccccccccc1'] }]),
      };
      const facetSelect = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        leftJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([]),
      };

      mockDb.select
        .mockReturnValueOnce(userSelect)
        .mockReturnValueOnce(facetSelect);

      const res = await service.listSavedResources('00000000-0000-0000-0000-000000000001', {
        q: 'biology',
      });

      expect(mockDb.select).toHaveBeenCalledTimes(2);
      expect(res).toEqual({
        data: [],
        pagination: {
          page: 1,
          pageSize: 20,
          total: 0,
          hasMore: false,
        },
        facets: {
          totalSaved: 0,
          pillars: [],
          subjects: [],
          grades: [],
        },
      });
    });
  });
});
