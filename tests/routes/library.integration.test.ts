import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { inArray, eq } from 'drizzle-orm';
import { buildApp } from '../../src/app.js';
import { enableTestCsrfAutoInject } from '../helpers/build-test-app.js';
import { db } from '../../src/db/index.js';
import Fastify from 'fastify';
import fastifyCookie from '@fastify/cookie';
import {
  users,
  countries,
  curricula,
  curriculumVersions,
  educationLevels,
  grades,
  subjects,
  topics,
  resourceTypes,
  resources,
  resourceVersions,
} from '../../src/db/schemas.js';
import { libraryRoutes } from '../../src/routes/api/v1/library.js';
import type { LibraryService } from '../../src/services/library.service.js';
import type { AuthService } from '../../src/services/auth.service.js';
import {
  defaultAuthService,
  SESSION_COOKIE_NAME,
} from '../../src/services/auth.service.js';
import { isTestDatabaseAvailable } from '../helpers/db-availability.js';
import { withDbRetry } from '../helpers/db-retry.js';

const isDbAvailable = isTestDatabaseAvailable();

describe.skipIf(!isDbAvailable)('User Library HTTP Route Integration Tests', () => {
  const app = enableTestCsrfAutoInject(buildApp());
  const authService = defaultAuthService;

  let testCountryId: string;
  let testTypeId: string;

  let publishedResourceId: string;
  let publishedVersionId: string;

  let draftResourceId: string;
  let draftVersionId: string;

  let userACookie: string;
  let userAId: string;

  let userBCookie: string;
  let userBId: string;

  const createdUserIds: string[] = [];
  const createdResourceIds: string[] = [];
  const createdCountryIds: string[] = [];

  beforeAll(async () => {
    // 1. Fetch existing active country or create collision-safe country
    const [existingCountry] = await withDbRetry(async () =>
      db.select().from(countries).where(eq(countries.status, 'ACTIVE')).limit(1),
    );
    if (existingCountry) {
      testCountryId = existingCountry.id;
    } else {
      const existingIsoCodes = await withDbRetry(async () =>
        db.select({ isoCode: countries.isoCode }).from(countries),
      );
      const usedSet = new Set(existingIsoCodes.map((c) => c.isoCode.toUpperCase()));
      let isoCode = 'ZZZ';
      for (let i = 0; i < 26; i++) {
        const candidate = `Z${String.fromCharCode(65 + i)}Z`;
        if (!usedSet.has(candidate)) {
          isoCode = candidate;
          break;
        }
      }
      const [country] = await withDbRetry(async () =>
        db
          .insert(countries)
          .values({
            name: `Route Lib Country ${Date.now()}`,
            isoCode,
            urlPrefix: `rl${Date.now().toString().slice(-6)}`,
            status: 'ACTIVE',
          })
          .returning(),
      );
      testCountryId = country.id;
      createdCountryIds.push(country.id);
    }

    // 2. Fetch or create resource type
    const [existingType] = await withDbRetry(async () =>
      db.select().from(resourceTypes).limit(1),
    );
    if (existingType) {
      testTypeId = existingType.id;
    } else {
      const [newType] = await withDbRetry(async () =>
        db
          .insert(resourceTypes)
          .values({
            code: `RLIB_${Date.now()}`,
            name: 'Route Lib Type',
            slug: `rlib-${Date.now()}`,
            pillar: 'CORE',
            sequenceOrder: 1,
            status: 'ACTIVE',
          })
          .returning(),
      );
      testTypeId = newType.id;
    }

    // 3. Create published resource and published version
    const [pubRes] = await withDbRetry(async () =>
      db
        .insert(resources)
        .values({
          countryId: testCountryId,
          resourceTypeId: testTypeId,
          title: `Route Published Resource ${Date.now()}`,
          slug: `route-pub-${Date.now()}`,
          status: 'PUBLISHED',
          qualityLabel: 'VERIFIED',
        })
        .returning(),
    );
    publishedResourceId = pubRes.id;
    createdResourceIds.push(pubRes.id);

    const [pubVer] = await withDbRetry(async () =>
      db
        .insert(resourceVersions)
        .values({
          resourceId: publishedResourceId,
          versionNumber: 1,
          versionLabel: 'v1.0.0',
          title: 'Version 1.0.0',
          status: 'PUBLISHED',
          publishedAt: new Date(),
        })
        .returning(),
    );
    publishedVersionId = pubVer.id;

    // 4. Create draft resource and draft version
    const [dRes] = await withDbRetry(async () =>
      db
        .insert(resources)
        .values({
          countryId: testCountryId,
          resourceTypeId: testTypeId,
          title: `Route Draft Resource ${Date.now()}`,
          slug: `route-draft-${Date.now()}`,
          status: 'DRAFT',
          qualityLabel: 'STANDARD',
        })
        .returning(),
    );
    draftResourceId = dRes.id;
    createdResourceIds.push(dRes.id);

    const [dVer] = await withDbRetry(async () =>
      db
        .insert(resourceVersions)
        .values({
          resourceId: draftResourceId,
          versionNumber: 1,
          versionLabel: 'v0.1.0',
          title: 'Draft Version',
          status: 'DRAFT',
        })
        .returning(),
    );
    draftVersionId = dVer.id;

    // 5. Register User A and User B
    const regA = await withDbRetry(() =>
      authService.register({
        email: `route-user-a-${Date.now()}@example.com`,
        password: 'Password123!',
        displayName: 'Route User A',
      }),
    );
    userAId = regA.user.id;
    createdUserIds.push(userAId);
    userACookie = `${SESSION_COOKIE_NAME}=${regA.sessionToken}`;

    const regB = await withDbRetry(() =>
      authService.register({
        email: `route-user-b-${Date.now()}@example.com`,
        password: 'Password123!',
        displayName: 'Route User B',
      }),
    );
    userBId = regB.user.id;
    createdUserIds.push(userBId);
    userBCookie = `${SESSION_COOKIE_NAME}=${regB.sessionToken}`;
  }, 180000);

  afterAll(async () => {
    try {
      if (createdUserIds.length > 0) {
        await withDbRetry(() =>
          db.delete(users).where(inArray(users.id, createdUserIds)),
        ).catch(() => {});
      }
      if (createdResourceIds.length > 0) {
        await withDbRetry(() =>
          db.delete(resources).where(inArray(resources.id, createdResourceIds)),
        ).catch(() => {});
      }
      if (createdCountryIds.length > 0) {
        await withDbRetry(() =>
          db.delete(countries).where(inArray(countries.id, createdCountryIds)),
        ).catch(() => {});
      }
    } catch {
      // Ignore cleanup
    }
  });

  describe('1. Unauthenticated Requests (401 UNAUTHENTICATED)', () => {
    it('returns 401 when saving without session cookie', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/library/resources/${publishedVersionId}`,
      });
      expect(res.statusCode).toBe(401);
      const body = JSON.parse(res.body);
      expect(body.error.code).toBe('UNAUTHENTICATED');
    });

    it('returns 401 when removing without session cookie', async () => {
      const res = await app.inject({
        method: 'DELETE',
        url: `/api/v1/library/resources/${publishedVersionId}`,
      });
      expect(res.statusCode).toBe(401);
      const body = JSON.parse(res.body);
      expect(body.error.code).toBe('UNAUTHENTICATED');
    });

    it('returns 401 when checking saved status without session cookie', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/library/resources/${publishedVersionId}`,
      });
      expect(res.statusCode).toBe(401);
      const body = JSON.parse(res.body);
      expect(body.error.code).toBe('UNAUTHENTICATED');
    });

    it('returns 401 when listing library without session cookie', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources',
      });
      expect(res.statusCode).toBe(401);
      const body = JSON.parse(res.body);
      expect(body.error.code).toBe('UNAUTHENTICATED');
    });
  });

  describe('2. Parameter Validation (400 BAD_REQUEST)', () => {
    it('returns 400 when resourceVersionId is not a valid UUID', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/library/resources/invalid-uuid-format',
        headers: { cookie: userACookie },
      });
      expect(res.statusCode).toBe(400);
      const body = JSON.parse(res.body);
      expect(body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('3. Eligibility & Error Handling', () => {
    it('returns 400 RESOURCE_VERSION_NOT_ELIGIBLE when attempting to save a DRAFT version', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/library/resources/${draftVersionId}`,
        headers: { cookie: userACookie },
      });
      expect(res.statusCode).toBe(400);
      const body = JSON.parse(res.body);
      expect(body.error.code).toBe('RESOURCE_VERSION_NOT_ELIGIBLE');
    });

    it('returns 404 RESOURCE_VERSION_NOT_FOUND when version does not exist', async () => {
      const nonExistent = '88888888-8888-4888-a888-888888888888';
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/library/resources/${nonExistent}`,
        headers: { cookie: userACookie },
      });
      expect(res.statusCode).toBe(404);
      const body = JSON.parse(res.body);
      expect(body.error.code).toBe('RESOURCE_VERSION_NOT_FOUND');
    });
  });

  describe('4. Full Lifecycle & User Isolation', () => {
    it('saves a published version to User A library', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/library/resources/${publishedVersionId}`,
        headers: { cookie: userACookie },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.data.saved).toBe(true);
      expect(body.data.resourceVersionId).toBe(publishedVersionId);
      expect(body.data.item.id).toBe(publishedResourceId);
    });

    it('verifies that GET /library/resources/:id indicates isSaved = true for User A', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/library/resources/${publishedVersionId}`,
        headers: { cookie: userACookie },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.data.isSaved).toBe(true);
      expect(body.data.resourceVersionId).toBe(publishedVersionId);
    });

    it('enforces User Isolation: User B sees isSaved = false and empty list', async () => {
      const checkRes = await app.inject({
        method: 'GET',
        url: `/api/v1/library/resources/${publishedVersionId}`,
        headers: { cookie: userBCookie },
      });
      expect(checkRes.statusCode).toBe(200);
      const checkBody = JSON.parse(checkRes.body);
      expect(checkBody.data.isSaved).toBe(false);

      const listRes = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources',
        headers: { cookie: userBCookie },
      });
      expect(listRes.statusCode).toBe(200);
      const listBody = JSON.parse(listRes.body);
      expect(listBody.data.length).toBe(0);
      expect(listBody.pagination.total).toBe(0);
    });

    it('lists the saved resource for User A with public projection', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources',
        headers: { cookie: userACookie },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.data.length).toBe(1);
      expect(body.data[0].id).toBe(publishedResourceId);
      expect(body.data[0].publishedVersion.id).toBe(publishedVersionId);
      expect(body.pagination.total).toBe(1);
    });

    it('idempotently removes the saved version for User A', async () => {
      const res1 = await app.inject({
        method: 'DELETE',
        url: `/api/v1/library/resources/${publishedVersionId}`,
        headers: { cookie: userACookie },
      });
      expect(res1.statusCode).toBe(200);
      const body1 = JSON.parse(res1.body);
      expect(body1.data.removed).toBe(true);

      // Verify isSaved is now false
      const checkRes = await app.inject({
        method: 'GET',
        url: `/api/v1/library/resources/${publishedVersionId}`,
        headers: { cookie: userACookie },
      });
      expect(checkRes.statusCode).toBe(200);
      const checkBody = JSON.parse(checkRes.body);
      expect(checkBody.data.isSaved).toBe(false);

      // Remove again (idempotent)
      const res2 = await app.inject({
        method: 'DELETE',
        url: `/api/v1/library/resources/${publishedVersionId}`,
        headers: { cookie: userACookie },
      });
      expect(res2.statusCode).toBe(200);
    });
  });

  describe('5. docs/API_SPEC.md Section 33 Aliases (/api/v1/me/saved-resources)', () => {
    it('supports saving via POST /api/v1/me/saved-resources/:id', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/me/saved-resources/${publishedVersionId}`,
        headers: { cookie: userACookie },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.data.saved).toBe(true);
    });

    it('supports listing via GET /api/v1/me/saved-resources', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/me/saved-resources',
        headers: { cookie: userACookie },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.data.length).toBe(1);
    });

    it('supports checking via GET /api/v1/me/saved-resources/:id', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/me/saved-resources/${publishedVersionId}`,
        headers: { cookie: userACookie },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.data.isSaved).toBe(true);
    });

    it('supports removing via DELETE /api/v1/me/saved-resources/:id', async () => {
      const res = await app.inject({
        method: 'DELETE',
        url: `/api/v1/me/saved-resources/${publishedVersionId}`,
        headers: { cookie: userACookie },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.data.removed).toBe(true);
    });
  });

  describe('6. Phase 6 Stage 3 Pagination, Validation & Archive Integration', () => {
    let secondResourceId: string;
    let secondVersionId: string;

    beforeAll(async () => {
      const [secondRes] = await withDbRetry(async () =>
        db
          .insert(resources)
          .values({
            countryId: testCountryId,
            resourceTypeId: testTypeId,
            title: `Route Second Resource ${Date.now()}`,
            slug: `route-second-${Date.now()}`,
            status: 'PUBLISHED',
            qualityLabel: 'STANDARD',
          })
          .returning(),
      );
      secondResourceId = secondRes.id;
      createdResourceIds.push(secondRes.id);

      const [secondVer] = await withDbRetry(async () =>
        db
          .insert(resourceVersions)
          .values({
            resourceId: secondResourceId,
            versionNumber: 1,
            versionLabel: 'v1.0.0',
            title: 'Second Version 1.0.0',
            status: 'PUBLISHED',
            publishedAt: new Date(Date.now() - 60_000),
          })
          .returning(),
      );
      secondVersionId = secondVer.id;
    });

    it('rejects page=0 and invalid pageSize values with HTTP 400 VALIDATION_ERROR', async () => {
      const invalidPageRes = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources?page=0&pageSize=20',
        headers: { cookie: userACookie },
      });
      expect(invalidPageRes.statusCode).toBe(400);
      expect(JSON.parse(invalidPageRes.body).error.code).toBe('VALIDATION_ERROR');

      const zeroSizeRes = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources?page=1&pageSize=0',
        headers: { cookie: userACookie },
      });
      expect(zeroSizeRes.statusCode).toBe(400);
      expect(JSON.parse(zeroSizeRes.body).error.code).toBe('VALIDATION_ERROR');

      const oversizedRes = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources?page=1&pageSize=101',
        headers: { cookie: userACookie },
      });
      expect(oversizedRes.statusCode).toBe(400);
      expect(JSON.parse(oversizedRes.body).error.code).toBe('VALIDATION_ERROR');
    });

    it('paginates saved resources deterministically with page=2&pageSize=1 and preserves cross-user isolation', async () => {
      const save1 = await app.inject({
        method: 'POST',
        url: `/api/v1/library/resources/${publishedVersionId}`,
        headers: { cookie: userACookie },
      });
      expect(save1.statusCode).toBe(200);

      const save2 = await app.inject({
        method: 'POST',
        url: `/api/v1/library/resources/${secondVersionId}`,
        headers: { cookie: userACookie },
      });
      expect(save2.statusCode).toBe(200);

      const page1Res = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources?page=1&pageSize=1',
        headers: { cookie: userACookie },
      });
      expect(page1Res.statusCode).toBe(200);
      const page1Body = JSON.parse(page1Res.body);
      expect(page1Body.data).toHaveLength(1);
      expect(page1Body.pagination).toEqual({
        page: 1,
        pageSize: 1,
        total: 2,
        hasMore: true,
      });

      const page2Res = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources?page=2&pageSize=1',
        headers: { cookie: userACookie },
      });
      expect(page2Res.statusCode).toBe(200);
      const page2Body = JSON.parse(page2Res.body);
      expect(page2Body.data).toHaveLength(1);
      expect(page2Body.pagination).toEqual({
        page: 2,
        pageSize: 1,
        total: 2,
        hasMore: false,
      });
      expect(page2Body.data[0].publishedVersion.id).not.toBe(
        page1Body.data[0].publishedVersion.id,
      );

      // User B still sees isolated empty list
      const userBRes = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources?page=1&pageSize=20',
        headers: { cookie: userBCookie },
      });
      expect(userBRes.statusCode).toBe(200);
      expect(JSON.parse(userBRes.body).pagination.total).toBe(0);
    });

    it('excludes archived saved resources from listing and allows idempotent DELETE removal', async () => {
      await withDbRetry(() =>
        db
          .update(resources)
          .set({ status: 'ARCHIVED' })
          .where(eq(resources.id, secondResourceId)),
      );

      const listAfterArchive = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources?page=1&pageSize=20',
        headers: { cookie: userACookie },
      });
      expect(listAfterArchive.statusCode).toBe(200);
      const listBody = JSON.parse(listAfterArchive.body);
      expect(listBody.pagination.total).toBe(1);
      expect(listBody.data).toHaveLength(1);
      expect(listBody.data[0].id).toBe(publishedResourceId);

      // DELETE on archived version ID remains idempotent and succeeds
      const deleteArchived = await app.inject({
        method: 'DELETE',
        url: `/api/v1/library/resources/${secondVersionId}`,
        headers: { cookie: userACookie },
      });
      expect(deleteArchived.statusCode).toBe(200);
      expect(JSON.parse(deleteArchived.body).data).toEqual({
        removed: true,
        resourceVersionId: secondVersionId,
      });

      const deleteAgain = await app.inject({
        method: 'DELETE',
        url: `/api/v1/library/resources/${secondVersionId}`,
        headers: { cookie: userACookie },
      });
      expect(deleteAgain.statusCode).toBe(200);
      expect(JSON.parse(deleteAgain.body).data.removed).toBe(true);

      // Clean up remaining bookmark
      await app.inject({
        method: 'DELETE',
        url: `/api/v1/library/resources/${publishedVersionId}`,
        headers: { cookie: userACookie },
      });
    });
  });

  describe('7. WP6-6 Backend Search, Facets & Filtered Pagination Integration', () => {
    const wp66CreatedResourceIds: string[] = [];
    let wp66CurriculumId: string | null = null;
    let wp66ResourceTypeLessonId: string;
    let wp66ResourceTypeNotesId: string;
    let grade7Id: string;
    let grade8Id: string;
    let subjectMathId: string;
    let subjectBioId: string;
    let subjectScienceG7Id: string;
    let subjectScienceG8Id: string;
    let ver1Id: string;
    let ver2Id: string;
    let ver3OldId: string;
    let ver3NewUnbookmarkedId: string;
    let ver4WildcardId: string;
    let ver5ArchivedId: string;

    beforeAll(async () => {
      const ts = Date.now();
      const [curriculum] = await withDbRetry(() =>
        db
          .insert(curricula)
          .values({
            countryId: testCountryId,
            name: `WP66 Curriculum ${ts}`,
            slug: `wp66-curr-${ts}`,
            code: `WP66_${ts}`,
            status: 'ACTIVE',
          })
          .returning(),
      );
      wp66CurriculumId = curriculum.id;

      const [currVersion] = await withDbRetry(() =>
        db
          .insert(curriculumVersions)
          .values({
            curriculumId: curriculum.id,
            countryId: testCountryId,
            versionName: '2026 Edition',
            versionCode: '2026',
            slug: `v2026-${ts}`,
            status: 'CURRENT',
          })
          .returning(),
      );

      const [eduLevel] = await withDbRetry(() =>
        db
          .insert(educationLevels)
          .values({
            curriculumVersionId: currVersion.id,
            name: 'Junior School',
            slug: `junior-school-${ts}`,
            code: 'JS',
            sequenceOrder: 1,
            status: 'ACTIVE',
          })
          .returning(),
      );

      const [g7] = await withDbRetry(() =>
        db
          .insert(grades)
          .values({
            curriculumVersionId: currVersion.id,
            educationLevelId: eduLevel.id,
            name: 'Grade 7',
            slug: `grade-7-${ts}`,
            code: `GRADE_7_${ts}`,
            sequenceOrder: 1,
            status: 'ACTIVE',
          })
          .returning(),
      );
      grade7Id = g7.id;

      const [g8] = await withDbRetry(() =>
        db
          .insert(grades)
          .values({
            curriculumVersionId: currVersion.id,
            educationLevelId: eduLevel.id,
            name: 'Grade 8',
            slug: `grade-8-${ts}`,
            code: `GRADE_8_${ts}`,
            sequenceOrder: 2,
            status: 'ACTIVE',
          })
          .returning(),
      );
      grade8Id = g8.id;

      const [subMath] = await withDbRetry(() =>
        db
          .insert(subjects)
          .values({
            curriculumVersionId: currVersion.id,
            educationLevelId: eduLevel.id,
            gradeId: grade8Id,
            name: 'Mathematics',
            slug: `mathematics-${ts}`,
            code: `MATH_${ts}`,
            sequenceOrder: 1,
            status: 'ACTIVE',
          })
          .returning(),
      );
      subjectMathId = subMath.id;

      const [subBio] = await withDbRetry(() =>
        db
          .insert(subjects)
          .values({
            curriculumVersionId: currVersion.id,
            educationLevelId: eduLevel.id,
            gradeId: grade8Id,
            name: 'Biology',
            slug: `biology-${ts}`,
            code: `BIO_${ts}`,
            sequenceOrder: 2,
            status: 'ACTIVE',
          })
          .returning(),
      );
      subjectBioId = subBio.id;

      // Duplicate subject name across two grades to verify grade disambiguation
      const [subSci7] = await withDbRetry(() =>
        db
          .insert(subjects)
          .values({
            curriculumVersionId: currVersion.id,
            educationLevelId: eduLevel.id,
            gradeId: grade7Id,
            name: 'Integrated Science',
            slug: `integrated-science-7-${ts}`,
            code: `ISCI7_${ts}`,
            sequenceOrder: 1,
            status: 'ACTIVE',
          })
          .returning(),
      );
      subjectScienceG7Id = subSci7.id;

      const [subSci8] = await withDbRetry(() =>
        db
          .insert(subjects)
          .values({
            curriculumVersionId: currVersion.id,
            educationLevelId: eduLevel.id,
            gradeId: grade8Id,
            name: 'Integrated Science',
            slug: `integrated-science-8-${ts}`,
            code: `ISCI8_${ts}`,
            sequenceOrder: 3,
            status: 'ACTIVE',
          })
          .returning(),
      );
      subjectScienceG8Id = subSci8.id;

      const [topicAlgebra] = await withDbRetry(() =>
        db
          .insert(topics)
          .values({
            curriculumVersionId: currVersion.id,
            subjectId: subjectMathId,
            name: 'Linear Equations',
            slug: `linear-equations-${ts}`,
            code: `LIN_${ts}`,
            sequenceOrder: 1,
            status: 'ACTIVE',
          })
          .returning(),
      );

      const [rtLesson] = await withDbRetry(() =>
        db
          .insert(resourceTypes)
          .values({
            code: `WP66_LP_${ts}`,
            name: 'Lesson Plans',
            slug: `wp66-lp-${ts}`,
            pillar: 'LESSON_PLANS',
            sequenceOrder: 101,
            status: 'ACTIVE',
          })
          .returning(),
      );
      wp66ResourceTypeLessonId = rtLesson.id;

      const [rtNotes] = await withDbRetry(() =>
        db
          .insert(resourceTypes)
          .values({
            code: `WP66_NR_${ts}`,
            name: 'Notes & Revision',
            slug: `wp66-nr-${ts}`,
            pillar: 'NOTES_REVISION',
            sequenceOrder: 102,
            status: 'ACTIVE',
          })
          .returning(),
      );
      wp66ResourceTypeNotesId = rtNotes.id;

      // Insert 4 eligible + 1 archived resources across different pillars/subjects/grades/topics
      const now = Date.now();
      const [r1] = await withDbRetry(() =>
        db
          .insert(resources)
          .values({
            countryId: testCountryId,
            resourceTypeId: wp66ResourceTypeLessonId,
            curriculumId: curriculum.id,
            curriculumVersionId: currVersion.id,
            educationLevelId: eduLevel.id,
            gradeId: grade8Id,
            subjectId: subjectMathId,
            topicId: topicAlgebra.id,
            title: `Algebra Guide ${ts}`,
            slug: `wp66-r1-${ts}`,
            description: 'Solving simultaneous linear problems',
            status: 'PUBLISHED',
          })
          .returning(),
      );
      wp66CreatedResourceIds.push(r1.id);
      const [v1] = await withDbRetry(() =>
        db
          .insert(resourceVersions)
          .values({
            resourceId: r1.id,
            versionNumber: 1,
            versionLabel: 'v1.0',
            title: 'Algebra v1',
            status: 'PUBLISHED',
            publishedAt: new Date(now - 1000),
          })
          .returning(),
      );
      ver1Id = v1.id;

      const [r2] = await withDbRetry(() =>
        db
          .insert(resources)
          .values({
            countryId: testCountryId,
            resourceTypeId: wp66ResourceTypeNotesId,
            curriculumId: curriculum.id,
            curriculumVersionId: currVersion.id,
            educationLevelId: eduLevel.id,
            gradeId: grade8Id,
            subjectId: subjectBioId,
            title: `Photosynthesis Workbook ${ts}`,
            slug: `wp66-r2-${ts}`,
            description: 'Chloroplast structure and respiration notes',
            status: 'PUBLISHED',
          })
          .returning(),
      );
      wp66CreatedResourceIds.push(r2.id);
      const [v2] = await withDbRetry(() =>
        db
          .insert(resourceVersions)
          .values({
            resourceId: r2.id,
            versionNumber: 1,
            versionLabel: 'v1.0',
            title: 'Photosynthesis v1',
            status: 'PUBLISHED',
            publishedAt: new Date(now - 2000),
          })
          .returning(),
      );
      ver2Id = v2.id;

      // Version anchoring resource: user saves v1 ('Legacy Optics Label'), v2 ('UpdatedQuantumMarker') is published but NOT saved
      const [r3] = await withDbRetry(() =>
        db
          .insert(resources)
          .values({
            countryId: testCountryId,
            resourceTypeId: wp66ResourceTypeNotesId,
            curriculumId: curriculum.id,
            curriculumVersionId: currVersion.id,
            educationLevelId: eduLevel.id,
            gradeId: grade7Id,
            subjectId: subjectScienceG7Id,
            title: `Science Inquiry ${ts}`,
            slug: `wp66-r3-${ts}`,
            status: 'PUBLISHED',
          })
          .returning(),
      );
      wp66CreatedResourceIds.push(r3.id);
      const [v3Old] = await withDbRetry(() =>
        db
          .insert(resourceVersions)
          .values({
            resourceId: r3.id,
            versionNumber: 1,
            versionLabel: 'LegacyVerTag',
            title: 'Anchored Science Version',
            status: 'PUBLISHED',
            publishedAt: new Date(now - 3000),
          })
          .returning(),
      );
      ver3OldId = v3Old.id;
      const [v3New] = await withDbRetry(() =>
        db
          .insert(resourceVersions)
          .values({
            resourceId: r3.id,
            versionNumber: 2,
            versionLabel: 'UnbookmarkedNewTag',
            title: 'UnbookmarkedQuantumTitle',
            status: 'PUBLISHED',
            publishedAt: new Date(now - 500),
          })
          .returning(),
      );
      ver3NewUnbookmarkedId = v3New.id;

      // Wildcard literal test resource + second Grade 8 Integrated Science resource
      const [r4] = await withDbRetry(() =>
        db
          .insert(resources)
          .values({
            countryId: testCountryId,
            resourceTypeId: wp66ResourceTypeLessonId,
            curriculumId: curriculum.id,
            curriculumVersionId: currVersion.id,
            educationLevelId: eduLevel.id,
            gradeId: grade8Id,
            subjectId: subjectScienceG8Id,
            title: `100%_Literal_Match ${ts}`,
            slug: `wp66-r4-${ts}`,
            status: 'PUBLISHED',
          })
          .returning(),
      );
      wp66CreatedResourceIds.push(r4.id);
      const [v4] = await withDbRetry(() =>
        db
          .insert(resourceVersions)
          .values({
            resourceId: r4.id,
            versionNumber: 1,
            versionLabel: 'v1.0',
            title: 'Wildcard Escaping Check',
            status: 'PUBLISHED',
            publishedAt: new Date(now - 4000),
          })
          .returning(),
      );
      ver4WildcardId = v4.id;

      // Archived resource (must never show up in count, data, or facets)
      const [r5] = await withDbRetry(() =>
        db
          .insert(resources)
          .values({
            countryId: testCountryId,
            resourceTypeId: wp66ResourceTypeNotesId,
            curriculumId: curriculum.id,
            curriculumVersionId: currVersion.id,
            educationLevelId: eduLevel.id,
            gradeId: grade7Id,
            subjectId: subjectScienceG7Id,
            title: `Archived Biology Secrets ${ts}`,
            slug: `wp66-r5-${ts}`,
            status: 'ARCHIVED',
          })
          .returning(),
      );
      wp66CreatedResourceIds.push(r5.id);
      const [v5] = await withDbRetry(() =>
        db
          .insert(resourceVersions)
          .values({
            resourceId: r5.id,
            versionNumber: 1,
            versionLabel: 'v1.0',
            title: 'Archived',
            status: 'PUBLISHED',
            publishedAt: new Date(now - 5000),
          })
          .returning(),
      );
      ver5ArchivedId = v5.id;

      // Save eligible versions + archived version directly into User A library
      for (const vid of [ver1Id, ver2Id, ver3OldId, ver4WildcardId]) {
        await app.inject({
          method: 'POST',
          url: `/api/v1/library/resources/${vid}`,
          headers: { cookie: userACookie },
        });
      }
      await withDbRetry(() =>
        db
          .update(users)
          .set({
            savedResourceVersionIds: [ver1Id, ver2Id, ver3OldId, ver4WildcardId, ver5ArchivedId],
          })
          .where(eq(users.id, userAId)),
      );
    }, 180000);

    afterAll(async () => {
      try {
        await withDbRetry(() =>
          db
            .update(users)
            .set({ savedResourceVersionIds: [] })
            .where(eq(users.id, userAId)),
        ).catch(() => {});
        if (wp66CreatedResourceIds.length > 0) {
          await withDbRetry(() =>
            db.delete(resources).where(inArray(resources.id, wp66CreatedResourceIds)),
          ).catch(() => {});
        }
        if (wp66CurriculumId) {
          await withDbRetry(() =>
            db.delete(curricula).where(eq(curricula.id, wp66CurriculumId!)),
          ).catch(() => {});
        }
      } catch {
        // Ignore cleanup errors
      }
    });

    it('rejects oversized q query parameter with 400 VALIDATION_ERROR', async () => {
      const tooLongQ = 'a'.repeat(201);
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/library/resources?q=${tooLongQ}`,
        headers: { cookie: userACookie },
      });
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body).error.code).toBe('VALIDATION_ERROR');
    });

    it('returns full facets with canonical subject/grade UUIDs and disambiguated collision labels across all pages', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources?page=1&pageSize=2',
        headers: { cookie: userACookie },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);

      expect(body.data).toHaveLength(2);
      expect(body.pagination).toEqual({
        page: 1,
        pageSize: 2,
        total: 4,
        hasMore: true,
      });
      expect(body.facets.totalSaved).toBe(4);
      expect(body.facets.subjects).toEqual(
        expect.arrayContaining([
          { value: subjectMathId, label: 'Mathematics' },
          { value: subjectBioId, label: 'Biology' },
          { value: subjectScienceG7Id, label: 'Integrated Science (Grade 7)' },
          { value: subjectScienceG8Id, label: 'Integrated Science (Grade 8)' },
        ]),
      );
      expect(body.facets.grades).toEqual([
        { value: grade7Id, label: 'Grade 7' },
        { value: grade8Id, label: 'Grade 8' },
      ]);
    });

    it('searches across full server dataset (items from later pages) and respects both primary & alias endpoints', async () => {
      // ver4WildcardId is oldest -> would be on page 2 when pageSize=2, so searching finds it on page 1
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/me/saved-resources?page=1&pageSize=2&q=${encodeURIComponent('100%_Literal')}`,
        headers: { cookie: userACookie },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);

      expect(body.data).toHaveLength(1);
      expect(body.data[0].publishedVersion.id).toBe(ver4WildcardId);
      expect(body.pagination).toEqual({
        page: 1,
        pageSize: 2,
        total: 1,
        hasMore: false,
      });
      // Facets remain across full eligible library (4)
      expect(body.facets.totalSaved).toBe(4);

      // Plain '%' or '_' in q must NOT match arbitrary titles as LIKE wildcards
      const noWildcardMatch = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources?q=_Guide',
        headers: { cookie: userACookie },
      });
      expect(noWildcardMatch.statusCode).toBe(200);
      expect(JSON.parse(noWildcardMatch.body).pagination.total).toBe(0);
    });

    it('filters accurately by pillar, canonical subject UUID, topic/q, grade, and combined filters while enforcing version anchoring', async () => {
      // Filter by topic via q + subject UUID + pillar + grade UUID
      const combined = await app.inject({
        method: 'GET',
        url: `/api/v1/library/resources?q=${encodeURIComponent('Linear Equations')}&pillar=LESSON_PLANS&subject=${subjectMathId}&grade=${grade8Id}`,
        headers: { cookie: userACookie },
      });
      expect(combined.statusCode).toBe(200);
      const combinedBody = JSON.parse(combined.body);
      expect(combinedBody.pagination.total).toBe(1);
      expect(combinedBody.data[0].publishedVersion.id).toBe(ver1Id);

      // Version anchoring: searching unbookmarked v2 text must NOT match saved v1
      const unbookmarkedSearch = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources?q=UnbookmarkedQuantumTitle',
        headers: { cookie: userACookie },
      });
      expect(unbookmarkedSearch.statusCode).toBe(200);
      expect(JSON.parse(unbookmarkedSearch.body).pagination.total).toBe(0);

      // Searching anchored v1 versionLabel matches saved v1
      const anchoredSearch = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources?q=LegacyVerTag',
        headers: { cookie: userACookie },
      });
      expect(anchoredSearch.statusCode).toBe(200);
      const anchoredBody = JSON.parse(anchoredSearch.body);
      expect(anchoredBody.pagination.total).toBe(1);
      expect(anchoredBody.data[0].publishedVersion.id).toBe(ver3OldId);
      expect(anchoredBody.data[0].publishedVersion.id).not.toBe(ver3NewUnbookmarkedId);

      // Cross-user isolation: User B gets 0 matches even with broad q
      const userBSearch = await app.inject({
        method: 'GET',
        url: '/api/v1/library/resources?q=Algebra',
        headers: { cookie: userBCookie },
      });
      expect(userBSearch.statusCode).toBe(200);
      expect(JSON.parse(userBSearch.body).pagination.total).toBe(0);
    });
  });
});

describe('Library Route Query Validation & Param Forwarding (Mock Service)', () => {
  const fakeUser = {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'teacher@elimupin.ke',
    displayName: 'Teacher',
    status: 'ACTIVE',
    roles: ['standard_user'],
    permissions: [],
  };

  function createMockApp() {
    const listSavedResourcesCalls: Array<{ userId: string; params: unknown }> = [];
    const mockLibraryService: LibraryService = {
      saveResourceVersion: async () => {
        throw new Error('not implemented');
      },
      removeResourceVersion: async () => {
        throw new Error('not implemented');
      },
      isResourceVersionSaved: async () => {
        throw new Error('not implemented');
      },
      listSavedResources: async (userId, params) => {
        listSavedResourcesCalls.push({ userId, params });
        return {
          data: [],
          pagination: {
            page: params?.page ?? 1,
            pageSize: params?.pageSize ?? 20,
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
      },
    };

    const mockAuthService = {
      validateSession: async () => ({
        user: fakeUser,
        session: { id: 'sess-1', userId: fakeUser.id },
      }),
    } as unknown as AuthService;

    const fastifyApp = Fastify();
    void fastifyApp.register(fastifyCookie);
    void fastifyApp.register(libraryRoutes, {
      prefix: '/api/v1',
      libraryService: mockLibraryService,
      authService: mockAuthService,
    });

    return { fastifyApp, listSavedResourcesCalls };
  }

  it('trims q/pillar/subject/grade, coerces whitespace-only params to undefined, and forwards to both primary & alias routes', async () => {
    const { fastifyApp, listSavedResourcesCalls } = createMockApp();
    await fastifyApp.ready();

    const primaryRes = await fastifyApp.inject({
      method: 'GET',
      url: '/api/v1/library/resources?page=2&pageSize=10&q=%20algebra%20&pillar=%20PAST_PAPERS%20&subject=%20sub-1%20&grade=%20%20',
      headers: { cookie: `${SESSION_COOKIE_NAME}=valid-token` },
    });
    expect(primaryRes.statusCode).toBe(200);

    const aliasRes = await fastifyApp.inject({
      method: 'GET',
      url: '/api/v1/me/saved-resources?q=biology&grade=grade-8',
      headers: { cookie: `${SESSION_COOKIE_NAME}=valid-token` },
    });
    expect(aliasRes.statusCode).toBe(200);

    expect(listSavedResourcesCalls).toEqual([
      {
        userId: fakeUser.id,
        params: {
          page: 2,
          pageSize: 10,
          q: 'algebra',
          pillar: 'PAST_PAPERS',
          subject: 'sub-1',
          grade: undefined,
        },
      },
      {
        userId: fakeUser.id,
        params: {
          page: 1,
          pageSize: 20,
          q: 'biology',
          pillar: undefined,
          subject: undefined,
          grade: 'grade-8',
        },
      },
    ]);

    await fastifyApp.close();
  });

  it('rejects oversized filter params and invalid pagination with 400 VALIDATION_ERROR', async () => {
    const { fastifyApp } = createMockApp();
    await fastifyApp.ready();

    const oversizedQ = await fastifyApp.inject({
      method: 'GET',
      url: `/api/v1/library/resources?q=${'x'.repeat(201)}`,
      headers: { cookie: `${SESSION_COOKIE_NAME}=valid-token` },
    });
    expect(oversizedQ.statusCode).toBe(400);
    expect(JSON.parse(oversizedQ.body).error.code).toBe('VALIDATION_ERROR');

    const oversizedPillar = await fastifyApp.inject({
      method: 'GET',
      url: `/api/v1/me/saved-resources?pillar=${'x'.repeat(65)}`,
      headers: { cookie: `${SESSION_COOKIE_NAME}=valid-token` },
    });
    expect(oversizedPillar.statusCode).toBe(400);
    expect(JSON.parse(oversizedPillar.body).error.code).toBe('VALIDATION_ERROR');

    const badPage = await fastifyApp.inject({
      method: 'GET',
      url: '/api/v1/library/resources?page=0',
      headers: { cookie: `${SESSION_COOKIE_NAME}=valid-token` },
    });
    expect(badPage.statusCode).toBe(400);

    await fastifyApp.close();
  });

  it('requires authentication on /api/v1/library/resources and /api/v1/me/saved-resources', async () => {
    const { fastifyApp } = createMockApp();
    await fastifyApp.ready();

    const r1 = await fastifyApp.inject({ method: 'GET', url: '/api/v1/library/resources?q=math' });
    const r2 = await fastifyApp.inject({ method: 'GET', url: '/api/v1/me/saved-resources?q=math' });
    expect(r1.statusCode).toBe(401);
    expect(r2.statusCode).toBe(401);

    await fastifyApp.close();
  });
});
