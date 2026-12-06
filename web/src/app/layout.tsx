import type { Metadata } from 'next';
import { IBM_Plex_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import React from 'react';
import { AppShell } from '@/components/layout/app-shell';
import { publicEnv } from '@/config/public-env';
import { AppProviders } from '@/providers/app-providers';
import './globals.css';

import { resolveOptionalMetadataBaseOrigin } from '@/lib/seo/site-origin';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export async function generateMetadata(): Promise<Metadata> {
  const appName = publicEnv.NEXT_PUBLIC_APP_NAME;
  const defaultTitle = `${appName} — Kenyan Curriculum & Educator Resource Platform`;
  const defaultDescription =
    'Curriculum-aligned learning materials, scheme references, and term planning tools built for Kenyan classrooms and educators.';
  const metadataBase = resolveOptionalMetadataBaseOrigin();

  return {
    ...(metadataBase ? { metadataBase } : {}),
    title: {
      default: defaultTitle,
      template: `%s | ${appName}`,
    },
    description: defaultDescription,
    openGraph: {
      type: 'website',
      siteName: appName,
      locale: 'en_KE',
      title: defaultTitle,
      description: defaultDescription,
    },
    twitter: {
      card: 'summary',
      title: defaultTitle,
      description: defaultDescription,
    },
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${plusJakartaSans.variable} ${ibmPlexMono.variable}`}
    >
      <body>
        <AppProviders>
          <AppShell>{children}</AppShell>
        </AppProviders>
      </body>
    </html>
  );
}
