import 'server-only';

import { notFound, permanentRedirect } from 'next/navigation';
import { getServerEnv } from '@/config/server-env';
import type { CatalogueResourceDetailDto } from '@/lib/api/types';

export const dynamic = 'force-dynamic';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RootResourceAliasProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

async function fetchResourceByUuid(
  uuid: string,
): Promise<CatalogueResourceDetailDto | null> {
  const { FASTIFY_INTERNAL_URL } = getServerEnv();
  const url = `${FASTIFY_INTERNAL_URL}/api/v1/catalogue/resources/${encodeURIComponent(uuid)}`;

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

export default async function RootResourceAliasPage({
  params,
  searchParams,
}: RootResourceAliasProps) {
  const { slug } = await params;
  const trimmed = slug.trim();
  const isUuid = UUID_REGEX.test(trimmed);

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

  // If the parameter is a UUID, pre-resolve the resource to find its authentic country and canonical slug
  if (isUuid) {
    const resource = await fetchResourceByUuid(trimmed);
    if (!resource) {
      notFound();
      return null;
    }

    const authenticCountry = resource.country?.urlPrefix?.toLowerCase() || 'ke';
    permanentRedirect(`/${authenticCountry}/resources/${resource.slug}${qs ? `?${qs}` : ''}`);
    return null;
  }

  // If the parameter is a slug, redirect permanently to canonical Kenyan route (/ke/resources/[slug])
  permanentRedirect(`/ke/resources/${trimmed}${qs ? `?${qs}` : ''}`);
  return null;
}
