export interface ApiSuccessEnvelope<T> {
  data: T;
}

export interface ApiErrorDetail {
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}

export interface ApiErrorEnvelope {
  error: ApiErrorDetail;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;
  public readonly details?: unknown;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    requestId?: string;
    details?: unknown;
  }) {
    super(params.message);
    this.name = 'ApiClientError';
    this.status = params.status;
    this.code = params.code;
    this.requestId = params.requestId;
    this.details = params.details;
  }
}

export interface HealthStatusDto {
  status: 'ok' | 'degraded';
  timestamp: string;
}

export interface CsrfBootstrapDto {
  csrfToken: string;
  expiresInSeconds: number;
}

export interface AuthSessionUserDto {
  id: string;
  email: string;
  displayName: string | null;
  status: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AnalyticsEventInput {
  eventCode: string;
  country?: string;
  entityType?: string;
  entityId?: string;
  anonymousSessionId?: string;
  context?: Record<string, unknown>;
}

export interface AnalyticsEventResponseDto {
  id?: string;
  deduplicated?: boolean;
  recorded?: boolean;
  [key: string]: unknown;
}

export type ResourcePricingStatus =
  | 'FREE'
  | 'PAID_AVAILABLE'
  | 'PAID_UNAVAILABLE';

export interface ResourceCommerceSummaryDto {
  isPaid: boolean;
  isPurchasable: boolean;
  pricingStatus: ResourcePricingStatus;
  currencyCode: 'KES' | null;
  priceMinor: string | null;
  productId: string | null;
  offerId: string | null;
}

export type ProductType = 'RESOURCE' | 'BUNDLE';

export type ProductStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';

export type CommercialStatus = 'ACTIVE' | 'INACTIVE';

export type OrderStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'FAILED';

export type PaymentStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'RECONCILIATION_REQUIRED'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export type OrderRecoveryStatus =
  | 'READY_TO_PAY'
  | 'PAYMENT_PENDING_DISPATCH'
  | 'PAYMENT_PROCESSING'
  | 'RECONCILIATION_REQUIRED'
  | 'COMPLETED'
  | 'RETRY_ALLOWED';

export type ReceiptVerificationSource =
  | 'PROVIDER_VERIFIED_RECEIPT'
  | 'ADMIN_RECONCILED_RECEIPT';

export type EntitlementStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED';

export interface OfferDto {
  id: string;
  productId: string;
  currencyCode: 'KES';
  priceMinor: string;
  commercialStatus: CommercialStatus;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductDto {
  id: string;
  name: string;
  productType: ProductType;
  resourceId: string | null;
  bundleId: string | null;
  status: ProductStatus;
  createdAt: string;
  updatedAt: string;
  activeOffers?: OfferDto[];
}

export interface OrderItemDto {
  id: string;
  orderId: string;
  productId: string;
  productName?: string;
  resourceId?: string | null;
  resourceTitle?: string | null;
  resourceSlug?: string | null;
  offerId: string;
  quantity: number;
  unitPriceMinor: string;
  totalMinor: string;
  createdAt: string;
}

export interface PaymentDto {
  id: string;
  orderId: string;
  providerCode: string;
  providerReference: string | null;
  providerTransactionId: string | null;
  verifiedReceiptNumber: string | null;
  receiptVerificationSource: ReceiptVerificationSource | null;
  amountMinor: string;
  currencyCode: 'KES';
  status: PaymentStatus;
  verificationAttempts?: number;
  isReconciliationPending?: boolean;
  isRetryableFailure?: boolean;
  requestedAt: string;
  completedAt: string | null;
  failedAt: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrderDto {
  id: string;
  userId: string;
  currencyCode: 'KES';
  totalMinor: string;
  status: OrderStatus;
  idempotencyKey: string | null;
  resourceId?: string | null;
  latestPayment?: PaymentDto | null;
  canRetryPayment?: boolean;
  recoveryStatus?: OrderRecoveryStatus;
  items?: OrderItemDto[];
  createdAt: string;
  updatedAt: string;
}

export interface EntitlementDto {
  id: string;
  userId: string;
  resourceId: string;
  sourceOrderId: string | null;
  status: EntitlementStatus;
  startsAt: string;
  endsAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CheckoutItemInput {
  offerId: string;
  quantity?: number;
}

export interface CheckoutOrderInput {
  items: CheckoutItemInput[];
  idempotencyKey?: string;
}

export type CheckoutOrderDto = OrderDto;

export interface InitiatePaymentInput {
  orderId: string;
  providerCode?: string;
  phoneNumber?: string;
}

export interface InitiatePaymentResponseDto {
  payment: PaymentDto;
  order: OrderDto;
}

export interface PlatformReadinessSnapshot {
  reachable: boolean;
  status: 'ok' | 'unavailable';
  checkedAtIso: string;
  countryCode: string;
}

// ============================================================================
// Phase 2: Public Homepage, Resource Types & Search Autocomplete Contracts
// ============================================================================

export type HomepageSlotKey =
  | 'trending_resources'
  | 'most_downloaded_resources'
  | 'curated_resources'
  | 'education_updates'
  | 'calendar_highlights'
  | 'curriculum_shortcuts';

export type HomepageEntityType = 'RESOURCE' | 'UPDATE' | 'CALENDAR_EVENT' | 'SUBJECT';

export type HomepageSlotMode = 'AUTOMATED' | 'CURATED_HYBRID' | 'MANUAL_OVERRIDE';

export interface HomepageCountrySummaryDto {
  id: string;
  name: string;
  isoCode: string;
  urlPrefix: string;
  currencyCode: string;
}

export interface HomepageResourceCardDto {
  id: string;
  entityType: 'RESOURCE';
  title: string;
  slug: string;
  description: string | null;
  isPinned: boolean;
  qualityLabel: string;
  quality: {
    effectiveTier: string;
    label: string;
    displayMark: string | null;
    isVerified: boolean;
    isPremium: boolean;
    verifiedAt: string | null;
  };
  resourceType: {
    id: string;
    code: string;
    name: string;
    slug: string;
    pillar: string;
  };
  curriculum: {
    id: string;
    code: string | null;
    name: string;
    slug: string;
  } | null;
  educationLevel: {
    id: string;
    code: string | null;
    name: string;
    slug: string;
  } | null;
  grade: {
    id: string;
    code: string | null;
    name: string;
    slug: string;
  } | null;
  subject: {
    id: string;
    code: string | null;
    name: string;
    slug: string;
  } | null;
  topic: {
    id: string;
    code: string | null;
    name: string;
    slug: string;
  } | null;
  publishedVersion: {
    id: string;
    versionNumber: number;
    versionLabel: string;
    publishedAt: string;
  };
}

export interface HomepageUpdateCardDto {
  id: string;
  entityType: 'UPDATE';
  title: string;
  slug: string;
  summary: string | null;
  publishedAt: string;
  isPinned: boolean;
  country: {
    id: string;
    name: string;
    isoCode: string;
    urlPrefix: string;
  } | null;
  category: {
    id: string;
    name: string;
    slug: string;
  } | null;
}

export interface HomepageCalendarHighlightCardDto {
  id: string;
  entityType: 'CALENDAR_EVENT';
  title: string;
  description: string | null;
  startDate: string;
  endDate: string | null;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  location: string | null;
  isPinned: boolean;
  eventType: {
    id: string;
    name: string;
    slug: string;
  };
  calendar: {
    id: string;
    name: string;
    academicYear: string | null;
  };
}

export interface CurriculumShortcutCardDto {
  id: string;
  entityType: 'SUBJECT';
  name: string;
  slug: string;
  code: string | null;
  description: string | null;
  isPinned: boolean;
  publishedResourceCount: number;
  curriculum: {
    id: string;
    name: string;
    slug: string;
    code: string | null;
  };
  educationLevel: {
    id: string;
    name: string;
    slug: string;
    sequenceOrder: number;
  };
  grade: {
    id: string;
    name: string;
    slug: string;
    sequenceOrder: number;
  };
  pathway: {
    id: string;
    name: string;
    slug: string;
  } | null;
}

export type HomepageSectionItemDto =
  | HomepageResourceCardDto
  | HomepageUpdateCardDto
  | HomepageCalendarHighlightCardDto
  | CurriculumShortcutCardDto;

export interface HomepageSectionDto {
  slotKey: HomepageSlotKey;
  slotOrder: 1 | 2 | 3 | 4 | 5 | 6;
  entityType: HomepageEntityType;
  mode: HomepageSlotMode;
  title: string;
  subtitle: string | null;
  maxItems: number;
  count: number;
  items: HomepageSectionItemDto[];
}

export interface PublicHomepagePayload {
  country: HomepageCountrySummaryDto;
  source: 'PUBLISHED_CONFIGURATION' | 'DEFAULT_FALLBACK';
  configuration: {
    id: string;
    versionNumber: number;
  } | null;
  evaluatedAt: string;
  sections: HomepageSectionDto[];
}

export interface PublicHomepageResponse {
  data: PublicHomepagePayload;
  _diagnostics?: {
    cacheHit: boolean;
    rebuildCount: number;
    lazyReconciled: boolean;
  };
}

export type ResourcePillar =
  | 'PAST_PAPERS'
  | 'LESSON_PLANS'
  | 'SCHEMES_OF_WORK'
  | 'NOTES_REVISION'
  | 'SCHOOL_DOCUMENTS'
  | 'ACADEMIC_CALENDAR'
  | 'EDUCATION_UPDATES'
  | 'TEACHER_RESOURCES';

export interface ResourceTypeResult {
  id: string;
  code: string;
  name: string;
  slug: string;
  pillar: ResourcePillar;
  description?: string;
  status: 'ACTIVE' | 'ARCHIVED';
  sequenceOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface AutocompleteSuggestion {
  text: string;
  type: 'RESOURCE_TITLE' | 'CURRICULUM_TOPIC';
  resourceId?: string;
  slug?: string;
  context?: {
    country?: string;
    curriculum?: string;
    grade?: string;
    subject?: string;
  };
}

export interface AutocompleteResponse {
  data: AutocompleteSuggestion[];
  meta: {
    count: number;
    query: string;
    fallbackUsed: boolean;
  };
}

// ============================================================================
// Phase 3: Public Resource Discovery, Search & CBC Navigation Contracts
// ============================================================================

export interface CataloguePrimaryFileDto {
  id: string;
  originalFilename: string;
  fileExtension: string;
  fileType: string;
  mimeType: string;
  fileSizeBytes: number;
}

export interface CatalogueResourceItemDto {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  qualityLabel: string;
  quality?: {
    label: string;
    displayMark: string | null;
    isVerified: boolean;
    verifiedAt: string | null;
  };
  resourceType: {
    id: string;
    code: string;
    name: string;
    slug: string;
    pillar: string;
  };
  country: {
    id: string;
    name: string;
    isoCode: string;
    urlPrefix: string;
  };
  curriculum: {
    id: string;
    code: string;
    name: string;
  } | null;
  curriculumVersion: {
    id: string;
    versionName: string;
    versionCode: string | null;
    slug: string;
  } | null;
  educationLevel: {
    id: string;
    code: string;
    name: string;
  } | null;
  grade: {
    id: string;
    code: string;
    name: string;
  } | null;
  pathway: {
    id: string;
    code: string;
    name: string;
  } | null;
  subject: {
    id: string;
    code: string;
    name: string;
  } | null;
  topic: {
    id: string;
    code: string;
    name: string;
  } | null;
  school: {
    id: string;
    name: string;
    code: string | null;
  } | null;
  academicYear: number | null;
  term: number | null;
  publishedVersion: {
    id: string;
    versionNumber: number;
    versionLabel: string;
    title: string;
    publishedAt: string;
  } | null;
  fileCount: number;
  primaryFile: CataloguePrimaryFileDto | null;
  commerce?: ResourceCommerceSummaryDto;
  searchScore?: number;
}

export interface DiscoveryPaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
}

export interface DiscoveryResponse {
  data: CatalogueResourceItemDto[];
  meta: DiscoveryPaginationMeta;
}

export interface DiscoveryQueryParams {
  q?: string;
  country?: string;
  pillar?: string;
  resourceType?: string;
  curriculum?: string;
  curriculumVersion?: string;
  educationLevel?: string;
  grade?: string;
  pathway?: string;
  subject?: string;
  topic?: string;
  school?: string;
  academicYear?: number;
  term?: number;
  quality?: 'STANDARD' | 'VERIFIED' | 'PREMIUM';
  sort?: 'newest' | 'oldest' | 'title';
  page?: number;
  pageSize?: number;
}

export interface CurriculumTaxonomyItem {
  id: string;
  name: string;
  code: string | null;
  slug: string;
  description?: string | null;
  status?: string;
  sequenceOrder?: number;
  parentId?: string | null;
}

export interface ResourceFileItemDto {
  id: string;
  originalFilename: string;
  fileExtension: string;
  fileType: string;
  mimeType: string;
  fileSizeBytes: number;
  isPrimary: boolean;
  sequenceOrder: number;
}

export interface CatalogueResourceDetailDto {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  qualityLabel: 'STANDARD' | 'VERIFIED' | 'PREMIUM';
  quality: {
    label: string;
    displayMark: '✓' | '⭐' | null;
    isVerified: boolean;
    verifiedAt: string | null;
  };
  sourceName: string | null;
  sourceReference: string | null;
  resourceType: {
    id: string;
    code: string;
    name: string;
    slug: string;
    pillar: string;
  };
  country: {
    id: string;
    name: string;
    isoCode: string;
    urlPrefix: string;
  };
  curriculum: { id: string; code: string; name: string } | null;
  curriculumVersion: {
    id: string;
    versionName: string;
    versionCode: string | null;
    slug: string;
  } | null;
  educationLevel: { id: string; code: string; name: string } | null;
  grade: { id: string; code: string; name: string } | null;
  pathway: { id: string; code: string; name: string } | null;
  subject: { id: string; code: string; name: string } | null;
  topic: { id: string; code: string; name: string } | null;
  school: { id: string; name: string; code: string | null } | null;
  academicYear: number | null;
  term: number | null;
  publishedVersion: {
    id: string;
    versionNumber: number;
    versionLabel: string;
    title: string;
    publishedAt: string;
  };
  fileCount: number;
  primaryFile: {
    id: string;
    originalFilename: string;
    fileExtension: string;
    fileType: string;
    mimeType: string;
    fileSizeBytes: number;
  } | null;
  files: ResourceFileItemDto[];
  commerce?: ResourceCommerceSummaryDto;
}

export interface ControlledDownloadMetadataDto {
  id: string;
  originalFilename: string;
  fileType: string;
  mimeType: string;
  fileSizeBytes: number;
  checksumSha256: string;
}

export interface DownloadFileResponseDto {
  downloadUrl: string;
  expiresAt: string;
  expiresInSeconds: number;
  file: ControlledDownloadMetadataDto;
}

export interface DownloadFileRequestDto {
  fileId?: string;
}

// ============================================================================
// Phase 5: Authentication, Teacher Profile & Calendar Transfer Contracts
// ============================================================================

export type TeacherSpecializationLevel =
  | 'early_years'
  | 'primary'
  | 'junior_secondary'
  | 'senior_secondary'
  | 'tertiary'
  | 'special_needs';

export interface TeacherProfileData {
  curriculum: 'CBC';
  selfDeclaredGrades: string[];
  selfDeclaredSubjects: string[];
  tscNumber: string | null;
  schoolId: string | null;
  countyId: string | null;
  subCountyId: string | null;
  wardId: string | null;
  bio: string | null;
  title?: string | null;
  specialization?: TeacherSpecializationLevel | null;
}

export interface SchoolSummaryDto {
  id: string;
  name: string;
  code: string | null;
  schoolType: string;
  countyId: string | null;
  subCountyId?: string | null;
}

export interface AuthenticatedUserProfile {
  id: string;
  email: string;
  displayName: string | null;
  phone: string | null;
  status: string;
  roles: string[];
  permissions: string[];
  savedResourceVersionIds?: string[];
  school: SchoolSummaryDto | null;
  profileData: TeacherProfileData;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfileResponseDto {
  user: AuthenticatedUserProfile;
}

export interface UpdateProfileRequestDto {
  displayName?: string;
  phone?: string | null;
  title?: string | null;
  tscNumber?: string | null;
  schoolId?: string | null;
  countyId?: string | null;
  subCountyId?: string | null;
  wardId?: string | null;
  curriculum?: 'CBC';
  specialization?: TeacherSpecializationLevel | null;
  bio?: string | null;
  selfDeclaredGrades?: string[];
  selfDeclaredSubjects?: string[];
}

export interface RegisterRequestDto {
  email: string;
  password: string;
  displayName?: string;
}

export interface LoginRequestDto {
  email: string;
  password: string;
}

export interface CalendarTransferResponseDto {
  transferredCalendarId: string;
  eventCount: number;
}

export interface SchoolListItemDto {
  id: string;
  name: string;
  code: string | null;
  schoolType: string;
  status: string;
  country: {
    id: string;
    name: string;
    isoCode: string;
  };
  administrativeArea: {
    id: string;
    name: string;
    code: string | null;
    slug: string;
  } | null;
}

export interface AdministrativeAreaDto {
  id: string;
  countryId: string;
  typeId: string;
  parentTypeId: string | null;
  parentId: string | null;
  name: string;
  code: string | null;
  slug: string;
  status: string;
}

// ============================================================================
// Phase 6: Teacher Library & Saved Resource Bookmarking Contracts
// ============================================================================

export interface LibraryPaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
}

export interface LibraryFacetOptionDto {
  value: string;
  label: string;
}

export interface LibraryFacetsDto {
  totalSaved: number;
  pillars: LibraryFacetOptionDto[];
  subjects: LibraryFacetOptionDto[];
  grades: LibraryFacetOptionDto[];
}

export interface ListSavedResourcesQueryParams {
  page?: number;
  pageSize?: number;
  q?: string;
  pillar?: string;
  subject?: string;
  grade?: string;
}

export interface ListSavedResourcesResponseDto {
  data: CatalogueResourceItemDto[];
  pagination: LibraryPaginationMeta;
  facets?: LibraryFacetsDto;
}

export interface SaveResourceVersionResponseDto {
  saved: boolean;
  resourceVersionId: string;
  item: CatalogueResourceItemDto;
}

export interface RemoveResourceVersionResponseDto {
  removed: boolean;
  resourceVersionId: string;
}

export interface CheckSavedResourceResponseDto {
  isSaved: boolean;
  resourceVersionId: string;
}

// ============================================================================
// Phase 7: Account Settings — Password Change & Notification Preferences
// ============================================================================

export interface ChangePasswordRequestDto {
  currentPassword: string;
  newPassword: string;
}

export interface ChangePasswordResponseDto {
  success: boolean;
  session: {
    expiresAt: string;
  };
}

export interface NotificationPreferencesDto {
  id: string;
  userId: string;
  emailEnabled: boolean;
  marketingEmailEnabled: boolean;
  inAppEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateNotificationPreferencesRequestDto {
  emailEnabled?: boolean;
  marketingEmailEnabled?: boolean;
  inAppEnabled?: boolean;
}

// ============================================================================
// Phase 8: Public Education Updates Contracts
// ============================================================================

export type UpdatePublicationStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export interface EducationUpdateCategoryDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: string;
}

export interface UpdateCountrySummaryDto {
  id: string;
  name: string;
  isoCode: string;
  urlPrefix: string;
}

export interface UpdateAttachedCurriculumDto {
  id: string;
  code: string | null;
  name: string;
  slug: string;
  countryId: string;
}

export interface UpdateAttachedResourceDto {
  id: string;
  title: string;
  slug: string;
  qualityLabel: string;
  displayOrder: number;
}

export interface UpdateSeoMetadataDto {
  title: string;
  description: string;
  canonicalUrl: string;
  openGraph: {
    title: string;
    description: string;
    url: string;
    type: 'article';
    siteName: string;
    locale: string;
  };
  twitter: {
    card: 'summary';
    title: string;
    description: string;
  };
  robots: {
    index: boolean;
    follow: boolean;
  };
}

export interface PublicUpdateSummaryDto {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  publicationStatus: UpdatePublicationStatus;
  publishedAt: string;
  canonicalUrl: string;
  country: UpdateCountrySummaryDto | null;
  category: {
    id: string;
    name: string;
    slug: string;
  } | null;
}

export interface PublicUpdateDetailDto extends PublicUpdateSummaryDto {
  body: string;
  seo: UpdateSeoMetadataDto;
  curricula: UpdateAttachedCurriculumDto[];
  resources: UpdateAttachedResourceDto[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicUpdatesQueryParams {
  country?: string;
  category?: string;
  curriculum?: string;
  includeRegional?: boolean;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface PublicUpdatesPaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
}

export interface PaginatedUpdatesResponseDto {
  data: PublicUpdateSummaryDto[];
  meta: PublicUpdatesPaginationMeta;
}

// ============================================================================
// Phase 2 (Calendar): Public Official Academic Calendar Contracts
// ============================================================================

export type CalendarScope =
  | 'OFFICIAL'
  | 'SCHOOL'
  | 'USER'
  | 'ANONYMOUS_SESSION';

export type EventSourceType =
  | 'OFFICIAL'
  | 'SCHOOL'
  | 'USER'
  | 'IMPORTED'
  | 'SYSTEM';

export type CalendarStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';

export type CalendarEventStatus = 'ACTIVE' | 'CANCELLED';

export interface CalendarEventTypeDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: string;
  displayOrder: number;
  createdAt: string;
}

export interface OfficialCalendarContainerDto {
  id: string;
  name: string;
  description?: string | null;
  calendarScope: CalendarScope;
  academicYear: string | null;
  countryId: string | null;
  curriculumId: string | null;
  curriculumName?: string | null;
  curriculumSlug?: string | null;
  educationLevelId: string | null;
  educationLevelName?: string | null;
  educationLevelSlug?: string | null;
  schoolId: string | null;
  userId: string | null;
  sessionId: string | null;
  status: CalendarStatus;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OfficialCalendarEventItemDto {
  id: string;
  calendarId: string;
  calendarName?: string;
  academicYear?: string | null;
  educationLevelId?: string | null;
  educationLevelName?: string | null;
  educationLevelSlug?: string | null;
  curriculumId?: string | null;
  curriculumName?: string | null;
  curriculumSlug?: string | null;
  eventTypeId: string;
  eventTypeName: string;
  eventTypeSlug: string;
  title: string;
  description: string | null;
  startDate: string;
  endDate: string | null;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  location: string | null;
  sourceType: EventSourceType;
  sourceId: string | null;
  visibility: string;
  status: CalendarEventStatus;
  isReadOnly: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OfficialCalendarResponseDto {
  calendar: OfficialCalendarContainerDto | null;
  calendars: OfficialCalendarContainerDto[];
  events: OfficialCalendarEventItemDto[];
}

export interface OfficialCalendarEventDetailDto extends OfficialCalendarEventItemDto {
  calendar: {
    id: string;
    name: string;
    calendarScope: 'OFFICIAL';
    academicYear: string | null;
    description: string | null;
    curriculumId: string | null;
    curriculumName: string | null;
    curriculumSlug: string | null;
    educationLevelId: string | null;
    educationLevelName: string | null;
    educationLevelSlug: string | null;
  };
  country: {
    id: string;
    name: string;
    isoCode: string;
    urlPrefix: string;
  } | null;
}

export interface OfficialCalendarQueryParams {
  country?: string;
  countryId?: string;
  academicYear?: string;
  educationLevel?: string;
  educationLevelId?: string;
  eventType?: string;
  eventTypeId?: string;
  startDate?: string;
  endDate?: string;
  includeShared?: boolean;
}

// ============================================================================
// Stage 1B: Personal Term Calendar, Anonymous Session & PDF Export Contracts
// ============================================================================

export type CalendarContainerDto = OfficialCalendarContainerDto;

export type CalendarEventItemDto = OfficialCalendarEventItemDto;

export type CalendarFilterParams = OfficialCalendarQueryParams;

export interface CalendarViewDto {
  calendar: CalendarContainerDto;
  officialEvents: CalendarEventItemDto[];
  personalEvents: CalendarEventItemDto[];
  events: CalendarEventItemDto[];
}

export interface AnonymousCalendarSessionDto {
  calendar: CalendarContainerDto;
}

export interface CalendarActionSuccessDto {
  success: boolean;
}

export interface CreateCalendarEventInput {
  calendarId?: string;
  eventTypeId: string;
  title: string;
  description?: string | null;
  startDate: string;
  endDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  allDay?: boolean;
  location?: string | null;
}

export interface UpdateCalendarEventInput {
  eventTypeId?: string;
  title?: string;
  description?: string | null;
  startDate?: string;
  endDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  allDay?: boolean;
  location?: string | null;
  status?: CalendarEventStatus;
}

export interface CalendarExportInput {
  format?: 'PDF';
  title?: string;
  startDate?: string;
  endDate?: string;
  academicYear?: string;
  countryId?: string;
  country?: string;
  educationLevel?: string;
  eventType?: string;
  includeShared?: boolean;
}

export interface CalendarExportResponseDto {
  exportId: string;
  calendarId: string;
  exportType: 'PDF';
  status: 'COMPLETED' | 'FAILED';
  downloadUrl: string;
  expiresAt: string | null;
  eventCount: number;
}

export type CalendarTransferFeedbackStatus =
  | 'transferred'
  | 'empty'
  | 'expired'
  | 'failed';

export interface CalendarTransferFeedback {
  status: CalendarTransferFeedbackStatus;
  tone: 'ok' | 'info' | 'warn';
  message: string;
  eventCount?: number;
  code?: string;
  updatedAtIso: string;
}

// ============================================================================
// Stage 2: In-App Notification Inbox Contracts
// ============================================================================

export type NotificationStatus = 'UNREAD' | 'READ' | 'ARCHIVED';

export type NotificationCategory =
  | 'TRANSACTIONAL'
  | 'SECURITY'
  | 'EDITORIAL'
  | 'CONTRIBUTOR'
  | 'CURRICULUM_UPDATE'
  | 'MARKETING';

export type NotificationPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

export interface NotificationDto {
  id: string;
  userId: string;
  category: NotificationCategory;
  notificationType: string;
  title: string;
  message: string;
  entityType: string | null;
  entityId: string | null;
  priority: NotificationPriority;
  status: NotificationStatus;
  deduplicationKey: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  readAt: string | null;
  archivedAt: string | null;
}

export interface NotificationsPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ListNotificationsQueryParams {
  status?: NotificationStatus;
  category?: NotificationCategory;
  page?: number;
  limit?: number;
}

export interface ListNotificationsResponseDto {
  items: NotificationDto[];
  unreadCount: number;
  pagination: NotificationsPaginationMeta;
}

export interface MarkAllNotificationsReadResponseDto {
  updatedCount: number;
}

// ============================================================================
// Stage 3: Resource Feedback & Recommendations Contracts
// ============================================================================

export type FeedbackType =
  | 'HELPFUL'
  | 'OUTDATED'
  | 'INCORRECT'
  | 'MISSING_INFORMATION'
  | 'POOR_FORMATTING'
  | 'WRONG_CLASSIFICATION'
  | 'FILE_PROBLEM';

export type FeedbackStatus =
  | 'PENDING'
  | 'UNDER_REVIEW'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'REOPENED';

export interface SubmitResourceFeedbackInput {
  resourceVersionId: string;
  feedbackType: FeedbackType;
  details?: string | null;
}

export interface SubmitResourceFeedbackResponseDto {
  id: string;
  resourceId: string;
  resourceVersionId: string;
  feedbackType: FeedbackType;
  status: FeedbackStatus;
  createdAt: string;
}

export interface ResourceFeedbackSummaryDto {
  resourceId: string;
  totalFeedback: number;
  helpfulCount: number;
}

export type ResourceRecommendationSurface =
  | 'related-resources'
  | 'you-may-also-need'
  | 'teachers-also-viewed';

export type RecommendationSurface =
  | ResourceRecommendationSurface
  | 'continue-exploring';

export interface RecommendationCardDto {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  qualityLabel: string;
  quality: {
    effectiveTier: string;
    label: string;
    displayMark: string | null;
    isVerified: boolean;
    isPremium: boolean;
    verifiedAt: string | null;
  };
  resourceType: {
    id: string;
    code: string;
    name: string;
    slug: string;
    pillar: string;
  };
  country: {
    id: string;
    name: string;
    isoCode: string;
    urlPrefix: string;
  };
  curriculum: {
    id: string;
    code: string;
    name: string;
  } | null;
  grade: {
    id: string;
    code: string;
    name: string;
  } | null;
  subject: {
    id: string;
    code: string;
    name: string;
  } | null;
  topic: {
    id: string;
    code: string;
    name: string;
  } | null;
  publishedVersion: {
    id: string;
    versionNumber: number;
    versionLabel: string;
    publishedAt: string;
  };
}

export interface ResourceRecommendationsQueryParams {
  surface?: ResourceRecommendationSurface;
  limit?: number;
  country?: string;
}

export interface ResourceRecommendationsMetaDto {
  surface: ResourceRecommendationSurface;
  sourceResourceId: string;
  limit: number;
  count: number;
}

export interface ResourceRecommendationsResponseDto {
  data: RecommendationCardDto[];
  meta: ResourceRecommendationsMetaDto;
}

export interface ContinueExploringQueryParams {
  country?: string;
  limit?: number;
}

export type ContinueExploringMode = 'contextual' | 'cold_start';

export interface ContinueExploringMetaDto {
  surface: 'continue-exploring';
  countryId: string;
  limit: number;
  count: number;
  mode: ContinueExploringMode;
}

export interface ContinueExploringResponseDto {
  data: RecommendationCardDto[];
  meta: ContinueExploringMetaDto;
}

// ============================================================================
// Stage 4: Technical SEO & Structured Data Contracts
// ============================================================================

export interface ResourceSeoMetadataDto {
  id: string;
  slug: string;
  title: string;
  description: string;
  canonicalUrl: string;
  country: {
    id: string;
    name: string;
    isoCode: string;
    urlPrefix: string;
  };
  openGraph: {
    title: string;
    description: string;
    url: string;
    type: 'article';
    siteName: string;
    locale: string;
  };
  twitter: {
    card: 'summary';
    title: string;
    description: string;
  };
  robots: {
    index: boolean;
    follow: boolean;
  };
}
