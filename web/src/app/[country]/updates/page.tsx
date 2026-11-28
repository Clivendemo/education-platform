import 'server-only';

import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getServerEnv } from '@/config/server-env';
import { UpdatesHubShell } from '@/components/updates/updates-hub-shell';
import type {
  CurriculumTaxonomyItem,
  EducationUpdateCategoryDto,
  PaginatedUpdatesResponseDto,
} from '@/lib/api/types';

export const dynamic = 'force-dynamic';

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
      title: 'Education Updates Not Found | ElimuPin',
    };
  }

  const resolved = await searchParams;
  const q =
    typeof resolved.q === 'string'
      ? resolved.q.trim()
      : typeof resolved.search === 'string'
        ? resolved.search.trim()
        : '';
  const category =
    typeof resolved.category === 'string' ? resolved.category.trim() : '';

  const title = q
    ? `Search Updates: "${q}" | ElimuPin Kenya`
    : category
      ? `${category.replace(/-/g, ' ')} Updates | ElimuPin Kenya`
      : 'Education Updates & Official Circulars | ElimuPin Kenya';

  return {
    title,
    description:
      'Official ministry circulars, curriculum announcements, assessment advisories, and regional education notices for Kenya.',
    alternates: {
      canonical: '/ke/updates',
    },
    openGraph: {
      title,
      description:
        'Official ministry circulars, curriculum announcements, assessment advisories, and regional education notices for Kenya.',
      type: 'website',
    },
  };
}

interface CountryUpdatesPageProps {
  params: Promise<{ country: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

async function fetchUpdatesHubData(queryString: string): Promise<{
  updates: PaginatedUpdatesResponseDto;
  categories: EducationUpdateCategoryDto[];
  curricula: CurriculumTaxonomyItem[];
  hasError: boolean;
}> {
  const { FASTIFY_INTERNAL_URL } = getServerEnv();

  const emptyUpdates: PaginatedUpdatesResponseDto = {
    data: [],
    meta: { page: 1, pageSize: 20, total: 0, hasMore: false },
  };

  try {
    const [updatesRes, categoriesRes, curriculaRes] = await Promise.all([
      fetch(`${FASTIFY_INTERNAL_URL}/api/v1/updates?${queryString}`, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      }),
      fetch(`${FASTIFY_INTERNAL_URL}/api/v1/updates/categories`, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      }),
      fetch(`${FASTIFY_INTERNAL_URL}/api/v1/curricula?country=ke`, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      }),
    ]);

    const hasError = !updatesRes.ok;
    const updatesJson = updatesRes.ok ? await updatesRes.json() : null;
    const categoriesJson = categoriesRes.ok ? await categoriesRes.json() : null;
    const curriculaJson = curriculaRes.ok ? await curriculaRes.json() : null;

    return {
      updates: updatesJson
        ? {
            data: Array.isArray(updatesJson.data) ? updatesJson.data : [],
            meta: updatesJson.meta || emptyUpdates.meta,
          }
        : emptyUpdates,
      categories: Array.isArray(categoriesJson?.data) ? categoriesJson.data : [],
      curricula: Array.isArray(curriculaJson?.data) ? curriculaJson.data : [],
      hasError,
    };
  } catch {
    return {
      updates: emptyUpdates,
      categories: [],
      curricula: [],
      hasError: true,
    };
  }
}

export default async function CountryUpdatesPage({
  params,
  searchParams,
}: CountryUpdatesPageProps) {
  const { country } = await params;
  const normalizedCountry = country.toLowerCase().trim();

  if (normalizedCountry !== 'ke') {
    notFound();
  }

  const resolvedQuery = await searchParams;
  const searchQuery =
    typeof resolvedQuery.q === 'string'
      ? resolvedQuery.q.trim()
      : typeof resolvedQuery.search === 'string'
        ? resolvedQuery.search.trim()
        : '';
  const selectedCategory =
    typeof resolvedQuery.category === 'string' ? resolvedQuery.category.trim() : '';
  const selectedCurriculum =
    typeof resolvedQuery.curriculum === 'string' ? resolvedQuery.curriculum.trim() : '';
  const pageNumber =
    typeof resolvedQuery.page === 'string' && !Number.isNaN(Number(resolvedQuery.page))
      ? Math.max(1, parseInt(resolvedQuery.page, 10))
      : 1;

  const urlParams = new URLSearchParams();
  urlParams.set('country', 'ke');
  urlParams.set('includeRegional', 'true');
  if (searchQuery) {
    urlParams.set('search', searchQuery);
  }
  if (selectedCategory) {
    urlParams.set('category', selectedCategory);
  }
  if (selectedCurriculum) {
    urlParams.set('curriculum', selectedCurriculum);
  }
  urlParams.set('page', String(pageNumber));
  urlParams.set('pageSize', '20');

  const { updates, categories, curricula, hasError } = await fetchUpdatesHubData(
    urlParams.toString(),
  );

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">
      <UpdatesHubShell
        country="ke"
        initialData={updates}
        categories={categories}
        curricula={curricula}
        searchQuery={searchQuery}
        selectedCategory={selectedCategory}
        selectedCurriculum={selectedCurriculum}
        page={pageNumber}
        hasError={hasError}
      />
    </div>
  );
}
