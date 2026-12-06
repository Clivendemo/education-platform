import { publicEnv } from '@/config/public-env';
import {
  CSRF_REQUEST_HEADER_NAME,
  CSRF_RESPONSE_HEADER_NAME,
  type CsrfManager,
  getDefaultCsrfManager,
  isSessionMutatingRoute,
  isUnsafeHttpMethod,
} from './csrf-manager';
import {
  buildAnalyticsEventRequest,
  buildCommerceCheckoutRequest,
  isNonRetryableIdempotencyConflict,
} from './idempotency';
import {
  ApiClientError,
  type AnalyticsEventInput,
  type AnalyticsEventResponseDto,
  type AnonymousCalendarSessionDto,
  type ApiErrorEnvelope,
  type ApiSuccessEnvelope,
  type CalendarActionSuccessDto,
  type CalendarEventItemDto,
  type CalendarEventTypeDto,
  type CalendarExportInput,
  type CalendarExportResponseDto,
  type CalendarFilterParams,
  type CalendarTransferResponseDto,
  type CalendarViewDto,
  type ChangePasswordRequestDto,
  type ChangePasswordResponseDto,
  type CheckoutOrderDto,
  type CheckoutOrderInput,
  type ContinueExploringQueryParams,
  type ContinueExploringResponseDto,
  type CreateCalendarEventInput,
  type EducationUpdateCategoryDto,
  type EntitlementDto,
  type InitiatePaymentInput,
  type InitiatePaymentResponseDto,
  type ListNotificationsQueryParams,
  type ListNotificationsResponseDto,
  type ListSavedResourcesQueryParams,
  type ListSavedResourcesResponseDto,
  type MarkAllNotificationsReadResponseDto,
  type NotificationDto,
  type NotificationPreferencesDto,
  type OfficialCalendarEventDetailDto,
  type OfficialCalendarQueryParams,
  type OfficialCalendarResponseDto,
  type OrderDto,
  type PaginatedUpdatesResponseDto,
  type PaymentDto,
  type ProductDto,
  type PublicUpdateDetailDto,
  type PublicUpdateSummaryDto,
  type PublicUpdatesQueryParams,
  type ResourceFeedbackSummaryDto,
  type ResourceRecommendationsQueryParams,
  type ResourceRecommendationsResponseDto,
  type SubmitResourceFeedbackInput,
  type SubmitResourceFeedbackResponseDto,
  type UpdateCalendarEventInput,
  type UpdateNotificationPreferencesRequestDto,
} from './types';

const RETRYABLE_CSRF_ERROR_CODES = new Set<string>([
  'CSRF_TOKEN_MISSING',
  'CSRF_TOKEN_INVALID',
  'CSRF_TOKEN_EXPIRED',
]);

export interface BrowserClientOptions {
  basePath?: string;
  csrfManager?: CsrfManager;
  fetchImpl?: typeof fetch;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
}

export class BrowserApiClient {
  private readonly basePath: string;
  private readonly csrfManager: CsrfManager;
  private readonly fetchImpl: typeof fetch;

  constructor(options: BrowserClientOptions = {}) {
    this.basePath = (options.basePath ?? publicEnv.NEXT_PUBLIC_API_BASE_PATH).replace(/\/+$/, '');
    this.csrfManager = options.csrfManager ?? getDefaultCsrfManager();
    this.fetchImpl = options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
  }

  public async request<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
    return this.dispatchRequest<T>(path, options, true);
  }

  public async requestEnvelope<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
    return this.dispatchRequest<T>(path, options, false);
  }

  private async dispatchRequest<T>(
    path: string,
    options: ApiRequestOptions,
    unwrapDataEnvelope: boolean,
  ): Promise<T> {
    const method = (options.method ?? 'GET').toUpperCase() as NonNullable<
      ApiRequestOptions['method']
    >;
    const normalizedSubpath = path.startsWith('/') ? path : `/${path}`;
    const fullUrl = normalizedSubpath.startsWith(`${this.basePath}/`) || normalizedSubpath === this.basePath
      ? normalizedSubpath
      : `${this.basePath}${normalizedSubpath}`;

    const isUnsafe = isUnsafeHttpMethod(method);
    const mutatesSession = isUnsafe && isSessionMutatingRoute(method, fullUrl);

    if (mutatesSession) {
      return this.csrfManager.runThroughTransitionBarrier(() =>
        this.executeWithSingleCsrfRetry<T>(fullUrl, method, options, true, unwrapDataEnvelope),
      );
    }

    if (isUnsafe) {
      await this.csrfManager.awaitIdleBarrier();
    }

    return this.executeWithSingleCsrfRetry<T>(fullUrl, method, options, false, unwrapDataEnvelope);
  }

  public async ingestAnalyticsEvent(
    input: AnalyticsEventInput,
    explicitIdempotencyKey?: string,
  ): Promise<AnalyticsEventResponseDto> {
    const prepared = buildAnalyticsEventRequest(input, explicitIdempotencyKey);
    return this.request<AnalyticsEventResponseDto>(prepared.path, {
      method: prepared.method,
      headers: prepared.headers,
      body: prepared.body,
    });
  }

  public async createCheckoutOrder(
    input: CheckoutOrderInput,
    explicitIdempotencyKey?: string,
  ): Promise<CheckoutOrderDto> {
    const prepared = buildCommerceCheckoutRequest(input, explicitIdempotencyKey);
    return this.request<CheckoutOrderDto>(prepared.path, {
      method: prepared.method,
      headers: prepared.headers,
      body: prepared.body,
    });
  }

  public async getProductById(
    productId: string,
    signal?: AbortSignal,
  ): Promise<ProductDto> {
    return this.request<ProductDto>(`/products/${encodeURIComponent(productId)}`, {
      method: 'GET',
      signal,
    });
  }

  public async getUserEntitlements(signal?: AbortSignal): Promise<EntitlementDto[]> {
    return this.request<EntitlementDto[]>('/me/entitlements', {
      method: 'GET',
      signal,
    });
  }

  public async getUserOrders(signal?: AbortSignal): Promise<OrderDto[]> {
    return this.request<OrderDto[]>('/me/orders', {
      method: 'GET',
      signal,
    });
  }

  public async getOrderById(orderId: string, signal?: AbortSignal): Promise<OrderDto> {
    return this.request<OrderDto>(`/orders/${encodeURIComponent(orderId)}`, {
      method: 'GET',
      signal,
    });
  }

  public async initiatePayment(
    input: InitiatePaymentInput,
    signal?: AbortSignal,
  ): Promise<InitiatePaymentResponseDto> {
    return this.request<InitiatePaymentResponseDto>('/payments', {
      method: 'POST',
      body: input,
      signal,
    });
  }

  public async getPaymentById(
    paymentId: string,
    signal?: AbortSignal,
  ): Promise<PaymentDto> {
    return this.request<PaymentDto>(`/payments/${encodeURIComponent(paymentId)}`, {
      method: 'GET',
      signal,
    });
  }

  public async changePassword(
    input: ChangePasswordRequestDto,
    signal?: AbortSignal,
  ): Promise<ChangePasswordResponseDto> {
    return this.request<ChangePasswordResponseDto>('/auth/change-password', {
      method: 'POST',
      body: input,
      signal,
    });
  }

  public async getNotificationPreferences(
    signal?: AbortSignal,
  ): Promise<NotificationPreferencesDto> {
    return this.request<NotificationPreferencesDto>('/me/notification-preferences', {
      method: 'GET',
      signal,
    });
  }

  public async updateNotificationPreferences(
    input: UpdateNotificationPreferencesRequestDto,
    signal?: AbortSignal,
  ): Promise<NotificationPreferencesDto> {
    return this.request<NotificationPreferencesDto>('/me/notification-preferences', {
      method: 'PATCH',
      body: input,
      signal,
    });
  }

  public async listNotifications(
    params: ListNotificationsQueryParams = {},
    signal?: AbortSignal,
  ): Promise<ListNotificationsResponseDto> {
    const qs = new URLSearchParams();
    if (params.status) {
      qs.set('status', params.status);
    }
    if (params.category) {
      qs.set('category', params.category);
    }
    if (params.page !== undefined) {
      qs.set('page', String(params.page));
    }
    if (params.limit !== undefined) {
      qs.set('limit', String(params.limit));
    }
    const queryString = qs.toString();
    return this.request<ListNotificationsResponseDto>(
      `/me/notifications${queryString ? `?${queryString}` : ''}`,
      {
        method: 'GET',
        signal,
      },
    );
  }

  public async listSavedResources(
    params: ListSavedResourcesQueryParams = {},
    signal?: AbortSignal,
  ): Promise<ListSavedResourcesResponseDto> {
    const qs = new URLSearchParams();
    if (params.page !== undefined) {
      qs.set('page', String(params.page));
    }
    if (params.pageSize !== undefined) {
      qs.set('pageSize', String(params.pageSize));
    }
    if (params.q && params.q.trim().length > 0) {
      qs.set('q', params.q.trim());
    }
    if (params.pillar && params.pillar.trim().length > 0) {
      qs.set('pillar', params.pillar.trim());
    }
    if (params.subject && params.subject.trim().length > 0) {
      qs.set('subject', params.subject.trim());
    }
    if (params.grade && params.grade.trim().length > 0) {
      qs.set('grade', params.grade.trim());
    }
    const queryString = qs.toString();
    return this.requestEnvelope<ListSavedResourcesResponseDto>(
      `/library/resources${queryString ? `?${queryString}` : ''}`,
      {
        method: 'GET',
        signal,
      },
    );
  }

  public async markNotificationRead(
    notificationId: string,
    signal?: AbortSignal,
  ): Promise<NotificationDto> {
    return this.request<NotificationDto>(
      `/me/notifications/${encodeURIComponent(notificationId.trim())}/read`,
      {
        method: 'POST',
        signal,
      },
    );
  }

  public async markAllNotificationsRead(
    signal?: AbortSignal,
  ): Promise<MarkAllNotificationsReadResponseDto> {
    return this.request<MarkAllNotificationsReadResponseDto>('/me/notifications/read-all', {
      method: 'POST',
      signal,
    });
  }

  public async archiveNotification(
    notificationId: string,
    signal?: AbortSignal,
  ): Promise<NotificationDto> {
    return this.request<NotificationDto>(
      `/me/notifications/${encodeURIComponent(notificationId.trim())}/archive`,
      {
        method: 'POST',
        signal,
      },
    );
  }

  public async getUpdateCategories(
    signal?: AbortSignal,
  ): Promise<EducationUpdateCategoryDto[]> {
    return this.request<EducationUpdateCategoryDto[]>('/updates/categories', {
      method: 'GET',
      signal,
    });
  }

  public async listPublicUpdates(
    params: PublicUpdatesQueryParams = {},
    signal?: AbortSignal,
  ): Promise<PaginatedUpdatesResponseDto> {
    const qs = new URLSearchParams();
    if (params.country && params.country.trim().length > 0) {
      qs.set('country', params.country.trim());
    }
    if (params.category && params.category.trim().length > 0) {
      qs.set('category', params.category.trim());
    }
    if (params.curriculum && params.curriculum.trim().length > 0) {
      qs.set('curriculum', params.curriculum.trim());
    }
    if (params.includeRegional !== undefined) {
      qs.set('includeRegional', params.includeRegional ? 'true' : 'false');
    }
    if (params.search && params.search.trim().length > 0) {
      qs.set('search', params.search.trim());
    }
    if (params.page !== undefined) {
      qs.set('page', String(params.page));
    }
    if (params.pageSize !== undefined) {
      qs.set('pageSize', String(params.pageSize));
    }
    const queryString = qs.toString();
    return this.requestEnvelope<PaginatedUpdatesResponseDto>(
      `/updates${queryString ? `?${queryString}` : ''}`,
      {
        method: 'GET',
        signal,
      },
    );
  }

  public async getPublicUpdateBySlug(
    slug: string,
    signal?: AbortSignal,
  ): Promise<PublicUpdateDetailDto> {
    return this.request<PublicUpdateDetailDto>(
      `/updates/${encodeURIComponent(slug.trim())}`,
      {
        method: 'GET',
        signal,
      },
    );
  }

  public async getRelatedUpdates(
    slug: string,
    limit?: number,
    signal?: AbortSignal,
  ): Promise<PublicUpdateSummaryDto[]> {
    const qs = new URLSearchParams();
    if (limit !== undefined) {
      qs.set('limit', String(limit));
    }
    const queryString = qs.toString();
    return this.request<PublicUpdateSummaryDto[]>(
      `/updates/${encodeURIComponent(slug.trim())}/related${queryString ? `?${queryString}` : ''}`,
      {
        method: 'GET',
        signal,
      },
    );
  }

  public async getCalendarEventTypes(
    signal?: AbortSignal,
  ): Promise<CalendarEventTypeDto[]> {
    return this.request<CalendarEventTypeDto[]>('/calendar/event-types', {
      method: 'GET',
      signal,
    });
  }

  private buildCalendarFilterQueryString(params: CalendarFilterParams = {}): string {
    const qs = new URLSearchParams();
    if (params.country && params.country.trim().length > 0) {
      qs.set('country', params.country.trim());
    }
    if (params.countryId && params.countryId.trim().length > 0) {
      qs.set('countryId', params.countryId.trim());
    }
    if (params.academicYear && params.academicYear.trim().length > 0) {
      qs.set('academicYear', params.academicYear.trim());
    }
    if (params.educationLevel && params.educationLevel.trim().length > 0) {
      qs.set('educationLevel', params.educationLevel.trim());
    }
    if (params.educationLevelId && params.educationLevelId.trim().length > 0) {
      qs.set('educationLevelId', params.educationLevelId.trim());
    }
    if (params.eventType && params.eventType.trim().length > 0) {
      qs.set('eventType', params.eventType.trim());
    }
    if (params.eventTypeId && params.eventTypeId.trim().length > 0) {
      qs.set('eventTypeId', params.eventTypeId.trim());
    }
    if (params.startDate && params.startDate.trim().length > 0) {
      qs.set('startDate', params.startDate.trim());
    }
    if (params.endDate && params.endDate.trim().length > 0) {
      qs.set('endDate', params.endDate.trim());
    }
    if (params.includeShared !== undefined) {
      qs.set('includeShared', params.includeShared ? 'true' : 'false');
    }
    return qs.toString();
  }

  public async getOfficialCalendar(
    params: OfficialCalendarQueryParams = {},
    signal?: AbortSignal,
  ): Promise<OfficialCalendarResponseDto> {
    const queryString = this.buildCalendarFilterQueryString(params);
    return this.request<OfficialCalendarResponseDto>(
      `/calendar/official${queryString ? `?${queryString}` : ''}`,
      {
        method: 'GET',
        signal,
      },
    );
  }

  public async getOfficialCalendarEventById(
    id: string,
    signal?: AbortSignal,
  ): Promise<OfficialCalendarEventDetailDto> {
    return this.request<OfficialCalendarEventDetailDto>(
      `/calendar/official/events/${encodeURIComponent(id.trim())}`,
      {
        method: 'GET',
        signal,
      },
    );
  }

  public async getCombinedCalendar(
    params: CalendarFilterParams = {},
    signal?: AbortSignal,
  ): Promise<CalendarViewDto> {
    const queryString = this.buildCalendarFilterQueryString(params);
    return this.request<CalendarViewDto>(
      `/calendar${queryString ? `?${queryString}` : ''}`,
      {
        method: 'GET',
        signal,
      },
    );
  }

  public async initAnonymousCalendarSession(
    signal?: AbortSignal,
  ): Promise<AnonymousCalendarSessionDto> {
    return this.request<AnonymousCalendarSessionDto>('/calendar/session', {
      method: 'POST',
      body: {},
      signal,
    });
  }

  public async getAnonymousCalendarSession(
    params: CalendarFilterParams = {},
    signal?: AbortSignal,
  ): Promise<CalendarViewDto> {
    const queryString = this.buildCalendarFilterQueryString(params);
    return this.request<CalendarViewDto>(
      `/calendar/session${queryString ? `?${queryString}` : ''}`,
      {
        method: 'GET',
        signal,
      },
    );
  }

  public async clearAnonymousCalendarSession(
    signal?: AbortSignal,
  ): Promise<CalendarActionSuccessDto> {
    return this.request<CalendarActionSuccessDto>('/calendar/session', {
      method: 'DELETE',
      signal,
    });
  }

  public async createAnonymousCalendarEvent(
    input: CreateCalendarEventInput,
    signal?: AbortSignal,
  ): Promise<CalendarEventItemDto> {
    return this.request<CalendarEventItemDto>('/calendar/session/events', {
      method: 'POST',
      body: input,
      signal,
    });
  }

  public async updateAnonymousCalendarEvent(
    eventId: string,
    input: UpdateCalendarEventInput,
    signal?: AbortSignal,
  ): Promise<CalendarEventItemDto> {
    return this.request<CalendarEventItemDto>(
      `/calendar/session/events/${encodeURIComponent(eventId.trim())}`,
      {
        method: 'PATCH',
        body: input,
        signal,
      },
    );
  }

  public async deleteAnonymousCalendarEvent(
    eventId: string,
    signal?: AbortSignal,
  ): Promise<CalendarActionSuccessDto> {
    return this.request<CalendarActionSuccessDto>(
      `/calendar/session/events/${encodeURIComponent(eventId.trim())}`,
      {
        method: 'DELETE',
        signal,
      },
    );
  }

  public async transferAnonymousCalendarSession(
    signal?: AbortSignal,
  ): Promise<CalendarTransferResponseDto> {
    return this.request<CalendarTransferResponseDto>('/calendar/session/transfer', {
      method: 'POST',
      body: {},
      signal,
    });
  }

  public async getPersonalCalendar(
    params: CalendarFilterParams = {},
    signal?: AbortSignal,
  ): Promise<CalendarViewDto> {
    const queryString = this.buildCalendarFilterQueryString(params);
    return this.request<CalendarViewDto>(
      `/me/calendar${queryString ? `?${queryString}` : ''}`,
      {
        method: 'GET',
        signal,
      },
    );
  }

  public async createPersonalCalendarEvent(
    input: CreateCalendarEventInput,
    signal?: AbortSignal,
  ): Promise<CalendarEventItemDto> {
    return this.request<CalendarEventItemDto>('/me/calendar/events', {
      method: 'POST',
      body: input,
      signal,
    });
  }

  public async updatePersonalCalendarEvent(
    eventId: string,
    input: UpdateCalendarEventInput,
    signal?: AbortSignal,
  ): Promise<CalendarEventItemDto> {
    return this.request<CalendarEventItemDto>(
      `/me/calendar/events/${encodeURIComponent(eventId.trim())}`,
      {
        method: 'PATCH',
        body: input,
        signal,
      },
    );
  }

  public async deletePersonalCalendarEvent(
    eventId: string,
    signal?: AbortSignal,
  ): Promise<CalendarActionSuccessDto> {
    return this.request<CalendarActionSuccessDto>(
      `/me/calendar/events/${encodeURIComponent(eventId.trim())}`,
      {
        method: 'DELETE',
        signal,
      },
    );
  }

  public async requestCalendarExport(
    input: CalendarExportInput = {},
    signal?: AbortSignal,
  ): Promise<CalendarExportResponseDto> {
    return this.request<CalendarExportResponseDto>('/calendar/export', {
      method: 'POST',
      body: {
        format: 'PDF',
        ...input,
      },
      signal,
    });
  }

  public async getCalendarExport(
    exportId: string,
    signal?: AbortSignal,
  ): Promise<CalendarExportResponseDto> {
    return this.request<CalendarExportResponseDto>(
      `/calendar/export/${encodeURIComponent(exportId.trim())}`,
      {
        method: 'GET',
        signal,
      },
    );
  }

  public async getResourceFeedbackSummary(
    resourceId: string,
    signal?: AbortSignal,
  ): Promise<ResourceFeedbackSummaryDto> {
    return this.request<ResourceFeedbackSummaryDto>(
      `/catalogue/resources/${encodeURIComponent(resourceId.trim())}/feedback-summary`,
      {
        method: 'GET',
        signal,
      },
    );
  }

  public async submitResourceFeedback(
    resourceId: string,
    input: SubmitResourceFeedbackInput,
    signal?: AbortSignal,
  ): Promise<SubmitResourceFeedbackResponseDto> {
    return this.request<SubmitResourceFeedbackResponseDto>(
      `/resources/${encodeURIComponent(resourceId.trim())}/feedback`,
      {
        method: 'POST',
        body: input,
        signal,
      },
    );
  }

  public async getResourceRecommendations(
    resourceId: string,
    params: ResourceRecommendationsQueryParams = {},
    signal?: AbortSignal,
  ): Promise<ResourceRecommendationsResponseDto> {
    const qs = new URLSearchParams();
    if (params.surface) {
      qs.set('surface', params.surface);
    }
    if (params.limit !== undefined) {
      qs.set('limit', String(params.limit));
    }
    if (params.country) {
      qs.set('country', params.country);
    }
    const queryString = qs.toString();
    return this.requestEnvelope<ResourceRecommendationsResponseDto>(
      `/resources/${encodeURIComponent(resourceId.trim())}/recommendations${queryString ? `?${queryString}` : ''}`,
      {
        method: 'GET',
        signal,
      },
    );
  }

  public async getContinueExploringRecommendations(
    params: ContinueExploringQueryParams = {},
    signal?: AbortSignal,
  ): Promise<ContinueExploringResponseDto> {
    const qs = new URLSearchParams();
    if (params.country) {
      qs.set('country', params.country);
    }
    if (params.limit !== undefined) {
      qs.set('limit', String(params.limit));
    }
    const queryString = qs.toString();
    return this.requestEnvelope<ContinueExploringResponseDto>(
      `/recommendations/continue-exploring${queryString ? `?${queryString}` : ''}`,
      {
        method: 'GET',
        signal,
      },
    );
  }

  private async executeWithSingleCsrfRetry<T>(
    fullUrl: string,
    method: NonNullable<ApiRequestOptions['method']>,
    options: ApiRequestOptions,
    mutatesSession: boolean,
    unwrapDataEnvelope: boolean,
  ): Promise<T> {
    const isUnsafe = isUnsafeHttpMethod(method);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        ...(options.headers ?? {}),
      };

      const hasJsonBody = options.body !== undefined;
      if (hasJsonBody) {
        headers['Content-Type'] = 'application/json';
      }

      if (isUnsafe) {
        const csrfToken = await this.csrfManager.ensureValidToken(attempt > 0, {
          insideBarrier: mutatesSession,
        });
        headers[CSRF_REQUEST_HEADER_NAME] = csrfToken;
      }

      const response = await this.fetchImpl(fullUrl, {
        method,
        credentials: 'include',
        headers,
        body: hasJsonBody ? JSON.stringify(options.body) : undefined,
        signal: options.signal,
      });

      const rotatedHeader = response.headers.get(CSRF_RESPONSE_HEADER_NAME);
      if (rotatedHeader) {
        this.csrfManager.applyRotatedHeaderToken(rotatedHeader, mutatesSession);
      } else if (mutatesSession && response.ok) {
        // Session cookie rotated even if custom proxy stripped header: invalidate & notify sibling tabs
        this.csrfManager.invalidateToken(true);
      }

      const parsedJson = await this.safeParseJson(response);

      if (response.ok) {
        if (
          unwrapDataEnvelope &&
          parsedJson &&
          typeof parsedJson === 'object' &&
          'data' in parsedJson
        ) {
          return (parsedJson as ApiSuccessEnvelope<T>).data;
        }
        return parsedJson as T;
      }

      const errorDetail = (parsedJson as ApiErrorEnvelope | null)?.error;
      const errorCode = errorDetail?.code ?? `HTTP_${response.status}`;
      const errorMessage =
        errorDetail?.message ?? `Request failed with status ${response.status}`;

      // AC-05: Never auto-retry 409 or IDEMPOTENCY_ALREADY_CLAIMED
      if (isNonRetryableIdempotencyConflict(response.status, errorCode)) {
        throw new ApiClientError({
          status: response.status,
          code: errorCode,
          message: errorMessage,
          requestId: errorDetail?.requestId,
          details: errorDetail?.details,
        });
      }

      // Single refresh-and-retry on recoverable CSRF token mismatch/expiry
      if (
        attempt === 0 &&
        isUnsafe &&
        response.status === 403 &&
        RETRYABLE_CSRF_ERROR_CODES.has(errorCode)
      ) {
        continue;
      }

      throw new ApiClientError({
        status: response.status,
        code: errorCode,
        message: errorMessage,
        requestId: errorDetail?.requestId,
        details: errorDetail?.details,
      });
    }

    throw new ApiClientError({
      status: 403,
      code: 'CSRF_RETRY_EXHAUSTED',
      message: 'Unable to validate CSRF token after refresh retry.',
    });
  }

  private async safeParseJson(response: Response): Promise<unknown> {
    const text = await response.text();
    if (!text) {
      return null;
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  }
}

export const browserApiClient = new BrowserApiClient();
