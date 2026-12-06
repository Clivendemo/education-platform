import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';
import { z } from 'zod';

const webRootDir = path.dirname(fileURLToPath(import.meta.url));

const InternalOriginSchema = z
  .string()
  .trim()
  .url('FASTIFY_INTERNAL_URL must be a valid HTTP or HTTPS URL')
  .refine((val) => {
    const parsed = new URL(val);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  }, 'FASTIFY_INTERNAL_URL must use http: or https: protocol')
  .transform((val) => val.replace(/\/+$/, ''));

const DEFAULT_FASTIFY_INTERNAL_ORIGIN = 'http://127.0.0.1:3001';

function isNextBuildPhase(envMap: NodeJS.ProcessEnv = process.env): boolean {
  if (envMap.NEXT_PHASE === 'phase-production-build') {
    return true;
  }
  if (envMap === process.env) {
    return process.argv.some(
      (arg) => arg === 'build' || arg === 'typegen' || arg.endsWith('next-build.js'),
    );
  }
  return false;
}

export function resolveFastifyInternalOrigin(
  envMap: NodeJS.ProcessEnv = process.env,
): string {
  const raw = envMap.FASTIFY_INTERNAL_URL;
  if (!raw || raw.trim() === '') {
    if (
      envMap.NODE_ENV === 'production' &&
      !isNextBuildPhase(envMap) &&
      envMap.ALLOW_DEFAULT_FASTIFY_INTERNAL_URL !== 'true'
    ) {
      throw new Error(
        'FASTIFY_INTERNAL_URL must be configured in production runtime unless ALLOW_DEFAULT_FASTIFY_INTERNAL_URL=true',
      );
    }
    return DEFAULT_FASTIFY_INTERNAL_ORIGIN;
  }
  return InternalOriginSchema.parse(raw);
}

const fastifyOrigin = resolveFastifyInternalOrigin(process.env);

const ALLOWED_PREVIEW_FRAME_ANCESTORS = new Set([
  "'self'",
  'https://*.google.com',
  'https://aistudio.google.com',
  'https://*.googleusercontent.com',
  'https://localhost.corp.google.com:26001',
]);

export interface SecurityHeaderEntry {
  key: string;
  value: string;
}

function resolveValidatedPreviewFrameAncestors(rawCsp: string | undefined): string | null {
  if (!rawCsp) {
    return null;
  }

  const trimmed = rawCsp.trim();
  if (!trimmed || /[\r\n]/.test(trimmed)) {
    return null;
  }

  const directives = trimmed
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);

  if (directives.length !== 1) {
    return null;
  }

  const tokens = directives[0].split(/\s+/);
  if (tokens[0]?.toLowerCase() !== 'frame-ancestors' || tokens.length < 2) {
    return null;
  }

  const sources = tokens.slice(1);
  for (const source of sources) {
    if (!ALLOWED_PREVIEW_FRAME_ANCESTORS.has(source)) {
      return null;
    }
  }

  return `frame-ancestors ${sources.join(' ')}`;
}

export function resolveSecurityHeaders(
  envMap: NodeJS.ProcessEnv = process.env,
): SecurityHeaderEntry[] {
  const baseHeaders: SecurityHeaderEntry[] = [
    {
      key: 'X-Content-Type-Options',
      value: 'nosniff',
    },
    {
      key: 'Referrer-Policy',
      value: 'strict-origin-when-cross-origin',
    },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=()',
    },
  ];

  // Production unconditionally retains strict clickjacking protection.
  if (envMap.NODE_ENV === 'production') {
    return [
      ...baseHeaders,
      {
        key: 'X-Frame-Options',
        value: 'DENY',
      },
    ];
  }

  const validatedFrameAncestors = resolveValidatedPreviewFrameAncestors(
    envMap.CSP_HEADER_VALUE,
  );

  if (validatedFrameAncestors) {
    return [
      ...baseHeaders,
      {
        key: 'Content-Security-Policy',
        value: validatedFrameAncestors,
      },
    ];
  }

  return [
    ...baseHeaders,
    {
      key: 'X-Frame-Options',
      value: 'DENY',
    },
  ];
}

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  outputFileTracingRoot: webRootDir,
  turbopack: {
    root: webRootDir,
  },
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    formats: ['image/avif', 'image/webp'],
    qualities: [75],
    minimumCacheTTL: 14400,
    deviceSizes: [640, 750, 828, 1080, 1200, 1440],
    imageSizes: [32, 48, 64, 96, 128, 256, 384],
    remotePatterns: [],
    dangerouslyAllowLocalIP: false,
    maximumRedirects: 0,
    dangerouslyAllowSVG: false,
    contentDispositionType: 'attachment',
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
  },
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${fastifyOrigin}/api/v1/:path*`,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: resolveSecurityHeaders(process.env),
      },
    ];
  },
};

export default nextConfig;
