import { eq, and, or, inArray, countDistinct, desc, asc, sql, type SQL } from 'drizzle-orm';
import { db as defaultDb } from '../db/index.js';
import {
  users,
  resources,
  resourceVersions,
  resourceFiles,
  countries,
  schools,
  curricula,
  curriculumVersions,
  educationLevels,
  grades,
  pathways,
  subjects,
  topics,
  resourceTypes,
} from '../db/schemas.js';
import {
  normalizePillar,
  type CatalogueResourceSummary,
  type CatalogueFileMetadata,
} from './catalogue.service.js';

type Database = typeof defaultDb;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LIBRARY_PILLAR_DISPLAY_NAMES: Record<string, string> = {
  PAST_PAPERS: 'Past Papers',
  LESSON_PLANS: 'Lesson Plans',
  SCHEMES_OF_WORK: 'Schemes of Work',
  NOTES_REVISION: 'Notes & Revision',
  SCHOOL_DOCUMENTS: 'School Documents',
  ACADEMIC_CALENDAR: 'Academic Calendar',
  EDUCATION_UPDATES: 'Education Updates',
  TEACHER_RESOURCES: 'Teacher Resources',
};

export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export class LibraryError extends Error {
  public statusCode: number;
  public code: string;

  constructor(message: string, statusCode = 400, code = 'LIBRARY_ERROR') {
    super(message);
    this.name = 'LibraryError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class ResourceVersionNotFoundError extends LibraryError {
  constructor(message = 'Resource version not found.') {
    super(message, 404, 'RESOURCE_VERSION_NOT_FOUND');
    this.name = 'ResourceVersionNotFoundError';
  }
}

export class ResourceVersionNotEligibleError extends LibraryError {
  constructor(
    message = 'Only published resource versions can be saved to user library.',
  ) {
    super(message, 400, 'RESOURCE_VERSION_NOT_ELIGIBLE');
    this.name = 'ResourceVersionNotEligibleError';
  }
}

export interface ListSavedResourcesParams {
  page?: number;
  pageSize?: number;
  q?: string;
  pillar?: string;
  subject?: string;
  grade?: string;
}

export interface LibraryFacetOption {
  value: string;
  label: string;
}

export interface LibraryFacets {
  totalSaved: number;
  pillars: LibraryFacetOption[];
  subjects: LibraryFacetOption[];
  grades: LibraryFacetOption[];
}

export interface ListSavedResourcesResponse {
  data: CatalogueResourceSummary[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
  };
  facets?: LibraryFacets;
}

export interface SaveResourceVersionResponse {
  saved: boolean;
  resourceVersionId: string;
  item: CatalogueResourceSummary;
}

export interface CheckSavedResponse {
  isSaved: boolean;
  resourceVersionId: string;
}

export interface RemoveResourceVersionResponse {
  removed: boolean;
  resourceVersionId: string;
}

export interface LibraryService {
  saveResourceVersion(
    userId: string,
    resourceVersionId: string,
  ): Promise<SaveResourceVersionResponse>;
  removeResourceVersion(
    userId: string,
    resourceVersionId: string,
  ): Promise<RemoveResourceVersionResponse>;
  isResourceVersionSaved(
    userId: string,
    resourceVersionId: string,
  ): Promise<CheckSavedResponse>;
  listSavedResources(
    userId: string,
    params?: ListSavedResourcesParams,
  ): Promise<ListSavedResourcesResponse>;
}

export class DefaultLibraryService implements LibraryService {
  constructor(private db: Database = defaultDb) {}

  /**
   * Saves a published resource version to the authenticated user's library.
   * Enforces:
   * 1. Valid UUID format.
   * 2. Resource version must exist.
   * 3. Resource version must have status = 'PUBLISHED'.
   * 4. Parent resource must have status = 'PUBLISHED'.
   * 5. Atomic PostgreSQL array update with deduplication.
   */
  async saveResourceVersion(
    userId: string,
    resourceVersionId: string,
  ): Promise<SaveResourceVersionResponse> {
    if (!UUID_REGEX.test(resourceVersionId)) {
      throw new ResourceVersionNotFoundError('Invalid resource version identifier.');
    }

    // 1. Verify existence & full public eligibility
    const [versionRecord] = await this.db
      .select({
        versionId: resourceVersions.id,
        versionStatus: resourceVersions.status,
        versionPublishedAt: resourceVersions.publishedAt,
        resourceId: resources.id,
        resourceStatus: resources.status,
        countryStatus: countries.status,
        resourceTypeStatus: resourceTypes.status,
      })
      .from(resourceVersions)
      .innerJoin(resources, eq(resources.id, resourceVersions.resourceId))
      .innerJoin(countries, eq(countries.id, resources.countryId))
      .innerJoin(resourceTypes, eq(resourceTypes.id, resources.resourceTypeId))
      .where(eq(resourceVersions.id, resourceVersionId));

    if (!versionRecord) {
      throw new ResourceVersionNotFoundError('Resource version not found.');
    }

    if (
      versionRecord.versionStatus !== 'PUBLISHED' ||
      versionRecord.resourceStatus !== 'PUBLISHED' ||
      versionRecord.countryStatus !== 'ACTIVE' ||
      versionRecord.resourceTypeStatus !== 'ACTIVE' ||
      !versionRecord.versionPublishedAt ||
      versionRecord.versionPublishedAt.getTime() > Date.now()
    ) {
      throw new ResourceVersionNotEligibleError(
        'Only published resource versions can be saved to user library.',
      );
    }

    // 2. Atomic array append with duplicate prevention (PostgreSQL array function)
    await this.db.execute(sql`
      UPDATE "identity"."users"
      SET "saved_resource_version_ids" = array_append("saved_resource_version_ids", ${resourceVersionId}::uuid),
          "updated_at" = NOW()
      WHERE "id" = ${userId}::uuid
        AND NOT (${resourceVersionId}::uuid = ANY("saved_resource_version_ids"))
    `);

    // 3. Project and return the saved resource version metadata
    const item = await this.projectSingleResourceVersion(resourceVersionId);
    if (!item) {
      throw new ResourceVersionNotFoundError('Saved resource version could not be projected.');
    }

    return {
      saved: true,
      resourceVersionId,
      item,
    };
  }

  /**
   * Idempotently removes a saved resource version from the user's library.
   */
  async removeResourceVersion(
    userId: string,
    resourceVersionId: string,
  ): Promise<RemoveResourceVersionResponse> {
    if (!UUID_REGEX.test(resourceVersionId)) {
      // Idempotent: return true even if format is invalid or not in library
      return {
        removed: true,
        resourceVersionId,
      };
    }

    await this.db.execute(sql`
      UPDATE "identity"."users"
      SET "saved_resource_version_ids" = array_remove("saved_resource_version_ids", ${resourceVersionId}::uuid),
          "updated_at" = NOW()
      WHERE "id" = ${userId}::uuid
    `);

    return {
      removed: true,
      resourceVersionId,
    };
  }

  /**
   * Checks whether a resource version is currently saved in the user's library.
   */
  async isResourceVersionSaved(
    userId: string,
    resourceVersionId: string,
  ): Promise<CheckSavedResponse> {
    if (!UUID_REGEX.test(resourceVersionId)) {
      return {
        isSaved: false,
        resourceVersionId,
      };
    }

    const [user] = await this.db
      .select({
        savedIds: users.savedResourceVersionIds,
      })
      .from(users)
      .where(eq(users.id, userId));

    const isSaved = Array.isArray(user?.savedIds) && user.savedIds.includes(resourceVersionId);

    return {
      isSaved,
      resourceVersionId,
    };
  }

  /**
   * Lists the user's saved published resources using the public catalogue projection.
   * Ineligible, archived, or unpublished versions are filtered out.
   */
  async listSavedResources(
    userId: string,
    params: ListSavedResourcesParams = {},
  ): Promise<ListSavedResourcesResponse> {
    const page = Math.max(1, params.page || 1);
    const pageSize = Math.min(100, Math.max(1, params.pageSize || 20));
    const offset = (page - 1) * pageSize;

    // Fetch user's saved IDs array
    const [user] = await this.db
      .select({
        savedIds: users.savedResourceVersionIds,
      })
      .from(users)
      .where(eq(users.id, userId));

    const savedIds = user?.savedIds || [];
    if (savedIds.length === 0) {
      return {
        data: [],
        pagination: {
          page,
          pageSize,
          total: 0,
          hasMore: false,
        },
        facets: {
          totalSaved: 0,
          pillars: [],
          subjects: [],
          grades: [],
        },
      };
    }

    // Authoritative eligibility conditions (user-scoped via savedIds)
    const baseConditions: SQL[] = [
      inArray(resourceVersions.id, savedIds),
      eq(resourceVersions.status, 'PUBLISHED'),
      eq(resources.status, 'PUBLISHED'),
      eq(countries.status, 'ACTIVE'),
      eq(resourceTypes.status, 'ACTIVE'),
      sql`${resourceVersions.publishedAt} IS NOT NULL AND ${resourceVersions.publishedAt} <= now()`,
    ];
    const baseWhereClause = and(...baseConditions);

    // Compute facets and unfiltered eligible total across the user's entire eligible saved library
    const facetRows = await this.db
      .select({
        versionId: resourceVersions.id,
        typePillar: resourceTypes.pillar,
        typeName: resourceTypes.name,
        subjectId: subjects.id,
        subjectName: subjects.name,
        gradeId: grades.id,
        gradeName: grades.name,
      })
      .from(resources)
      .innerJoin(resourceVersions, eq(resourceVersions.resourceId, resources.id))
      .innerJoin(countries, eq(countries.id, resources.countryId))
      .innerJoin(resourceTypes, eq(resourceTypes.id, resources.resourceTypeId))
      .leftJoin(grades, eq(grades.id, resources.gradeId))
      .leftJoin(subjects, eq(subjects.id, resources.subjectId))
      .where(baseWhereClause);

    const seenVersionIds = new Set<string>();
    const pillarMap = new Map<string, string>();
    const subjectMap = new Map<string, { name: string; gradeNames: Set<string> }>();
    const gradeMap = new Map<string, string>();

    for (const row of facetRows) {
      if (seenVersionIds.has(row.versionId)) {
        continue;
      }
      seenVersionIds.add(row.versionId);

      const rawPillar = row.typePillar?.trim();
      if (rawPillar && !pillarMap.has(rawPillar)) {
        pillarMap.set(
          rawPillar,
          LIBRARY_PILLAR_DISPLAY_NAMES[rawPillar] || row.typeName?.trim() || rawPillar,
        );
      }

      if (row.subjectId && row.subjectName?.trim()) {
        const cleanSubjectName = row.subjectName.trim();
        const existingSubject = subjectMap.get(row.subjectId);
        if (existingSubject) {
          if (row.gradeName?.trim()) {
            existingSubject.gradeNames.add(row.gradeName.trim());
          }
        } else {
          const gradeNames = new Set<string>();
          if (row.gradeName?.trim()) {
            gradeNames.add(row.gradeName.trim());
          }
          subjectMap.set(row.subjectId, {
            name: cleanSubjectName,
            gradeNames,
          });
        }
      }

      if (row.gradeId && row.gradeName?.trim() && !gradeMap.has(row.gradeId)) {
        gradeMap.set(row.gradeId, row.gradeName.trim());
      }
    }

    const totalSaved = seenVersionIds.size;

    // Detect duplicate subject names across distinct canonical subject UUIDs so labels stay unambiguous
    const subjectNameCounts = new Map<string, number>();
    for (const entry of subjectMap.values()) {
      const key = entry.name.toLowerCase();
      subjectNameCounts.set(key, (subjectNameCounts.get(key) || 0) + 1);
    }

    const facets: LibraryFacets = {
      totalSaved,
      pillars: Array.from(pillarMap.entries())
        .map(([value, label]) => ({ value, label }))
        .sort((a, b) => a.label.localeCompare(b.label, 'en')),
      subjects: Array.from(subjectMap.entries())
        .map(([value, entry]) => {
          const hasNameCollision = (subjectNameCounts.get(entry.name.toLowerCase()) || 0) > 1;
          const singleGrade =
            entry.gradeNames.size === 1 ? Array.from(entry.gradeNames)[0] : null;
          const label =
            hasNameCollision && singleGrade ? `${entry.name} (${singleGrade})` : entry.name;
          return { value, label };
        })
        .sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true })),
      grades: Array.from(gradeMap.entries())
        .map(([value, label]) => ({ value, label }))
        .sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true })),
    };

    if (totalSaved === 0) {
      return {
        data: [],
        pagination: {
          page,
          pageSize,
          total: 0,
          hasMore: false,
        },
        facets,
      };
    }

    // Build active search and filter conditions on top of authoritative eligibility conditions
    const filterConditions: SQL[] = [...baseConditions];

    if (params.pillar && params.pillar.trim().length > 0) {
      const normalizedPillar = normalizePillar(params.pillar);
      if (normalizedPillar) {
        filterConditions.push(eq(resourceTypes.pillar, normalizedPillar));
      } else {
        filterConditions.push(sql`1 = 0`);
      }
    }

    if (params.subject && params.subject.trim().length > 0) {
      const subjectInput = params.subject.trim();
      if (UUID_REGEX.test(subjectInput)) {
        filterConditions.push(eq(subjects.id, subjectInput));
      } else {
        const lowerSubject = subjectInput.toLowerCase();
        filterConditions.push(
          or(
            eq(sql`LOWER(${subjects.code})`, lowerSubject),
            eq(sql`LOWER(${subjects.name})`, lowerSubject),
          )!,
        );
      }
    }

    if (params.grade && params.grade.trim().length > 0) {
      const gradeInput = params.grade.trim();
      if (UUID_REGEX.test(gradeInput)) {
        filterConditions.push(eq(grades.id, gradeInput));
      } else {
        const lowerGrade = gradeInput.toLowerCase();
        filterConditions.push(
          or(
            eq(sql`LOWER(${grades.code})`, lowerGrade),
            eq(sql`LOWER(${grades.name})`, lowerGrade),
          )!,
        );
      }
    }

    if (params.q && params.q.trim().length > 0) {
      const tokens = params.q
        .trim()
        .replace(/\s+/g, ' ')
        .split(' ')
        .filter((t) => t.length > 0)
        .slice(0, 6);

      for (const token of tokens) {
        const pattern = `%${escapeLikePattern(token)}%`;
        filterConditions.push(
          or(
            sql`coalesce(${resources.title}, '') ILIKE ${pattern} ESCAPE '\\'`,
            sql`coalesce(${resources.description}, '') ILIKE ${pattern} ESCAPE '\\'`,
            sql`coalesce(${resourceTypes.name}, '') ILIKE ${pattern} ESCAPE '\\'`,
            sql`coalesce(${resourceTypes.pillar}, '') ILIKE ${pattern} ESCAPE '\\'`,
            sql`replace(coalesce(${resourceTypes.pillar}, ''), '_', ' ') ILIKE ${pattern} ESCAPE '\\'`,
            sql`coalesce(${subjects.name}, '') ILIKE ${pattern} ESCAPE '\\'`,
            sql`coalesce(${subjects.code}, '') ILIKE ${pattern} ESCAPE '\\'`,
            sql`coalesce(${grades.name}, '') ILIKE ${pattern} ESCAPE '\\'`,
            sql`coalesce(${grades.code}, '') ILIKE ${pattern} ESCAPE '\\'`,
            sql`coalesce(${topics.name}, '') ILIKE ${pattern} ESCAPE '\\'`,
            sql`coalesce(${curricula.name}, '') ILIKE ${pattern} ESCAPE '\\'`,
            sql`coalesce(${pathways.name}, '') ILIKE ${pattern} ESCAPE '\\'`,
            sql`coalesce(${resourceVersions.title}, '') ILIKE ${pattern} ESCAPE '\\'`,
            sql`coalesce(${resourceVersions.versionLabel}, '') ILIKE ${pattern} ESCAPE '\\'`,
          )!,
        );
      }
    }

    const whereClause = and(...filterConditions);

    // Count total matching eligible saved items using identical joins and deduplication
    const [{ total }] = await this.db
      .select({ total: countDistinct(resourceVersions.id) })
      .from(resources)
      .innerJoin(resourceVersions, eq(resourceVersions.resourceId, resources.id))
      .innerJoin(countries, eq(countries.id, resources.countryId))
      .innerJoin(resourceTypes, eq(resourceTypes.id, resources.resourceTypeId))
      .leftJoin(schools, eq(schools.id, resources.schoolId))
      .leftJoin(curricula, eq(curricula.id, resources.curriculumId))
      .leftJoin(
        curriculumVersions,
        eq(curriculumVersions.id, resources.curriculumVersionId),
      )
      .leftJoin(
        educationLevels,
        eq(educationLevels.id, resources.educationLevelId),
      )
      .leftJoin(grades, eq(grades.id, resources.gradeId))
      .leftJoin(pathways, eq(pathways.id, resources.pathwayId))
      .leftJoin(subjects, eq(subjects.id, resources.subjectId))
      .leftJoin(topics, eq(topics.id, resources.topicId))
      .where(whereClause);

    const totalCount = Number(total);
    if (totalCount === 0) {
      return {
        data: [],
        pagination: {
          page,
          pageSize,
          total: 0,
          hasMore: false,
        },
        facets,
      };
    }

    // Fetch paginated resource version rows with identical joins and deterministic order
    const rows = await this.db
      .select({
        resourceId: resources.id,
        resourceTitle: resources.title,
        resourceSlug: resources.slug,
        resourceDescription: resources.description,
        resourceQualityLabel: resources.qualityLabel,
        academicYear: resources.academicYear,
        term: resources.term,
        // Resource Type
        typeId: resourceTypes.id,
        typeCode: resourceTypes.code,
        typeName: resourceTypes.name,
        typeSlug: resourceTypes.slug,
        typePillar: resourceTypes.pillar,
        // Country
        countryId: countries.id,
        countryName: countries.name,
        countryIsoCode: countries.isoCode,
        countryUrlPrefix: countries.urlPrefix,
        // School
        schoolId: schools.id,
        schoolName: schools.name,
        schoolCode: schools.code,
        // Curriculum
        curriculumId: curricula.id,
        curriculumCode: curricula.code,
        curriculumName: curricula.name,
        // Curriculum Version
        curriculumVersionId: curriculumVersions.id,
        curriculumVersionName: curriculumVersions.versionName,
        curriculumVersionCode: curriculumVersions.versionCode,
        curriculumVersionSlug: curriculumVersions.slug,
        // Education Level
        educationLevelId: educationLevels.id,
        educationLevelCode: educationLevels.code,
        educationLevelName: educationLevels.name,
        // Grade
        gradeId: grades.id,
        gradeCode: grades.code,
        gradeName: grades.name,
        // Pathway
        pathwayId: pathways.id,
        pathwayCode: pathways.code,
        pathwayName: pathways.name,
        // Subject
        subjectId: subjects.id,
        subjectCode: subjects.code,
        subjectName: subjects.name,
        // Topic
        topicId: topics.id,
        topicCode: topics.code,
        topicName: topics.name,
        // Saved Version
        versionId: resourceVersions.id,
        versionNumber: resourceVersions.versionNumber,
        versionLabel: resourceVersions.versionLabel,
        versionTitle: resourceVersions.title,
        versionPublishedAt: resourceVersions.publishedAt,
      })
      .from(resources)
      .innerJoin(resourceVersions, eq(resourceVersions.resourceId, resources.id))
      .innerJoin(countries, eq(countries.id, resources.countryId))
      .innerJoin(resourceTypes, eq(resourceTypes.id, resources.resourceTypeId))
      .leftJoin(schools, eq(schools.id, resources.schoolId))
      .leftJoin(curricula, eq(curricula.id, resources.curriculumId))
      .leftJoin(
        curriculumVersions,
        eq(curriculumVersions.id, resources.curriculumVersionId),
      )
      .leftJoin(
        educationLevels,
        eq(educationLevels.id, resources.educationLevelId),
      )
      .leftJoin(grades, eq(grades.id, resources.gradeId))
      .leftJoin(pathways, eq(pathways.id, resources.pathwayId))
      .leftJoin(subjects, eq(subjects.id, resources.subjectId))
      .leftJoin(topics, eq(topics.id, resources.topicId))
      .where(whereClause)
      .orderBy(
        desc(resourceVersions.publishedAt),
        asc(resources.id),
        asc(resourceVersions.id),
      )
      .limit(pageSize)
      .offset(offset);

    if (rows.length === 0) {
      return {
        data: [],
        pagination: {
          page,
          pageSize,
          total: totalCount,
          hasMore: false,
        },
        facets,
      };
    }

    // Fetch AVAILABLE file summary for returned versions (zero R2 leak)
    const versionIds = rows.map((r) => r.versionId);
    const availableFiles = await this.db
      .select({
        id: resourceFiles.id,
        resourceVersionId: resourceFiles.resourceVersionId,
        originalFilename: resourceFiles.originalFilename,
        fileExtension: resourceFiles.fileExtension,
        fileType: resourceFiles.fileType,
        mimeType: resourceFiles.mimeType,
        fileSizeBytes: resourceFiles.fileSizeBytes,
        isPrimary: resourceFiles.isPrimary,
        sequenceOrder: resourceFiles.sequenceOrder,
      })
      .from(resourceFiles)
      .where(
        and(
          inArray(resourceFiles.resourceVersionId, versionIds),
          eq(resourceFiles.status, 'AVAILABLE'),
          sql`${resourceFiles.malwareScanStatus} NOT IN ('INFECTED', 'SCAN_ERROR')`,
          sql`${resourceFiles.objectKey} NOT LIKE 'quarantine/%'`,
        ),
      )
      .orderBy(desc(resourceFiles.isPrimary), asc(resourceFiles.sequenceOrder));

    const filesByVersion = new Map<string, CatalogueFileMetadata[]>();
    for (const f of availableFiles) {
      const list = filesByVersion.get(f.resourceVersionId) || [];
      list.push({
        id: f.id,
        originalFilename: f.originalFilename,
        fileExtension: f.fileExtension,
        fileType: f.fileType,
        mimeType: f.mimeType,
        fileSizeBytes: f.fileSizeBytes,
        isPrimary: f.isPrimary,
        sequenceOrder: f.sequenceOrder,
      });
      filesByVersion.set(f.resourceVersionId, list);
    }

    const items: CatalogueResourceSummary[] = rows.map((r) => {
      const vFiles = filesByVersion.get(r.versionId) || [];
      const primary = vFiles.find((f) => f.isPrimary) || vFiles[0] || null;

      return {
        id: r.resourceId,
        title: r.resourceTitle,
        slug: r.resourceSlug,
        description: r.resourceDescription,
        qualityLabel: r.resourceQualityLabel,
        resourceType: {
          id: r.typeId,
          code: r.typeCode,
          name: r.typeName,
          slug: r.typeSlug,
          pillar: r.typePillar,
        },
        country: {
          id: r.countryId,
          name: r.countryName,
          isoCode: r.countryIsoCode,
          urlPrefix: r.countryUrlPrefix,
        },
        curriculum: r.curriculumId
          ? {
              id: r.curriculumId,
              code: r.curriculumCode!,
              name: r.curriculumName!,
            }
          : null,
        curriculumVersion: r.curriculumVersionId
          ? {
              id: r.curriculumVersionId,
              versionName: r.curriculumVersionName!,
              versionCode: r.curriculumVersionCode,
              slug: r.curriculumVersionSlug!,
            }
          : null,
        educationLevel: r.educationLevelId
          ? {
              id: r.educationLevelId,
              code: r.educationLevelCode!,
              name: r.educationLevelName!,
            }
          : null,
        grade: r.gradeId
          ? {
              id: r.gradeId,
              code: r.gradeCode!,
              name: r.gradeName!,
            }
          : null,
        pathway: r.pathwayId
          ? {
              id: r.pathwayId,
              code: r.pathwayCode!,
              name: r.pathwayName!,
            }
          : null,
        subject: r.subjectId
          ? {
              id: r.subjectId,
              code: r.subjectCode!,
              name: r.subjectName!,
            }
          : null,
        topic: r.topicId
          ? {
              id: r.topicId,
              code: r.topicCode!,
              name: r.topicName!,
            }
          : null,
        school: r.schoolId
          ? {
              id: r.schoolId,
              name: r.schoolName!,
              code: r.schoolCode,
            }
          : null,
        academicYear: r.academicYear,
        term: r.term,
        publishedVersion: {
          id: r.versionId,
          versionNumber: r.versionNumber,
          versionLabel: r.versionLabel,
          title: r.versionTitle,
          publishedAt: r.versionPublishedAt?.toISOString() || '',
        },
        fileCount: vFiles.length,
        primaryFile: primary
          ? {
              id: primary.id,
              originalFilename: primary.originalFilename,
              fileExtension: primary.fileExtension,
              fileType: primary.fileType,
              mimeType: primary.mimeType,
              fileSizeBytes: primary.fileSizeBytes,
            }
          : null,
      };
    });

    return {
      data: items,
      pagination: {
        page,
        pageSize,
        total: totalCount,
        hasMore: offset + items.length < totalCount,
      },
      facets,
    };
  }

  /**
   * Projects a single resource version by ID according to public catalogue representation.
   */
  private async projectSingleResourceVersion(
    resourceVersionId: string,
  ): Promise<CatalogueResourceSummary | null> {
    const [row] = await this.db
      .select({
        resourceId: resources.id,
        resourceTitle: resources.title,
        resourceSlug: resources.slug,
        resourceDescription: resources.description,
        resourceQualityLabel: resources.qualityLabel,
        academicYear: resources.academicYear,
        term: resources.term,
        // Resource Type
        typeId: resourceTypes.id,
        typeCode: resourceTypes.code,
        typeName: resourceTypes.name,
        typeSlug: resourceTypes.slug,
        typePillar: resourceTypes.pillar,
        // Country
        countryId: countries.id,
        countryName: countries.name,
        countryIsoCode: countries.isoCode,
        countryUrlPrefix: countries.urlPrefix,
        // School
        schoolId: schools.id,
        schoolName: schools.name,
        schoolCode: schools.code,
        // Curriculum
        curriculumId: curricula.id,
        curriculumCode: curricula.code,
        curriculumName: curricula.name,
        // Curriculum Version
        curriculumVersionId: curriculumVersions.id,
        curriculumVersionName: curriculumVersions.versionName,
        curriculumVersionCode: curriculumVersions.versionCode,
        curriculumVersionSlug: curriculumVersions.slug,
        // Education Level
        educationLevelId: educationLevels.id,
        educationLevelCode: educationLevels.code,
        educationLevelName: educationLevels.name,
        // Grade
        gradeId: grades.id,
        gradeCode: grades.code,
        gradeName: grades.name,
        // Pathway
        pathwayId: pathways.id,
        pathwayCode: pathways.code,
        pathwayName: pathways.name,
        // Subject
        subjectId: subjects.id,
        subjectCode: subjects.code,
        subjectName: subjects.name,
        // Topic
        topicId: topics.id,
        topicCode: topics.code,
        topicName: topics.name,
        // Published Version
        versionId: resourceVersions.id,
        versionNumber: resourceVersions.versionNumber,
        versionLabel: resourceVersions.versionLabel,
        versionTitle: resourceVersions.title,
        versionPublishedAt: resourceVersions.publishedAt,
      })
      .from(resources)
      .innerJoin(resourceVersions, eq(resourceVersions.resourceId, resources.id))
      .innerJoin(countries, eq(countries.id, resources.countryId))
      .innerJoin(resourceTypes, eq(resourceTypes.id, resources.resourceTypeId))
      .leftJoin(schools, eq(schools.id, resources.schoolId))
      .leftJoin(curricula, eq(curricula.id, resources.curriculumId))
      .leftJoin(
        curriculumVersions,
        eq(curriculumVersions.id, resources.curriculumVersionId),
      )
      .leftJoin(
        educationLevels,
        eq(educationLevels.id, resources.educationLevelId),
      )
      .leftJoin(grades, eq(grades.id, resources.gradeId))
      .leftJoin(pathways, eq(pathways.id, resources.pathwayId))
      .leftJoin(subjects, eq(subjects.id, resources.subjectId))
      .leftJoin(topics, eq(topics.id, resources.topicId))
      .where(
        and(
          eq(resourceVersions.id, resourceVersionId),
          eq(resources.status, 'PUBLISHED'),
          eq(resourceVersions.status, 'PUBLISHED'),
          eq(countries.status, 'ACTIVE'),
          eq(resourceTypes.status, 'ACTIVE'),
          sql`${resourceVersions.publishedAt} IS NOT NULL AND ${resourceVersions.publishedAt} <= now()`,
        ),
      );

    if (!row) return null;

    const availableFiles = await this.db
      .select({
        id: resourceFiles.id,
        resourceVersionId: resourceFiles.resourceVersionId,
        originalFilename: resourceFiles.originalFilename,
        fileExtension: resourceFiles.fileExtension,
        fileType: resourceFiles.fileType,
        mimeType: resourceFiles.mimeType,
        fileSizeBytes: resourceFiles.fileSizeBytes,
        isPrimary: resourceFiles.isPrimary,
        sequenceOrder: resourceFiles.sequenceOrder,
      })
      .from(resourceFiles)
      .where(
        and(
          eq(resourceFiles.resourceVersionId, resourceVersionId),
          eq(resourceFiles.status, 'AVAILABLE'),
          sql`${resourceFiles.malwareScanStatus} NOT IN ('INFECTED', 'SCAN_ERROR')`,
          sql`${resourceFiles.objectKey} NOT LIKE 'quarantine/%'`,
        ),
      )
      .orderBy(desc(resourceFiles.isPrimary), asc(resourceFiles.sequenceOrder));

    const primary = availableFiles.find((f) => f.isPrimary) || availableFiles[0] || null;

    return {
      id: row.resourceId,
      title: row.resourceTitle,
      slug: row.resourceSlug,
      description: row.resourceDescription,
      qualityLabel: row.resourceQualityLabel,
      resourceType: {
        id: row.typeId,
        code: row.typeCode,
        name: row.typeName,
        slug: row.typeSlug,
        pillar: row.typePillar,
      },
      country: {
        id: row.countryId,
        name: row.countryName,
        isoCode: row.countryIsoCode,
        urlPrefix: row.countryUrlPrefix,
      },
      curriculum: row.curriculumId
        ? {
            id: row.curriculumId,
            code: row.curriculumCode!,
            name: row.curriculumName!,
          }
        : null,
      curriculumVersion: row.curriculumVersionId
        ? {
            id: row.curriculumVersionId,
            versionName: row.curriculumVersionName!,
            versionCode: row.curriculumVersionCode,
            slug: row.curriculumVersionSlug!,
          }
        : null,
      educationLevel: row.educationLevelId
        ? {
            id: row.educationLevelId,
            code: row.educationLevelCode!,
            name: row.educationLevelName!,
          }
        : null,
      grade: row.gradeId
        ? {
            id: row.gradeId,
            code: row.gradeCode!,
            name: row.gradeName!,
          }
        : null,
      pathway: row.pathwayId
        ? {
            id: row.pathwayId,
            code: row.pathwayCode!,
            name: row.pathwayName!,
          }
        : null,
      subject: row.subjectId
        ? {
            id: row.subjectId,
            code: row.subjectCode!,
            name: row.subjectName!,
          }
        : null,
      topic: row.topicId
        ? {
            id: row.topicId,
            code: row.topicCode!,
            name: row.topicName!,
          }
        : null,
      school: row.schoolId
        ? {
            id: row.schoolId,
            name: row.schoolName!,
            code: row.schoolCode,
          }
        : null,
      academicYear: row.academicYear,
      term: row.term,
      publishedVersion: {
        id: row.versionId,
        versionNumber: row.versionNumber,
        versionLabel: row.versionLabel,
        title: row.versionTitle,
        publishedAt: row.versionPublishedAt?.toISOString() || '',
      },
      fileCount: availableFiles.length,
      primaryFile: primary
        ? {
            id: primary.id,
            originalFilename: primary.originalFilename,
            fileExtension: primary.fileExtension,
            fileType: primary.fileType,
            mimeType: primary.mimeType,
            fileSizeBytes: primary.fileSizeBytes,
          }
        : null,
    };
  }
}

export const defaultLibraryService = new DefaultLibraryService();
