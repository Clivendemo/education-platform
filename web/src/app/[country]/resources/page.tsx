import 'server-only';

import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getServerEnv } from '@/config/server-env';
import { DiscoveryShell } from '@/components/discovery/discovery-shell';
import { publicEnv } from '@/config/public-env';
import { normalizeToCanonicalOriginUrl } from '@/lib/seo/site-origin';
import type { DiscoveryResponse } from '@/lib/api/types';

export const dynamic = 'force-dynamic';

function hasNonEmptyQueryParams(
  query: Record<string, string | string[] | undefined>,
): boolean {
  return Object.values(query).some((value) => {
    if (Array.isArray(value)) {
      return value.some((item) => typeof item === 'string' && item.trim().length > 0);
    }
    return typeof value === 'string' && value.trim().length > 0;
  });
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ country: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}): Promise<Metadata> {
  const { country } = await params;
  if (country.toLowerCase().trim() !== 'ke') {
    return {
      title: 'Resources Not Available',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const resolved = await searchParams;
  const q = typeof resolved.q === 'string' ? resolved.q.trim() : '';
  const pillar = typeof resolved.pillar === 'string' ? resolved.pillar.trim() : '';
  const hasQuery = hasNonEmptyQueryParams(resolved);
  const canonicalUrl = normalizeToCanonicalOriginUrl('/ke/resources', '/ke/resources');

  const title = q
    ? `Search: "${q}" | Resources | ElimuPin Kenya`
    : pillar
      ? `${pillar.replace(/_/g, ' ')} | Resources | ElimuPin Kenya`
      : 'Public Resource Discovery & CBC Search | ElimuPin Kenya';
  const description =
    'Search and browse quality-assured educational resources, past examinations, schemes of work and CBC materials across Kenya.';

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      type: 'website',
      siteName: publicEnv.NEXT_PUBLIC_APP_NAME,
      locale: 'en_KE',
    },
    twitter: {
      card: 'summary',
      title,
      description,
    },
    robots: hasQuery
      ? {
          index: false,
          follow: true,
        }
      : {
          index: true,
          follow: true,
        },
  };
}

interface CountryResourcesPageProps {
  params: Promise<{ country: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

async function fetchDiscoveryData(
  searchQuery: string,
  queryString: string,
): Promise<{ discoveryData: DiscoveryResponse; hasError: boolean }> {
  const { FASTIFY_INTERNAL_URL } = getServerEnv();
  const endpoint = searchQuery.trim().length > 0
    ? `${FASTIFY_INTERNAL_URL}/api/v1/search/resources?${queryString}`
    : `${FASTIFY_INTERNAL_URL}/api/v1/catalogue/resources?${queryString}`;

  const emptyResponse: DiscoveryResponse = {
    data: [],
    meta: { page: 1, pageSize: 20, total: 0, hasMore: false },
  };

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      return {
        discoveryData: emptyResponse,
        hasError: true,
      };
    }

    const json = await res.json();
    if (!json || typeof json !== 'object') {
      return {
        discoveryData: emptyResponse,
        hasError: true,
      };
    }

    return {
      discoveryData: {
        data: Array.isArray(json.data) ? json.data : [],
        meta: json.meta || emptyResponse.meta,
      },
      hasError: false,
    };
  } catch {
    return {
      discoveryData: emptyResponse,
      hasError: true,
    };
  }
}

export default async function CountryResourcesPage({
  params,
  searchParams,
}: CountryResourcesPageProps) {
  const { country } = await params;
  const normalizedCountry = country.toLowerCase().trim();

  // Baseline country is Kenya ('ke')
  if (normalizedCountry !== 'ke') {
    notFound();
  }

  const resolvedQuery = await searchParams;
  const urlParams = new URLSearchParams();
  urlParams.set('country', 'ke');

  for (const [key, value] of Object.entries(resolvedQuery)) {
    if (value !== undefined) {
      if (Array.isArray(value)) {
        for (const v of value) {
          urlParams.append(key, v);
        }
      } else {
        urlParams.set(key, value);
      }
    }
  }

  const searchQuery = typeof resolvedQuery.q === 'string' ? resolvedQuery.q.trim() : '';
  const pillar = typeof resolvedQuery.pillar === 'string' ? resolvedQuery.pillar.trim() : '';
  const quality = typeof resolvedQuery.quality === 'string' ? resolvedQuery.quality.trim() : '';
  const pageNumber =
    typeof resolvedQuery.page === 'string' && !isNaN(Number(resolvedQuery.page))
      ? Math.max(1, parseInt(resolvedQuery.page, 10))
      : 1;

  const { discoveryData, hasError } = await fetchDiscoveryData(
    searchQuery,
    urlParams.toString(),
  );

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">
      <DiscoveryShell
        country="ke"
        initialData={discoveryData}
        searchQuery={searchQuery}
        pillar={pillar}
        quality={quality}
        page={pageNumber}
        hasError={hasError}
      />
    </div>
  );
}
