import 'server-only';

import React, { cache } from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { getServerEnv } from '@/config/server-env';
import { ResourceDetailShell } from '@/components/resource-detail/resource-detail-shell';
import { ResourceViewTracker } from '@/components/telemetry/resource-view-tracker';
import type { CatalogueResourceDetailDto } from '@/lib/api/types';
import {
  buildLearningResourceJsonLd,
  buildResourceBreadcrumbJsonLd,
  fetchResourceSeoMetadata,
  resolveResourcePageSeo,
} from '@/lib/seo/resource-seo';
import { serializeSafeJsonLd } from '@/lib/seo/site-origin';

export const dynamic = 'force-dynamic';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ResourceDetailPageProps {
  params: Promise<{ country: string; slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

const getCachedResourceDetail = cache(
  async (
    identifier: string,
    country?: string,
  ): Promise<CatalogueResourceDetailDto | null> => {
    const { FASTIFY_INTERNAL_URL } = getServerEnv();
    const url = country
      ? `${FASTIFY_INTERNAL_URL}/api/v1/catalogue/resources/${encodeURIComponent(identifier)}?country=${encodeURIComponent(country)}`
      : `${FASTIFY_INTERNAL_URL}/api/v1/catalogue/resources/${encodeURIComponent(identifier)}`;

    try {
      const res = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4000),
      });

      if (!res.ok) {
        return null;
      }

      const json = await res.json();
      return (json?.data as CatalogueResourceDetailDto) || null;
    } catch {
      return null;
    }
  },
);

const getCachedResourceSeoMetadata = cache(async (resourceId: string) => {
  return fetchResourceSeoMetadata(resourceId);
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ country: string; slug: string }>;
}): Promise<Metadata> {
  const { country, slug } = await params;
  const normalizedCountry = country.trim().toLowerCase();
  const trimmedSlug = slug.trim();
  const isUuid = UUID_REGEX.test(trimmedSlug);

  if (normalizedCountry !== 'ke' && !isUuid) {
    return {
      title: 'Resource Not Found',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  if (isUuid) {
    const resource = await getCachedResourceDetail(trimmedSlug);
    if (resource) {
      return {
        title: resource.title,
        description:
          resource.description || 'Quality-assured educational resource on ElimuPin.',
        robots: {
          index: false,
          follow: true,
        },
      };
    }
    return {
      title: 'Resource Details',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const resource = await getCachedResourceDetail(trimmedSlug, normalizedCountry);
  if (
    !resource ||
    resource.country?.urlPrefix?.toLowerCase() !== normalizedCountry
  ) {
    return {
      title: 'Resource Not Found',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const seoMetadata = await getCachedResourceSeoMetadata(resource.id);
  const resolved = resolveResourcePageSeo({
    resource,
    seoMetadata,
    countryPrefix: normalizedCountry,
  });

  return {
    title: resolved.title,
    description: resolved.description,
    alternates: {
      canonical: resolved.canonicalUrl,
    },
    openGraph: {
      title: resolved.openGraph.title,
      description: resolved.openGraph.description,
      url: resolved.openGraph.url,
      type: resolved.openGraph.type,
      siteName: resolved.openGraph.siteName,
      locale: resolved.openGraph.locale,
    },
    twitter: {
      card: resolved.twitter.card,
      title: resolved.twitter.title,
      description: resolved.twitter.description,
    },
    robots: resolved.robots,
  };
}

export default async function ResourceDetailPage({
  params,
  searchParams,
}: ResourceDetailPageProps) {
  const { country, slug } = await params;
  const normalizedCountry = country.toLowerCase().trim();
  const trimmedSlug = slug.trim();
  const isUuid = UUID_REGEX.test(trimmedSlug);

  const resolvedQuery = await searchParams;
  const urlParams = new URLSearchParams();
  for (const [key, value] of Object.entries(resolvedQuery)) {
    if (value !== undefined) {
      if (Array.isArray(value)) {
        for (const v of value) urlParams.append(key, v);
      } else {
        urlParams.set(key, value);
      }
    }
  }
  const qs = urlParams.toString();

  // If a UUID was requested, resolve resource and issue 308 permanentRedirect to authentic canonical country & slug
  if (isUuid) {
    const resource = await getCachedResourceDetail(trimmedSlug);
    if (!resource) {
      notFound();
      return null;
    }

    const authenticCountry = resource.country?.urlPrefix?.toLowerCase() || 'ke';
    const canonicalDestination = `/${authenticCountry}/resources/${resource.slug}${qs ? `?${qs}` : ''}`;
    permanentRedirect(canonicalDestination);
    return null;
  }

  if (normalizedCountry !== 'ke') {
    notFound();
    return null;
  }

  // Slug lookup with country scope
  const resource = await getCachedResourceDetail(trimmedSlug, normalizedCountry);
  if (!resource) {
    notFound();
    return null;
  }

  // Cross-country slug isolation verification
  if (resource.country?.urlPrefix?.toLowerCase() !== normalizedCountry) {
    notFound();
    return null;
  }

  const seoMetadata = await getCachedResourceSeoMetadata(resource.id);
  const resolvedSeo = resolveResourcePageSeo({
    resource,
    seoMetadata,
    countryPrefix: normalizedCountry,
  });

  const learningResourceJsonLd = buildLearningResourceJsonLd({
    resource,
    resolvedSeo,
  });
  const breadcrumbJsonLd = buildResourceBreadcrumbJsonLd({
    resource,
    resolvedSeo,
    countryPrefix: normalizedCountry,
  });

  const canonicalPath = `/${normalizedCountry}/resources/${resource.slug}`;

  return (
    <>
      <script type="application/ld+json">
        {serializeSafeJsonLd(learningResourceJsonLd)}
      </script>
      <script type="application/ld+json">
        {serializeSafeJsonLd(breadcrumbJsonLd)}
      </script>
      <ResourceDetailShell resource={resource} />
      <ResourceViewTracker
        resourceId={resource.id}
        canonicalPath={canonicalPath}
        countryCode={resource.country?.isoCode || 'KE'}
      />
    </>
  );
}
