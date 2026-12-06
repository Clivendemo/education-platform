import type {
  NotificationCategory,
  NotificationDto,
  NotificationPriority,
  NotificationStatus,
} from '@/lib/api/types';
import { validateRedirectDestination } from '@/lib/auth/redirect-validator';
import {
  normalizeEntityUuid,
  sanitizeCheckoutCountryCode,
  sanitizeCheckoutResourceSlug,
} from '@/lib/commerce/checkout-url';
import type { StatusBadgeDisplay } from '@/lib/learner/learner-commerce';

export const NOTIFICATION_CATEGORY_OPTIONS: ReadonlyArray<{
  value: NotificationCategory;
  label: string;
}> = [
  { value: 'TRANSACTIONAL', label: 'Orders & Receipts' },
  { value: 'SECURITY', label: 'Security Alerts' },
  { value: 'EDITORIAL', label: 'Editorial Updates' },
  { value: 'CONTRIBUTOR', label: 'Contributor Activity' },
  { value: 'CURRICULUM_UPDATE', label: 'Curriculum Updates' },
  { value: 'MARKETING', label: 'Announcements' },
];

export interface NotificationPriorityDisplay {
  readonly label: string;
  readonly tone: 'ok' | 'info' | 'warn' | 'error' | 'neutral';
  readonly emphasize: boolean;
}

export interface NotificationDestination {
  readonly href: string;
  readonly label: string;
}

export function getNotificationCategoryLabel(
  category: NotificationCategory | string,
): string {
  switch (category) {
    case 'TRANSACTIONAL':
      return 'Orders & Receipts';
    case 'SECURITY':
      return 'Security';
    case 'EDITORIAL':
      return 'Editorial';
    case 'CONTRIBUTOR':
      return 'Contributor';
    case 'CURRICULUM_UPDATE':
      return 'Curriculum Update';
    case 'MARKETING':
      return 'Announcement';
    default:
      return 'Notification';
  }
}

export function getNotificationStatusDisplay(
  status: NotificationStatus | string,
): StatusBadgeDisplay {
  switch (status) {
    case 'UNREAD':
      return { label: 'Unread', tone: 'info' };
    case 'READ':
      return { label: 'Read', tone: 'ok' };
    case 'ARCHIVED':
      return { label: 'Archived', tone: 'neutral' };
    default:
      return { label: 'Notification', tone: 'neutral' };
  }
}

export function getNotificationPriorityDisplay(
  priority: NotificationPriority | string,
): NotificationPriorityDisplay {
  switch (priority) {
    case 'URGENT':
      return { label: 'Urgent', tone: 'error', emphasize: true };
    case 'HIGH':
      return { label: 'High Priority', tone: 'warn', emphasize: true };
    case 'LOW':
      return { label: 'Low Priority', tone: 'neutral', emphasize: false };
    case 'NORMAL':
    default:
      return { label: 'Normal', tone: 'neutral', emphasize: false };
  }
}

function readMetadataString(
  metadata: Record<string, unknown> | null | undefined,
  keys: readonly string[],
): string | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return null;
  }
  for (const key of keys) {
    const val = metadata[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

const APPROVED_NOTIFICATION_COUNTRY = 'ke';

function resolveNotificationCountryCode(
  metadata: Record<string, unknown> | null | undefined,
): string | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return APPROVED_NOTIFICATION_COUNTRY;
  }

  for (const key of ['country', 'countryCode'] as const) {
    if (!Object.prototype.hasOwnProperty.call(metadata, key)) {
      continue;
    }
    const raw = metadata[key];
    if (raw === undefined || raw === null) {
      continue;
    }
    if (typeof raw !== 'string') {
      return null;
    }
    const sanitized = sanitizeCheckoutCountryCode(raw);
    return sanitized === APPROVED_NOTIFICATION_COUNTRY
      ? APPROVED_NOTIFICATION_COUNTRY
      : null;
  }

  return APPROVED_NOTIFICATION_COUNTRY;
}

function finalizeAllowlistedHref(candidate: string): string | null {
  if (!candidate.startsWith('/') || candidate.startsWith('//')) {
    return null;
  }
  const validated = validateRedirectDestination(candidate, '');
  if (!validated || !validated.startsWith('/') || validated.startsWith('//')) {
    return null;
  }
  return validated;
}

/**
 * Resolves a safe internal Next.js App Router destination strictly from
 * allowlisted entity types and validated identifiers. Rejects external URLs,
 * `javascript:` URLs, unsupported/malformed countries, and arbitrary metadata fields.
 */
export function resolveNotificationDestination(
  notification: Pick<NotificationDto, 'entityType' | 'entityId' | 'metadata'>,
): NotificationDestination | null {
  const normalizedType =
    typeof notification.entityType === 'string'
      ? notification.entityType.trim().toUpperCase()
      : '';

  if (!normalizedType) {
    return null;
  }

  switch (normalizedType) {
    case 'ORDER': {
      const orderId = normalizeEntityUuid(notification.entityId);
      if (!orderId) {
        return null;
      }
      const href = finalizeAllowlistedHref(`/dashboard/orders/${orderId}`);
      return href ? { href, label: 'View Order' } : null;
    }

    case 'ENTITLEMENT': {
      const href = finalizeAllowlistedHref('/dashboard/entitlements');
      return href ? { href, label: 'View Purchased Resources' } : null;
    }

    case 'CALENDAR':
    case 'CALENDAR_EVENT': {
      const href = finalizeAllowlistedHref('/dashboard/calendar');
      return href ? { href, label: 'Open Term Calendar' } : null;
    }

    case 'RESOURCE': {
      const safeSlug = sanitizeCheckoutResourceSlug(
        readMetadataString(notification.metadata, ['slug', 'resourceSlug']),
      );
      if (!safeSlug) {
        return null;
      }
      const safeCountry = resolveNotificationCountryCode(notification.metadata);
      if (!safeCountry) {
        return null;
      }
      const href = finalizeAllowlistedHref(`/${safeCountry}/resources/${safeSlug}`);
      return href ? { href, label: 'View Resource' } : null;
    }

    case 'EDUCATION_UPDATE':
    case 'UPDATE': {
      const safeSlug = sanitizeCheckoutResourceSlug(
        readMetadataString(notification.metadata, ['slug', 'updateSlug']),
      );
      if (!safeSlug) {
        return null;
      }
      const safeCountry = resolveNotificationCountryCode(notification.metadata);
      if (!safeCountry) {
        return null;
      }
      const href = finalizeAllowlistedHref(`/${safeCountry}/updates/${safeSlug}`);
      return href ? { href, label: 'View Update' } : null;
    }

    default:
      return null;
  }
}

export function sanitizeNotificationErrorMessage(params: {
  status?: number;
  code?: string;
  message?: string;
  fallback: string;
}): string {
  const { status, code, message, fallback } = params;

  if (status === 429 || code === 'RATE_LIMITED') {
    return 'Too many notification requests right now. Please wait a moment and try again.';
  }

  if (code === 'NOTIFICATION_NOT_FOUND' || status === 404) {
    return 'This notification could not be found or is no longer available.';
  }

  if (code === 'INVALID_ID_FORMAT') {
    return 'The selected notification identifier is invalid.';
  }

  if (typeof message === 'string' && message.trim().length > 0 && message.length <= 240) {
    if (!/\b(?:sql|postgres|drizzle|stack|token|secret)\b/i.test(message)) {
      return message.trim();
    }
  }

  return fallback;
}
