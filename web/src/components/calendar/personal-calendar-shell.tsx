'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CALENDAR_MONTH_NAMES,
  formatCalendarDateRange,
  formatCalendarTimeRange,
  isSharedCoCurricularEvent,
  resolveCalendarEventDetailHref,
} from '@/components/calendar/calendar-event-card';
import { CalendarExportPanel } from '@/components/calendar/calendar-export-panel';
import { PersonalEventModal } from '@/components/calendar/personal-event-modal';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { StatusNotice } from '@/components/ui/status-notice';
import { SurfaceCard } from '@/components/ui/surface-card';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type CalendarEventItemDto,
  type CalendarEventTypeDto,
  type CalendarFilterParams,
  type CalendarViewDto,
  type CreateCalendarEventInput,
  type OfficialCalendarContainerDto,
  type UpdateCalendarEventInput,
} from '@/lib/api/types';
import { useOptionalAuth } from '@/lib/auth/auth-context';

export type PersonalCalendarMode = 'authenticated' | 'anonymous';
export type PersonalCalendarLayoutMode = 'month' | 'list';

export interface PersonalCalendarEducationLevelOption {
  slug: string;
  name: string;
}

export interface PersonalCalendarShellProps {
  mode: PersonalCalendarMode;
  country?: string;
  apiClient?: BrowserApiClient;
  initialNowIso?: string;
  initialView?: CalendarViewDto | null;
  initialEventTypes?: CalendarEventTypeDto[];
  initialEducationLevels?: PersonalCalendarEducationLevelOption[];
}

const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const CANONICAL_LEVEL_ORDER: Record<string, number> = {
  'pre-primary': 1,
  'primary-school': 2,
  'junior-school': 3,
  'senior-school': 4,
};

function resolveInitialMonthYear(initialNowIso?: string): { year: number; month: number } {
  const parsed = initialNowIso ? new Date(initialNowIso) : new Date();
  const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  return {
    year: safeDate.getUTCFullYear(),
    month: safeDate.getUTCMonth() + 1,
  };
}

function computeMonthBounds(year: number, monthOneBased: number): {
  startDate: string;
  endDate: string;
} {
  const lastDay = new Date(Date.UTC(year, monthOneBased, 0)).getUTCDate();
  const paddedMonth = String(monthOneBased).padStart(2, '0');
  return {
    startDate: `${year}-${paddedMonth}-01`,
    endDate: `${year}-${paddedMonth}-${String(lastDay).padStart(2, '0')}`,
  };
}

function extractLevelOptionsFromContainers(
  containers: OfficialCalendarContainerDto[],
  events: CalendarEventItemDto[],
): PersonalCalendarEducationLevelOption[] {
  const levelMap = new Map<string, string>();
  for (const container of containers) {
    if (container.educationLevelSlug && container.educationLevelName) {
      levelMap.set(container.educationLevelSlug, container.educationLevelName);
    }
  }
  for (const ev of events) {
    if (ev.educationLevelSlug && ev.educationLevelName) {
      levelMap.set(ev.educationLevelSlug, ev.educationLevelName);
    }
  }
  return Array.from(levelMap.entries())
    .map(([slug, name]) => ({ slug, name }))
    .sort((a, b) => {
      const orderA = CANONICAL_LEVEL_ORDER[a.slug] ?? 99;
      const orderB = CANONICAL_LEVEL_ORDER[b.slug] ?? 99;
      if (orderA !== orderB) return orderA - orderB;
      return a.name.localeCompare(b.name);
    });
}

function isOfficialCalendarEvent(
  event: Pick<CalendarEventItemDto, 'isReadOnly' | 'sourceType'>,
): boolean {
  return event.isReadOnly === true || event.sourceType === 'OFFICIAL';
}

function isAnonymousSessionExpiredError(err: unknown): err is ApiClientError {
  return (
    err instanceof ApiClientError &&
    err.code !== 'CALENDAR_EXPORT_EXPIRED' &&
    (err.status === 410 || err.code === 'CALENDAR_SESSION_EXPIRED')
  );
}

interface PersonalMonthGridCell {
  isoDate: string;
  dayNumber: number;
  isCurrentMonth: boolean;
  events: CalendarEventItemDto[];
}

function buildPersonalMonthGridCells(
  year: number,
  monthOneBased: number,
  events: CalendarEventItemDto[],
): PersonalMonthGridCell[] {
  const firstOfMonth = new Date(Date.UTC(year, monthOneBased - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, monthOneBased, 0)).getUTCDate();
  const leadingEmptyDays = (firstOfMonth.getUTCDay() + 6) % 7;
  const totalCells = Math.ceil((leadingEmptyDays + daysInMonth) / 7) * 7;
  const cells: PersonalMonthGridCell[] = [];

  for (let idx = 0; idx < totalCells; idx += 1) {
    const dayOffset = idx - leadingEmptyDays + 1;
    const cellDate = new Date(Date.UTC(year, monthOneBased - 1, dayOffset));
    const cellYear = cellDate.getUTCFullYear();
    const cellMonth = cellDate.getUTCMonth() + 1;
    const cellDay = cellDate.getUTCDate();
    const isoDate = `${cellYear}-${String(cellMonth).padStart(2, '0')}-${String(cellDay).padStart(2, '0')}`;
    const isCurrentMonth = cellYear === year && cellMonth === monthOneBased;

    const matchingEvents = isCurrentMonth
      ? events.filter((ev) => {
          const evEnd = ev.endDate && ev.endDate.trim().length > 0 ? ev.endDate : ev.startDate;
          return ev.startDate <= isoDate && evEnd >= isoDate;
        })
      : [];

    cells.push({
      isoDate,
      dayNumber: cellDay,
      isCurrentMonth,
      events: matchingEvents,
    });
  }

  return cells;
}

export function PersonalCalendarShell({
  mode,
  country = 'ke',
  apiClient = browserApiClient,
  initialNowIso,
  initialView = null,
  initialEventTypes = [],
  initialEducationLevels = [],
}: PersonalCalendarShellProps) {
  const router = useRouter();
  const auth = useOptionalAuth();
  const defaultPeriod = useMemo(() => resolveInitialMonthYear(initialNowIso), [initialNowIso]);

  const [activeYear, setActiveYear] = useState<number>(defaultPeriod.year);
  const [activeMonth, setActiveMonth] = useState<number>(defaultPeriod.month);
  const [layoutMode, setLayoutMode] = useState<PersonalCalendarLayoutMode>('month');
  const [selectedLevel, setSelectedLevel] = useState<string>('');
  const [selectedEventType, setSelectedEventType] = useState<string>('');
  const [includeShared, setIncludeShared] = useState<boolean>(true);

  const [calendarView, setCalendarView] = useState<CalendarViewDto | null>(initialView);
  const [eventTypes, setEventTypes] = useState<CalendarEventTypeDto[]>(initialEventTypes);
  const [educationLevels, setEducationLevels] =
    useState<PersonalCalendarEducationLevelOption[]>(initialEducationLevels);
  const [isLoading, setIsLoading] = useState<boolean>(initialView === null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
  const [isRecoveringSession, setIsRecoveringSession] = useState<boolean>(false);
  const [authConflict, setAuthConflict] = useState<boolean>(false);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  // Modal & CRUD mutation states
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [editingEvent, setEditingEvent] = useState<CalendarEventItemDto | null>(null);
  const [modalDefaultDate, setModalDefaultDate] = useState<string>('');
  const [isMutating, setIsMutating] = useState<boolean>(false);
  const [modalServerError, setModalServerError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingEventId, setDeletingEventId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{
    tone: 'ok' | 'error';
    title: string;
    message: string;
  } | null>(null);

  const initSessionInFlightRef = useRef<Promise<void> | null>(null);
  const freshSessionInFlightRef = useRef<boolean>(false);
  const requestSeqRef = useRef<number>(0);
  const loadedMetadataClientRef = useRef<BrowserApiClient | null>(null);
  const isAuthSignedIn = Boolean(auth?.isAuthenticated);
  const routerRef = useRef(router);
  routerRef.current = router;
  const refreshAuthUserRef = useRef(auth?.refreshUser);
  refreshAuthUserRef.current = auth?.refreshUser;

  const monthBounds = useMemo(
    () => computeMonthBounds(activeYear, activeMonth),
    [activeYear, activeMonth],
  );
  const monthLabel = `${CALENDAR_MONTH_NAMES[activeMonth - 1]} ${activeYear}`;

  const activeFilters: CalendarFilterParams = useMemo(
    () => ({
      country,
      startDate: monthBounds.startDate,
      endDate: monthBounds.endDate,
      ...(selectedLevel ? { educationLevel: selectedLevel } : {}),
      ...(selectedEventType ? { eventType: selectedEventType } : {}),
      includeShared,
    }),
    [country, includeShared, monthBounds.endDate, monthBounds.startDate, selectedEventType, selectedLevel],
  );

  // Fetch event types & education level options once per apiClient/country when not pre-supplied
  useEffect(() => {
    if (loadedMetadataClientRef.current === apiClient) {
      return;
    }
    loadedMetadataClientRef.current = apiClient;

    let cancelled = false;
    const controller = new AbortController();

    async function loadReferenceMetadata() {
      if (initialEventTypes.length === 0 && typeof apiClient.getCalendarEventTypes === 'function') {
        try {
          const types = await apiClient.getCalendarEventTypes(controller.signal);
          if (!cancelled && Array.isArray(types)) {
            setEventTypes((prev) => (prev.length > 0 ? prev : types));
          }
        } catch {
          // Non-fatal here; PersonalEventModal surfaces explicit warning if eventTypes stays empty
        }
      }

      if (
        initialEducationLevels.length === 0 &&
        typeof apiClient.getOfficialCalendar === 'function'
      ) {
        try {
          const officialCatalog = await apiClient.getOfficialCalendar(
            { country },
            controller.signal,
          );
          if (!cancelled) {
            const derived = extractLevelOptionsFromContainers(
              officialCatalog.calendars ?? [],
              officialCatalog.events ?? [],
            );
            if (derived.length > 0) {
              setEducationLevels((prev) => (prev.length > 0 ? prev : derived));
            }
          }
        } catch {
          // Non-fatal; level selector retains All education levels
        }
      }
    }

    void loadReferenceMetadata();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [apiClient, country, initialEducationLevels.length, initialEventTypes.length]);

  const ensureAnonymousSessionInitialized = useCallback(
    async (signal?: AbortSignal) => {
      if (!initSessionInFlightRef.current) {
        initSessionInFlightRef.current = (async () => {
          await apiClient.initAnonymousCalendarSession(signal);
        })().finally(() => {
          initSessionInFlightRef.current = null;
        });
      }
      await initSessionInFlightRef.current;
    },
    [apiClient],
  );

  const handleAnonymousSessionExpired = useCallback(async () => {
    if (mode !== 'anonymous') {
      return;
    }

    try {
      await apiClient.clearAnonymousCalendarSession();
    } catch {
      // Best-effort cookie cleanup; handleStartFreshAnonymousSession also clears before re-init
    }

    setModalOpen(false);
    setEditingEvent(null);
    setModalServerError(null);
    setConfirmDeleteId(null);
    setDeletingEventId(null);
    setActionNotice(null);
    setErrorMessage(null);
    setCalendarView(null);
    setSessionExpired(true);
  }, [apiClient, mode]);

  const fetchCalendarData = useCallback(
    async (signal?: AbortSignal) => {
      if (mode === 'anonymous' && isAuthSignedIn) {
        setAuthConflict(true);
        setIsLoading(false);
        setErrorMessage(null);
        return;
      }

      requestSeqRef.current += 1;
      const reqId = requestSeqRef.current;

      setIsLoading(true);
      setErrorMessage(null);
      setSessionExpired(false);
      setAuthConflict(false);

      try {
        let view: CalendarViewDto;
        if (mode === 'authenticated') {
          view = await apiClient.getPersonalCalendar(activeFilters, signal);
        } else {
          try {
            view = await apiClient.getAnonymousCalendarSession(activeFilters, signal);
          } catch (err) {
            if (
              err instanceof ApiClientError &&
              (err.status === 404 || err.code === 'CALENDAR_SESSION_NOT_FOUND')
            ) {
              await ensureAnonymousSessionInitialized(signal);
              view = await apiClient.getAnonymousCalendarSession(activeFilters, signal);
            } else {
              throw err;
            }
          }
        }

        if (signal?.aborted || reqId !== requestSeqRef.current) {
          return;
        }

        setCalendarView(view);
        const derived = extractLevelOptionsFromContainers([], view.officialEvents ?? []);
        if (derived.length > 0) {
          setEducationLevels((prev) => (prev.length > 0 ? prev : derived));
        }
      } catch (err) {
        if (signal?.aborted || reqId !== requestSeqRef.current) {
          return;
        }
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }

        if (err instanceof ApiClientError) {
          if (mode === 'authenticated' && err.status === 401) {
            if (refreshAuthUserRef.current) {
              void refreshAuthUserRef.current().catch(() => undefined);
            }
            routerRef.current.replace('/login?next=%2Fdashboard%2Fcalendar');
            return;
          }

          if (
            mode === 'anonymous' &&
            (err.status === 409 || err.code === 'AUTHENTICATED_CALENDAR_SESSION_CONFLICT')
          ) {
            setAuthConflict(true);
            setCalendarView(null);
            return;
          }

          if (mode === 'anonymous' && isAnonymousSessionExpiredError(err)) {
            await handleAnonymousSessionExpired();
            return;
          }

          setErrorMessage(err.message);
          return;
        }

        setErrorMessage('Unable to load your calendar right now. Please try again.');
      } finally {
        if (!signal?.aborted && reqId === requestSeqRef.current) {
          setIsLoading(false);
        }
      }
    },
    [
      activeFilters,
      apiClient,
      ensureAnonymousSessionInitialized,
      handleAnonymousSessionExpired,
      isAuthSignedIn,
      mode,
    ],
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchCalendarData(controller.signal);
    return () => {
      controller.abort();
    };
  }, [fetchCalendarData, reloadNonce]);

  const handlePreviousMonth = () => {
    setConfirmDeleteId(null);
    if (activeMonth === 1) {
      setActiveYear((prev) => prev - 1);
      setActiveMonth(12);
    } else {
      setActiveMonth((prev) => prev - 1);
    }
  };

  const handleNextMonth = () => {
    setConfirmDeleteId(null);
    if (activeMonth === 12) {
      setActiveYear((prev) => prev + 1);
      setActiveMonth(1);
    } else {
      setActiveMonth((prev) => prev + 1);
    }
  };

  const handleResetToCurrentMonth = () => {
    setConfirmDeleteId(null);
    setActiveYear(defaultPeriod.year);
    setActiveMonth(defaultPeriod.month);
  };

  const handleStartFreshAnonymousSession = async () => {
    if (freshSessionInFlightRef.current) {
      return;
    }

    freshSessionInFlightRef.current = true;
    setIsRecoveringSession(true);
    setSessionExpired(false);
    setIsLoading(true);
    setErrorMessage(null);
    setActionNotice(null);

    try {
      try {
        await apiClient.clearAnonymousCalendarSession();
      } catch {
        // Proceed to initialize; bounded retry below handles one confirmed 410 expiry response
      }

      try {
        await ensureAnonymousSessionInitialized();
      } catch (initErr) {
        if (!isAnonymousSessionExpiredError(initErr)) {
          throw initErr;
        }

        try {
          await apiClient.clearAnonymousCalendarSession();
        } catch {
          // Best-effort second cleanup prior to single bounded retry
        }
        await ensureAnonymousSessionInitialized();
      }

      setReloadNonce((prev) => prev + 1);
    } catch (err) {
      setIsLoading(false);
      if (isAnonymousSessionExpiredError(err)) {
        setErrorMessage(
          'Your previous guest calendar session could not be cleared. Refresh the page or clear cookies to start a fresh planning session.',
        );
      } else {
        setErrorMessage(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to start a new guest calendar session right now.',
        );
      }
    } finally {
      freshSessionInFlightRef.current = false;
      setIsRecoveringSession(false);
    }
  };

  const openCreateModal = (prefillDate?: string) => {
    setModalServerError(null);
    setEditingEvent(null);
    setModalMode('create');
    setModalDefaultDate(prefillDate ?? monthBounds.startDate);
    setModalOpen(true);
  };

  const openEditModal = (eventItem: CalendarEventItemDto) => {
    if (isOfficialCalendarEvent(eventItem)) {
      return;
    }
    setModalServerError(null);
    setEditingEvent(eventItem);
    setModalMode('edit');
    setModalDefaultDate(eventItem.startDate);
    setModalOpen(true);
  };

  const handleCreateSubmit = async (input: CreateCalendarEventInput) => {
    setModalServerError(null);
    setActionNotice(null);
    setIsMutating(true);
    try {
      if (mode === 'authenticated') {
        await apiClient.createPersonalCalendarEvent(input);
      } else {
        await apiClient.createAnonymousCalendarEvent(input);
      }
      setModalOpen(false);
      setActionNotice({
        tone: 'ok',
        title: 'Personal event created',
        message: `"${input.title}" was added to your personal calendar.`,
      });
      setReloadNonce((prev) => prev + 1);
    } catch (err) {
      if (mode === 'anonymous' && isAnonymousSessionExpiredError(err)) {
        await handleAnonymousSessionExpired();
        return;
      }
      setModalServerError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to create personal event right now.',
      );
      throw err;
    } finally {
      setIsMutating(false);
    }
  };

  const handleEditSubmit = async (eventId: string, input: UpdateCalendarEventInput) => {
    setModalServerError(null);
    setActionNotice(null);
    setIsMutating(true);
    try {
      if (mode === 'authenticated') {
        await apiClient.updatePersonalCalendarEvent(eventId, input);
      } else {
        await apiClient.updateAnonymousCalendarEvent(eventId, input);
      }
      setModalOpen(false);
      setEditingEvent(null);
      setActionNotice({
        tone: 'ok',
        title: 'Personal event updated',
        message: `"${input.title ?? 'Event'}" has been updated.`,
      });
      setReloadNonce((prev) => prev + 1);
    } catch (err) {
      if (mode === 'anonymous' && isAnonymousSessionExpiredError(err)) {
        await handleAnonymousSessionExpired();
        return;
      }
      setModalServerError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to update personal event right now.',
      );
      throw err;
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmDelete = async (eventItem: CalendarEventItemDto) => {
    if (isOfficialCalendarEvent(eventItem) || deletingEventId) {
      return;
    }
    setDeletingEventId(eventItem.id);
    setActionNotice(null);

    try {
      if (mode === 'authenticated') {
        await apiClient.deletePersonalCalendarEvent(eventItem.id);
      } else {
        await apiClient.deleteAnonymousCalendarEvent(eventItem.id);
      }
      setConfirmDeleteId(null);
      setActionNotice({
        tone: 'ok',
        title: 'Personal event deleted',
        message: `"${eventItem.title}" was removed from your personal calendar.`,
      });
      setReloadNonce((prev) => prev + 1);
    } catch (err) {
      if (mode === 'anonymous' && isAnonymousSessionExpiredError(err)) {
        await handleAnonymousSessionExpired();
        return;
      }
      setActionNotice({
        tone: 'error',
        title: 'Could not delete event',
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Unable to delete this event right now.',
      });
    } finally {
      setDeletingEventId(null);
    }
  };

  const officialEvents = calendarView?.officialEvents ?? [];
  const personalEvents = calendarView?.personalEvents ?? [];
  const combinedEvents = useMemo(() => {
    if (calendarView?.events && calendarView.events.length > 0) {
      return calendarView.events;
    }
    return [...officialEvents, ...personalEvents].sort((a, b) =>
      a.startDate.localeCompare(b.startDate),
    );
  }, [calendarView?.events, officialEvents, personalEvents]);

  const gridCells = useMemo(
    () => buildPersonalMonthGridCells(activeYear, activeMonth, combinedEvents),
    [activeMonth, activeYear, combinedEvents],
  );

  const isCurrentRealMonth =
    activeYear === defaultPeriod.year && activeMonth === defaultPeriod.month;
  const hasActiveFilters =
    Boolean(selectedLevel) || Boolean(selectedEventType) || !includeShared;
  const transferFeedback = auth?.calendarTransferFeedback ?? null;

  return (
    <div
      data-testid="personal-calendar-shell"
      className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8 space-y-6"
    >
      {/* Auth Transfer Feedback Banner (Stage 1B AuthProvider state) */}
      {transferFeedback ? (
        <div data-testid="calendar-transfer-feedback-banner">
          <StatusNotice
            tone={transferFeedback.tone}
            title={
              transferFeedback.status === 'transferred'
                ? 'Guest calendar transferred'
                : transferFeedback.status === 'expired'
                  ? 'Guest calendar session expired'
                  : transferFeedback.status === 'failed'
                    ? 'Calendar transfer unconfirmed'
                    : 'Calendar sync complete'
            }
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p>{transferFeedback.message}</p>
              <Button
                variant="secondary"
                onClick={() => auth?.dismissCalendarTransferFeedback()}
              >
                Dismiss
              </Button>
            </div>
          </StatusNotice>
        </div>
      ) : null}

      {/* Header & Primary Action */}
      <header className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-2xl space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              {mode === 'authenticated'
                ? 'Personal Term Calendar · Signed-in Account'
                : 'Personal Term Calendar · Guest Planner'}
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl text-balance">
              {mode === 'authenticated'
                ? 'My Personal Term Calendar'
                : 'Kenya Personal Term Planner'}
            </h1>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              Plan personal teaching milestones, assessments, and term reminders alongside
              read-only official Ministry of Education dates.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              href={`/${country}/calendar`}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Official Calendar
            </Link>
            <Button
              variant="primary"
              onClick={() => openCreateModal()}
              disabled={authConflict || sessionExpired}
            >
              Add Personal Event
            </Button>
          </div>
        </div>

        {/* Anonymous Sign-In / Registration Transfer Callout */}
        {mode === 'anonymous' && !authConflict ? (
          <div
            data-testid="anonymous-transfer-cta"
            className="flex flex-col gap-3 rounded-xl border border-[var(--status-info-border)] bg-[var(--status-info-bg)] p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-1 text-xs text-[var(--status-info-text)]">
              <p className="text-sm font-semibold">
                Save your personal schedule permanently
              </p>
              <p className="leading-relaxed">
                Events added here stay in a temporary 7-day guest session. Sign in or create an
                educator account to transfer your guest events automatically.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                href="/login?next=%2Fdashboard%2Fcalendar"
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Sign In to Sync
              </Link>
              <Link
                href="/register?next=%2Fdashboard%2Fcalendar"
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Create Account
              </Link>
            </div>
          </div>
        ) : null}

        {/* Filter Controls */}
        <div className="grid grid-cols-1 gap-4 border-t border-[var(--border-hairline)] pt-4 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
          <div className="flex flex-col gap-1.5 lg:col-span-4">
            <label
              htmlFor="personal-calendar-level-filter"
              className="text-xs font-semibold text-[var(--text-primary)]"
            >
              Education Level (Official Overlay)
            </label>
            <select
              id="personal-calendar-level-filter"
              value={selectedLevel}
              onChange={(e) => setSelectedLevel(e.target.value)}
              className="min-h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All education levels</option>
              {educationLevels.map((lvl) => (
                <option key={lvl.slug} value={lvl.slug}>
                  {lvl.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5 lg:col-span-4">
            <label
              htmlFor="personal-calendar-type-filter"
              className="text-xs font-semibold text-[var(--text-primary)]"
            >
              Event Category
            </label>
            <select
              id="personal-calendar-type-filter"
              value={selectedEventType}
              onChange={(e) => setSelectedEventType(e.target.value)}
              className="min-h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <option value="">All categories</option>
              {eventTypes.map((et) => (
                <option key={et.id} value={et.slug}>
                  {et.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5 lg:col-span-4">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Layout View
            </span>
            <div
              role="group"
              aria-label="Personal calendar layout view"
              className="flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1"
            >
              <button
                type="button"
                aria-pressed={layoutMode === 'month'}
                onClick={() => setLayoutMode('month')}
                className={`min-h-11 flex-1 rounded-md px-3 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                  layoutMode === 'month'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Month Grid
              </button>
              <button
                type="button"
                aria-pressed={layoutMode === 'list'}
                onClick={() => setLayoutMode('list')}
                className={`min-h-11 flex-1 rounded-md px-3 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                  layoutMode === 'list'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Schedule
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-hairline)] pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[var(--text-secondary)]">
            <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
              {personalEvents.length} {personalEvents.length === 1 ? 'personal' : 'personal'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {officialEvents.length} official read-only
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={includeShared}
                onChange={(e) => setIncludeShared(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              />
              <span>Include shared co-curricular events</span>
            </label>

            {hasActiveFilters ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedLevel('');
                  setSelectedEventType('');
                  setIncludeShared(true);
                }}
                className="inline-flex min-h-11 items-center rounded-md px-2 text-xs font-semibold whitespace-nowrap text-[var(--status-ok-text)] hover:underline cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                Clear filters
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Action Status Feedback */}
      {actionNotice ? (
        <StatusNotice tone={actionNotice.tone} title={actionNotice.title}>
          {actionNotice.message}
        </StatusNotice>
      ) : null}

      {/* Authenticated Conflict on Anonymous Route */}
      {authConflict ? (
        <StatusNotice tone="info" title="Signed-in account active">
          <div className="space-y-3">
            <p>
              You are signed in to your educator account. Manage your synced personal events and
              account calendar in your dashboard workspace.
            </p>
            <Link
              href="/dashboard/calendar"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Open My Term Calendar
            </Link>
          </div>
        </StatusNotice>
      ) : null}

      {/* Expired Anonymous Session Notice */}
      {sessionExpired ? (
        <StatusNotice tone="warn" title="Guest planning session expired">
          <div className="space-y-3">
            <p>
              Your temporary guest calendar session expired after inactivity. Start a fresh guest
              planning session to add new personal events.
            </p>
            <Button
              variant="primary"
              disabled={isRecoveringSession}
              onClick={() => void handleStartFreshAnonymousSession()}
            >
              Start New Planning Session
            </Button>
          </div>
        </StatusNotice>
      ) : null}

      {/* Error State */}
      {errorMessage ? (
        <StatusNotice tone="error" title="Calendar unavailable">
          <div className="space-y-3">
            <p>{errorMessage}</p>
            <Button variant="secondary" onClick={() => setReloadNonce((prev) => prev + 1)}>
              Retry
            </Button>
          </div>
        </StatusNotice>
      ) : null}

      {/* Loading Skeleton */}
      {isLoading ? (
        <div
          data-testid="personal-calendar-loading"
          aria-busy="true"
          className="space-y-4"
        >
          <div className="h-16 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
          <div className="h-72 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
        </div>
      ) : null}

      {/* Main Calendar Workspace */}
      {!isLoading && !errorMessage && !sessionExpired && !authConflict ? (
        <>
          <SurfaceCard
            as="section"
            padding="md"
            aria-labelledby="personal-month-heading"
            className="space-y-5"
          >
            {/* Month Heading & Navigation */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h2
                  id="personal-month-heading"
                  className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
                >
                  {monthLabel}
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Personal events can be edited or deleted; official Ministry dates are read-only.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isCurrentRealMonth ? (
                  <Button variant="ghost" onClick={handleResetToCurrentMonth}>
                    Today
                  </Button>
                ) : null}
                <Button variant="secondary" onClick={handlePreviousMonth}>
                  &larr; Previous month
                </Button>
                <Button variant="secondary" onClick={handleNextMonth}>
                  Next month &rarr;
                </Button>
              </div>
            </div>

            {/* 7-column Month Grid */}
            {layoutMode === 'month' ? (
              <div data-testid="personal-calendar-month-grid" className="overflow-x-auto">
                <div className="min-w-[680px] grid grid-cols-7 border-t border-l border-[var(--border-hairline)] rounded-lg overflow-hidden">
                  {WEEKDAY_HEADERS.map((day) => (
                    <div
                      key={day}
                      className="border-r border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      {day}
                    </div>
                  ))}

                  {gridCells.map((cell) => {
                    const visibleCellEvents = cell.events.slice(0, 3);
                    const hiddenCount = cell.events.length - visibleCellEvents.length;

                    return (
                      <div
                        key={cell.isoDate}
                        data-testid={`calendar-day-${cell.isoDate}`}
                        className={`min-h-[112px] border-r border-b border-[var(--border-hairline)] p-2 space-y-1.5 ${
                          cell.isCurrentMonth
                            ? 'bg-[var(--bg-surface)]'
                            : 'bg-[var(--bg-canvas)] text-[var(--text-muted)] opacity-60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-xs">
                          <span className="font-mono-tabular font-semibold">
                            {cell.dayNumber}
                          </span>
                          {cell.isCurrentMonth ? (
                            <button
                              type="button"
                              aria-label={`Add personal event on ${cell.isoDate}`}
                              onClick={() => openCreateModal(cell.isoDate)}
                              className="inline-flex min-h-11 items-center rounded px-1.5 text-[11px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                            >
                              + Add
                            </button>
                          ) : null}
                        </div>

                        {visibleCellEvents.length > 0 ? (
                          <ul className="space-y-1">
                            {visibleCellEvents.map((ev) => {
                              const isOfficial = isOfficialCalendarEvent(ev);
                              if (isOfficial) {
                                const href = resolveCalendarEventDetailHref(ev.id, country);
                                const officialChipClass =
                                  'flex min-h-11 items-center rounded px-2 text-[11px] font-medium leading-tight bg-[var(--status-info-bg)] text-[var(--status-info-text)] hover:underline truncate';

                                return (
                                  <li key={`${cell.isoDate}-${ev.id}`}>
                                    {href ? (
                                      <Link
                                        href={href}
                                        className={officialChipClass}
                                        title={`Official (read-only): ${ev.title}`}
                                      >
                                        <span className="truncate">Official: {ev.title}</span>
                                      </Link>
                                    ) : (
                                      <span className={officialChipClass}>{ev.title}</span>
                                    )}
                                  </li>
                                );
                              }

                              return (
                                <li key={`${cell.isoDate}-${ev.id}`}>
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(ev)}
                                    title={`Edit personal event: ${ev.title}`}
                                    className="flex min-h-11 w-full items-center rounded px-2 text-left text-[11px] font-semibold leading-tight bg-[var(--status-ok-bg)] text-[var(--status-ok-text)] hover:underline cursor-pointer truncate focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                                  >
                                    <span className="truncate">{ev.title}</span>
                                  </button>
                                </li>
                              );
                            })}
                            {hiddenCount > 0 ? (
                              <li className="px-1 text-[11px] font-medium text-[var(--text-muted)]">
                                +{hiddenCount} more
                              </li>
                            ) : null}
                          </ul>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Empty State when no events match */}
            {combinedEvents.length === 0 ? (
              <EmptyState
                title={`No calendar events in ${monthLabel}`}
                description={
                  hasActiveFilters
                    ? 'No personal or official calendar events match your active filters for this month.'
                    : 'Add your own term reminders, assessment dates, or revision schedules for this month.'
                }
                action={
                  <Button variant="primary" onClick={() => openCreateModal()}>
                    Add Personal Event
                  </Button>
                }
              />
            ) : (
              <div
                data-testid="personal-calendar-agenda"
                className="space-y-4 border-t border-[var(--border-hairline)] pt-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    Events in {monthLabel}
                  </h3>
                  <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                    {combinedEvents.length} {combinedEvents.length === 1 ? 'event' : 'events'}
                  </span>
                </div>

                <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {combinedEvents.map((ev) => {
                    const isOfficial = isOfficialCalendarEvent(ev);
                    const detailHref = isOfficial
                      ? resolveCalendarEventDetailHref(ev.id, country)
                      : null;
                    const dateLabel = formatCalendarDateRange(ev.startDate, ev.endDate);
                    const timeLabel = formatCalendarTimeRange(
                      ev.allDay,
                      ev.startTime,
                      ev.endTime,
                    );
                    const shared = isSharedCoCurricularEvent(ev);
                    const isConfirmingDelete = !isOfficial && confirmDeleteId === ev.id;

                    return (
                      <li
                        key={ev.id}
                        data-testid={`personal-calendar-item-${ev.id}`}
                        className={`flex flex-col justify-between gap-4 rounded-xl border p-4 ${
                          isOfficial
                            ? 'border-[var(--status-info-border)] bg-[var(--status-info-bg)]'
                            : 'border-[var(--status-ok-border)] bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span
                              className={`inline-flex items-center rounded-md border px-2 py-0.5 font-semibold ${
                                isOfficial
                                  ? 'border-[var(--status-info-border)] bg-[var(--bg-surface)] text-[var(--status-info-text)]'
                                  : 'border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok-text)]'
                              }`}
                            >
                              {isOfficial ? 'Official · Read-only' : 'Personal Event'}
                            </span>
                            <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                              {dateLabel}
                            </span>
                          </div>

                          <div className="space-y-1">
                            <h4 className="text-base font-semibold text-[var(--text-primary)]">
                              {isOfficial && detailHref ? (
                                <Link
                                  href={detailHref}
                                  className="rounded-xs hover:text-[var(--status-ok-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                                >
                                  {ev.title}
                                </Link>
                              ) : (
                                ev.title
                              )}
                            </h4>

                            <p className="text-xs text-[var(--text-secondary)]">
                              <span>{ev.eventTypeName}</span>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono-tabular">{timeLabel}</span>
                              {ev.location ? (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span>{ev.location}</span>
                                </>
                              ) : null}
                            </p>

                            {isOfficial ? (
                              <p className="text-xs text-[var(--text-muted)]">
                                {shared
                                  ? 'All Education Levels · Shared Co-Curricular'
                                  : ev.educationLevelName || 'National Academic Schedule'}
                              </p>
                            ) : null}
                          </div>

                          {ev.description ? (
                            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                              {ev.description}
                            </p>
                          ) : null}
                        </div>

                        {isOfficial ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2 text-xs">
                            <span className="text-[var(--text-muted)]">
                              Managed by ElimuPin Official Calendar
                            </span>
                            {detailHref ? (
                              <Link
                                href={detailHref}
                                className="inline-flex min-h-11 items-center gap-1 rounded-xs font-semibold whitespace-nowrap text-[var(--status-ok-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                              >
                                <span>View Official Details</span>
                                <span aria-hidden="true">&rarr;</span>
                              </Link>
                            ) : null}
                          </div>
                        ) : isConfirmingDelete ? (
                          <div
                            role="alert"
                            className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--status-error-border)] pt-3"
                          >
                            <span className="text-xs font-semibold text-[var(--status-error-text)]">
                              Delete this personal event?
                            </span>
                            <div className="flex items-center gap-2">
                              <Button
                                variant="secondary"
                                onClick={() => setConfirmDeleteId(null)}
                                disabled={deletingEventId === ev.id}
                              >
                                Cancel
                              </Button>
                              <Button
                                variant="primary"
                                onClick={() => void handleConfirmDelete(ev)}
                                disabled={deletingEventId === ev.id}
                              >
                                {deletingEventId === ev.id ? 'Deleting...' : 'Confirm Delete'}
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-hairline)] pt-2">
                            <Button
                              variant="secondary"
                              aria-label={`Edit ${ev.title}`}
                              onClick={() => openEditModal(ev)}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              aria-label={`Delete ${ev.title}`}
                              onClick={() => setConfirmDeleteId(ev.id)}
                            >
                              Delete
                            </Button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </SurfaceCard>

          {/* PDF Export Panel */}
          <CalendarExportPanel
            country={country}
            activeFilters={activeFilters}
            monthLabel={monthLabel}
            apiClient={apiClient}
            onAnonymousSessionExpired={
              mode === 'anonymous' ? handleAnonymousSessionExpired : undefined
            }
          />
        </>
      ) : null}

      {/* Create / Edit Personal Event Modal */}
      <PersonalEventModal
        isOpen={modalOpen}
        mode={modalMode}
        initialEvent={editingEvent}
        defaultStartDate={modalDefaultDate}
        eventTypes={eventTypes}
        isSubmitting={isMutating}
        serverError={modalServerError}
        onClose={() => {
          if (!isMutating) {
            setModalOpen(false);
            setEditingEvent(null);
            setModalServerError(null);
          }
        }}
        onSubmitCreate={handleCreateSubmit}
        onSubmitEdit={handleEditSubmit}
      />
    </div>
  );
}
