import type { MetadataRoute } from 'next';
import { buildElimuPinSitemap } from '@/lib/seo/sitemap-builder';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return buildElimuPinSitemap();
}
