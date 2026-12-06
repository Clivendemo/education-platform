'use client';

import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/input-field';
import { StatusNotice } from '@/components/ui/status-notice';
import { SurfaceCard } from '@/components/ui/surface-card';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type CalendarExportInput,
  type CalendarExportResponseDto,
  type CalendarFilterParams,
} from '@/lib/api/types';

export interface CalendarExportPanelProps {
  country: string;
  activeFilters: CalendarFilterParams;
  monthLabel: string;
  disabled?: boolean;
  apiClient?: Pick<BrowserApiClient, 'requestCalendarExport' | 'getCalendarExport'>;
  onAnonymousSessionExpired?: () => void | Promise<void>;
}

function isExportLinkExpiredError(err: ApiClientError): boolean {
  return err.code === 'CALENDAR_EXPORT_EXPIRED';
}

function isAnonymousSessionExpiredError(err: ApiClientError): boolean {
  if (isExportLinkExpiredError(err)) {
    return false;
  }
  return err.code === 'CALENDAR_SESSION_EXPIRED' || err.status === 410;
}

type ExportScope = 'month' | 'all_dates';

function formatExportExpiry(expiresAt: string | null): string | null {
  if (!expiresAt) return null;
  const parsed = new Date(expiresAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
}

function isExportExpired(expiresAt: string | null): boolean {
  if (!expiresAt) return false;
  const parsed = Date.parse(expiresAt);
  if (Number.isNaN(parsed)) return false;
  return parsed <= Date.now();
}

export function CalendarExportPanel({
  country,
  activeFilters,
  monthLabel,
  disabled = false,
  apiClient = browserApiClient,
  onAnonymousSessionExpired,
}: CalendarExportPanelProps) {
  const [customTitle, setCustomTitle] = useState('');
  const [exportScope, setExportScope] = useState<ExportScope>('month');
  const [isRequesting, setIsRequesting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [exportRecord, setExportRecord] = useState<CalendarExportResponseDto | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [expiredMessage, setExpiredMessage] = useState<string | null>(null);

  useEffect(() => {
    setErrorMessage(null);
    setExpiredMessage(null);
  }, [country, monthLabel]);

  const handleRequestExport = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled || isRequesting) {
      return;
    }

    setErrorMessage(null);
    setExpiredMessage(null);
    setIsRequesting(true);

    try {
      const payload: CalendarExportInput = {
        format: 'PDF',
        country,
        ...(customTitle.trim() ? { title: customTitle.trim() } : {}),
        ...(activeFilters.academicYear ? { academicYear: activeFilters.academicYear } : {}),
        ...(activeFilters.educationLevel
          ? { educationLevel: activeFilters.educationLevel }
          : {}),
        ...(activeFilters.eventType ? { eventType: activeFilters.eventType } : {}),
        ...(activeFilters.includeShared !== undefined
          ? { includeShared: activeFilters.includeShared }
          : {}),
        ...(exportScope === 'month' && activeFilters.startDate
          ? { startDate: activeFilters.startDate }
          : {}),
        ...(exportScope === 'month' && activeFilters.endDate
          ? { endDate: activeFilters.endDate }
          : {}),
      };

      const result = await apiClient.requestCalendarExport(payload);
      setExportRecord(result);

      if (result.status === 'FAILED') {
        setErrorMessage('The PDF export could not be generated. Please try again.');
      } else if (isExportExpired(result.expiresAt)) {
        setExpiredMessage('This export link has expired. Generate a fresh PDF export.');
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (isAnonymousSessionExpiredError(err)) {
          setExportRecord(null);
          if (onAnonymousSessionExpired) {
            await onAnonymousSessionExpired();
            return;
          }
          setExpiredMessage(
            'Your guest calendar session expired before exporting. Start a fresh planning session and try again.',
          );
        } else if (isExportLinkExpiredError(err)) {
          setExportRecord(null);
          setExpiredMessage('This PDF export link has expired. Generate a fresh PDF export below.');
        } else {
          setErrorMessage(err.message);
        }
      } else {
        setErrorMessage('Unable to generate the PDF calendar export right now.');
      }
    } finally {
      setIsRequesting(false);
    }
  };

  const handleRefreshStatus = async () => {
    if (!exportRecord || isRefreshing) {
      return;
    }

    setErrorMessage(null);
    setExpiredMessage(null);
    setIsRefreshing(true);

    try {
      const latest = await apiClient.getCalendarExport(exportRecord.exportId);
      setExportRecord(latest);

      if (latest.status === 'FAILED') {
        setErrorMessage('The PDF export failed during generation. Request a new export.');
      } else if (isExportExpired(latest.expiresAt)) {
        setExpiredMessage('This export link has expired. Generate a fresh PDF export.');
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (isExportLinkExpiredError(err)) {
          setExportRecord(null);
          setExpiredMessage(
            'This PDF export link has expired. Generate a fresh PDF export below.',
          );
        } else if (isAnonymousSessionExpiredError(err)) {
          setExportRecord(null);
          if (onAnonymousSessionExpired) {
            await onAnonymousSessionExpired();
            return;
          }
          setExpiredMessage(
            'This PDF export link has expired. Generate a fresh PDF export below.',
          );
        } else {
          setErrorMessage(err.message);
        }
      } else {
        setErrorMessage('Unable to check PDF export status right now.');
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  const expiryLabel = formatExportExpiry(exportRecord?.expiresAt ?? null);
  const expiredNow = Boolean(exportRecord && isExportExpired(exportRecord.expiresAt));
  const isCompletedWithUrl =
    Boolean(exportRecord) &&
    exportRecord?.status === 'COMPLETED' &&
    Boolean(exportRecord.downloadUrl);
  const isProcessing =
    Boolean(exportRecord) &&
    exportRecord?.status !== 'FAILED' &&
    !isCompletedWithUrl &&
    !expiredNow &&
    !expiredMessage;
  const isReady = isCompletedWithUrl && !expiredNow && !expiredMessage;

  return (
    <SurfaceCard
      as="section"
      padding="md"
      aria-labelledby="calendar-export-heading"
      data-testid="calendar-export-panel"
      className="space-y-4"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h2
            id="calendar-export-heading"
            className="text-base font-bold tracking-tight text-[var(--text-primary)]"
          >
            Export Calendar as PDF
          </h2>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Generate a printable ElimuPin Kenya PDF combining your personal events and selected
            official calendar dates.
          </p>
        </div>
      </div>

      {expiredMessage ? (
        <StatusNotice tone="warn" title="PDF export expired">
          {expiredMessage}
        </StatusNotice>
      ) : null}

      {errorMessage ? (
        <StatusNotice tone="error" title="PDF export failed">
          {errorMessage}
        </StatusNotice>
      ) : null}

      <form
        onSubmit={handleRequestExport}
        className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-end"
      >
        <div className="sm:col-span-5">
          <InputField
            id="calendar-export-title"
            label="PDF title (optional)"
            maxLength={150}
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder={`Term Schedule — ${monthLabel}`}
            disabled={disabled || isRequesting}
          />
        </div>

        <div className="flex flex-col gap-1.5 sm:col-span-4">
          <label
            htmlFor="calendar-export-scope"
            className="text-sm font-medium text-[var(--text-primary)]"
          >
            Date scope
          </label>
          <select
            id="calendar-export-scope"
            value={exportScope}
            onChange={(e) => setExportScope(e.target.value as ExportScope)}
            disabled={disabled || isRequesting}
            className="min-h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <option value="month">Current month ({monthLabel})</option>
            <option value="all_dates">All dates matching filters</option>
          </select>
        </div>

        <div className="sm:col-span-3">
          <Button
            type="submit"
            variant="primary"
            disabled={disabled || isRequesting}
            className="w-full"
          >
            {isRequesting ? 'Generating PDF...' : 'Generate PDF'}
          </Button>
        </div>
      </form>

      {isRequesting ? (
        <StatusNotice tone="info" title="Preparing PDF export">
          Generating your printable calendar PDF on the server. Please wait...
        </StatusNotice>
      ) : null}

      {isProcessing && exportRecord ? (
        <div
          data-testid="calendar-export-processing"
          className="flex flex-col gap-3 rounded-xl border border-[var(--status-info-border)] bg-[var(--status-info-bg)] p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-1 text-xs text-[var(--status-info-text)]">
            <p className="text-sm font-semibold">PDF export requested</p>
            <p>
              The backend is preparing your downloadable PDF. Check status below to retrieve your
              download link once ready.
            </p>
          </div>
          <Button
            variant="secondary"
            onClick={() => void handleRefreshStatus()}
            disabled={isRefreshing}
          >
            {isRefreshing ? 'Checking...' : 'Check Export Status'}
          </Button>
        </div>
      ) : null}

      {isReady && exportRecord ? (
        <div
          data-testid="calendar-export-ready"
          className="flex flex-col gap-3 rounded-xl border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-1 text-xs text-[var(--status-ok-text)]">
            <p className="text-sm font-semibold">
              PDF ready for download
              {typeof exportRecord.eventCount === 'number' && exportRecord.eventCount > 0 ? (
                <span className="font-mono-tabular">
                  {' '}
                  · {exportRecord.eventCount}{' '}
                  {exportRecord.eventCount === 1 ? 'event' : 'events'}
                </span>
              ) : null}
            </p>
            {expiryLabel ? (
              <p className="font-mono-tabular">
                Download link expires {expiryLabel} UTC
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              variant="secondary"
              onClick={() => void handleRefreshStatus()}
              disabled={isRefreshing}
            >
              {isRefreshing ? 'Checking...' : 'Refresh Link'}
            </Button>
            <a
              href={exportRecord.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Download PDF
            </a>
          </div>
        </div>
      ) : null}
    </SurfaceCard>
  );
}
