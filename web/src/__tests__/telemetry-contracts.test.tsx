import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, waitFor } from '@testing-library/react';
import React, { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockNotFound, mockPermanentRedirect } = vi.hoisted(() => ({
  mockNotFound: vi.fn(),
  mockPermanentRedirect: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  notFound: () => mockNotFound(),
  permanentRedirect: (url: string) => mockPermanentRedirect(url),
  usePathname: () => '/ke/resources/grade-10-mathematics-term-1-examination',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/config/server-env', () => ({
  getServerEnv: () => ({
    FASTIFY_INTERNAL_URL: 'http://127.0.0.1:3001',
    NODE_ENV: 'test',
  }),
}));

import { ResourceViewTracker } from '@/components/telemetry/resource-view-tracker';
import { BrowserApiClient, browserApiClient } from '@/lib/api/browser-client';
import { CsrfManager } from '@/lib/api/csrf-manager';
import type { CatalogueResourceDetailDto } from '@/lib/api/types';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '../..');

const RESOURCE_ID = '11111111-1111-1111-1111-111111111111';
const SECOND_RESOURCE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const mockResourceDetail: CatalogueResourceDetailDto = {
  id: RESOURCE_ID,
  title: 'Grade 10 Mathematics Exam',
  slug: 'grade-10-mathematics-term-1-examination',
  description: 'Verified term 1 exam paper.',
  qualityLabel: 'VERIFIED',
  quality: {
    label: 'VERIFIED',
    displayMark: '✓',
    isVerified: true,
    verifiedAt: '2026-02-01T10:00:00.000Z',
  },
  sourceName: 'KNEC',
  sourceReference: 'KNEC/2026',
  resourceType: {
    id: '22222222-2222-2222-2222-222222222222',
    code: 'PAST_PAPERS',
    name: 'Past Papers',
    slug: 'past-papers',
    pillar: 'PAST_PAPERS',
  },
  country: {
    id: '33333333-3333-3333-3333-333333333333',
    name: 'Kenya',
    isoCode: 'KE',
    urlPrefix: 'ke',
  },
  curriculum: null,
  curriculumVersion: null,
  educationLevel: null,
  grade: null,
  pathway: null,
  subject: null,
  topic: null,
  school: null,
  academicYear: 2026,
  term: 1,
  publishedVersion: {
    id: '99999999-9999-9999-9999-999999999999',
    versionNumber: 1,
    versionLabel: 'v1.0.0',
    title: 'Grade 10 Mathematics Exam',
    publishedAt: '2026-01-15T08:00:00.000Z',
  },
  fileCount: 0,
  primaryFile: null,
  files: [],
};

describe('Stage 4 WP-S4-3: Resource-View Telemetry Contracts', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.fetch = originalFetch;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
  });

  it('reuses BrowserApiClient.ingestAnalyticsEvent with strict ViewContextSchema and body-only idempotencyKey', async () => {
    const spy = vi
      .spyOn(browserApiClient, 'ingestAnalyticsEvent')
      .mockResolvedValueOnce({ recorded: true });

    const { container } = render(
      <StrictMode>
        <ResourceViewTracker
          resourceId={RESOURCE_ID}
          canonicalPath="/ke/resources/grade-10-mathematics-term-1-examination"
          countryCode="KE"
        />
      </StrictMode>,
    );

    expect(container.firstChild).toBeNull();

    await waitFor(() => {
      // StrictMode double-effect invokes useEffect twice; only 1 emission must occur
      expect(spy).toHaveBeenCalledTimes(1);
    });

    expect(spy).toHaveBeenCalledWith({
      eventCode: 'view',
      country: 'KE',
      entityType: 'resource',
      entityId: RESOURCE_ID,
      context: {
        entity_type: 'resource',
        entity_id: RESOURCE_ID,
        path: '/ke/resources/grade-10-mathematics-term-1-examination',
        referrer_type: expect.stringMatching(
          /^(search|catalogue|direct|external|recommendation)$/,
        ),
      },
    });

    // Verify disallowed context fields are never sent
    const payload = spy.mock.calls[0][0];
    expect(payload.context).not.toHaveProperty('surface');
    expect(payload.context).not.toHaveProperty('canonicalPath');
    expect(payload.context).not.toHaveProperty('pillar');
  });

  it('dispatches CSRF-protected POST /api/v1/analytics/events with UUID v4 idempotencyKey strictly in JSON body', async () => {
    const captured: Array<{ url: string; headers: Record<string, string>; body?: string }> = [];
    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      const headers = (init?.headers as Record<string, string>) || {};
      captured.push({
        url,
        headers,
        body: typeof init?.body === 'string' ? init.body : undefined,
      });

      if (url.endsWith('/auth/csrf')) {
        return new Response(
          JSON.stringify({
            data: { csrfToken: 'v1.1700000000.abcd.ef01', expiresInSeconds: 3600 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(JSON.stringify({ data: { recorded: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const csrf = new CsrfManager({
      fetchImpl: mockFetch,
      channelFactory: () => null,
    });
    const client = new BrowserApiClient({
      csrfManager: csrf,
      fetchImpl: mockFetch,
    });

    await client.ingestAnalyticsEvent({
      eventCode: 'view',
      country: 'KE',
      entityType: 'resource',
      entityId: RESOURCE_ID,
      context: {
        entity_type: 'resource',
        entity_id: RESOURCE_ID,
        path: '/ke/resources/grade-10-mathematics-term-1-examination',
        referrer_type: 'catalogue',
      },
    });

    const analyticsPost = captured.find((c) => c.url.endsWith('/analytics/events'));
    expect(analyticsPost).toBeDefined();
    expect(analyticsPost!.headers['X-CSRF-Token']).toBe('v1.1700000000.abcd.ef01');
    expect(analyticsPost!.headers['Idempotency-Key']).toBeUndefined();
    const parsedBody = JSON.parse(analyticsPost!.body!);
    expect(parsedBody.idempotencyKey).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(parsedBody.eventCode).toBe('view');
    expect(parsedBody.entityId).toBe(RESOURCE_ID);
  });

  it('emits fresh view event on navigation to another resource and ignores ingestion errors silently', async () => {
    const spy = vi
      .spyOn(browserApiClient, 'ingestAnalyticsEvent')
      .mockRejectedValueOnce(new Error('Network offline'))
      .mockResolvedValueOnce({ recorded: true });

    const { rerender } = render(
      <ResourceViewTracker
        resourceId={RESOURCE_ID}
        canonicalPath="/ke/resources/grade-10-mathematics-term-1-examination"
        countryCode="KE"
      />,
    );

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));

    rerender(
      <ResourceViewTracker
        resourceId={SECOND_RESOURCE_ID}
        canonicalPath="/ke/resources/grade-10-physics-term-1-notes"
        countryCode="KE"
      />,
    );

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy.mock.calls[1][0].entityId).toBe(SECOND_RESOURCE_ID);
  });

  it('does not mount ResourceViewTracker on UUID redirects or cross-country 404s, and leaves ResourceDetailShell untouched', async () => {
    const detailShellSource = fs.readFileSync(
      path.join(WEB_ROOT, 'src/components/resource-detail/resource-detail-shell.tsx'),
      'utf8',
    );
    expect(detailShellSource).not.toContain('ResourceViewTracker');
    expect(detailShellSource).not.toContain('ingestAnalyticsEvent');

    const spy = vi.spyOn(browserApiClient, 'ingestAnalyticsEvent');
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`/api/v1/catalogue/resources/${RESOURCE_ID}`)) {
        return new Response(JSON.stringify({ data: mockResourceDetail }), { status: 200 });
      }
      return new Response(null, { status: 404 });
    }) as unknown as typeof fetch;

    const detailPageMod = await import('@/app/[country]/resources/[slug]/page');

    // UUID redirect path returns null without rendering tracker
    const uuidEl = await detailPageMod.default({
      params: Promise.resolve({ country: 'ke', slug: RESOURCE_ID }),
      searchParams: Promise.resolve({}),
    });
    expect(uuidEl).toBeNull();
    expect(mockPermanentRedirect).toHaveBeenCalled();

    // Missing/cross-country 404 returns null without rendering tracker
    const missingEl = await detailPageMod.default({
      params: Promise.resolve({ country: 'ug', slug: mockResourceDetail.slug }),
      searchParams: Promise.resolve({}),
    });
    expect(missingEl).toBeNull();
    expect(mockNotFound).toHaveBeenCalled();

    expect(spy).not.toHaveBeenCalled();
  });
});
