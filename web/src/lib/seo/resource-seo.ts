import 'server-only';

import { getServerEnv } from '@/config/server-env';
import { publicEnv } from '@/config/public-env';
import {
  parseWholeKesFromMinor,
  resolveResourcePricingDisplay,
} from '@/lib/api/commerce-format';
import type {
  CatalogueResourceDetailDto,
  ResourceSeoMetadataDto,
} from '@/lib/api/types';
import { normalizeToCanonicalOriginUrl } from './site-origin';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PILLAR_DISPLAY_NAMES: Record<string, string> = {
  PAST_PAPERS: 'Past Papers',
  LESSON_PLANS: 'Lesson Plans',
  SCHEMES_OF_WORK: 'Schemes of Work',
  NOTES_REVISION: 'Notes & Revision',
  SCHOOL_DOCUMENTS: 'School Documents',
  ACADEMIC_CALENDAR: 'Academic Calendar',
  EDUCATION_UPDATES: 'Education Updates',
  TEACHER_RESOURCES: 'Teacher Resources',
};

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function buildFallbackResourceDescription(resource: CatalogueResourceDetailDto): string {
  const raw = resource.description?.trim();
  if (raw && raw.length > 0) {
    return normalizeWhitespace(raw);
  }

  const parts: string[] = [];
  if (resource.grade?.name && resource.subject?.name) {
    parts.push(`${resource.grade.name} ${resource.subject.name}`);
  } else if (resource.subject?.name) {
    parts.push(resource.subject.name);
  } else if (resource.grade?.name) {
    parts.push(resource.grade.name);
  }

  if (resource.curriculum?.name) {
    parts.push(`under the ${resource.curriculum.name} curriculum`);
  }

  const countryName = resource.country?.name || 'Kenya';
  parts.push(`in ${countryName}`);

  const typeName = resource.resourceType?.name || 'educational resource';
  return normalizeWhitespace(`${resource.title} - ${typeName} for ${parts.join(' ')}.`);
}

/**
 * Fetches SEO metadata from `/api/v1/seo/resources/:id` strictly using the resource UUID.
 * Returns `null` on non-UUID inputs, non-2xx responses, network failures, or timeouts so callers
 * can gracefully fall back to verified catalogue metadata.
 */
export async function fetchResourceSeoMetadata(
  resourceId: string,
): Promise<ResourceSeoMetadataDto | null> {
  const cleanId = typeof resourceId === 'string' ? resourceId.trim() : '';
  if (!UUID_REGEX.test(cleanId)) {
    return null;
  }

  const { FASTIFY_INTERNAL_URL } = getServerEnv();
  try {
    const res = await fetch(
      `${FASTIFY_INTERNAL_URL}/api/v1/seo/resources/${encodeURIComponent(cleanId)}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(3500),
      },
    );

    if (!res.ok) {
      return null;
    }

    const json = (await res.json()) as { data?: ResourceSeoMetadataDto } | null;
    if (!json || typeof json !== 'object' || !json.data || json.data.id !== cleanId) {
      return null;
    }

    return json.data;
  } catch {
    return null;
  }
}

export interface ResolvedResourcePageSeo {
  title: string;
  description: string;
  canonicalUrl: string;
  openGraph: {
    title: string;
    description: string;
    url: string;
    type: 'article';
    siteName: string;
    locale: string;
  };
  twitter: {
    card: 'summary';
    title: string;
    description: string;
  };
  robots: {
    index: boolean;
    follow: boolean;
  };
}

export function resolveResourcePageSeo(params: {
  resource: CatalogueResourceDetailDto;
  seoMetadata: ResourceSeoMetadataDto | null;
  countryPrefix: string;
  envMap?: NodeJS.ProcessEnv;
}): ResolvedResourcePageSeo {
  const { resource, seoMetadata, countryPrefix, envMap } = params;
  const cleanPrefix = (countryPrefix || resource.country?.urlPrefix || 'ke').toLowerCase().trim();
  const fallbackPath = `/${cleanPrefix}/resources/${encodeURIComponent(resource.slug)}`;

  const canonicalUrl = normalizeToCanonicalOriginUrl(
    seoMetadata?.canonicalUrl,
    fallbackPath,
    envMap,
  );

  const rawTitle =
    seoMetadata?.title?.trim() ||
    resource.publishedVersion?.title?.trim() ||
    resource.title.trim();
  const title = normalizeWhitespace(rawTitle);

  const description = normalizeWhitespace(
    seoMetadata?.description?.trim() || buildFallbackResourceDescription(resource),
  );

  const ogUrl = normalizeToCanonicalOriginUrl(
    seoMetadata?.openGraph?.url || seoMetadata?.canonicalUrl,
    fallbackPath,
    envMap,
  );

  const ogTitle = normalizeWhitespace(seoMetadata?.openGraph?.title?.trim() || title);
  const ogDescription = normalizeWhitespace(
    seoMetadata?.openGraph?.description?.trim() || description,
  );

  const siteName =
    seoMetadata?.openGraph?.siteName?.trim() || publicEnv.NEXT_PUBLIC_APP_NAME;
  const locale =
    seoMetadata?.openGraph?.locale?.trim() ||
    `en_${(resource.country?.isoCode || 'KE').toUpperCase()}`;

  const twitterTitle = normalizeWhitespace(
    seoMetadata?.twitter?.title?.trim() || title,
  );
  const twitterDescription = normalizeWhitespace(
    seoMetadata?.twitter?.description?.trim() || description,
  );

  return {
    title,
    description,
    canonicalUrl,
    openGraph: {
      title: ogTitle,
      description: ogDescription,
      url: ogUrl,
      type: 'article',
      siteName,
      locale,
    },
    twitter: {
      card: 'summary',
      title: twitterTitle,
      description: twitterDescription,
    },
    robots: seoMetadata?.robots ?? { index: true, follow: true },
  };
}

/**
 * Builds truthful Schema.org `LearningResource` JSON-LD strictly from verified backend data.
 * Never fabricates authors, publishers, creators, aggregateRating, reviews, or invalid offers.
 */
export function buildLearningResourceJsonLd(params: {
  resource: CatalogueResourceDetailDto;
  resolvedSeo: ResolvedResourcePageSeo;
}): Record<string, unknown> {
  const { resource, resolvedSeo } = params;

  const payload: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'LearningResource',
    '@id': resolvedSeo.canonicalUrl,
    url: resolvedSeo.canonicalUrl,
    name: resolvedSeo.title,
    description: resolvedSeo.description,
    inLanguage: 'en',
  };

  if (resource.resourceType?.name) {
    payload.learningResourceType = resource.resourceType.name;
  }

  const educationalLevels: string[] = [];
  if (resource.educationLevel?.name) {
    educationalLevels.push(resource.educationLevel.name);
  }
  if (resource.grade?.name) {
    educationalLevels.push(resource.grade.name);
  }
  if (educationalLevels.length === 1) {
    payload.educationalLevel = educationalLevels[0];
  } else if (educationalLevels.length > 1) {
    payload.educationalLevel = educationalLevels;
  }

  const aboutItems: Array<Record<string, unknown>> = [];
  if (resource.subject?.name) {
    aboutItems.push({ '@type': 'Thing', name: resource.subject.name });
  }
  if (resource.topic?.name) {
    aboutItems.push({ '@type': 'Thing', name: resource.topic.name });
  }
  if (aboutItems.length === 1) {
    payload.about = aboutItems[0];
  } else if (aboutItems.length > 1) {
    payload.about = aboutItems;
  }

  if (resource.curriculum?.name) {
    payload.educationalAlignment = {
      '@type': 'AlignmentObject',
      alignmentType: 'educationalFramework',
      educationalFramework: resource.curriculum.name,
      ...(resource.grade?.name ? { targetName: resource.grade.name } : {}),
    };
  }

  if (resource.publishedVersion?.publishedAt) {
    payload.datePublished = resource.publishedVersion.publishedAt;
  }

  const pricing = resolveResourcePricingDisplay({
    resourceId: resource.id,
    resourceSlug: resource.slug,
    countryCode: resource.country?.urlPrefix || 'ke',
    commerce: resource.commerce,
    qualityLabel: resource.qualityLabel,
  });

  if (pricing.kind === 'FREE') {
    payload.isAccessibleForFree = true;
    payload.offers = {
      '@type': 'Offer',
      price: '0',
      priceCurrency: resource.commerce?.currencyCode || 'KES',
      availability: 'https://schema.org/InStock',
      url: resolvedSeo.canonicalUrl,
    };
  } else if (pricing.kind === 'PAID_AVAILABLE') {
    const wholeKes = parseWholeKesFromMinor(resource.commerce?.priceMinor);
    if (wholeKes !== null && wholeKes > BigInt(0) && resource.commerce?.currencyCode === 'KES') {
      payload.isAccessibleForFree = false;
      payload.offers = {
        '@type': 'Offer',
        price: wholeKes.toString(),
        priceCurrency: 'KES',
        availability: 'https://schema.org/InStock',
        url: resolvedSeo.canonicalUrl,
      };
    } else {
      payload.isAccessibleForFree = false;
    }
  } else if (pricing.kind === 'PAID_UNAVAILABLE') {
    // Omit Offer when paid resource is unavailable for purchase
    payload.isAccessibleForFree = false;
  }

  return payload;
}

/**
 * Builds Schema.org `BreadcrumbList` JSON-LD aligned with the resource detail breadcrumbs.
 */
export function buildResourceBreadcrumbJsonLd(params: {
  resource: CatalogueResourceDetailDto;
  resolvedSeo: ResolvedResourcePageSeo;
  countryPrefix: string;
  envMap?: NodeJS.ProcessEnv;
}): Record<string, unknown> {
  const { resource, resolvedSeo, countryPrefix, envMap } = params;
  const cleanPrefix = (countryPrefix || resource.country?.urlPrefix || 'ke').toLowerCase().trim();
  const origin = new URL(resolvedSeo.canonicalUrl).origin;

  const items: Array<Record<string, unknown>> = [
    {
      '@type': 'ListItem',
      position: 1,
      name: 'Home',
      item: `${origin}/${cleanPrefix}`,
    },
    {
      '@type': 'ListItem',
      position: 2,
      name: 'Resources',
      item: `${origin}/${cleanPrefix}/resources`,
    },
  ];

  const pillarCode = resource.resourceType?.pillar;
  if (pillarCode) {
    const pillarLabel =
      PILLAR_DISPLAY_NAMES[pillarCode] ||
      resource.resourceType?.name ||
      pillarCode;
    items.push({
      '@type': 'ListItem',
      position: items.length + 1,
      name: pillarLabel,
      item: `${origin}/${cleanPrefix}/resources?pillar=${encodeURIComponent(pillarCode)}`,
    });
  }

  if (resource.grade?.name) {
    const gradeParam = resource.grade.code || resource.grade.name;
    items.push({
      '@type': 'ListItem',
      position: items.length + 1,
      name: resource.grade.name,
      item: `${origin}/${cleanPrefix}/resources?grade=${encodeURIComponent(gradeParam)}`,
    });
  }

  items.push({
    '@type': 'ListItem',
    position: items.length + 1,
    name: resolvedSeo.title,
    item: normalizeToCanonicalOriginUrl(
      resolvedSeo.canonicalUrl,
      `/${cleanPrefix}/resources/${encodeURIComponent(resource.slug)}`,
      envMap,
    ),
  });

  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items,
  };
}
