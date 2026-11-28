import 'server-only';

import { cookies } from 'next/headers';
import { getServerEnv } from '@/config/server-env';
import type {
  ApiSuccessEnvelope,
  AuthenticatedUserProfile,
  UserProfileResponseDto,
} from '@/lib/api/types';

export const SESSION_COOKIE_NAME = 'session_token';

/**
 * Validates the current visitor's session strictly against Fastify `GET /api/v1/auth/me`.
 * Never treats cookie presence alone as proof of authentication and never exposes upstream responses.
 */
export async function getServerAuthenticatedUser(options?: {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<AuthenticatedUserProfile | null> {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value?.trim();
  if (!sessionCookie) {
    return null;
  }

  const serializedCookies = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  if (!serializedCookies) {
    return null;
  }

  const { FASTIFY_INTERNAL_URL } = getServerEnv();
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options?.timeoutMs ?? 4000;

  try {
    const response = await fetchFn(`${FASTIFY_INTERNAL_URL}/api/v1/auth/me`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        Cookie: serializedCookies,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as Partial<
      ApiSuccessEnvelope<UserProfileResponseDto>
    > | null;
    const user = payload?.data?.user ?? null;
    if (!user || typeof user.id !== 'string' || user.id.trim().length === 0) {
      return null;
    }

    return user;
  } catch {
    return null;
  }
}
