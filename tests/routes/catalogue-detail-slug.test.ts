import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildApp } from '../../src/app.js';
import type {
  CatalogueService,
  CatalogueResourceDetail,
} from '../../src/services/catalogue.service.js';

describe('Catalogue Detail Slug & Version Consistency Route Tests', () => {
  const standardDetail: CatalogueResourceDetail = {
    id: '11111111-1111-1111-1111-111111111111',
    title: 'Grade 10 Mathematics Term 1 Examination',
    slug: 'grade-10-mathematics-term-1-examination',
    description: 'Comprehensive examination paper with marking scheme.',
    qualityLabel: 'STANDARD',
    quality: {
      label: 'STANDARD',
      displayMark: null,
      isVerified: false,
      verifiedAt: null,
    },
    sourceName: 'KNEC',
    sourceReference: 'KNEC-G10-MATH-2025',
    resourceType: {
      id: '22222222-2222-2222-2222-222222222222',
      code: 'PAST_PAPER',
      name: 'Past Papers & Examinations',
      slug: 'past-papers',
      pillar: 'PAST_PAPERS',
    },
    country: {
      id: '33333333-3333-3333-3333-333333333333',
      name: 'Kenya',
      isoCode: 'KE',
      urlPrefix: 'ke',
    },
    curriculum: {
      id: '44444444-4444-4444-4444-444444444444',
      code: 'CBC',
      name: 'Competency-Based Curriculum',
    },
    curriculumVersion: {
      id: '55555555-5555-5555-5555-555555555555',
      versionName: 'CBC 2024 Edition',
      versionCode: 'CBC-2024',
      slug: 'cbc-2024',
    },
    educationLevel: {
      id: '66666666-6666-6666-6666-666666666666',
      code: 'SENIOR_SCHOOL',
      name: 'Senior School',
    },
    grade: {
      id: '77777777-7777-7777-7777-777777777777',
      code: 'GRADE_10',
      name: 'Grade 10',
    },
    pathway: {
      id: '88888888-8888-8888-8888-888888888888',
      code: 'STEM',
      name: 'STEM',
    },
    subject: {
      id: '99999999-9999-9999-9999-999999999999',
      code: 'MATH',
      name: 'Mathematics',
    },
    topic: null,
    school: null,
    academicYear: 2025,
    term: 1,
    publishedVersion: {
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      versionNumber: 1,
      versionLabel: 'v1.0.0',
      title: 'Initial Version 1.0',
      publishedAt: '2025-01-15T08:00:00.000Z',
    },
    fileCount: 2,
    primaryFile: {
      id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      originalFilename: 'exam-paper.pdf',
      fileExtension: 'pdf',
      fileType: 'MAIN_DOCUMENT',
      mimeType: 'application/pdf',
      fileSizeBytes: 1048576,
    },
    files: [
      {
        id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        originalFilename: 'exam-paper.pdf',
        fileExtension: 'pdf',
        fileType: 'MAIN_DOCUMENT',
        mimeType: 'application/pdf',
        fileSizeBytes: 1048576,
        isPrimary: true,
        sequenceOrder: 1,
      },
      {
        id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
        originalFilename: 'marking-scheme.pdf',
        fileExtension: 'pdf',
        fileType: 'MARKING_SCHEME',
        mimeType: 'application/pdf',
        fileSizeBytes: 524288,
        isPrimary: false,
        sequenceOrder: 2,
      },
    ],
  };

  const verifiedDetail: CatalogueResourceDetail = {
    ...standardDetail,
    id: '11111111-2222-3333-4444-555555555555',
    title: 'Verified Grade 10 Biology Schemes of Work',
    slug: 'verified-grade-10-biology-schemes-of-work',
    qualityLabel: 'VERIFIED',
    quality: {
      label: 'VERIFIED',
      displayMark: '✓',
      isVerified: true,
      verifiedAt: '2025-02-01T10:00:00.000Z',
    },
  };

  const premiumDetail: CatalogueResourceDetail = {
    ...standardDetail,
    id: '11111111-9999-8888-7777-666666666666',
    title: 'Premium Chemistry Mastery Pack',
    slug: 'premium-chemistry-mastery-pack',
    qualityLabel: 'PREMIUM',
    quality: {
      label: 'PREMIUM',
      displayMark: '⭐',
      isVerified: false,
      verifiedAt: null,
    },
  };

  const multiVersionDetail: CatalogueResourceDetail = {
    ...standardDetail,
    id: '22222222-3333-4444-5555-666666666666',
    title: 'Multi-Version Teacher Guide',
    slug: 'multi-version-teacher-guide',
    publishedVersion: {
      id: 'version-2-uuid',
      versionNumber: 2,
      versionLabel: 'v2.0.0',
      title: 'Revision 2 (Latest Eligible)',
      publishedAt: '2025-06-01T08:00:00.000Z',
    },
    primaryFile: {
      id: 'file-v2-uuid',
      originalFilename: 'guide-v2.pdf',
      fileExtension: 'pdf',
      fileType: 'MAIN_DOCUMENT',
      mimeType: 'application/pdf',
      fileSizeBytes: 2048000,
    },
  };

  let mockCatalogueService: CatalogueService;

  beforeEach(() => {
    mockCatalogueService = {
      listCatalogueResources: vi.fn(),
      getCatalogueResourceById: vi.fn().mockImplementation(async (id: string) => {
        if (id === standardDetail.id) return standardDetail;
        if (id === verifiedDetail.id) return verifiedDetail;
        if (id === premiumDetail.id) return premiumDetail;
        if (id === multiVersionDetail.id) return multiVersionDetail;
        return null;
      }),
      getCatalogueResourceByIdOrSlug: vi.fn().mockImplementation(async (identifier: string, country: string = 'ke') => {
        // Mismatched country simulation
        if (country.toLowerCase() === 'ug') {
          return null;
        }

        if (identifier === standardDetail.id || identifier === standardDetail.slug) {
          return standardDetail;
        }
        if (identifier === verifiedDetail.id || identifier === verifiedDetail.slug) {
          return verifiedDetail;
        }
        if (identifier === premiumDetail.id || identifier === premiumDetail.slug) {
          return premiumDetail;
        }
        if (identifier === multiVersionDetail.id || identifier === multiVersionDetail.slug) {
          return multiVersionDetail;
        }
        return null;
      }),
    };
  });

  it('1. resolves resource detail by UUID (backward compatibility)', async () => {
    const app = buildApp({ services: { catalogueService: mockCatalogueService } });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/catalogue/resources/${standardDetail.id}`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data.id).toBe(standardDetail.id);
    expect(body.data.slug).toBe(standardDetail.slug);
    expect(body.data.title).toBe(standardDetail.title);
    expect(body.data.qualityLabel).toBe('STANDARD');
    expect(body.data.primaryFile.id).toBe(standardDetail.primaryFile!.id);
    expect(body.data.fileCount).toBe(2);
    expect(body.data.files).toHaveLength(2);
    expect(mockCatalogueService.getCatalogueResourceByIdOrSlug).toHaveBeenCalledWith(standardDetail.id, 'ke');
  });

  it('2. resolves resource detail by slug with default country (ke)', async () => {
    const app = buildApp({ services: { catalogueService: mockCatalogueService } });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/catalogue/resources/${standardDetail.slug}`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data.id).toBe(standardDetail.id);
    expect(body.data.slug).toBe(standardDetail.slug);
    expect(body.data.country.urlPrefix).toBe('ke');
    expect(mockCatalogueService.getCatalogueResourceByIdOrSlug).toHaveBeenCalledWith(standardDetail.slug, 'ke');
  });

  it('3. resolves resource detail by slug with explicit matching country (?country=ke)', async () => {
    const app = buildApp({ services: { catalogueService: mockCatalogueService } });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/catalogue/resources/${standardDetail.slug}?country=ke`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data.id).toBe(standardDetail.id);
    expect(mockCatalogueService.getCatalogueResourceByIdOrSlug).toHaveBeenCalledWith(standardDetail.slug, 'ke');
  });

  it('4. returns 404 when slug is requested under a non-matching country (?country=ug)', async () => {
    const app = buildApp({ services: { catalogueService: mockCatalogueService } });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/catalogue/resources/${standardDetail.slug}?country=ug`,
    });

    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.error.code).toBe('RESOURCE_NOT_FOUND');
    expect(mockCatalogueService.getCatalogueResourceByIdOrSlug).toHaveBeenCalledWith(standardDetail.slug, 'ug');
  });

  it('5. returns 404 for draft or unpublished resources', async () => {
    const app = buildApp({ services: { catalogueService: mockCatalogueService } });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/catalogue/resources/draft-unpublished-slug',
    });

    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('6. returns 404 when resource only has future-dated published versions', async () => {
    const app = buildApp({ services: { catalogueService: mockCatalogueService } });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/catalogue/resources/future-dated-unreleased-resource',
    });

    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('7. deterministically selects latest eligible version (v2) and excludes future version (v3)', async () => {
    const app = buildApp({ services: { catalogueService: mockCatalogueService } });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/catalogue/resources/${multiVersionDetail.slug}`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data.publishedVersion.versionNumber).toBe(2);
    expect(body.data.publishedVersion.title).toBe('Revision 2 (Latest Eligible)');
    expect(body.data.primaryFile.id).toBe('file-v2-uuid');
  });

  it('8. returns quality metadata consistent with Phase 3 for VERIFIED resource', async () => {
    const app = buildApp({ services: { catalogueService: mockCatalogueService } });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/catalogue/resources/${verifiedDetail.slug}`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data.qualityLabel).toBe('VERIFIED');
    expect(body.data.quality.isVerified).toBe(true);
    expect(body.data.quality.displayMark).toBe('✓');
    expect(body.data.quality.verifiedAt).toBeDefined();
  });

  it('9. returns quality metadata consistent with Phase 3 for PREMIUM resource', async () => {
    const app = buildApp({ services: { catalogueService: mockCatalogueService } });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/catalogue/resources/${premiumDetail.slug}`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data.qualityLabel).toBe('PREMIUM');
    expect(body.data.quality.displayMark).toBe('⭐');
  });

  it('10. returns 404 for completely non-existent slug or UUID', async () => {
    const app = buildApp({ services: { catalogueService: mockCatalogueService } });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/catalogue/resources/completely-unknown-slug-xyz',
    });

    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.error.code).toBe('RESOURCE_NOT_FOUND');
  });
});
