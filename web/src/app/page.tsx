import type { Metadata } from 'next';
import React from 'react';
import { KenyaHomepage } from '@/components/homepage/kenya-homepage';
import { publicEnv } from '@/config/public-env';
import { normalizeToCanonicalOriginUrl } from '@/lib/seo/site-origin';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const appName = publicEnv.NEXT_PUBLIC_APP_NAME;
  const title = `${appName} — Kenyan Curriculum & Educator Resource Platform`;
  const description =
    'Curriculum-aligned CBC learning materials, past papers, schemes of work, Ministry updates, and academic calendar tools built for Kenyan classrooms and educators.';
  const canonicalUrl = normalizeToCanonicalOriginUrl('/ke', '/ke');

  return {
    title: {
      absolute: title,
    },
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      type: 'website',
      siteName: appName,
      locale: 'en_KE',
    },
    twitter: {
      card: 'summary',
      title,
      description,
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

export default async function HomePage() {
  return <KenyaHomepage />;
}
