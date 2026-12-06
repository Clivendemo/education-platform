import type {
  ContinueExploringMode,
  FeedbackType,
  RecommendationCardDto,
  ResourceRecommendationSurface,
} from '@/lib/api/types';
import { validateRedirectDestination } from '@/lib/auth/redirect-validator';
import {
  sanitizeCheckoutCountryCode,
  sanitizeCheckoutResourceSlug,
} from '@/lib/commerce/checkout-url';

export const FEEDBACK_DETAILS_MAX_LENGTH = 1000;

export const SUPPORTED_RECOMMENDATION_COUNTRIES = ['ke'] as const;

export interface FeedbackCategoryOption {
  readonly value: FeedbackType;
  readonly label: string;
  readonly description: string;
}

export const FEEDBACK_CATEGORY_OPTIONS: readonly FeedbackCategoryOption[] = [
  {
    value: 'HELPFUL',
    label: 'Helpful resource',
    description: 'Accurate, well-structured, and useful for teaching or revision.',
  },
  {
    value: 'OUTDATED',
    label: 'Outdated curriculum or year',
    description: 'References older syllabus expectations or superseded guidelines.',
  },
  {
    value: 'INCORRECT',
    label: 'Incorrect information',
    description: 'Contains factual, conceptual, or marking-scheme errors.',
  },
  {
    value: 'MISSING_INFORMATION',
    label: 'Missing information',
    description: 'Incomplete pages, missing answers, or omitted sections.',
  },
  {
    value: 'POOR_FORMATTING',
    label: 'Poor formatting',
    description: 'Layout issues, illegible scan, or unreadable tables and equations.',
  },
  {
    value: 'WRONG_CLASSIFICATION',
    label: 'Wrong classification',
    description: 'Assigned to the wrong grade, subject, topic, or resource type.',
  },
  {
    value: 'FILE_PROBLEM',
    label: 'File or download problem',
    description: 'Corrupted attachment, wrong file uploaded, or unreadable document.',
  },
] as const;

export function getFeedbackCategoryMeta(
  feedbackType: FeedbackType | string,
): FeedbackCategoryOption | null {
  return FEEDBACK_CATEGORY_OPTIONS.find((item) => item.value === feedbackType) ?? null;
}

export function normalizeFeedbackDetails(
  rawDetails: string | null | undefined,
): string | null {
  if (typeof rawDetails !== 'string') {
    return null;
  }
  const trimmed = rawDetails.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export interface FeedbackDetailsValidationResult {
  readonly valid: boolean;
  readonly normalized: string | null;
  readonly length: number;
  readonly error: string | null;
}

export function validateFeedbackDetails(
  rawDetails: string | null | undefined,
): FeedbackDetailsValidationResult {
  const normalized = normalizeFeedbackDetails(rawDetails);
  const length = normalized ? normalized.length : 0;

  if (length > FEEDBACK_DETAILS_MAX_LENGTH) {
    return {
      valid: false,
      normalized,
      length,
      error: `Additional details cannot exceed ${FEEDBACK_DETAILS_MAX_LENGTH} characters.`,
    };
  }

  return {
    valid: true,
    normalized,
    length,
    error: null,
  };
}

export function sanitizeFeedbackErrorMessage(params: {
  status?: number;
  code?: string;
  message?: string;
  fallback: string;
}): string {
  const { status, code, message, fallback } = params;

  if (code === 'DUPLICATE_FEEDBACK_COOLDOWN') {
    return 'You already submitted this type of feedback for the current version recently. Please wait up to an hour before submitting the same category again.';
  }

  if (code === 'RATE_LIMITED' || status === 429) {
    return 'Too many feedback submissions right now. Please wait a moment and try again.';
  }

  if (code === 'SERVICE_UNAVAILABLE' || status === 503) {
    return 'Feedback submission is temporarily unavailable. Please try again in a few moments.';
  }

  if (
    code === 'RESOURCE_NOT_FOUND' ||
    code === 'RESOURCE_VERSION_NOT_FOUND' ||
    status === 404
  ) {
    return 'This resource version is no longer available for feedback.';
  }

  if (code === 'VALIDATION_ERROR' || code === 'INVALID_ID_FORMAT' || status === 400) {
    if (
      typeof message === 'string' &&
      message.trim().length > 0 &&
      message.length <= 240 &&
      !/\b(?:sql|postgres|drizzle|stack|token|secret)\b/i.test(message)
    ) {
      return message.trim();
    }
    return 'Please review your feedback selection and details before submitting.';
  }

  return fallback;
}

export function sanitizeRecommendationErrorMessage(params: {
  status?: number;
  code?: string;
  fallback: string;
}): string {
  const { status, code, fallback } = params;

  if (code === 'RATE_LIMITED' || status === 429) {
    return 'Recommendations are temporarily throttled. Please retry shortly.';
  }

  if (code === 'SERVICE_UNAVAILABLE' || status === 503) {
    return 'Recommendations are temporarily unavailable right now.';
  }

  return fallback;
}

export interface RecommendationSurfaceMeta {
  readonly surface: ResourceRecommendationSurface;
  readonly label: string;
  readonly description: string;
  readonly defaultLimit: number;
}

export const RESOURCE_RECOMMENDATION_SURFACES: readonly RecommendationSurfaceMeta[] = [
  {
    surface: 'related-resources',
    label: 'Related Resources',
    description: 'Published materials matching this topic, subject, and grade.',
    defaultLimit: 6,
  },
  {
    surface: 'you-may-also-need',
    label: 'You May Also Need',
    description: 'Complementary resources such as marking guides, notes, or lesson plans.',
    defaultLimit: 4,
  },
  {
    surface: 'teachers-also-viewed',
    label: 'Teachers Also Viewed',
    description: 'Resources frequently opened by educators and learners alongside this item.',
    defaultLimit: 6,
  },
] as const;

export function getRecommendationSurfaceMeta(
  surface: ResourceRecommendationSurface,
): RecommendationSurfaceMeta {
  return (
    RESOURCE_RECOMMENDATION_SURFACES.find((item) => item.surface === surface) ??
    RESOURCE_RECOMMENDATION_SURFACES[0]
  );
}

export function getContinueExploringCopy(mode: ContinueExploringMode): {
  heading: string;
  description: string;
} {
  if (mode === 'contextual') {
    return {
      heading: 'Continue Exploring',
      description:
        'Recommended next materials shaped by your saved library and recent study activity.',
    };
  }
  return {
    heading: 'Explore Curriculum Resources',
    description:
      'Popular, quality-reviewed Kenyan curriculum materials to help you get started.',
  };
}

function finalizeSafeInternalPath(candidate: string): string | null {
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
 * Resolves a validated canonical Next.js resource detail URL strictly from
 * supported country prefixes ('ke') and safe resource slugs.
 * Returns null if country metadata or slug is malformed or unsupported.
 */
export function resolveSafeRecommendationResourceHref(
  card: Pick<RecommendationCardDto, 'slug' | 'country'>,
): string | null {
  const safeCountry = sanitizeCheckoutCountryCode(card.country?.urlPrefix);
  if (
    !safeCountry ||
    !(SUPPORTED_RECOMMENDATION_COUNTRIES as readonly string[]).includes(safeCountry)
  ) {
    return null;
  }

  const safeSlug = sanitizeCheckoutResourceSlug(card.slug);
  if (!safeSlug) {
    return null;
  }

  return finalizeSafeInternalPath(`/${safeCountry}/resources/${safeSlug}`);
}
