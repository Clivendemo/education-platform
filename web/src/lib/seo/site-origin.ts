import 'server-only';

const DEFAULT_DEV_ORIGIN = 'http://localhost:3000';
const PRIVATE_OR_LOCAL_IPV4_REGEX =
  /^(?:127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|0\.0\.0\.0|169\.254(?:\.\d{1,3}){2}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})$/;

export class CanonicalOriginError extends Error {
  public readonly code: string;

  constructor(message: string, code: string = 'INVALID_CANONICAL_ORIGIN') {
    super(message);
    this.name = 'CanonicalOriginError';
    this.code = code;
  }
}

export function isNextBuildPhase(envMap: NodeJS.ProcessEnv = process.env): boolean {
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

function normalizeHostname(rawHostname: string): string {
  return rawHostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
}

function isDisallowedProductionHost(hostname: string): boolean {
  const clean = normalizeHostname(hostname);
  if (!clean) {
    return true;
  }

  if (
    clean === 'localhost' ||
    clean === '::1' ||
    clean === '0:0:0:0:0:0:0:1' ||
    clean === 'ip6-localhost' ||
    clean.endsWith('.localhost') ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal') ||
    clean.endsWith('.localdomain')
  ) {
    return true;
  }

  if (PRIVATE_OR_LOCAL_IPV4_REGEX.test(clean)) {
    return true;
  }

  // Production canonical domain should be a valid public DNS hostname containing a dot
  if (!clean.includes('.')) {
    return true;
  }

  return false;
}

function validateAndNormalizeOrigin(
  rawValue: string,
  options: { requireHttps: boolean; rejectLocalHosts: boolean },
): string {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    throw new CanonicalOriginError(
      'CANONICAL_DOMAIN must not be empty.',
      'CANONICAL_ORIGIN_MISSING',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CanonicalOriginError(
      'CANONICAL_DOMAIN must be a valid absolute URL.',
      'CANONICAL_ORIGIN_INVALID_URL',
    );
  }

  if (parsed.username || parsed.password) {
    throw new CanonicalOriginError(
      'CANONICAL_DOMAIN must not contain embedded credentials.',
      'CANONICAL_ORIGIN_INVALID_CREDENTIALS',
    );
  }

  if (options.requireHttps && parsed.protocol !== 'https:') {
    throw new CanonicalOriginError(
      'CANONICAL_DOMAIN must use https:// in production.',
      'CANONICAL_ORIGIN_INSECURE_PROTOCOL',
    );
  }

  if (!options.requireHttps && parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new CanonicalOriginError(
      'CANONICAL_DOMAIN must use http:// or https://.',
      'CANONICAL_ORIGIN_INVALID_PROTOCOL',
    );
  }

  if (
    (parsed.pathname && parsed.pathname !== '/') ||
    parsed.search ||
    parsed.hash
  ) {
    throw new CanonicalOriginError(
      'CANONICAL_DOMAIN must be an origin without path, query, or fragment.',
      'CANONICAL_ORIGIN_NON_ORIGIN_PARTS',
    );
  }

  const host = normalizeHostname(parsed.hostname);
  if (!host) {
    throw new CanonicalOriginError(
      'CANONICAL_DOMAIN must include a valid hostname.',
      'CANONICAL_ORIGIN_INVALID_HOST',
    );
  }

  if (options.rejectLocalHosts && isDisallowedProductionHost(host)) {
    throw new CanonicalOriginError(
      'CANONICAL_DOMAIN cannot reference localhost, loopback, local, or private hosts in production.',
      'CANONICAL_ORIGIN_DISALLOWED_HOST',
    );
  }

  return parsed.origin;
}

/**
 * Resolves the authoritative frontend canonical origin strictly from server environment configuration.
 * - Production (`NODE_ENV === 'production'`): requires HTTPS `CANONICAL_DOMAIN` with a public host.
 * - Never falls back to request `Host` or `X-Forwarded-Host` headers.
 * - Development & test: permits a safe `http://localhost:3000` default when `CANONICAL_DOMAIN` is unset.
 */
export function resolvePublicSiteOrigin(
  envMap: NodeJS.ProcessEnv = process.env,
): string {
  const isProd = envMap.NODE_ENV === 'production';
  const rawCanonicalDomain = envMap.CANONICAL_DOMAIN?.trim();

  if (isProd) {
    if (!rawCanonicalDomain) {
      throw new CanonicalOriginError(
        'CANONICAL_DOMAIN must be configured in production runtime.',
        'CANONICAL_ORIGIN_MISSING',
      );
    }
    return validateAndNormalizeOrigin(rawCanonicalDomain, {
      requireHttps: true,
      rejectLocalHosts: true,
    });
  }

  if (rawCanonicalDomain) {
    return validateAndNormalizeOrigin(rawCanonicalDomain, {
      requireHttps: false,
      rejectLocalHosts: false,
    });
  }

  return DEFAULT_DEV_ORIGIN;
}

/**
 * Returns `URL` for Next.js `metadataBase`.
 * During `next build` (`phase-production-build`) when `CANONICAL_DOMAIN` is not provided in the
 * build environment, returns `undefined` so static build artifacts never bake `localhost`.
 * Runtime requests and builds with an explicit `CANONICAL_DOMAIN` enforce strict validation.
 */
export function resolveOptionalMetadataBaseOrigin(
  envMap: NodeJS.ProcessEnv = process.env,
): URL | undefined {
  const rawCanonicalDomain = envMap.CANONICAL_DOMAIN?.trim();
  if (!rawCanonicalDomain && envMap.NODE_ENV === 'production' && isNextBuildPhase(envMap)) {
    return undefined;
  }
  return new URL(resolvePublicSiteOrigin(envMap));
}

export function sanitizeSafePath(rawPath: string | null | undefined, fallbackPath: string): string {
  if (typeof rawPath !== 'string') {
    return fallbackPath;
  }
  const trimmed = rawPath.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return fallbackPath;
  }
  if (trimmed.includes('\0') || trimmed.includes('\\') || trimmed.includes('..')) {
    return fallbackPath;
  }
  return trimmed;
}

/**
 * Normalizes a relative path or backend-provided canonical URL onto the validated
 * frontend canonical origin without trusting external or localhost backend origins.
 */
export function normalizeToCanonicalOriginUrl(
  rawUrlOrPath: string | null | undefined,
  fallbackPath: string,
  envMap: NodeJS.ProcessEnv = process.env,
): string {
  const origin = resolvePublicSiteOrigin(envMap);
  const safeFallback = sanitizeSafePath(fallbackPath, '/ke');

  if (typeof rawUrlOrPath !== 'string' || rawUrlOrPath.trim().length === 0) {
    return `${origin}${safeFallback}`;
  }

  const trimmed = rawUrlOrPath.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    const safePath = sanitizeSafePath(trimmed.split('#')[0] ?? '', safeFallback);
    return `${origin}${safePath}`;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return `${origin}${safeFallback}`;
    }
    const cleanPath = sanitizeSafePath(parsed.pathname || safeFallback, safeFallback);
    return `${origin}${cleanPath}`;
  } catch {
    return `${origin}${safeFallback}`;
  }
}

export function sanitizeSafeUrl(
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
    return sanitizeSafePath(trimmed, fallbackPath);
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

/**
 * Escapes HTML-sensitive characters so inline `<script type="application/ld+json">`
 * text content cannot terminate the script tag or introduce XSS vectors.
 */
export function serializeSafeJsonLd(payload: Record<string, unknown>): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
