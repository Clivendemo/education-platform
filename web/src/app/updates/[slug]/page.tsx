import 'server-only';

import React from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { getServerEnv } from '@/config/server-env';
import { UpdateDetailView } from '@/components/updates/update-detail-view';
import type { PublicUpdateDetailDto, PublicUpdateSummaryDto } from '@/lib/api/types';

export const dynamic = 'force-dynamic';

interface RegionalUpdateDetailPageProps {
  params: Promise<{ slug: string }>;
}

const SAFE_PREFIX_REGEX = /^[a-z0-9-]+$/;

function sanitizeSafeUrl(
  rawUrl: string | null | undefined,
  fallbackPath: string,
): string {
  if (typeof rawUrl !== 'string') {
    return fallbackPath;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return fallbackPath;
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return fallbackPath;
  }
  return fallbackPath;
}

function serializeSafeJsonLd(payload: Record<string, unknown>): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

async function fetchPublicUpdateBySlug(
  slug: string,
): Promise<PublicUpdateDetailDto | null> {
  const { FASTIFY_INTERNAL_URL } = getServerEnv();
  const cleanSlug = slug.trim();
  if (!cleanSlug) return null;

  try {
    const res = await fetch(
      `${FASTIFY_INTERNAL_URL}/api/v1/updates/${encodeURIComponent(cleanSlug)}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      },
    );
    if (!res.ok) {
      return null;
    }
    const json = await res.json();
    return (json?.data as PublicUpdateDetailDto) || null;
  } catch {
    return null;
  }
}

async function fetchRelatedUpdates(
  slug: string,
): Promise<PublicUpdateSummaryDto[]> {
  const { FASTIFY_INTERNAL_URL } = getServerEnv();
  const cleanSlug = slug.trim();
  if (!cleanSlug) return [];

  try {
    const res = await fetch(
      `${FASTIFY_INTERNAL_URL}/api/v1/updates/${encodeURIComponent(cleanSlug)}/related?limit=3`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      },
    );
    if (!res.ok) {
      return [];
    }
    const json = await res.json();
    return Array.isArray(json?.data) ? (json.data as PublicUpdateSummaryDto[]) : [];
  } catch {
    return [];
  }
}

export async function generateMetadata({
  params,
}: RegionalUpdateDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const update = await fetchPublicUpdateBySlug(slug);

  if (!update || update.country !== null) {
    return {
      title: 'Education Update | ElimuPin',
      robots: { index: false, follow: false },
    };
  }

  const fallbackPath = `/updates/${encodeURIComponent(update.slug)}`;
  const canonicalUrl = sanitizeSafeUrl(
    update.seo?.canonicalUrl || update.canonicalUrl,
    fallbackPath,
  );
  const title = update.seo?.title || update.title;
  const description =
    update.seo?.description ||
    update.summary ||
    `${update.title} - Regional education update on ElimuPin.`;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: update.seo?.openGraph?.title || title,
      description: update.seo?.openGraph?.description || description,
      url: sanitizeSafeUrl(update.seo?.openGraph?.url, canonicalUrl),
      type: 'article',
      siteName: update.seo?.openGraph?.siteName || 'ElimuPin',
      locale: update.seo?.openGraph?.locale || 'en_KE',
    },
    twitter: {
      card: 'summary',
      title: update.seo?.twitter?.title || title,
      description: update.seo?.twitter?.description || description,
    },
    robots: update.seo?.robots || { index: true, follow: true },
  };
}

export default async function RegionalUpdateDetailPage({
  params,
}: RegionalUpdateDetailPageProps) {
  const { slug } = await params;
  const update = await fetchPublicUpdateBySlug(slug);

  if (!update) {
    notFound();
    return null;
  }

  // Country-specific updates belong under /<countryPrefix>/updates/<slug>
  if (update.country !== null) {
    const prefix = update.country.urlPrefix?.trim().toLowerCase() || '';
    if (prefix && SAFE_PREFIX_REGEX.test(prefix)) {
      permanentRedirect(`/${prefix}/updates/${encodeURIComponent(update.slug)}`);
      return null;
    }
    notFound();
    return null;
  }

  const relatedUpdates = await fetchRelatedUpdates(update.slug);

  const fallbackPath = `/updates/${encodeURIComponent(update.slug)}`;
  const safeCanonical = sanitizeSafeUrl(
    update.seo?.canonicalUrl || update.canonicalUrl,
    fallbackPath,
  );

  const jsonLdPayload: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: update.title,
    description:
      update.seo?.description || update.summary || `${update.title} - Regional Advisory`,
    datePublished: update.publishedAt,
    dateModified: update.updatedAt,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': safeCanonical,
    },
    url: safeCanonical,
    publisher: {
      '@type': 'Organization',
      name: update.seo?.openGraph?.siteName || 'ElimuPin',
    },
  };

  if (update.category?.name) {
    jsonLdPayload.articleSection = update.category.name;
  }

  return (
    <>
      <script type="application/ld+json">{serializeSafeJsonLd(jsonLdPayload)}</script>
      <UpdateDetailView update={update} relatedUpdates={relatedUpdates} />
    </>
  );
}
