export const DEFAULT_REDIRECT_FALLBACK = '/dashboard/profile';
const MAX_REDIRECT_LENGTH = 2048;
const MAX_DECODE_PASSES = 3;

const LITERAL_CONTROL_REGEX = /[\u0000-\u001f\u007f-\u009f]/;
const ENCODED_CONTROL_REGEX = /%(?:0[0-9a-f]|1[0-9a-f]|7f|c2%(?:8[0-9a-f]|9[0-9a-f]))/i;
const MALFORMED_PERCENT_REGEX = /%(?![0-9a-fA-F]{2})/;
const RESIDUAL_DANGEROUS_ENCODING_REGEX =
  /%(?:2[fF]|5[cC]|0[0-9a-fA-F]|1[0-9a-fA-F]|7[fF]|3[aA]|25)/i;

/**
 * Validates and sanitizes post-authentication redirect destinations using
 * a 16-step component-preserving open-redirect defense:
 * - Preserves valid query percent encodings (e.g. %25, %26, %2F, %20) and UTF-8 continuation bytes
 * - Rejects ASCII controls, DEL, and UTF-8 C1 controls (%C2%80-%C2%9F) across all URL components
 * - Executes bounded 3-pass iterative decoding and residual encoding inspection on path only
 * - Defends against URL-parser dot-segment normalization protocol-relative bypasses
 */
export function validateRedirectDestination(
  input: unknown,
  fallback: string = DEFAULT_REDIRECT_FALLBACK,
): string {
  // 1. Type & bounds check
  if (typeof input !== 'string' || input.length === 0 || input.length > MAX_REDIRECT_LENGTH) {
    return fallback;
  }

  // 2. Universal literal control character rejection (before trimming)
  if (LITERAL_CONTROL_REGEX.test(input)) {
    return fallback;
  }

  // 3. Targeted non-decoding encoded control character rejection across entire original input
  if (ENCODED_CONTROL_REGEX.test(input)) {
    return fallback;
  }

  // 4. Trimming & non-empty check
  const raw = input.trim();
  if (raw.length === 0) {
    return fallback;
  }

  // 5. Component separation
  const match = raw.match(/^([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/);
  if (!match) {
    return fallback;
  }

  const rawPath = match[1];
  const rawQuery = match[2] !== undefined ? `?${match[2]}` : '';
  const rawHash = match[3] !== undefined ? `#${match[3]}` : '';

  // 6. Path structural invariants
  if (!rawPath.startsWith('/') || rawPath.startsWith('//') || rawPath.startsWith('/\\')) {
    return fallback;
  }
  if (rawPath.includes('\\') || rawPath.includes(':')) {
    return fallback;
  }
  if (MALFORMED_PERCENT_REGEX.test(rawPath)) {
    return fallback;
  }

  // 7. Bounded iterative path decoding (up to 3 passes)
  let currentPath = rawPath;
  for (let pass = 1; pass <= MAX_DECODE_PASSES; pass += 1) {
    if (!currentPath.includes('%')) {
      break;
    }

    let nextPath: string;
    try {
      nextPath = decodeURIComponent(currentPath);
    } catch {
      return fallback;
    }

    if (LITERAL_CONTROL_REGEX.test(nextPath)) {
      return fallback;
    }
    if (nextPath.includes('\\')) {
      return fallback;
    }
    if (nextPath.startsWith('//')) {
      return fallback;
    }
    if (nextPath.includes(':')) {
      return fallback;
    }
    if (MALFORMED_PERCENT_REGEX.test(nextPath)) {
      return fallback;
    }

    currentPath = nextPath;
  }

  // 8. Residual dangerous encoding inspection on path
  if (RESIDUAL_DANGEROUS_ENCODING_REGEX.test(currentPath)) {
    return fallback;
  }

  // 9. Path protocol-relative check
  if (!currentPath.startsWith('/') || currentPath.startsWith('//')) {
    return fallback;
  }

  // 10. URL-parser normalization on path (dot-segment traversal guard)
  let normPath: string;
  try {
    const parsedPath = new URL(currentPath, 'http://localhost');
    if (
      parsedPath.origin !== 'http://localhost' ||
      parsedPath.protocol !== 'http:' ||
      parsedPath.host !== 'localhost' ||
      parsedPath.port !== '' ||
      parsedPath.username !== '' ||
      parsedPath.password !== ''
    ) {
      return fallback;
    }
    normPath = parsedPath.pathname;
  } catch {
    return fallback;
  }

  if (!normPath.startsWith('/') || normPath.startsWith('//') || normPath.startsWith('/\\')) {
    return fallback;
  }

  // 11. Authentication & API loop prevention
  const lowerPath = normPath.toLowerCase();
  if (lowerPath === '/login' || lowerPath === '/register' || lowerPath.startsWith('/api/')) {
    return fallback;
  }

  // 12. Target reconstitution (preserves legitimate query & hash verbatim)
  const target = `${normPath}${rawQuery}${rawHash}`;

  // 13. Final structural verification
  if (
    !target.startsWith('/') ||
    target.startsWith('//') ||
    target.startsWith('/\\') ||
    target.includes('\\')
  ) {
    return fallback;
  }

  // 14. Final parse verification on reconstructed target
  try {
    const finalCheck = new URL(target, 'http://localhost');
    if (
      finalCheck.origin !== 'http://localhost' ||
      finalCheck.protocol !== 'http:' ||
      finalCheck.host !== 'localhost' ||
      !finalCheck.pathname.startsWith('/') ||
      finalCheck.pathname.startsWith('//')
    ) {
      return fallback;
    }
  } catch {
    return fallback;
  }

  // 15. Return verified target
  return target;
}
