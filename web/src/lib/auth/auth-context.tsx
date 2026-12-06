'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type CalendarTransferFeedback,
  type CalendarTransferResponseDto,
  type ChangePasswordRequestDto,
  type ChangePasswordResponseDto,
  type LoginRequestDto,
  type RegisterRequestDto,
  type RemoveResourceVersionResponseDto,
  type SaveResourceVersionResponseDto,
  type UpdateProfileRequestDto,
  type UserProfileResponseDto,
} from '@/lib/api/types';
import { NotificationUnreadProvider } from '@/lib/learner/notification-unread-context';

export const CALENDAR_TRANSFER_FEEDBACK_STORAGE_KEY =
  'elimupin.calendar_transfer_feedback';
const CALENDAR_TRANSFER_FEEDBACK_TTL_MS = 5 * 60 * 1000;

interface StoredCalendarTransferFeedback extends CalendarTransferFeedback {
  expiresAtMs: number;
}

function readTransientTransferFeedback(): CalendarTransferFeedback | null {
  if (typeof window === 'undefined' || !window.sessionStorage) {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(CALENDAR_TRANSFER_FEEDBACK_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StoredCalendarTransferFeedback> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      (parsed.status !== 'transferred' &&
        parsed.status !== 'empty' &&
        parsed.status !== 'expired' &&
        parsed.status !== 'failed') ||
      (parsed.tone !== 'ok' && parsed.tone !== 'info' && parsed.tone !== 'warn') ||
      typeof parsed.message !== 'string' ||
      typeof parsed.updatedAtIso !== 'string' ||
      typeof parsed.expiresAtMs !== 'number' ||
      !Number.isFinite(parsed.expiresAtMs) ||
      parsed.expiresAtMs <= Date.now()
    ) {
      window.sessionStorage.removeItem(CALENDAR_TRANSFER_FEEDBACK_STORAGE_KEY);
      return null;
    }

    return {
      status: parsed.status,
      tone: parsed.tone,
      message: parsed.message,
      ...(typeof parsed.eventCount === 'number' ? { eventCount: parsed.eventCount } : {}),
      ...(typeof parsed.code === 'string' ? { code: parsed.code } : {}),
      updatedAtIso: parsed.updatedAtIso,
    };
  } catch {
    return null;
  }
}

function writeTransientTransferFeedback(feedback: CalendarTransferFeedback | null): void {
  if (typeof window === 'undefined' || !window.sessionStorage) {
    return;
  }
  try {
    if (!feedback) {
      window.sessionStorage.removeItem(CALENDAR_TRANSFER_FEEDBACK_STORAGE_KEY);
      return;
    }
    const payload: StoredCalendarTransferFeedback = {
      status: feedback.status,
      tone: feedback.tone,
      message: feedback.message,
      ...(typeof feedback.eventCount === 'number' ? { eventCount: feedback.eventCount } : {}),
      ...(typeof feedback.code === 'string' ? { code: feedback.code } : {}),
      updatedAtIso: feedback.updatedAtIso,
      expiresAtMs: Date.now() + CALENDAR_TRANSFER_FEEDBACK_TTL_MS,
    };
    window.sessionStorage.setItem(
      CALENDAR_TRANSFER_FEEDBACK_STORAGE_KEY,
      JSON.stringify(payload),
    );
  } catch {
    // Ignore storage quota or disabled storage errors cleanly
  }
}

export interface AuthContextValue {
  user: AuthenticatedUserProfile | null;
  roles: string[];
  permissions: string[];
  savedVersionIds: ReadonlySet<string>;
  pendingBookmarkIds: ReadonlySet<string>;
  isAuthenticated: boolean;
  isLoading: boolean;
  lastCalendarTransfer: CalendarTransferResponseDto | null;
  calendarTransferFeedback: CalendarTransferFeedback | null;
  dismissCalendarTransferFeedback: () => void;
  hasPermission: (permission: string) => boolean;
  hasRole: (role: string) => boolean;
  isResourceVersionSaved: (resourceVersionId: string) => boolean;
  saveResourceVersion: (resourceVersionId: string) => Promise<SaveResourceVersionResponseDto>;
  removeResourceVersion: (resourceVersionId: string) => Promise<RemoveResourceVersionResponseDto>;
  refreshUser: () => Promise<AuthenticatedUserProfile | null>;
  login: (input: LoginRequestDto) => Promise<AuthenticatedUserProfile>;
  register: (input: RegisterRequestDto) => Promise<AuthenticatedUserProfile>;
  updateProfile: (input: UpdateProfileRequestDto) => Promise<AuthenticatedUserProfile>;
  changePassword: (input: ChangePasswordRequestDto) => Promise<ChangePasswordResponseDto>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children: React.ReactNode;
  apiClient?: BrowserApiClient;
  initialUser?: AuthenticatedUserProfile | null;
  skipInitialFetch?: boolean;
}

interface InFlightBookmarkMutation {
  action: 'save' | 'remove';
  promise: Promise<SaveResourceVersionResponseDto | RemoveResourceVersionResponseDto>;
}

export function AuthProvider({
  children,
  apiClient = browserApiClient,
  initialUser = null,
  skipInitialFetch = false,
}: AuthProviderProps) {
  const [user, setUser] = useState<AuthenticatedUserProfile | null>(initialUser);
  const [isLoading, setIsLoading] = useState<boolean>(!skipInitialFetch && initialUser === null);
  const [lastCalendarTransfer, setLastCalendarTransfer] =
    useState<CalendarTransferResponseDto | null>(null);
  const [calendarTransferFeedback, setCalendarTransferFeedback] =
    useState<CalendarTransferFeedback | null>(() =>
      initialUser ? readTransientTransferFeedback() : null,
    );
  const [pendingBookmarkIds, setPendingBookmarkIds] = useState<Set<string>>(() => new Set());
  const inFlightBookmarksRef = useRef<Map<string, InFlightBookmarkMutation>>(new Map());
  const activeAuthTransitionsRef = useRef<number>(0);
  const transitionTransferPromiseRef = useRef<Promise<void> | null>(null);
  const hasExplicitFeedbackUpdateRef = useRef<boolean>(false);
  const isAuthenticatedRef = useRef<boolean>(Boolean(initialUser));
  isAuthenticatedRef.current = Boolean(user);

  const publishTransferFeedback = useCallback(
    (feedback: CalendarTransferFeedback | null) => {
      hasExplicitFeedbackUpdateRef.current = true;
      setCalendarTransferFeedback(feedback);
      writeTransientTransferFeedback(feedback);
    },
    [],
  );

  const dismissCalendarTransferFeedback = useCallback(() => {
    publishTransferFeedback(null);
  }, [publishTransferFeedback]);

  const refreshUser = useCallback(async (): Promise<AuthenticatedUserProfile | null> => {
    try {
      const response = await apiClient.request<UserProfileResponseDto>('/auth/me', {
        method: 'GET',
      });
      const fetchedUser = response?.user ?? null;
      setUser(fetchedUser);
      if (fetchedUser) {
        if (!hasExplicitFeedbackUpdateRef.current) {
          const restored = readTransientTransferFeedback();
          if (restored) {
            setCalendarTransferFeedback(restored);
          }
        }
      } else {
        setCalendarTransferFeedback(null);
        writeTransientTransferFeedback(null);
      }
      return fetchedUser;
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        setUser(null);
        setCalendarTransferFeedback(null);
        writeTransientTransferFeedback(null);
        return null;
      }
      setUser(null);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [apiClient]);

  useEffect(() => {
    if (!skipInitialFetch) {
      void refreshUser();
    }
  }, [refreshUser, skipInitialFetch]);

  const clearExpiredAnonymousSession = useCallback(async () => {
    try {
      if (
        typeof (apiClient as Partial<BrowserApiClient>).clearAnonymousCalendarSession ===
        'function'
      ) {
        await apiClient.clearAnonymousCalendarSession();
      } else {
        await apiClient.request('/calendar/session', {
          method: 'DELETE',
        });
      }
    } catch {
      // Best-effort cleanup only: failure must never block authentication
    }
  }, [apiClient]);

  const attemptAnonymousCalendarTransfer = useCallback(async () => {
    if (transitionTransferPromiseRef.current) {
      return transitionTransferPromiseRef.current;
    }

    const transferPromise = (async () => {
      const nowIso = new Date().toISOString();
      try {
        const transferResult =
          typeof (apiClient as Partial<BrowserApiClient>)
            .transferAnonymousCalendarSession === 'function'
            ? await apiClient.transferAnonymousCalendarSession()
            : await apiClient.request<CalendarTransferResponseDto>(
                '/calendar/session/transfer',
                {
                  method: 'POST',
                  body: {},
                },
              );

        if (transferResult && transferResult.eventCount > 0) {
          setLastCalendarTransfer(transferResult);
          publishTransferFeedback({
            status: 'transferred',
            tone: 'ok',
            eventCount: transferResult.eventCount,
            message: `Transferred ${transferResult.eventCount} personal calendar ${
              transferResult.eventCount === 1 ? 'event' : 'events'
            } to your account.`,
            updatedAtIso: nowIso,
          });
          return;
        }

        setLastCalendarTransfer(null);
        publishTransferFeedback({
          status: 'empty',
          tone: 'info',
          eventCount: 0,
          message: 'No draft calendar events needed to be transferred to your account.',
          updatedAtIso: nowIso,
        });
      } catch (err) {
        setLastCalendarTransfer(null);

        if (
          err instanceof ApiClientError &&
          (err.status === 410 || err.code === 'CALENDAR_SESSION_EXPIRED')
        ) {
          await clearExpiredAnonymousSession();
          publishTransferFeedback({
            status: 'expired',
            tone: 'warn',
            code: err.code,
            message:
              'Your previous guest calendar session expired, so its temporary events could not be transferred.',
            updatedAtIso: nowIso,
          });
          return;
        }

        if (
          err instanceof ApiClientError &&
          (err.code === 'NO_ANONYMOUS_SESSION_TO_TRANSFER' ||
            err.code === 'CALENDAR_NOT_FOUND' ||
            err.status === 400 ||
            err.status === 404)
        ) {
          publishTransferFeedback({
            status: 'empty',
            tone: 'info',
            eventCount: 0,
            code: err.code,
            message: 'No guest calendar session was waiting to be transferred.',
            updatedAtIso: nowIso,
          });
          return;
        }

        publishTransferFeedback({
          status: 'failed',
          tone: 'warn',
          code: err instanceof ApiClientError ? err.code : 'NETWORK_ERROR',
          message:
            'Signed in, but we could not confirm whether any guest calendar events were transferred.',
          updatedAtIso: nowIso,
        });
      }
    })().finally(() => {
      if (
        activeAuthTransitionsRef.current === 0 &&
        transitionTransferPromiseRef.current === transferPromise
      ) {
        transitionTransferPromiseRef.current = null;
      }
    });

    transitionTransferPromiseRef.current = transferPromise;
    return transferPromise;
  }, [apiClient, clearExpiredAnonymousSession, publishTransferFeedback]);

  const login = useCallback(
    async (input: LoginRequestDto): Promise<AuthenticatedUserProfile> => {
      activeAuthTransitionsRef.current += 1;
      try {
        await apiClient.request('/auth/login', {
          method: 'POST',
          body: input,
        });
        await attemptAnonymousCalendarTransfer();
        const hydrated = await refreshUser();
        if (!hydrated) {
          throw new ApiClientError({
            status: 500,
            code: 'SESSION_HYDRATION_FAILED',
            message: 'Signed in, but failed to load teacher profile.',
          });
        }
        return hydrated;
      } finally {
        activeAuthTransitionsRef.current = Math.max(
          0,
          activeAuthTransitionsRef.current - 1,
        );
        if (activeAuthTransitionsRef.current === 0) {
          transitionTransferPromiseRef.current = null;
        }
      }
    },
    [apiClient, attemptAnonymousCalendarTransfer, refreshUser],
  );

  const register = useCallback(
    async (input: RegisterRequestDto): Promise<AuthenticatedUserProfile> => {
      activeAuthTransitionsRef.current += 1;
      try {
        await apiClient.request('/auth/register', {
          method: 'POST',
          body: input,
        });
        await attemptAnonymousCalendarTransfer();
        const hydrated = await refreshUser();
        if (!hydrated) {
          throw new ApiClientError({
            status: 500,
            code: 'SESSION_HYDRATION_FAILED',
            message: 'Account created, but failed to load teacher profile.',
          });
        }
        return hydrated;
      } finally {
        activeAuthTransitionsRef.current = Math.max(
          0,
          activeAuthTransitionsRef.current - 1,
        );
        if (activeAuthTransitionsRef.current === 0) {
          transitionTransferPromiseRef.current = null;
        }
      }
    },
    [apiClient, attemptAnonymousCalendarTransfer, refreshUser],
  );

  const updateProfile = useCallback(
    async (input: UpdateProfileRequestDto): Promise<AuthenticatedUserProfile> => {
      const response = await apiClient.request<UserProfileResponseDto>('/auth/me', {
        method: 'PATCH',
        body: input,
      });
      setUser((prev) => ({
        ...response.user,
        savedResourceVersionIds:
          response.user.savedResourceVersionIds ?? prev?.savedResourceVersionIds ?? [],
      }));
      return response.user;
    },
    [apiClient],
  );

  const changePassword = useCallback(
    async (input: ChangePasswordRequestDto): Promise<ChangePasswordResponseDto> => {
      const response = await apiClient.request<ChangePasswordResponseDto>(
        '/auth/change-password',
        {
          method: 'POST',
          body: input,
        },
      );
      await refreshUser();
      return response;
    },
    [apiClient, refreshUser],
  );

  const logout = useCallback(async (): Promise<void> => {
    try {
      await apiClient.request('/auth/logout', {
        method: 'POST',
        body: {},
      });
    } finally {
      inFlightBookmarksRef.current.clear();
      setPendingBookmarkIds(new Set());
      setUser(null);
      setLastCalendarTransfer(null);
      publishTransferFeedback(null);
    }
  }, [apiClient, publishTransferFeedback]);

  const runBookmarkMutation = useCallback(
    <T extends SaveResourceVersionResponseDto | RemoveResourceVersionResponseDto>(
      action: 'save' | 'remove',
      resourceVersionId: string,
      execute: () => Promise<T>,
    ): Promise<T> => {
      if (!isAuthenticatedRef.current) {
        return Promise.reject(
          new ApiClientError({
            status: 401,
            code: 'UNAUTHENTICATED',
            message: 'Sign in to save resources to your library.',
          }),
        );
      }

      const existing = inFlightBookmarksRef.current.get(resourceVersionId);
      if (existing && existing.action === action) {
        return existing.promise as Promise<T>;
      }

      const runAfterPrior = async (): Promise<T> => {
        if (existing) {
          try {
            await existing.promise;
          } catch {
            // Prior mutation failed; proceed with newly requested state change
          }
        }
        return execute();
      };

      setPendingBookmarkIds((prev) => {
        const next = new Set(prev);
        next.add(resourceVersionId);
        return next;
      });

      const mutationPromise = runAfterPrior().finally(() => {
        const currentEntry = inFlightBookmarksRef.current.get(resourceVersionId);
        if (currentEntry?.promise === mutationPromise) {
          inFlightBookmarksRef.current.delete(resourceVersionId);
          setPendingBookmarkIds((prev) => {
            if (!prev.has(resourceVersionId)) {
              return prev;
            }
            const next = new Set(prev);
            next.delete(resourceVersionId);
            return next;
          });
        }
      });

      inFlightBookmarksRef.current.set(resourceVersionId, {
        action,
        promise: mutationPromise,
      });

      return mutationPromise;
    },
    [],
  );

  const saveResourceVersion = useCallback(
    (resourceVersionId: string): Promise<SaveResourceVersionResponseDto> =>
      runBookmarkMutation('save', resourceVersionId, async () => {
        try {
          const result = await apiClient.request<SaveResourceVersionResponseDto>(
            `/library/resources/${encodeURIComponent(resourceVersionId)}`,
            { method: 'POST' },
          );
          setUser((prev) => {
            if (!prev) {
              return prev;
            }
            const currentIds = prev.savedResourceVersionIds ?? [];
            if (currentIds.includes(resourceVersionId)) {
              return prev;
            }
            return {
              ...prev,
              savedResourceVersionIds: [resourceVersionId, ...currentIds],
            };
          });
          return result;
        } catch (err) {
          if (err instanceof ApiClientError && err.status === 401) {
            setUser(null);
          }
          throw err;
        }
      }),
    [apiClient, runBookmarkMutation],
  );

  const removeResourceVersion = useCallback(
    (resourceVersionId: string): Promise<RemoveResourceVersionResponseDto> =>
      runBookmarkMutation('remove', resourceVersionId, async () => {
        try {
          const result = await apiClient.request<RemoveResourceVersionResponseDto>(
            `/library/resources/${encodeURIComponent(resourceVersionId)}`,
            { method: 'DELETE' },
          );
          setUser((prev) => {
            if (!prev) {
              return prev;
            }
            const currentIds = prev.savedResourceVersionIds ?? [];
            if (!currentIds.includes(resourceVersionId)) {
              return prev;
            }
            return {
              ...prev,
              savedResourceVersionIds: currentIds.filter((id) => id !== resourceVersionId),
            };
          });
          return result;
        } catch (err) {
          if (err instanceof ApiClientError && err.status === 401) {
            setUser(null);
          }
          throw err;
        }
      }),
    [apiClient, runBookmarkMutation],
  );

  const roles = useMemo(() => user?.roles ?? [], [user]);
  const permissions = useMemo(() => user?.permissions ?? [], [user]);
  const savedVersionIds = useMemo<ReadonlySet<string>>(
    () => new Set(user?.savedResourceVersionIds ?? []),
    [user],
  );

  const hasPermission = useCallback(
    (permission: string) => permissions.includes(permission),
    [permissions],
  );

  const hasRole = useCallback((role: string) => roles.includes(role), [roles]);

  const isResourceVersionSaved = useCallback(
    (resourceVersionId: string) => savedVersionIds.has(resourceVersionId),
    [savedVersionIds],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      roles,
      permissions,
      savedVersionIds,
      pendingBookmarkIds,
      isAuthenticated: Boolean(user),
      isLoading,
      lastCalendarTransfer,
      calendarTransferFeedback,
      dismissCalendarTransferFeedback,
      hasPermission,
      hasRole,
      isResourceVersionSaved,
      saveResourceVersion,
      removeResourceVersion,
      refreshUser,
      login,
      register,
      updateProfile,
      changePassword,
      logout,
    }),
    [
      user,
      roles,
      permissions,
      savedVersionIds,
      pendingBookmarkIds,
      isLoading,
      lastCalendarTransfer,
      calendarTransferFeedback,
      dismissCalendarTransferFeedback,
      hasPermission,
      hasRole,
      isResourceVersionSaved,
      saveResourceVersion,
      removeResourceVersion,
      refreshUser,
      login,
      register,
      updateProfile,
      changePassword,
      logout,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      <NotificationUnreadProvider
        activeUserId={user?.id ?? null}
        apiClient={apiClient}
      >
        {children}
      </NotificationUnreadProvider>
    </AuthContext.Provider>
  );
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
