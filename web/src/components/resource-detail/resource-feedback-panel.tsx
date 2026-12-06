'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusNotice } from '@/components/ui/status-notice';
import { SurfaceCard } from '@/components/ui/surface-card';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type FeedbackType,
  type ResourceFeedbackSummaryDto,
} from '@/lib/api/types';
import { isAbortError } from '@/lib/commerce/checkout-verification';
import {
  FEEDBACK_CATEGORY_OPTIONS,
  FEEDBACK_DETAILS_MAX_LENGTH,
  getFeedbackCategoryMeta,
  sanitizeFeedbackErrorMessage,
  validateFeedbackDetails,
} from '@/lib/learner/feedback-recommendations';

export interface ResourceFeedbackPanelProps {
  resourceId: string;
  resourceVersionId: string | null;
  apiClient?: Pick<
    BrowserApiClient,
    'getResourceFeedbackSummary' | 'submitResourceFeedback'
  >;
}

type SummaryState =
  | { status: 'loading'; data: null }
  | { status: 'ready'; data: ResourceFeedbackSummaryDto }
  | { status: 'unavailable'; data: null };

export function ResourceFeedbackPanel({
  resourceId,
  resourceVersionId,
  apiClient = browserApiClient,
}: ResourceFeedbackPanelProps) {
  const headingId = useId();
  const detailsId = useId();
  const detailsCounterId = useId();
  const detailsErrorId = useId();

  const normalizedResourceId = resourceId.trim();
  const normalizedVersionId =
    typeof resourceVersionId === 'string' && resourceVersionId.trim().length > 0
      ? resourceVersionId.trim()
      : null;

  const [summaryState, setSummaryState] = useState<SummaryState>({
    status: 'loading',
    data: null,
  });
  const [selectedType, setSelectedType] = useState<FeedbackType | ''>('');
  const [detailsText, setDetailsText] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [detailsValidationError, setDetailsValidationError] = useState<string | null>(null);
  const [submitSuccessMessage, setSubmitSuccessMessage] = useState<string | null>(null);

  const summaryAttemptRef = useRef<number>(0);
  const inFlightSubmitRef = useRef<boolean>(false);
  const submitControllerRef = useRef<AbortController | null>(null);

  const fetchSummary = useCallback(
    async (signal?: AbortSignal) => {
      summaryAttemptRef.current += 1;
      const currentAttempt = summaryAttemptRef.current;

      try {
        const summary = await apiClient.getResourceFeedbackSummary(
          normalizedResourceId,
          signal,
        );
        if (signal?.aborted || summaryAttemptRef.current !== currentAttempt) {
          return;
        }
        if (
          summary &&
          typeof summary.totalFeedback === 'number' &&
          typeof summary.helpfulCount === 'number'
        ) {
          setSummaryState({ status: 'ready', data: summary });
        } else {
          setSummaryState({ status: 'unavailable', data: null });
        }
      } catch (err) {
        if (
          signal?.aborted ||
          isAbortError(err) ||
          summaryAttemptRef.current !== currentAttempt
        ) {
          return;
        }
        setSummaryState({ status: 'unavailable', data: null });
      }
    },
    [apiClient, normalizedResourceId],
  );

  useEffect(() => {
    const controller = new AbortController();
    setSummaryState({ status: 'loading', data: null });
    void fetchSummary(controller.signal);

    return () => {
      summaryAttemptRef.current += 1;
      controller.abort();
    };
  }, [fetchSummary]);

  useEffect(() => {
    return () => {
      submitControllerRef.current?.abort();
    };
  }, []);

  const detailsValidation = validateFeedbackDetails(detailsText);
  const detailsCharCount = detailsValidation.length;

  const handleDetailsChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextValue = event.target.value;
    setDetailsText(nextValue);
    if (detailsValidationError) {
      const nextValidation = validateFeedbackDetails(nextValue);
      if (nextValidation.valid) {
        setDetailsValidationError(null);
      }
    }
    if (submitSuccessMessage) {
      setSubmitSuccessMessage(null);
    }
  };

  const handleCategoryChange = (type: FeedbackType) => {
    setSelectedType(type);
    setSubmitError(null);
    setSubmitSuccessMessage(null);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (inFlightSubmitRef.current || !normalizedVersionId) {
      return;
    }

    setSubmitError(null);
    setSubmitSuccessMessage(null);

    if (!selectedType) {
      setSubmitError('Please select one feedback category before submitting.');
      return;
    }

    const validation = validateFeedbackDetails(detailsText);
    if (!validation.valid) {
      setDetailsValidationError(validation.error);
      return;
    }
    setDetailsValidationError(null);

    inFlightSubmitRef.current = true;
    setIsSubmitting(true);
    submitControllerRef.current?.abort();
    const controller = new AbortController();
    submitControllerRef.current = controller;

    try {
      const created = await apiClient.submitResourceFeedback(
        normalizedResourceId,
        {
          resourceVersionId: normalizedVersionId,
          feedbackType: selectedType,
          ...(validation.normalized !== null ? { details: validation.normalized } : {}),
        },
        controller.signal,
      );

      if (controller.signal.aborted) {
        return;
      }

      const categoryLabel =
        getFeedbackCategoryMeta(created.feedbackType)?.label ?? 'Structured feedback';

      setSubmitSuccessMessage(
        `Thank you. Your "${categoryLabel}" feedback has been recorded for this resource version.`,
      );
      setSelectedType('');
      setDetailsText('');
      setDetailsValidationError(null);

      // Refresh confirmed public aggregate summary after server acceptance
      await fetchSummary(controller.signal);
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      if (err instanceof ApiClientError) {
        setSubmitError(
          sanitizeFeedbackErrorMessage({
            status: err.status,
            code: err.code,
            message: err.message,
            fallback: 'Unable to submit your feedback right now. Please try again.',
          }),
        );
      } else {
        setSubmitError('Unable to submit your feedback right now. Please try again.');
      }
    } finally {
      if (submitControllerRef.current === controller) {
        submitControllerRef.current = null;
      }
      inFlightSubmitRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby={headingId}
      data-testid="resource-feedback-panel"
      className="space-y-4"
    >
      <SurfaceCard as="div" padding="md" className="space-y-5 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <h2
              id={headingId}
              className="text-lg font-semibold text-[var(--text-primary)]"
            >
              Resource Quality Feedback
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Submit structured quality feedback to help reviewers keep Kenyan curriculum
              materials accurate and complete.
            </p>
          </div>

          {/* Public Aggregate Summary (strictly totalFeedback & helpfulCount only) */}
          <div
            data-testid="feedback-summary-box"
            className="shrink-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-2.5 text-xs"
          >
            {summaryState.status === 'loading' ? (
              <Skeleton
                className="h-5 w-36"
                label="Loading public feedback summary"
              />
            ) : summaryState.status === 'ready' ? (
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <span className="font-mono-tabular font-bold text-[var(--text-primary)]">
                    {summaryState.data.helpfulCount}
                  </span>{' '}
                  <span className="text-[var(--text-secondary)]">marked helpful</span>
                </div>
                <span aria-hidden="true" className="text-[var(--text-muted)]">
                  ·
                </span>
                <div>
                  <span className="font-mono-tabular font-bold text-[var(--text-primary)]">
                    {summaryState.data.totalFeedback}
                  </span>{' '}
                  <span className="text-[var(--text-secondary)]">total feedback</span>
                </div>
              </div>
            ) : (
              <span className="text-[var(--text-muted)]">
                Feedback summary currently unavailable
              </span>
            )}
          </div>
        </div>

        {submitSuccessMessage ? (
          <div data-testid="feedback-submit-success">
            <StatusNotice tone="ok" title="Feedback recorded">
              <p>{submitSuccessMessage}</p>
            </StatusNotice>
          </div>
        ) : null}

        {submitError ? (
          <div data-testid="feedback-submit-error">
            <StatusNotice tone="error" title="Could not submit feedback">
              <p>{submitError}</p>
            </StatusNotice>
          </div>
        ) : null}

        {!normalizedVersionId ? (
          <div data-testid="feedback-version-unavailable">
            <StatusNotice tone="info" title="Feedback unavailable for this item">
              <p>
                Structured feedback requires an active published resource version and is
                currently disabled for this resource.
              </p>
            </StatusNotice>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            <fieldset className="space-y-3" disabled={isSubmitting}>
              <legend className="text-sm font-semibold text-[var(--text-primary)]">
                Select feedback category
              </legend>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {FEEDBACK_CATEGORY_OPTIONS.map((option) => {
                  const isSelected = selectedType === option.value;
                  return (
                    <label
                      key={option.value}
                      data-testid={`feedback-option-${option.value}`}
                      className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--focus-ring)] ${
                        isSelected
                          ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      <input
                        type="radio"
                        name={`feedback-type-${normalizedResourceId}`}
                        value={option.value}
                        checked={isSelected}
                        onChange={() => handleCategoryChange(option.value)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent-primary)]"
                      />
                      <span className="min-w-0 space-y-0.5">
                        <span className="block text-xs font-semibold text-[var(--text-primary)]">
                          {option.label}
                        </span>
                        <span className="block text-[11px] leading-snug text-[var(--text-muted)]">
                          {option.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor={detailsId}
                  className="text-sm font-medium text-[var(--text-primary)]"
                >
                  Additional details (optional)
                </label>
                <span
                  id={detailsCounterId}
                  data-testid="feedback-details-counter"
                  className={`font-mono-tabular text-xs ${
                    detailsCharCount > FEEDBACK_DETAILS_MAX_LENGTH
                      ? 'font-semibold text-[var(--status-error-text)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {detailsCharCount} / {FEEDBACK_DETAILS_MAX_LENGTH} characters
                </span>
              </div>
              <textarea
                id={detailsId}
                rows={3}
                value={detailsText}
                onChange={handleDetailsChange}
                disabled={isSubmitting}
                placeholder="Share specific page numbers, curriculum notes, or file issues (private to editorial reviewers)."
                aria-invalid={detailsValidationError ? true : undefined}
                aria-describedby={
                  [detailsValidationError ? detailsErrorId : null, detailsCounterId]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                className={`min-h-24 w-full rounded-lg border bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                  detailsValidationError
                    ? 'border-[var(--status-error-border)]'
                    : 'border-[var(--border-strong)]'
                }`}
              />
              {detailsValidationError ? (
                <p
                  id={detailsErrorId}
                  role="alert"
                  data-testid="feedback-details-error"
                  className="text-xs font-medium text-[var(--status-error-text)]"
                >
                  {detailsValidationError}
                </p>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">
                  Notes are reviewed privately by content moderators and are not displayed publicly.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-[var(--text-muted)]">
                Applies to this published version only.
              </p>
              <Button
                type="submit"
                variant="primary"
                disabled={isSubmitting}
                data-testid="feedback-submit-button"
              >
                {isSubmitting ? 'Submitting feedback…' : 'Submit Feedback'}
              </Button>
            </div>
          </form>
        )}
      </SurfaceCard>
    </section>
  );
}
