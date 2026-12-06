import {
  formatKesFromMinor,
  isEntitlementCurrentlyActive,
} from '@/lib/api/commerce-format';
import { getAccountRoleDisplay } from '@/lib/auth/role-display';
import type {
  AuthenticatedUserProfile,
  CatalogueResourceDetailDto,
  EntitlementDto,
  EntitlementStatus,
  OrderDto,
  OrderStatus,
  PaymentStatus,
} from '@/lib/api/types';
import {
  assessCheckoutPaymentLifecycle,
  type CheckoutPaymentLifecycleAssessment,
  type ValidatedPaymentReceipt,
} from '@/lib/commerce/checkout-payment';
import {
  buildCheckoutOrderRecoveryHref,
  buildSafeResourceBackHref,
  normalizeEntityUuid,
  sanitizeCheckoutCountryCode,
  sanitizeCheckoutResourceSlug,
} from '@/lib/commerce/checkout-url';

export type OrderFilterCategory =
  | 'ALL'
  | 'ACTION_REQUIRED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'CLOSED';

export interface SafeAccountSummary {
  readonly displayName: string;
  readonly email: string;
  readonly primaryRoleLabel: string;
  readonly additionalRoleLabels: readonly string[];
  readonly roleSummaryLabel: string;
  readonly schoolName: string | null;
  readonly curriculum: string;
  readonly gradeCount: number;
  readonly subjectCount: number;
  readonly savedCount: number;
}

export interface StatusBadgeDisplay {
  readonly label: string;
  readonly tone: 'ok' | 'info' | 'warn' | 'error' | 'neutral';
}

export type OrderRecoveryAction =
  | {
      readonly kind: 'CHECKOUT_COMPLETE_PAYMENT';
      readonly label: 'Complete Payment';
      readonly href: string;
    }
  | {
      readonly kind: 'CHECKOUT_RETRY_PAYMENT';
      readonly label: 'Retry Payment';
      readonly href: string;
    }
  | {
      readonly kind: 'CHECKOUT_STATUS';
      readonly label: 'Check Payment Status';
      readonly href: string;
    }
  | {
      readonly kind: 'NONE';
      readonly label: null;
      readonly href: null;
    };

export interface LearnerOrderViewModel {
  readonly orderId: string;
  readonly shortReference: string;
  readonly resourceId: string | null;
  readonly resourceTitle: string;
  readonly resourceSlug: string | null;
  readonly resourceBackHref: string;
  readonly formattedTotal: string;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
  readonly orderStatus: OrderStatus;
  readonly orderStatusDisplay: StatusBadgeDisplay;
  readonly paymentStatus: PaymentStatus | null;
  readonly paymentStatusDisplay: StatusBadgeDisplay;
  readonly lifecycle: CheckoutPaymentLifecycleAssessment;
  readonly verifiedReceipt: ValidatedPaymentReceipt | null;
  readonly hasActiveEntitlement: boolean;
  readonly entitlementVerificationState: 'VERIFIED_ACTIVE' | 'NOT_ACTIVE' | 'UNAVAILABLE';
  readonly recoveryAction: OrderRecoveryAction;
  readonly filterCategory: Exclude<OrderFilterCategory, 'ALL'>;
}

export type EntitlementAccessState =
  | 'ACTIVE'
  | 'NOT_YET_ACTIVE'
  | 'EXPIRED'
  | 'REVOKED';

export interface LearnerEntitlementViewModel {
  readonly entitlementId: string;
  readonly resourceId: string;
  readonly sourceOrderId: string | null;
  readonly rawStatus: EntitlementStatus;
  readonly accessState: EntitlementAccessState;
  readonly isAccessActive: boolean;
  readonly statusDisplay: StatusBadgeDisplay;
  readonly startsAtIso: string;
  readonly endsAtIso: string | null;
  readonly revokedAtIso: string | null;
  readonly resourceDetail: CatalogueResourceDetailDto | null;
  readonly resourceAvailability: 'AVAILABLE' | 'UNAVAILABLE';
  readonly displayTitle: string;
  readonly canonicalResourceHref: string | null;
}

/**
 * Extracts strictly non-sensitive educator/learner profile fields.
 * Intentionally omits phone numbers, internal tokens, and sensitive identifiers.
 */
export function buildSafeAccountSummary(
  user: AuthenticatedUserProfile,
  resolvedSavedCount?: number | null,
): SafeAccountSummary {
  const displayName = user.displayName?.trim() || user.email;
  const roleDisplay = getAccountRoleDisplay(user.roles);
  const gradeCount = Array.isArray(user.profileData?.selfDeclaredGrades)
    ? user.profileData.selfDeclaredGrades.length
    : 0;
  const subjectCount = Array.isArray(user.profileData?.selfDeclaredSubjects)
    ? user.profileData.selfDeclaredSubjects.length
    : 0;
  const profileSavedCount = Array.isArray(user.savedResourceVersionIds)
    ? user.savedResourceVersionIds.length
    : 0;
  const savedCount =
    typeof resolvedSavedCount === 'number' && Number.isFinite(resolvedSavedCount) && resolvedSavedCount >= 0
      ? resolvedSavedCount
      : profileSavedCount;

  return {
    displayName,
    email: user.email,
    primaryRoleLabel: roleDisplay.primaryLabel,
    additionalRoleLabels: roleDisplay.additionalLabels,
    roleSummaryLabel: roleDisplay.summaryLabel,
    schoolName: user.school?.name?.trim() || null,
    curriculum: user.profileData?.curriculum || 'CBC',
    gradeCount,
    subjectCount,
    savedCount,
  };
}

export function formatShortOrderReference(orderId: string): string {
  const cleaned = orderId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (cleaned.length === 0) {
    return 'ORD-UNKNOWN';
  }
  return `ORD-${cleaned.slice(0, 8)}`;
}

export function formatLearnerDate(iso: string | null | undefined): string {
  if (!iso) {
    return 'Date unavailable';
  }
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return 'Date unavailable';
  }
  return new Intl.DateTimeFormat('en-KE', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(timestamp));
}

export function formatLearnerDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return 'Date unavailable';
  }
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return 'Date unavailable';
  }
  return new Intl.DateTimeFormat('en-KE', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(timestamp));
}

export function getOrderStatusDisplay(status: OrderStatus): StatusBadgeDisplay {
  switch (status) {
    case 'COMPLETED':
      return { label: 'Completed', tone: 'ok' };
    case 'PROCESSING':
      return { label: 'Processing', tone: 'info' };
    case 'PENDING':
      return { label: 'Pending Payment', tone: 'info' };
    case 'FAILED':
      return { label: 'Failed', tone: 'error' };
    case 'CANCELLED':
      return { label: 'Cancelled', tone: 'error' };
  }
}

export function getPaymentStatusDisplay(
  status: PaymentStatus | null | undefined,
): StatusBadgeDisplay {
  if (!status) {
    return { label: 'Not Initiated', tone: 'neutral' };
  }
  switch (status) {
    case 'COMPLETED':
      return { label: 'Payment Confirmed', tone: 'ok' };
    case 'PROCESSING':
      return { label: 'STK Push Processing', tone: 'info' };
    case 'PENDING':
      return { label: 'Dispatch Pending', tone: 'warn' };
    case 'RECONCILIATION_REQUIRED':
      return { label: 'Needs Reconciliation', tone: 'warn' };
    case 'FAILED':
      return { label: 'Payment Failed', tone: 'error' };
    case 'CANCELLED':
      return { label: 'Payment Cancelled', tone: 'error' };
  }
}

export function getStatusToneClasses(tone: StatusBadgeDisplay['tone']): string {
  switch (tone) {
    case 'ok':
      return 'border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok-text)]';
    case 'info':
      return 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-text)]';
    case 'warn':
      return 'border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]';
    case 'error':
      return 'border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)]';
    case 'neutral':
    default:
      return 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]';
  }
}

function resolveOrderResourceMetadata(order: OrderDto): {
  resourceId: string | null;
  resourceTitle: string;
  resourceSlug: string | null;
} {
  const firstItem = Array.isArray(order.items) && order.items.length > 0 ? order.items[0] : null;
  const resourceId =
    normalizeEntityUuid(typeof order.resourceId === 'string' ? order.resourceId : null) ??
    normalizeEntityUuid(typeof firstItem?.resourceId === 'string' ? firstItem.resourceId : null);

  const resourceTitle =
    (typeof firstItem?.resourceTitle === 'string' && firstItem.resourceTitle.trim().length > 0
      ? firstItem.resourceTitle.trim()
      : null) ??
    (typeof firstItem?.productName === 'string' && firstItem.productName.trim().length > 0
      ? firstItem.productName.trim()
      : null) ??
    'Curriculum Resource';

  const resourceSlug = sanitizeCheckoutResourceSlug(firstItem?.resourceSlug);

  return {
    resourceId,
    resourceTitle,
    resourceSlug,
  };
}

function classifyOrderFilterCategory(
  lifecycle: CheckoutPaymentLifecycleAssessment,
): Exclude<OrderFilterCategory, 'ALL'> {
  switch (lifecycle.phase) {
    case 'READY_TO_PAY':
    case 'RETRY_ALLOWED':
    case 'RECONCILIATION_REQUIRED':
    case 'INCONSISTENT_BLOCKED':
      return 'ACTION_REQUIRED';
    case 'PAYMENT_PENDING_DISPATCH':
    case 'PAYMENT_PROCESSING':
      return 'PROCESSING';
    case 'COMPLETED':
    case 'ALREADY_ENTITLED':
      return 'COMPLETED';
    case 'TERMINAL_CANCELLED':
    case 'TERMINAL_FAILED':
    default:
      return 'CLOSED';
  }
}

function deriveSafeRecoveryAction(params: {
  orderId: string;
  resourceSlug: string | null;
  lifecycle: CheckoutPaymentLifecycleAssessment;
}): OrderRecoveryAction {
  const { orderId, resourceSlug, lifecycle } = params;

  // Never allow retry/payment recovery for cancelled, terminal failed, already entitled,
  // unresolved dispatch pending, or reconciliation-required orders.
  if (
    lifecycle.phase === 'TERMINAL_CANCELLED' ||
    lifecycle.phase === 'TERMINAL_FAILED' ||
    lifecycle.phase === 'ALREADY_ENTITLED' ||
    lifecycle.phase === 'COMPLETED' ||
    lifecycle.phase === 'PAYMENT_PENDING_DISPATCH' ||
    lifecycle.phase === 'RECONCILIATION_REQUIRED' ||
    lifecycle.phase === 'INCONSISTENT_BLOCKED'
  ) {
    return { kind: 'NONE', label: null, href: null };
  }

  const normalizedOrderId = normalizeEntityUuid(orderId);
  if (!normalizedOrderId) {
    return { kind: 'NONE', label: null, href: null };
  }

  const recoveryHref = buildCheckoutOrderRecoveryHref({
    orderId: normalizedOrderId,
    resourceSlug,
    country: 'ke',
  });

  if (lifecycle.phase === 'READY_TO_PAY' && lifecycle.canInitiatePayment) {
    return {
      kind: 'CHECKOUT_COMPLETE_PAYMENT',
      label: 'Complete Payment',
      href: recoveryHref,
    };
  }

  if (lifecycle.phase === 'RETRY_ALLOWED' && lifecycle.canRetryPayment) {
    return {
      kind: 'CHECKOUT_RETRY_PAYMENT',
      label: 'Retry Payment',
      href: recoveryHref,
    };
  }

  if (lifecycle.phase === 'PAYMENT_PROCESSING') {
    return {
      kind: 'CHECKOUT_STATUS',
      label: 'Check Payment Status',
      href: recoveryHref,
    };
  }

  return { kind: 'NONE', label: null, href: null };
}

export function buildLearnerOrderViewModel(params: {
  order: OrderDto;
  entitlements: ReadonlyArray<EntitlementDto> | null | undefined;
  entitlementsLoaded: boolean;
  nowMs?: number;
}): LearnerOrderViewModel {
  const { order, entitlements, entitlementsLoaded, nowMs = Date.now() } = params;

  const { resourceId, resourceTitle, resourceSlug } = resolveOrderResourceMetadata(order);
  const resourceBackHref = buildSafeResourceBackHref({
    resourceSlug,
    country: sanitizeCheckoutCountryCode('ke'),
  });

  const lifecycle = assessCheckoutPaymentLifecycle({
    order,
    entitlements: entitlementsLoaded ? entitlements : undefined,
    nowMs,
  });

  const hasActiveEntitlement =
    entitlementsLoaded &&
    Boolean(resourceId) &&
    Array.isArray(entitlements) &&
    entitlements.some((ent) => {
      const entResourceId = normalizeEntityUuid(ent?.resourceId);
      return entResourceId === resourceId && isEntitlementCurrentlyActive(ent, nowMs);
    });

  const entitlementVerificationState: LearnerOrderViewModel['entitlementVerificationState'] =
    !entitlementsLoaded
      ? 'UNAVAILABLE'
      : hasActiveEntitlement
        ? 'VERIFIED_ACTIVE'
        : 'NOT_ACTIVE';

  const formattedTotal = formatKesFromMinor(order.totalMinor) ?? 'Amount unavailable';
  const latestPaymentStatus = order.latestPayment?.status ?? null;

  return {
    orderId: order.id,
    shortReference: formatShortOrderReference(order.id),
    resourceId,
    resourceTitle,
    resourceSlug,
    resourceBackHref,
    formattedTotal,
    createdAtIso: order.createdAt,
    updatedAtIso: order.updatedAt,
    orderStatus: order.status,
    orderStatusDisplay: getOrderStatusDisplay(order.status),
    paymentStatus: latestPaymentStatus,
    paymentStatusDisplay: getPaymentStatusDisplay(latestPaymentStatus),
    lifecycle,
    verifiedReceipt: lifecycle.verifiedReceipt,
    hasActiveEntitlement,
    entitlementVerificationState,
    recoveryAction: deriveSafeRecoveryAction({
      orderId: order.id,
      resourceSlug,
      lifecycle,
    }),
    filterCategory: classifyOrderFilterCategory(lifecycle),
  };
}

export function classifyEntitlementAccessState(
  entitlement: EntitlementDto,
  nowMs: number = Date.now(),
): EntitlementAccessState {
  if (entitlement.status === 'REVOKED' || entitlement.revokedAt !== null) {
    return 'REVOKED';
  }
  if (entitlement.status === 'EXPIRED') {
    return 'EXPIRED';
  }

  const endsAtMs = entitlement.endsAt !== null ? Date.parse(entitlement.endsAt) : null;
  if (endsAtMs !== null && (Number.isNaN(endsAtMs) || endsAtMs <= nowMs)) {
    return 'EXPIRED';
  }

  const startsAtMs = Date.parse(entitlement.startsAt);
  if (Number.isNaN(startsAtMs) || startsAtMs > nowMs) {
    return 'NOT_YET_ACTIVE';
  }

  if (isEntitlementCurrentlyActive(entitlement, nowMs)) {
    return 'ACTIVE';
  }

  return 'EXPIRED';
}

export function getEntitlementStatusDisplay(
  accessState: EntitlementAccessState,
): StatusBadgeDisplay {
  switch (accessState) {
    case 'ACTIVE':
      return { label: 'Active Access', tone: 'ok' };
    case 'NOT_YET_ACTIVE':
      return { label: 'Scheduled Access', tone: 'info' };
    case 'EXPIRED':
      return { label: 'Expired', tone: 'warn' };
    case 'REVOKED':
      return { label: 'Revoked', tone: 'error' };
  }
}

export function buildLearnerEntitlementViewModel(params: {
  entitlement: EntitlementDto;
  resourceDetail: CatalogueResourceDetailDto | null;
  nowMs?: number;
}): LearnerEntitlementViewModel {
  const { entitlement, resourceDetail, nowMs = Date.now() } = params;
  const accessState = classifyEntitlementAccessState(entitlement, nowMs);
  const isAccessActive = accessState === 'ACTIVE';
  const statusDisplay = getEntitlementStatusDisplay(accessState);

  const safeSlug = sanitizeCheckoutResourceSlug(resourceDetail?.slug ?? null);
  const countryPrefix =
    sanitizeCheckoutCountryCode(resourceDetail?.country?.urlPrefix ?? 'ke') ?? 'ke';

  const canonicalResourceHref = safeSlug
    ? `/${countryPrefix}/resources/${safeSlug}`
    : null;

  return {
    entitlementId: entitlement.id,
    resourceId: entitlement.resourceId,
    sourceOrderId: normalizeEntityUuid(entitlement.sourceOrderId),
    rawStatus: entitlement.status,
    accessState,
    isAccessActive,
    statusDisplay,
    startsAtIso: entitlement.startsAt,
    endsAtIso: entitlement.endsAt,
    revokedAtIso: entitlement.revokedAt,
    resourceDetail,
    resourceAvailability: resourceDetail ? 'AVAILABLE' : 'UNAVAILABLE',
    displayTitle: resourceDetail?.title?.trim() || 'Purchased Curriculum Resource',
    canonicalResourceHref,
  };
}
