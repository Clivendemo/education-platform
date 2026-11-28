'use client';

import React, { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

export interface DiscoverySearchBarProps {
  country?: string;
  initialQuery?: string;
  placeholder?: string;
}

export function DiscoverySearchBar({
  country = 'ke',
  initialQuery = '',
  placeholder = 'Search by keyword, grade, subject, examination or title...',
}: DiscoverySearchBarProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [query, setQuery] = useState(initialQuery);

  useEffect(() => {
    setQuery(searchParams.get('q') || '');
  }, [searchParams]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextParams = new URLSearchParams(searchParams.toString());
    const trimmed = query.trim();

    if (trimmed.length > 0) {
      nextParams.set('q', trimmed);
    } else {
      nextParams.delete('q');
    }
    // Always reset page to 1 on a new search
    nextParams.delete('page');

    const qs = nextParams.toString();
    router.push(`/${country}/resources${qs ? `?${qs}` : ''}`);
  };

  const handleClear = () => {
    setQuery('');
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete('q');
    nextParams.delete('page');
    const qs = nextParams.toString();
    router.push(`/${country}/resources${qs ? `?${qs}` : ''}`);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="relative flex w-full items-center gap-2"
      role="search"
      aria-label="Discovery full-text search"
    >
      <div className="relative flex flex-1 items-center">
        <label htmlFor="discovery-search-input" className="sr-only">
          Search Educational Resources
        </label>
        <div className="pointer-events-none absolute left-3.5 flex items-center text-[var(--text-muted)]">
          <svg
            className="h-4 w-4 stroke-current"
            viewBox="0 0 24 24"
            fill="none"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </div>

        <input
          id="discovery-search-input"
          data-testid="discovery-search-input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          className="h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 pr-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        />

        {query.length > 0 ? (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear search input"
            className="absolute right-3 inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
          >
            <svg
              className="h-3.5 w-3.5 stroke-current"
              viewBox="0 0 24 24"
              fill="none"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        ) : null}
      </div>

      <button
        type="submit"
        data-testid="discovery-search-submit"
        className="inline-flex h-11 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-5 text-sm font-semibold text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
      >
        Search
      </button>
    </form>
  );
}
