import { describe, it, expect, vi } from 'vitest';
import { buildApp } from '../../src/app.js';
import {
  type SchoolService,
  type SchoolResult,
  type ListSchoolsResult,
} from '../../src/services/school.service.js';

describe('Public School Search API (/api/v1/schools)', () => {
  const kenyaCountry = {
    id: 'a0000000-0000-0000-0000-000000000001',
    name: 'Kenya',
    isoCode: 'KE',
  };

  const nairobiArea = {
    id: 'b0000000-0000-0000-0000-000000000047',
    name: 'Nairobi',
    code: '047',
    slug: 'nairobi',
  };

  const sampleSchools: SchoolResult[] = [
    {
      id: 'c0000000-0000-0000-0000-000000000001',
      name: 'Alliance High School',
      code: 'AHS001',
      schoolType: 'SECONDARY',
      status: 'ACTIVE',
      country: kenyaCountry,
      administrativeArea: nairobiArea,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'c0000000-0000-0000-0000-000000000002',
      name: 'Kenya High School',
      code: 'KHS002',
      schoolType: 'SECONDARY',
      status: 'ACTIVE',
      country: kenyaCountry,
      administrativeArea: nairobiArea,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const createMockSchoolService = (): SchoolService => ({
    listSchools: vi.fn().mockImplementation(async (params) => {
      let filtered = [...sampleSchools];
      if (params.q) {
        const qLower = params.q.toLowerCase();
        filtered = filtered.filter(
          (s) =>
            s.name.toLowerCase().includes(qLower) ||
            (s.code ?? '').toLowerCase().includes(qLower),
        );
      }
      if (params.countyId) {
        filtered = filtered.filter(
          (s) => s.administrativeArea?.id === params.countyId,
        );
      }
      const page = params.page ?? 1;
      const pageSize = params.limit ?? params.pageSize ?? 20;
      const offset = (page - 1) * pageSize;
      const paged = filtered.slice(offset, offset + pageSize);
      return {
        data: paged,
        meta: {
          page,
          pageSize,
          total: filtered.length,
          hasMore: page * pageSize < filtered.length,
        },
      } satisfies ListSchoolsResult;
    }),
    getSchoolById: vi.fn().mockResolvedValue(sampleSchools[0]),
  });

  it('searches schools by query parameter q across name and code', async () => {
    const mockService = createMockSchoolService();
    const app = buildApp({ services: { schoolService: mockService } });

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/schools?q=Alliance',
    });

    expect(res.statusCode).toBe(200);
    const json = res.json();
    expect(json.data).toHaveLength(1);
    expect(json.data[0].name).toBe('Alliance High School');
    expect(mockService.listSchools).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'Alliance' }),
    );
  });

  it('filters schools by countyId UUID and applies limit/pageSize pagination', async () => {
    const mockService = createMockSchoolService();
    const app = buildApp({ services: { schoolService: mockService } });

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/schools?countyId=${nairobiArea.id}&limit=1&page=1`,
    });

    expect(res.statusCode).toBe(200);
    const json = res.json();
    expect(json.data).toHaveLength(1);
    expect(json.meta).toEqual({
      page: 1,
      pageSize: 1,
      total: 2,
      hasMore: true,
    });
    expect(mockService.listSchools).toHaveBeenCalledWith(
      expect.objectContaining({
        countyId: nairobiArea.id,
        limit: 1,
        page: 1,
      }),
    );
  });

  it('rejects malformed countyId or excessive limit with 400', async () => {
    const mockService = createMockSchoolService();
    const app = buildApp({ services: { schoolService: mockService } });

    const badCountyRes = await app.inject({
      method: 'GET',
      url: '/api/v1/schools?countyId=not-a-uuid',
    });
    expect(badCountyRes.statusCode).toBe(400);
    expect(badCountyRes.json().error.code).toBe('INVALID_QUERY_PARAMETER');

    const badLimitRes = await app.inject({
      method: 'GET',
      url: '/api/v1/schools?limit=500',
    });
    expect(badLimitRes.statusCode).toBe(400);
    expect(badLimitRes.json().error.code).toBe('INVALID_QUERY_PARAMETER');
  });
});
