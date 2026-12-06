'use client';

import { useEffect, useRef } from 'react';
import { browserApiClient } from '@/lib/api/browser-client';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ViewReferrerType =
  | 'search'
  | 'catalogue'
  | 'direct'
  | 'external'
  | 'recommendation';

export interface ResourceViewTrackerProps {
  resourceId: string;
  canonicalPath: string;
  countryCode?: string;
}

export function classifyReferrerType(
  referrer: string | undefined,
  currentOrigin: string | undefined,
): ViewReferrerType {
  if (!referrer || referrer.trim().length === 0) {
    return 'direct';
  }

  let parsed: URL;
  try {
    parsed = new URL(referrer);
  } catch {
    return 'direct';
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'direct';
  }

  if (currentOrigin && parsed.origin !== currentOrigin) {
    return 'external';
  }

  const pathname = parsed.pathname.toLowerCase();
  if (pathname.includes('/resources/') && pathname !== '/ke/resources') {
    return 'recommendation';
  }
  if (pathname.endsWith('/resources')) {
    return parsed.searchParams.has('q') ? 'search' : 'catalogue';
  }

  return 'direct';
}

export function ResourceViewTracker({
  resourceId,
  canonicalPath,
  countryCode = 'KE',
}: ResourceViewTrackerProps) {
  const emittedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const cleanId = typeof resourceId === 'string' ? resourceId.trim() : '';
    const cleanPath = typeof canonicalPath === 'string' ? canonicalPath.trim() : '';

    if (!UUID_REGEX.test(cleanId) || !cleanPath.startsWith('/')) {
      return;
    }

    const dedupeKey = `${cleanId}:${cleanPath}`;
    if (emittedKeyRef.current === dedupeKey) {
      return;
    }
    emittedKeyRef.current = dedupeKey;

    const referrerType =
      typeof document !== 'undefined' && typeof window !== 'undefined'
        ? classifyReferrerType(document.referrer, window.location.origin)
        : 'direct';

    const cleanCountry =
      typeof countryCode === 'string' && countryCode.trim().length > 0
        ? countryCode.trim().toUpperCase()
        : 'KE';

    void browserApiClient
      .ingestAnalyticsEvent({
        eventCode: 'view',
        country: cleanCountry,
        entityType: 'resource',
        entityId: cleanId,
        context: {
          entity_type: 'resource',
          entity_id: cleanId,
          path: cleanPath,
          referrer_type: referrerType,
        },
      })
      .catch(() => {
        // Non-blocking telemetry: suppress network and ingestion failures silently
      });
  }, [resourceId, canonicalPath, countryCode]);

  return null;
}
