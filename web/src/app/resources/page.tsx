import { permanentRedirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

interface ResourcesAliasPageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function ResourcesAliasPage({
  searchParams,
}: ResourcesAliasPageProps) {
  const resolved = await searchParams;
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(resolved)) {
    if (value !== undefined) {
      if (Array.isArray(value)) {
        for (const item of value) {
          params.append(key, item);
        }
      } else {
        params.set(key, value);
      }
    }
  }

  const qs = params.toString();
  permanentRedirect(`/ke/resources${qs ? `?${qs}` : ''}`);
}
