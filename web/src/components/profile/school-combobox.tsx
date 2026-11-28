'use client';

import React, { useEffect, useRef, useState } from 'react';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import type { SchoolListItemDto, SchoolSummaryDto } from '@/lib/api/types';

export interface SchoolComboboxProps {
  selectedSchool: SchoolSummaryDto | null;
  schoolId: string | null;
  countyId?: string | null;
  onSelect: (school: SchoolSummaryDto | null) => void;
  apiClient?: BrowserApiClient;
  disabled?: boolean;
}

export function SchoolCombobox({
  selectedSchool,
  schoolId,
  countyId,
  onSelect,
  apiClient = browserApiClient,
  disabled = false,
}: SchoolComboboxProps) {
  const [query, setQuery] = useState(selectedSchool?.name ?? '');
  const [results, setResults] = useState<SchoolListItemDto[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selectedSchool?.name) {
      setQuery(selectedSchool.name);
    } else if (!schoolId) {
      setQuery('');
    }
  }, [selectedSchool?.name, schoolId]);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const trimmed = query.trim();
    const timer = setTimeout(() => {
      setIsSearching(true);
      const searchParams = new URLSearchParams();
      if (trimmed.length > 0) {
        searchParams.set('q', trimmed);
      }
      if (countyId) {
        searchParams.set('countyId', countyId);
      }
      searchParams.set('limit', '10');

      apiClient
        .request<SchoolListItemDto[]>(`/schools?${searchParams.toString()}`, {
          method: 'GET',
        })
        .then((res) => {
          setResults(Array.isArray(res) ? res : []);
        })
        .catch(() => {
          setResults([]);
        })
        .finally(() => {
          setIsSearching(false);
        });
    }, 250);

    return () => clearTimeout(timer);
  }, [apiClient, countyId, isOpen, query]);

  const handleSelectSchool = (item: SchoolListItemDto) => {
    setQuery(item.name);
    setIsOpen(false);
    onSelect({
      id: item.id,
      name: item.name,
      code: item.code,
      schoolType: item.schoolType,
      countyId: item.administrativeArea?.id ?? null,
    });
  };

  const handleClear = () => {
    setQuery('');
    setResults([]);
    setIsOpen(false);
    onSelect(null);
  };

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <div className="flex items-center justify-between">
        <label
          htmlFor="school-search-input"
          className="block text-sm font-medium text-[var(--text-primary)]"
        >
          School / Institution
        </label>
        {schoolId ? (
          <button
            type="button"
            disabled={disabled}
            onClick={handleClear}
            className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
          >
            Clear selection
          </button>
        ) : null}
      </div>

      <input
        id="school-search-input"
        type="text"
        role="combobox"
        aria-expanded={isOpen}
        aria-controls="school-combobox-listbox"
        aria-autocomplete="list"
        disabled={disabled}
        value={query}
        onFocus={() => setIsOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setIsOpen(true);
        }}
        placeholder="Search Kenyan schools by name or NEMIS code..."
        className="h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] disabled:opacity-60"
      />

      {isOpen ? (
        <ul
          id="school-combobox-listbox"
          role="listbox"
          aria-label="Matching schools"
          className="absolute z-30 mt-1 max-h-60 w-full overflow-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-1.5 shadow-lg"
        >
          {isSearching ? (
            <li className="px-3 py-2.5 text-xs text-[var(--text-muted)]">
              Searching schools...
            </li>
          ) : results.length === 0 ? (
            <li className="px-3 py-2.5 text-xs text-[var(--text-muted)]">
              No active schools found matching your query.
            </li>
          ) : (
            results.map((school) => (
              <li key={school.id} role="option" aria-selected={school.id === schoolId}>
                <button
                  type="button"
                  onClick={() => handleSelectSchool(school)}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-[var(--bg-subtle)] cursor-pointer ${
                    school.id === schoolId
                      ? 'bg-[var(--bg-subtle)] font-semibold text-[var(--accent-primary)]'
                      : 'text-[var(--text-primary)]'
                  }`}
                >
                  <span className="truncate">{school.name}</span>
                  <span className="ml-2 shrink-0 text-xs text-[var(--text-muted)]">
                    {school.administrativeArea?.name ?? school.schoolType}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
