import 'server-only';

import type { MetadataRoute } from 'next';
import { getServerEnv } from '@/config/server-env';
import type {
  CatalogueResourceItemDto,
  OfficialCalendarEventItemDto,
  PublicUpdateSummaryDto,
} from '@/lib/api/types';
import { resolvePublicSiteOrigin } from './site-origin';

export const SITEMAP_MAX_URLS = 50_000;
export const DEFAULT_SITEMAP_FETCH_CONCURRENCY = 4;
const MAX_SITEMAP_FETCH_CONCURRENCY = 8;
const PAGE_SIZE = 100;
const REQUEST_TIMEOUT_MS = 8_000;
const SAFE_SLUG_REGEX = /^[a-z0-9][a-z0-9-]*$/i;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const XML_UNSAFE_URL_CHARS = /[<>&"'\s]/;

export class SitemapGenerationError extends Error {
  public readonly code: string;
  public readonly source: 'origin' | 'resources' | 'updates' | 'calendar' | 'protocol';

  constructor(
    message: string,
    code: string,
    source: 'origin' | 'resources' | 'updates' | 'calendar' | 'protocol',
  ) {
    super(message);
    this.name = 'SitemapGenerationError';
    this.code = code;
    this.source = source;
  }
}

export class SitemapProtocolLimitError extends SitemapGenerationError {
  public readonly totalCount: number;

  constructor(totalCount: number) {
    super(
      `Sitemap URL count (${totalCount}) exceeds the Sitemaps.org single-file limit of ${SITEMAP_MAX_URLS}. Multi-sitemap splitting requires separate architectural approval.`,
      'SITEMAP_PROTOCOL_LIMIT_EXCEEDED',
      'protocol',
    );
    this.name = 'SitemapProtocolLimitError';
    this.totalCount = totalCount;
  }
}

interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
}

interface PaginatedApiEnvelope<T> {
  data: T[];
  meta: PaginationMeta;
}

function logSanitizedOperationalError(
  source: SitemapGenerationError['source'],
  code: string,
  detail: string,
): void {
  // Never log secrets, internal hostnames, cookies, or PII
  console.error(`[sitemap] failure source=${source} code=${code} detail="${detail}"`);
}

function parseValidDate(raw: string | null | undefined): Date | undefined {
  if (!raw || typeof raw !== 'string') {
    return undefined;
  }
  const timestamp = Date.parse(raw);
  if (!Number.isFinite(timestamp)) {
    return undefined;
  }
  return new Date(timestamp);
}

function isSafeSitemapUrl(url: string): boolean {
  if (XML_UNSAFE_URL_CHARS.test(url)) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function validatePaginationMeta(
  rawMeta: unknown,
  expectedPage: number,
  source: 'resources' | 'updates',
): PaginationMeta {
  if (!rawMeta || typeof rawMeta !== 'object') {
    throw new SitemapGenerationError(
      `Malformed pagination metadata from ${source}.`,
      'SITEMAP_MALFORMED_META',
      source,
    );
  }

  const meta = rawMeta as Record<string, unknown>;
  const page = meta.page;
  const pageSize = meta.pageSize;
  const total = meta.total;
  const hasMore = meta.hasMore;

  if (
    typeof page !== 'number' ||
    !Number.isInteger(page) ||
    page !== expectedPage ||
    typeof pageSize !== 'number' ||
    !Number.isInteger(pageSize) ||
    pageSize <= 0 ||
    pageSize > PAGE_SIZE ||
    typeof total !== 'number' ||
    !Number.isInteger(total) ||
    total < 0 ||
    typeof hasMore !== 'boolean'
  ) {
    throw new SitemapGenerationError(
      `Invalid pagination values from ${source} on page ${expectedPage}.`,
      'SITEMAP_INVALID_META',
      source,
    );
  }

  return { page, pageSize, total, hasMore };
}

async function fetchJsonWithGuard(
  url: string,
  source: 'resources' | 'updates' | 'calendar',
  fetchImpl: typeof fetch,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const errorName = err instanceof Error ? err.name : 'FetchError';
    throw new SitemapGenerationError(
      `Upstream ${source} request failed (${errorName}).`,
      'SITEMAP_UPSTREAM_NETWORK_ERROR',
      source,
    );
  }

  if (!response.ok) {
    throw new SitemapGenerationError(
      `Upstream ${source} responded with HTTP ${response.status}.`,
      'SITEMAP_UPSTREAM_HTTP_ERROR',
      source,
    );
  }

  try {
    return await response.json();
  } catch {
    throw new SitemapGenerationError(
      `Upstream ${source} returned invalid JSON.`,
      'SITEMAP_INVALID_JSON',
      source,
    );
  }
}

interface ValidatedPage<T> {
  page: number;
  data: T[];
  meta: PaginationMeta;
}

function normalizeConcurrency(rawConcurrency?: number): number {
  if (
    typeof rawConcurrency !== 'number' ||
    !Number.isInteger(rawConcurrency) ||
    rawConcurrency < 1
  ) {
    return DEFAULT_SITEMAP_FETCH_CONCURRENCY;
  }
  return Math.min(rawConcurrency, MAX_SITEMAP_FETCH_CONCURRENCY);
}

async function fetchAndValidatePage<T extends { id?: unknown }>(params: {
  page: number;
  source: 'resources' | 'updates';
  buildPageUrl: (page: number) => string;
  fetchImpl: typeof fetch;
  maxAllowedItems: number;
}): Promise<ValidatedPage<T>> {
  const { page, source, buildPageUrl, fetchImpl, maxAllowedItems } = params;
  const json = await fetchJsonWithGuard(buildPageUrl(page), source, fetchImpl);
  if (!json || typeof json !== 'object' || !Array.isArray((json as PaginatedApiEnvelope<T>).data)) {
    throw new SitemapGenerationError(
      `Malformed collection payload from ${source} on page ${page}.`,
      'SITEMAP_MALFORMED_PAYLOAD',
      source,
    );
  }

  const payload = json as PaginatedApiEnvelope<T>;
  const meta = validatePaginationMeta(payload.meta, page, source);
  const pageData = payload.data;

  if (meta.total > maxAllowedItems) {
    throw new SitemapProtocolLimitError(meta.total);
  }

  if (pageData.length === 0 && meta.hasMore) {
    throw new SitemapGenerationError(
      `Empty page returned with hasMore=true from ${source} on page ${page}.`,
      'SITEMAP_EMPTY_PAGE_WITH_HAS_MORE',
      source,
    );
  }

  if (meta.hasMore && meta.page * meta.pageSize >= meta.total) {
    throw new SitemapGenerationError(
      `Inconsistent pagination totals from ${source}: hasMore=true despite page*pageSize >= total.`,
      'SITEMAP_INCONSISTENT_TOTAL',
      source,
    );
  }

  return { page, data: pageData, meta };
}

function appendValidatedPageRows<T extends { id?: unknown }>(params: {
  validatedPage: ValidatedPage<T>;
  source: 'resources' | 'updates';
  seenIds: Set<string>;
  items: T[];
  maxAllowedItems: number;
}): void {
  const { validatedPage, source, seenIds, items, maxAllowedItems } = params;
  const { page, data: pageData } = validatedPage;
  let newOnThisPage = 0;

  for (const row of pageData) {
    if (!row || typeof row !== 'object' || typeof row.id !== 'string' || row.id.trim().length === 0) {
      throw new SitemapGenerationError(
        `Missing item identifier from ${source} on page ${page}.`,
        'SITEMAP_MISSING_ITEM_ID',
        source,
      );
    }
    const id = row.id.trim();
    if (seenIds.has(id)) {
      throw new SitemapGenerationError(
        `Duplicate item or stalled pagination detected in ${source} on page ${page}.`,
        'SITEMAP_DUPLICATE_OR_STALLED_PAGE',
        source,
      );
    }
    seenIds.add(id);
    items.push(row);
    newOnThisPage += 1;

    if (items.length > maxAllowedItems) {
      throw new SitemapProtocolLimitError(items.length);
    }
  }

  if (pageData.length > 0 && newOnThisPage === 0) {
    throw new SitemapGenerationError(
      `Stalled page with zero unseen items from ${source} on page ${page}.`,
      'SITEMAP_STALLED_PAGE',
      source,
    );
  }
}

async function fetchAllPaginatedCollection<T extends { id?: unknown }>(params: {
  source: 'resources' | 'updates';
  buildPageUrl: (page: number) => string;
  fetchImpl: typeof fetch;
  maxAllowedItems: number;
  concurrency?: number;
}): Promise<{ items: T[]; reportedTotal: number }> {
  const { source, buildPageUrl, fetchImpl, maxAllowedItems } = params;
  const concurrency = normalizeConcurrency(params.concurrency);
  const items: T[] = [];
  const seenIds = new Set<string>();

  // 1. Fetch page 1 first to determine authoritative total, pageSize, and whether more pages exist
  const firstPage = await fetchAndValidatePage<T>({
    page: 1,
    source,
    buildPageUrl,
    fetchImpl,
    maxAllowedItems,
  });

  const initialTotal = firstPage.meta.total;
  const pageSize = firstPage.meta.pageSize;

  appendValidatedPageRows({
    validatedPage: firstPage,
    source,
    seenIds,
    items,
    maxAllowedItems,
  });

  if (!firstPage.meta.hasMore) {
    if (seenIds.size < initialTotal) {
      throw new SitemapGenerationError(
        `Incomplete ${source} pagination: collected ${seenIds.size} unique items but total=${initialTotal}.`,
        'SITEMAP_INCOMPLETE_COLLECTION',
        source,
      );
    }
    return { items, reportedTotal: initialTotal };
  }

  // 2. Fetch remaining pages in deterministic, bounded-concurrency batches
  const expectedTotalPages = Math.ceil(initialTotal / pageSize);
  const remainingPages: number[] = [];
  for (let p = 2; p <= expectedTotalPages; p += 1) {
    remainingPages.push(p);
  }

  let lastPageHasMore: boolean = firstPage.meta.hasMore;

  for (let offset = 0; offset < remainingPages.length; offset += concurrency) {
    const batchPages = remainingPages.slice(offset, offset + concurrency);
    const batchResults = await Promise.all(
      batchPages.map((p) =>
        fetchAndValidatePage<T>({
          page: p,
          source,
          buildPageUrl,
          fetchImpl,
          maxAllowedItems,
        }),
      ),
    );

    // Merge strictly in ascending page order to preserve deterministic ordering
    for (const pageResult of batchResults) {
      if (pageResult.meta.total !== initialTotal) {
        throw new SitemapGenerationError(
          `Inconsistent pagination totals from ${source}: expected total=${initialTotal} but page ${pageResult.page} reported total=${pageResult.meta.total}.`,
          'SITEMAP_INCONSISTENT_TOTAL',
          source,
        );
      }

      if (!pageResult.meta.hasMore && pageResult.page < expectedTotalPages) {
        throw new SitemapGenerationError(
          `Incomplete ${source} pagination: hasMore=false on page ${pageResult.page} before expected final page ${expectedTotalPages}.`,
          'SITEMAP_INCOMPLETE_COLLECTION',
          source,
        );
      }

      appendValidatedPageRows({
        validatedPage: pageResult,
        source,
        seenIds,
        items,
        maxAllowedItems,
      });

      lastPageHasMore = pageResult.meta.hasMore;
    }
  }

  if (lastPageHasMore || seenIds.size < initialTotal) {
    throw new SitemapGenerationError(
      `Incomplete ${source} pagination: collected ${seenIds.size} unique items out of total=${initialTotal}.`,
      'SITEMAP_INCOMPLETE_COLLECTION',
      source,
    );
  }

  return { items, reportedTotal: initialTotal };
}

async function fetchOfficialCalendarEvents(
  internalBaseUrl: string,
  fetchImpl: typeof fetch,
): Promise<OfficialCalendarEventItemDto[]> {
  const json = await fetchJsonWithGuard(
    `${internalBaseUrl}/api/v1/calendar/official?country=ke`,
    'calendar',
    fetchImpl,
  );

  if (
    !json ||
    typeof json !== 'object' ||
    !(json as { data?: unknown }).data ||
    typeof (json as { data?: unknown }).data !== 'object' ||
    !Array.isArray(((json as { data: { events?: unknown } }).data).events)
  ) {
    throw new SitemapGenerationError(
      'Malformed official calendar response for sitemap.',
      'SITEMAP_MALFORMED_CALENDAR',
      'calendar',
    );
  }

  return (json as { data: { events: OfficialCalendarEventItemDto[] } }).data.events;
}

export interface BuildSitemapOptions {
  envMap?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  internalBaseUrl?: string;
  concurrency?: number;
}

export async function buildElimuPinSitemap(
  options: BuildSitemapOptions = {},
): Promise<MetadataRoute.Sitemap> {
  const envMap = options.envMap ?? process.env;
  const fetchImpl = options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
  const concurrency = normalizeConcurrency(options.concurrency);

  let origin: string;
  try {
    origin = resolvePublicSiteOrigin(envMap);
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
        ? err.code
        : 'CANONICAL_ORIGIN_INVALID';
    logSanitizedOperationalError('origin', code, 'Invalid canonical domain configuration');
    throw new SitemapGenerationError(
      'Cannot build sitemap without a valid canonical origin.',
      code,
      'origin',
    );
  }

  const internalBaseUrl = (
    options.internalBaseUrl ?? getServerEnv(envMap).FASTIFY_INTERNAL_URL
  ).replace(/\/+$/, '');

  const staticEntries: MetadataRoute.Sitemap = [
    {
      url: `${origin}/ke`,
      changeFrequency: 'daily',
      priority: 1.0,
    },
    {
      url: `${origin}/ke/resources`,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${origin}/ke/updates`,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${origin}/ke/calendar`,
      changeFrequency: 'weekly',
      priority: 0.8,
    },
  ];

  const remainingForCollections = SITEMAP_MAX_URLS - staticEntries.length;

  try {
    const [resourcesResult, updatesResult, calendarEvents] = await Promise.all([
      fetchAllPaginatedCollection<CatalogueResourceItemDto>({
        source: 'resources',
        buildPageUrl: (page) =>
          `${internalBaseUrl}/api/v1/catalogue/resources?country=ke&sort=oldest&page=${page}&pageSize=${PAGE_SIZE}`,
        fetchImpl,
        maxAllowedItems: remainingForCollections,
        concurrency,
      }),
      fetchAllPaginatedCollection<PublicUpdateSummaryDto>({
        source: 'updates',
        buildPageUrl: (page) =>
          `${internalBaseUrl}/api/v1/updates?country=ke&includeRegional=true&page=${page}&pageSize=${PAGE_SIZE}`,
        fetchImpl,
        maxAllowedItems: remainingForCollections,
        concurrency,
      }),
      fetchOfficialCalendarEvents(internalBaseUrl, fetchImpl),
    ]);

    const entries: MetadataRoute.Sitemap = [];
    const seenUrls = new Set<string>();

    const appendEntry = (entry: MetadataRoute.Sitemap[number]) => {
      if (!isSafeSitemapUrl(entry.url)) {
        return;
      }
      if (seenUrls.has(entry.url)) {
        return;
      }
      seenUrls.add(entry.url);
      if (entries.length + 1 > SITEMAP_MAX_URLS) {
        throw new SitemapProtocolLimitError(entries.length + 1);
      }
      entries.push(entry);
    };

    for (const staticEntry of staticEntries) {
      appendEntry(staticEntry);
    }

    for (const resource of resourcesResult.items) {
      const prefix = resource.country?.urlPrefix?.trim().toLowerCase();
      const slug = typeof resource.slug === 'string' ? resource.slug.trim() : '';
      if (prefix !== 'ke' || !SAFE_SLUG_REGEX.test(slug)) {
        continue;
      }
      const lastModified = parseValidDate(resource.publishedVersion?.publishedAt);
      appendEntry({
        url: `${origin}/ke/resources/${encodeURIComponent(slug)}`,
        ...(lastModified ? { lastModified } : {}),
        changeFrequency: 'weekly',
        priority: 0.8,
      });
    }

    for (const update of updatesResult.items) {
      const slug = typeof update.slug === 'string' ? update.slug.trim() : '';
      if (!SAFE_SLUG_REGEX.test(slug)) {
        continue;
      }
      let url: string | null = null;
      if (update.country === null) {
        url = `${origin}/updates/${encodeURIComponent(slug)}`;
      } else if (update.country?.urlPrefix?.trim().toLowerCase() === 'ke') {
        url = `${origin}/ke/updates/${encodeURIComponent(slug)}`;
      }
      if (!url) {
        continue;
      }
      const lastModified = parseValidDate(update.publishedAt);
      appendEntry({
        url,
        ...(lastModified ? { lastModified } : {}),
        changeFrequency: 'weekly',
        priority: 0.7,
      });
    }

    for (const event of calendarEvents) {
      const id = typeof event.id === 'string' ? event.id.trim() : '';
      if (!UUID_REGEX.test(id) || event.status === 'CANCELLED') {
        continue;
      }
      const lastModified = parseValidDate(event.updatedAt || event.createdAt);
      appendEntry({
        url: `${origin}/ke/calendar/${encodeURIComponent(id)}`,
        ...(lastModified ? { lastModified } : {}),
        changeFrequency: 'monthly',
        priority: 0.6,
      });
    }

    return entries;
  } catch (err) {
    if (err instanceof SitemapGenerationError) {
      logSanitizedOperationalError(err.source, err.code, err.message);
      throw err;
    }
    logSanitizedOperationalError(
      'protocol',
      'SITEMAP_UNEXPECTED_ERROR',
      'Unexpected sitemap generation failure',
    );
    throw new SitemapGenerationError(
      'Unexpected failure while generating sitemap.',
      'SITEMAP_UNEXPECTED_ERROR',
      'protocol',
    );
  }
}
