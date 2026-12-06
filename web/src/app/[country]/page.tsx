import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { KenyaHomepage } from '@/components/homepage/kenya-homepage';
import { publicEnv } from '@/config/public-env';
import { normalizeToCanonicalOriginUrl } from '@/lib/seo/site-origin';

export const dynamic = 'force-dynamic';

interface CountryPageProps {
  params: Promise<{ country: string }>;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ country: string }>;
}): Promise<Metadata> {
  const { country } = await params;
  const normalized = country.toLowerCase().trim();

  if (normalized !== 'ke') {
    return {
      title: 'Country Not Available | ElimuPin',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const canonicalUrl = normalizeToCanonicalOriginUrl('/ke', '/ke');
  const title = 'ElimuPin Kenya — Trusted Curriculum Resources, Past Papers & Academic Updates';
  const description =
    'Discover CBC and KCSE educational resources, past papers, schemes of work, lesson plans, and official Kenya academic calendar updates on ElimuPin.';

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
      siteName: publicEnv.NEXT_PUBLIC_APP_NAME,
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

export default async function CountryPage({ params }: CountryPageProps) {
  const { country } = await params;
  const normalized = country.toLowerCase().trim();

  // Kenya is the sole operational country baseline in Phase 2
  if (normalized !== 'ke') {
    notFound();
  }

  return <KenyaHomepage />;
}
