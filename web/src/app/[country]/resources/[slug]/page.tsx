import 'server-only';

import React from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { getServerEnv } from '@/config/server-env';
import { ResourceDetailShell } from '@/components/resource-detail/resource-detail-shell';
import type { CatalogueResourceDetailDto } from '@/lib/api/types';

export const dynamic = 'force-dynamic';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ResourceDetailPageProps {
  params: Promise<{ country: string; slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

async function fetchResourceDetail(
  identifier: string,
  country?: string,
): Promise<CatalogueResourceDetailDto | null> {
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
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ country: string; slug: string }>;
}): Promise<Metadata> {
  const { country, slug } = await params;
  const isUuid = UUID_REGEX.test(slug.trim());

  if (isUuid) {
    const resource = await fetchResourceDetail(slug.trim());
    if (resource) {
      return {
        title: `${resource.title} | ElimuPin`,
        description: resource.description || 'Quality-assured educational resource on ElimuPin.',
      };
    }
    return {
      title: 'Resource Details | ElimuPin',
    };
  }

  const resource = await fetchResourceDetail(slug.trim(), country.trim().toLowerCase());
  if (!resource) {
    return {
      title: 'Resource Not Found | ElimuPin',
    };
  }

  return {
    title: `${resource.title} | ElimuPin Kenya`,
    description:
      resource.description ||
      `Download and review ${resource.title} on ElimuPin Kenya educational resource platform.`,
    alternates: {
      canonical: `/${resource.country?.urlPrefix || country}/resources/${resource.slug}`,
    },
    openGraph: {
      title: `${resource.title} | ElimuPin Kenya`,
      description:
        resource.description ||
        `Download and review ${resource.title} on ElimuPin Kenya educational resource platform.`,
      type: 'article',
    },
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
    const resource = await fetchResourceDetail(trimmedSlug);
    if (!resource) {
      notFound();
      return null;
    }

    const authenticCountry = resource.country?.urlPrefix?.toLowerCase() || 'ke';
    const canonicalDestination = `/${authenticCountry}/resources/${resource.slug}${qs ? `?${qs}` : ''}`;
    permanentRedirect(canonicalDestination);
    return null;
  }

  // Slug lookup with country scope
  const resource = await fetchResourceDetail(trimmedSlug, normalizedCountry);
  if (!resource) {
    notFound();
    return null;
  }

  // Cross-country slug isolation verification
  if (resource.country?.urlPrefix?.toLowerCase() !== normalizedCountry) {
    notFound();
    return null;
  }

  return <ResourceDetailShell resource={resource} />;
}
