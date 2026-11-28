'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type NotificationPreferencesDto,
  type UpdateNotificationPreferencesRequestDto,
} from '@/lib/api/types';
import { isAbortError, isUnauthenticatedError } from '@/lib/commerce/checkout-verification';

export interface NotificationPreferencesFormProps {
  userId: string;
  apiClient?: Pick<
    BrowserApiClient,
    'getNotificationPreferences' | 'updateNotificationPreferences'
  >;
  onUnauthenticated?: () => void;
}

type PreferencesLoadStatus = 'loading' | 'ready' | 'unavailable';

interface PreferencesDraft {
  emailEnabled: boolean;
  marketingEmailEnabled: boolean;
  inAppEnabled: boolean;
}

const PREFERENCE_ITEMS: ReadonlyArray<{
  key: keyof PreferencesDraft;
  id: string;
  label: string;
  description: string;
}> = [
  {
    key: 'emailEnabled',
    id: 'pref-email-enabled',
    label: 'Account & resource update emails',
    description:
      'Receive optional email notifications about curriculum updates and saved resource activity.',
  },
  {
    key: 'marketingEmailEnabled',
    id: 'pref-marketing-email-enabled',
    label: 'Curriculum & promotional announcements',
    description:
      'Receive occasional updates about new CBC revision packs, bundles, and platform features.',
  },
  {
    key: 'inAppEnabled',
    id: 'pref-in-app-enabled',
    label: 'In-app notifications',
    description:
      'Show optional curriculum and contributor updates inside your ElimuPin notification inbox.',
  },
];

function extractDraft(prefs: NotificationPreferencesDto): PreferencesDraft {
  return {
    emailEnabled: prefs.emailEnabled,
    marketingEmailEnabled: prefs.marketingEmailEnabled,
    inAppEnabled: prefs.inAppEnabled,
  };
}

export function NotificationPreferencesForm({
  userId,
  apiClient = browserApiClient,
  onUnauthenticated,
}: NotificationPreferencesFormProps) {
  const [loadStatus, setLoadStatus] = useState<PreferencesLoadStatus>('loading');
  const [persistedPrefs, setPersistedPrefs] = useState<NotificationPreferencesDto | null>(null);
  const [draft, setDraft] = useState<PreferencesDraft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const activeUserIdRef = useRef(userId);
  const loadAttemptIdRef = useRef(0);
  const saveAttemptIdRef = useRef(0);
  const isSavingRef = useRef(false);
  const saveControllerRef = useRef<AbortController | null>(null);
  const onUnauthenticatedRef = useRef(onUnauthenticated);
  onUnauthenticatedRef.current = onUnauthenticated;

  useEffect(() => {
    activeUserIdRef.current = userId;
    loadAttemptIdRef.current += 1;
    saveAttemptIdRef.current += 1;
    const currentAttemptId = loadAttemptIdRef.current;

    saveControllerRef.current?.abort();
    saveControllerRef.current = null;
    isSavingRef.current = false;

    const controller = new AbortController();
    setLoadStatus('loading');
    setPersistedPrefs(null);
    setDraft(null);
    setLoadError(null);
    setSaveError(null);
    setSaveSuccess(null);
    setIsSaving(false);

    const isStale = () =>
      controller.signal.aborted ||
      loadAttemptIdRef.current !== currentAttemptId ||
      activeUserIdRef.current !== userId;

    async function fetchPreferences() {
      try {
        const prefs = await apiClient.getNotificationPreferences(controller.signal);
        if (isStale()) {
          return;
        }
        if (prefs.userId && prefs.userId !== userId) {
          return;
        }

        setPersistedPrefs(prefs);
        setDraft(extractDraft(prefs));
        setLoadStatus('ready');
      } catch (err) {
        if (isStale() || isAbortError(err)) {
          return;
        }

        if (isUnauthenticatedError(err)) {
          onUnauthenticatedRef.current?.();
          return;
        }

        const msg =
          err instanceof ApiClientError
            ? err.message
            : 'Unable to load your notification preferences right now.';
        setLoadError(msg);
        setLoadStatus('unavailable');
      }
    }

    void fetchPreferences();

    return () => {
      loadAttemptIdRef.current += 1;
      saveAttemptIdRef.current += 1;
      controller.abort();
      saveControllerRef.current?.abort();
    };
  }, [apiClient, reloadNonce, userId]);

  const handleRetry = useCallback(() => {
    setReloadNonce((prev) => prev + 1);
  }, []);

  const handleToggle = useCallback(
    (key: keyof PreferencesDraft) => {
      if (isSavingRef.current || loadStatus !== 'ready') {
        return;
      }
      setSaveError(null);
      setSaveSuccess(null);
      setDraft((prev) => (prev ? { ...prev, [key]: !prev[key] } : prev));
    },
    [loadStatus],
  );

  const hasUnsavedChanges = Boolean(
    persistedPrefs &&
      draft &&
      (draft.emailEnabled !== persistedPrefs.emailEnabled ||
        draft.marketingEmailEnabled !== persistedPrefs.marketingEmailEnabled ||
        draft.inAppEnabled !== persistedPrefs.inAppEnabled),
  );

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSavingRef.current || loadStatus !== 'ready' || !draft || !persistedPrefs) {
      return;
    }

    const submitUserId = userId;
    saveAttemptIdRef.current += 1;
    const currentSaveAttempt = saveAttemptIdRef.current;
    const controller = new AbortController();
    saveControllerRef.current = controller;

    isSavingRef.current = true;
    setIsSaving(true);
    setSaveError(null);
    setSaveSuccess(null);

    const payload: UpdateNotificationPreferencesRequestDto = {
      emailEnabled: draft.emailEnabled,
      marketingEmailEnabled: draft.marketingEmailEnabled,
      inAppEnabled: draft.inAppEnabled,
    };

    const isStaleSave = () =>
      controller.signal.aborted ||
      saveAttemptIdRef.current !== currentSaveAttempt ||
      activeUserIdRef.current !== submitUserId;

    try {
      const updated = await apiClient.updateNotificationPreferences(
        payload,
        controller.signal,
      );

      if (isStaleSave()) {
        return;
      }

      if (updated.userId && updated.userId !== submitUserId) {
        return;
      }

      setPersistedPrefs(updated);
      setDraft(extractDraft(updated));
      setSaveSuccess('Notification preferences saved.');
    } catch (err) {
      if (isStaleSave() || isAbortError(err)) {
        return;
      }

      // Revert unsaved draft back to last confirmed server state so UI never claims unsaved values are persisted
      setDraft(extractDraft(persistedPrefs));

      if (isUnauthenticatedError(err)) {
        onUnauthenticatedRef.current?.();
        return;
      }

      if (err instanceof ApiClientError) {
        if (err.status === 429 || err.code === 'RATE_LIMITED') {
          setSaveError('Too many preference updates. Please wait a moment and try again.');
        } else {
          setSaveError(
            err.message ||
              'Unable to save notification preferences. Your previous saved settings remain active.',
          );
        }
      } else {
        setSaveError(
          'Unable to save notification preferences. Your previous saved settings remain active.',
        );
      }
    } finally {
      if (saveControllerRef.current === controller) {
        saveControllerRef.current = null;
      }
      if (activeUserIdRef.current === submitUserId && saveAttemptIdRef.current === currentSaveAttempt) {
        isSavingRef.current = false;
        setIsSaving(false);
      }
    }
  };

  return (
    <section
      aria-labelledby="settings-notifications-heading"
      data-testid="settings-notifications-section"
      className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-5"
    >
      <div className="space-y-1">
        <h2
          id="settings-notifications-heading"
          className="text-lg font-bold text-[var(--text-primary)]"
        >
          Notification Preferences
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Control how optional updates and curriculum announcements are delivered.
        </p>
      </div>

      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-3 text-xs leading-relaxed text-[var(--text-secondary)]">
        Transactional receipts (such as M-Pesa purchase confirmations) and account security
        alerts remain enabled according to ElimuPin platform policy and are not disabled by
        these preferences.
      </div>

      {loadStatus === 'loading' ? (
        <div
          data-testid="notification-preferences-loading"
          aria-busy="true"
          className="space-y-3"
        >
          <div className="h-16 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
          <div className="h-16 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
          <div className="h-16 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
        </div>
      ) : loadStatus === 'unavailable' ? (
        <div
          role="alert"
          data-testid="notification-preferences-unavailable"
          className="rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-4 text-sm text-[var(--status-error-text)] space-y-3"
        >
          <p>{loadError ?? 'Notification preferences are currently unavailable.'}</p>
          <Button type="button" variant="secondary" size="md" onClick={handleRetry}>
            Retry
          </Button>
        </div>
      ) : draft ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          {saveError ? (
            <div
              role="alert"
              data-testid="notification-preferences-error"
              className="rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-3 text-sm text-[var(--status-error-text)]"
            >
              {saveError}
            </div>
          ) : null}

          {saveSuccess ? (
            <div
              role="status"
              data-testid="notification-preferences-saved"
              className="rounded-lg border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-4 py-3 text-sm text-[var(--status-ok-text)]"
            >
              {saveSuccess}
            </div>
          ) : null}

          <div className="space-y-3">
            {PREFERENCE_ITEMS.map((item) => {
              const enabled = draft[item.key];
              return (
                <button
                  key={item.key}
                  id={item.id}
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  disabled={isSaving}
                  onClick={() => handleToggle(item.key)}
                  className="flex min-h-11 w-full items-center justify-between gap-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-3.5 text-left transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-60 cursor-pointer"
                >
                  <span className="space-y-0.5">
                    <span className="block text-sm font-semibold text-[var(--text-primary)]">
                      {item.label}
                    </span>
                    <span className="block text-xs text-[var(--text-secondary)]">
                      {item.description}
                    </span>
                  </span>

                  <span
                    aria-hidden="true"
                    className={`inline-flex min-w-[68px] shrink-0 items-center justify-center rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      enabled
                        ? 'border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok-text)]'
                        : 'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {enabled ? 'Enabled' : 'Disabled'}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <span className="text-xs text-[var(--text-muted)]">
              {isSaving
                ? 'Saving your preferences...'
                : hasUnsavedChanges
                  ? 'You have unsaved preference changes.'
                  : 'Preferences match your saved account settings.'}
            </span>

            <Button type="submit" size="md" disabled={isSaving}>
              {isSaving ? 'Saving Preferences...' : 'Save Preferences'}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
