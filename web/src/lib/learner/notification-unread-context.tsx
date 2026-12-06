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
import { isAbortError } from '@/lib/commerce/checkout-verification';

export type NotificationUnreadStatus = 'idle' | 'loading' | 'ready' | 'error';

interface ScopedNotificationUnreadState {
  ownerUserId: string | null;
  unreadCount: number | null;
  status: NotificationUnreadStatus;
}

export interface NotificationUnreadContextValue {
  unreadCount: number | null;
  status: NotificationUnreadStatus;
  isLoading: boolean;
  hasError: boolean;
  syncUnreadCount: (forUserId: string | null, nextCount: number) => void;
  adjustUnreadCount: (forUserId: string | null, delta: number) => void;
  beginExternalSync: (forUserId: string | null) => symbol | null;
  endExternalSync: (token: symbol | null, options?: { failed?: boolean }) => void;
  registerSubscriber: () => () => void;
}

const NotificationUnreadContext = createContext<NotificationUnreadContextValue | null>(
  null,
);

export interface NotificationUnreadProviderProps {
  children: React.ReactNode;
  activeUserId?: string | null;
  apiClient?: Pick<BrowserApiClient, 'request'> &
    Partial<Pick<BrowserApiClient, 'listNotifications'>>;
}

function normalizeUnreadCount(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.floor(value);
}

export function NotificationUnreadProvider({
  children,
  activeUserId: rawActiveUserId = null,
  apiClient = browserApiClient,
}: NotificationUnreadProviderProps) {
  const activeUserId =
    typeof rawActiveUserId === 'string' && rawActiveUserId.trim().length > 0
      ? rawActiveUserId
      : null;

  const [state, setState] = useState<ScopedNotificationUnreadState>({
    ownerUserId: activeUserId,
    unreadCount: null,
    status: 'idle',
  });
  const [hasSubscribers, setHasSubscribers] = useState<boolean>(false);
  const [fallbackNonce, setFallbackNonce] = useState<number>(0);

  const subscriberCountRef = useRef<number>(0);
  const activeUserIdRef = useRef<string | null>(activeUserId);
  activeUserIdRef.current = activeUserId;

  const stateRef = useRef<ScopedNotificationUnreadState>(state);
  stateRef.current = state;

  const externalSyncTokensRef = useRef<Map<symbol, string>>(new Map());
  const prevUserIdRef = useRef<string | null>(activeUserId);
  const sessionEpochRef = useRef<number>(0);
  const inFlightControllerRef = useRef<AbortController | null>(null);
  const inFlightUserIdRef = useRef<string | null>(null);

  // Immediately clear user-scoped unread count and cancel in-flight fetches on logout / account switch
  useEffect(() => {
    const userChanged = prevUserIdRef.current !== activeUserId;
    prevUserIdRef.current = activeUserId;

    for (const [token, tokenUserId] of externalSyncTokensRef.current.entries()) {
      if (tokenUserId !== activeUserId) {
        externalSyncTokensRef.current.delete(token);
      }
    }

    if (!userChanged) {
      return;
    }

    sessionEpochRef.current += 1;

    if (inFlightControllerRef.current) {
      inFlightControllerRef.current.abort();
      inFlightControllerRef.current = null;
      inFlightUserIdRef.current = null;
    }

    setState({
      ownerUserId: activeUserId,
      unreadCount: null,
      status: 'idle',
    });
  }, [activeUserId]);

  useEffect(() => {
    return () => {
      if (inFlightControllerRef.current) {
        inFlightControllerRef.current.abort();
        inFlightControllerRef.current = null;
        inFlightUserIdRef.current = null;
      }
      externalSyncTokensRef.current.clear();
    };
  }, []);

  const hasActiveExternalSyncFor = useCallback((userId: string): boolean => {
    for (const tokenUserId of externalSyncTokensRef.current.values()) {
      if (tokenUserId === userId) {
        return true;
      }
    }
    return false;
  }, []);

  // Fetch shared unreadCount once per authenticated user when at least one nav surface is subscribed
  // and no inbox/dashboard shell is already loading notifications in this mount.
  useEffect(() => {
    if (!activeUserId || !hasSubscribers) {
      return;
    }

    if (typeof apiClient.listNotifications !== 'function') {
      return;
    }

    const currentState = stateRef.current;
    if (
      currentState.ownerUserId === activeUserId &&
      (currentState.status === 'ready' || currentState.status === 'error')
    ) {
      return;
    }

    if (inFlightUserIdRef.current === activeUserId) {
      return;
    }

    if (hasActiveExternalSyncFor(activeUserId)) {
      return;
    }

    const fetchUserId = activeUserId;
    const fetchEpoch = sessionEpochRef.current;
    const controller = new AbortController();
    inFlightControllerRef.current = controller;
    inFlightUserIdRef.current = fetchUserId;

    setState({
      ownerUserId: fetchUserId,
      unreadCount: null,
      status: 'loading',
    });

    const isStale = () =>
      controller.signal.aborted ||
      sessionEpochRef.current !== fetchEpoch ||
      activeUserIdRef.current !== fetchUserId;

    async function loadUnreadCount() {
      try {
        const response = await apiClient.listNotifications!(
          { page: 1, limit: 1 },
          controller.signal,
        );

        if (isStale()) {
          return;
        }

        const nextCount = normalizeUnreadCount(response?.unreadCount);
        setState({
          ownerUserId: fetchUserId,
          unreadCount: nextCount,
          status: nextCount !== null ? 'ready' : 'error',
        });
      } catch (err) {
        if (isStale() || isAbortError(err)) {
          return;
        }

        setState({
          ownerUserId: fetchUserId,
          unreadCount: null,
          status: 'error',
        });
      } finally {
        if (inFlightControllerRef.current === controller) {
          inFlightControllerRef.current = null;
          inFlightUserIdRef.current = null;
        }
      }
    }

    void loadUnreadCount();

    return () => {
      controller.abort();
      if (inFlightControllerRef.current === controller) {
        inFlightControllerRef.current = null;
        inFlightUserIdRef.current = null;
      }
    };
  }, [activeUserId, apiClient, fallbackNonce, hasActiveExternalSyncFor, hasSubscribers]);

  const syncUnreadCount = useCallback((forUserId: string | null, nextCount: number) => {
    if (!forUserId || activeUserIdRef.current !== forUserId) {
      return;
    }

    const normalized = normalizeUnreadCount(nextCount);
    if (normalized === null) {
      return;
    }

    for (const [token, tokenUserId] of externalSyncTokensRef.current.entries()) {
      if (tokenUserId === forUserId) {
        externalSyncTokensRef.current.delete(token);
      }
    }

    if (inFlightControllerRef.current && inFlightUserIdRef.current === forUserId) {
      inFlightControllerRef.current.abort();
      inFlightControllerRef.current = null;
      inFlightUserIdRef.current = null;
    }

    setState({
      ownerUserId: forUserId,
      unreadCount: normalized,
      status: 'ready',
    });
  }, []);

  const adjustUnreadCount = useCallback((forUserId: string | null, delta: number) => {
    if (!forUserId || activeUserIdRef.current !== forUserId || !Number.isFinite(delta)) {
      return;
    }

    setState((prev) => {
      if (prev.ownerUserId !== forUserId || prev.unreadCount === null) {
        return prev;
      }
      const nextCount = Math.max(0, prev.unreadCount + Math.trunc(delta));
      return {
        ownerUserId: forUserId,
        unreadCount: nextCount,
        status: 'ready',
      };
    });
  }, []);

  const beginExternalSync = useCallback((forUserId: string | null): symbol | null => {
    if (!forUserId || activeUserIdRef.current !== forUserId) {
      return null;
    }
    const token = Symbol('external-notification-sync');
    externalSyncTokensRef.current.set(token, forUserId);
    return token;
  }, []);

  const endExternalSync = useCallback(
    (token: symbol | null, options?: { failed?: boolean }) => {
      if (!token) {
        return;
      }
      const tokenUserId = externalSyncTokensRef.current.get(token);
      externalSyncTokensRef.current.delete(token);
      if (!tokenUserId || activeUserIdRef.current !== tokenUserId) {
        return;
      }

      const currentState = stateRef.current;
      if (currentState.ownerUserId === tokenUserId && currentState.status === 'ready') {
        return;
      }

      if (options?.failed) {
        setState({
          ownerUserId: tokenUserId,
          unreadCount: null,
          status: 'error',
        });
        return;
      }

      if (subscriberCountRef.current > 0 && currentState.status === 'idle') {
        setFallbackNonce((prev) => prev + 1);
      }
    },
    [],
  );

  const registerSubscriber = useCallback(() => {
    subscriberCountRef.current += 1;
    if (subscriberCountRef.current === 1) {
      setHasSubscribers(true);
    }

    return () => {
      subscriberCountRef.current = Math.max(0, subscriberCountRef.current - 1);
      if (subscriberCountRef.current === 0) {
        setHasSubscribers(false);
      }
    };
  }, []);

  const scopedUnreadCount =
    activeUserId && state.ownerUserId === activeUserId ? state.unreadCount : null;
  const scopedStatus: NotificationUnreadStatus =
    activeUserId && state.ownerUserId === activeUserId ? state.status : 'idle';

  const value = useMemo<NotificationUnreadContextValue>(
    () => ({
      unreadCount: scopedUnreadCount,
      status: scopedStatus,
      isLoading: scopedStatus === 'loading',
      hasError: scopedStatus === 'error',
      syncUnreadCount,
      adjustUnreadCount,
      beginExternalSync,
      endExternalSync,
      registerSubscriber,
    }),
    [
      adjustUnreadCount,
      beginExternalSync,
      endExternalSync,
      registerSubscriber,
      scopedStatus,
      scopedUnreadCount,
      syncUnreadCount,
    ],
  );

  return (
    <NotificationUnreadContext.Provider value={value}>
      {children}
    </NotificationUnreadContext.Provider>
  );
}

export function useOptionalNotificationUnread(): NotificationUnreadContextValue | null {
  return useContext(NotificationUnreadContext);
}

export function useNotificationUnreadIndicator(enabled: boolean): number | null {
  const ctx = useOptionalNotificationUnread();
  const registerSubscriber = ctx?.registerSubscriber;

  useEffect(() => {
    if (!enabled || !registerSubscriber) {
      return;
    }
    return registerSubscriber();
  }, [enabled, registerSubscriber]);

  if (!enabled || !ctx || ctx.unreadCount === null || ctx.unreadCount <= 0) {
    return null;
  }

  return ctx.unreadCount;
}
