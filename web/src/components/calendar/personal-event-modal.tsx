'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/input-field';
import { StatusNotice } from '@/components/ui/status-notice';
import { parseIsoCalendarDateUtc } from '@/components/calendar/calendar-event-card';
import {
  ApiClientError,
  type CalendarEventItemDto,
  type CalendarEventTypeDto,
  type CreateCalendarEventInput,
  type UpdateCalendarEventInput,
} from '@/lib/api/types';

const TIME_24H_REGEX = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export interface PersonalEventFormErrors {
  title?: string;
  eventTypeId?: string;
  startDate?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  description?: string;
  location?: string;
}

function toInputTimeValue(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  const match = /^([01]\d|2[0-3]):([0-5]\d)/.exec(trimmed);
  return match ? `${match[1]}:${match[2]}` : trimmed;
}

function normalizeTimeToHms(value: string): string {
  const trimmed = value.trim();
  return trimmed.length === 5 ? `${trimmed}:00` : trimmed;
}

export interface PersonalEventModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  initialEvent?: CalendarEventItemDto | null;
  defaultStartDate?: string;
  eventTypes: CalendarEventTypeDto[];
  isSubmitting: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmitCreate: (input: CreateCalendarEventInput) => Promise<void>;
  onSubmitEdit: (eventId: string, input: UpdateCalendarEventInput) => Promise<void>;
}

export function PersonalEventModal({
  isOpen,
  mode,
  initialEvent = null,
  defaultStartDate = '',
  eventTypes,
  isSubmitting,
  serverError,
  onClose,
  onSubmitCreate,
  onSubmitEdit,
}: PersonalEventModalProps) {
  const headingId = useId();
  const titleInputRef = useRef<HTMLInputElement>(null);
  const submitLockRef = useRef(false);

  const [title, setTitle] = useState('');
  const [eventTypeId, setEventTypeId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [allDay, setAllDay] = useState(true);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [fieldErrors, setFieldErrors] = useState<PersonalEventFormErrors>({});

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    submitLockRef.current = false;
    setFieldErrors({});

    if (mode === 'edit' && initialEvent) {
      setTitle(initialEvent.title);
      setEventTypeId(initialEvent.eventTypeId);
      setStartDate(initialEvent.startDate);
      setEndDate(initialEvent.endDate ?? '');
      setAllDay(Boolean(initialEvent.allDay));
      setStartTime(initialEvent.allDay ? '' : toInputTimeValue(initialEvent.startTime));
      setEndTime(initialEvent.allDay ? '' : toInputTimeValue(initialEvent.endTime));
      setLocation(initialEvent.location ?? '');
      setDescription(initialEvent.description ?? '');
    } else {
      setTitle('');
      setEventTypeId(eventTypes[0]?.id ?? '');
      setStartDate(defaultStartDate);
      setEndDate('');
      setAllDay(true);
      setStartTime('');
      setEndTime('');
      setLocation('');
      setDescription('');
    }
  }, [defaultStartDate, eventTypes, initialEvent, isOpen, mode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  useEffect(() => {
    if (isOpen) {
      titleInputRef.current?.focus();
    }
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  const validateForm = (): PersonalEventFormErrors => {
    const errors: PersonalEventFormErrors = {};
    const trimmedTitle = title.trim();
    const trimmedStartDate = startDate.trim();
    const trimmedEndDate = endDate.trim();
    const trimmedStartTime = startTime.trim();
    const trimmedEndTime = endTime.trim();
    const trimmedLocation = location.trim();
    const trimmedDescription = description.trim();

    if (!trimmedTitle) {
      errors.title = 'Enter a title for this calendar event.';
    } else if (trimmedTitle.length > 200) {
      errors.title = 'Title must be 200 characters or fewer.';
    }

    if (!eventTypeId || !eventTypes.some((et) => et.id === eventTypeId)) {
      errors.eventTypeId = 'Select an active event category.';
    }

    const parsedStart = parseIsoCalendarDateUtc(trimmedStartDate);
    if (!parsedStart) {
      errors.startDate = 'Enter a valid start date (YYYY-MM-DD).';
    }

    if (trimmedEndDate) {
      const parsedEnd = parseIsoCalendarDateUtc(trimmedEndDate);
      if (!parsedEnd) {
        errors.endDate = 'Enter a valid end date (YYYY-MM-DD).';
      } else if (parsedStart && trimmedEndDate < trimmedStartDate) {
        errors.endDate = 'End date must be on or after the start date.';
      }
    }

    if (!allDay) {
      if (trimmedStartTime && !TIME_24H_REGEX.test(trimmedStartTime)) {
        errors.startTime = 'Enter a valid 24-hour start time (HH:MM).';
      }
      if (trimmedEndTime && !TIME_24H_REGEX.test(trimmedEndTime)) {
        errors.endTime = 'Enter a valid 24-hour end time (HH:MM).';
      }
      const sameDay = !trimmedEndDate || trimmedEndDate === trimmedStartDate;
      if (
        sameDay &&
        trimmedStartTime &&
        trimmedEndTime &&
        TIME_24H_REGEX.test(trimmedStartTime) &&
        TIME_24H_REGEX.test(trimmedEndTime) &&
        normalizeTimeToHms(trimmedEndTime) < normalizeTimeToHms(trimmedStartTime)
      ) {
        errors.endTime = 'End time cannot precede start time on the same day.';
      }
    }

    if (trimmedLocation.length > 200) {
      errors.location = 'Location must be 200 characters or fewer.';
    }

    if (trimmedDescription.length > 1000) {
      errors.description = 'Description must be 1,000 characters or fewer.';
    }

    return errors;
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting || submitLockRef.current) {
      return;
    }

    const validationErrors = validateForm();
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      return;
    }

    setFieldErrors({});
    submitLockRef.current = true;

    const trimmedTitle = title.trim();
    const trimmedStartDate = startDate.trim();
    const trimmedEndDate = endDate.trim();
    const trimmedLocation = location.trim();
    const trimmedDescription = description.trim();
    const normalizedStartTime = allDay ? null : startTime.trim() || null;
    const normalizedEndTime = allDay ? null : endTime.trim() || null;

    try {
      if (mode === 'edit' && initialEvent) {
        const updatePayload: UpdateCalendarEventInput = {
          title: trimmedTitle,
          eventTypeId,
          startDate: trimmedStartDate,
          endDate: trimmedEndDate ? trimmedEndDate : null,
          allDay,
          startTime: normalizedStartTime,
          endTime: normalizedEndTime,
          location: trimmedLocation ? trimmedLocation : null,
          description: trimmedDescription ? trimmedDescription : null,
        };
        await onSubmitEdit(initialEvent.id, updatePayload);
      } else {
        const createPayload: CreateCalendarEventInput = {
          title: trimmedTitle,
          eventTypeId,
          startDate: trimmedStartDate,
          endDate: trimmedEndDate ? trimmedEndDate : null,
          allDay,
          startTime: normalizedStartTime,
          endTime: normalizedEndTime,
          location: trimmedLocation ? trimmedLocation : null,
          description: trimmedDescription ? trimmedDescription : null,
        };
        await onSubmitCreate(createPayload);
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.details && typeof err.details === 'object') {
        const fieldErrorsObj = (err.details as { fieldErrors?: Record<string, string[]> })
          .fieldErrors;
        if (fieldErrorsObj) {
          setFieldErrors({
            title: fieldErrorsObj.title?.[0],
            eventTypeId: fieldErrorsObj.eventTypeId?.[0],
            startDate: fieldErrorsObj.startDate?.[0],
            endDate: fieldErrorsObj.endDate?.[0],
            startTime: fieldErrorsObj.startTime?.[0],
            endTime: fieldErrorsObj.endTime?.[0],
            location: fieldErrorsObj.location?.[0],
            description: fieldErrorsObj.description?.[0],
          });
        }
      }
    } finally {
      submitLockRef.current = false;
    }
  };

  const hasEventTypes = eventTypes.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        data-testid="personal-event-modal"
        className="w-full max-w-xl rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-lg space-y-5 my-auto"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div className="space-y-1">
            <h2
              id={headingId}
              className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
            >
              {mode === 'edit' ? 'Edit Personal Event' : 'Add Personal Event'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Add term reminders, schemes of work deadlines, assessments, or school milestones.
            </p>
          </div>
          <Button
            variant="ghost"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close event dialog"
          >
            Close
          </Button>
        </div>

        {serverError ? (
          <StatusNotice tone="error" title="Could not save event">
            {serverError}
          </StatusNotice>
        ) : null}

        {!hasEventTypes ? (
          <StatusNotice tone="warn" title="Event categories unavailable">
            Unable to load calendar event types right now. Refresh your calendar before saving an
            event.
          </StatusNotice>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <InputField
            ref={titleInputRef}
            id="personal-event-title"
            label="Event title"
            required
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Grade 7 Schemes of Work Deadline"
            errorMessage={fieldErrors.title}
          />

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="personal-event-type"
              className="text-sm font-medium text-[var(--text-primary)]"
            >
              Event category
            </label>
            <select
              id="personal-event-type"
              value={eventTypeId}
              onChange={(e) => setEventTypeId(e.target.value)}
              aria-invalid={fieldErrors.eventTypeId ? true : undefined}
              className={`min-h-11 w-full rounded-lg border bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                fieldErrors.eventTypeId
                  ? 'border-[var(--status-error-border)]'
                  : 'border-[var(--border-strong)]'
              }`}
            >
              {!hasEventTypes ? (
                <option value="">No event categories available</option>
              ) : null}
              {eventTypes.map((et) => (
                <option key={et.id} value={et.id}>
                  {et.name}
                </option>
              ))}
            </select>
            {fieldErrors.eventTypeId ? (
              <p role="alert" className="text-xs font-medium text-[var(--status-error-text)]">
                Error: {fieldErrors.eventTypeId}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InputField
              id="personal-event-start-date"
              label="Start date"
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              errorMessage={fieldErrors.startDate}
            />
            <InputField
              id="personal-event-end-date"
              label="End date (optional)"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              errorMessage={fieldErrors.endDate}
            />
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-3">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={allDay}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setAllDay(checked);
                  if (checked) {
                    setStartTime('');
                    setEndTime('');
                    setFieldErrors((prev) => ({
                      ...prev,
                      startTime: undefined,
                      endTime: undefined,
                    }));
                  }
                }}
                className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              />
              <span>All-day event</span>
            </label>

            {!allDay ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <InputField
                  id="personal-event-start-time"
                  label="Start time (24h)"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  helperText="Optional 24-hour time (HH:MM)"
                  errorMessage={fieldErrors.startTime}
                />
                <InputField
                  id="personal-event-end-time"
                  label="End time (24h)"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  helperText="Optional 24-hour time (HH:MM)"
                  errorMessage={fieldErrors.endTime}
                />
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">
                All-day events omit specific start and end times.
              </p>
            )}
          </div>

          <InputField
            id="personal-event-location"
            label="Location (optional)"
            maxLength={200}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="e.g. Staffroom or Lab 2"
            errorMessage={fieldErrors.location}
          />

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="personal-event-description"
              className="text-sm font-medium text-[var(--text-primary)]"
            >
              Description (optional)
            </label>
            <textarea
              id="personal-event-description"
              rows={3}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notes, preparation checklist, or class stream reminders..."
              aria-invalid={fieldErrors.description ? true : undefined}
              className={`w-full rounded-lg border bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                fieldErrors.description
                  ? 'border-[var(--status-error-border)]'
                  : 'border-[var(--border-strong)]'
              }`}
            />
            {fieldErrors.description ? (
              <p role="alert" className="text-xs font-medium text-[var(--status-error-text)]">
                Error: {fieldErrors.description}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--border-hairline)] pt-4">
            <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting || !hasEventTypes}>
              {isSubmitting
                ? 'Saving...'
                : mode === 'edit'
                  ? 'Save Changes'
                  : 'Create Event'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
