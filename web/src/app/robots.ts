import type { MetadataRoute } from 'next';
import { resolvePublicSiteOrigin } from '@/lib/seo/site-origin';

export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  const origin = resolvePublicSiteOrigin();

  return {
    rules: {
      userAgent: '*',
      // Keep HTML pages (including auth, dashboard, and checkout) crawlable so crawlers can read noindex metadata
      allow: '/',
      disallow: ['/api/'],
    },
    sitemap: `${origin}/sitemap.xml`,
  };
}
