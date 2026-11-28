'use client';

import React, { useEffect, useState } from 'react';
import { browserApiClient, type BrowserApiClient } from '@/lib/api/browser-client';
import type { AdministrativeAreaDto } from '@/lib/api/types';

export interface GeographySelection {
  countyId: string | null;
  subCountyId: string | null;
  wardId: string | null;
}

export interface GeographySelectorProps {
  value: GeographySelection;
  onChange: (next: GeographySelection) => void;
  apiClient?: BrowserApiClient;
  disabled?: boolean;
}

export function GeographySelector({
  value,
  onChange,
  apiClient = browserApiClient,
  disabled = false,
}: GeographySelectorProps) {
  const [counties, setCounties] = useState<AdministrativeAreaDto[]>([]);
  const [subCounties, setSubCounties] = useState<AdministrativeAreaDto[]>([]);
  const [wards, setWards] = useState<AdministrativeAreaDto[]>([]);
  const [loadingCounties, setLoadingCounties] = useState(false);
  const [loadingSubCounties, setLoadingSubCounties] = useState(false);
  const [loadingWards, setLoadingWards] = useState(false);

  // Load top-level counties on mount
  useEffect(() => {
    let active = true;
    setLoadingCounties(true);
    apiClient
      .request<AdministrativeAreaDto[]>('/geography/areas?parentId=root&pageSize=100', {
        method: 'GET',
      })
      .then((res) => {
        if (!active) return;
        setCounties(Array.isArray(res) ? res : []);
      })
      .catch(() => {
        if (!active) return;
        setCounties([]);
      })
      .finally(() => {
        if (active) setLoadingCounties(false);
      });

    return () => {
      active = false;
    };
  }, [apiClient]);

  // Load sub-counties when countyId changes
  useEffect(() => {
    if (!value.countyId) {
      setSubCounties([]);
      return;
    }

    let active = true;
    setLoadingSubCounties(true);
    apiClient
      .request<AdministrativeAreaDto[]>(`/geography/children/${value.countyId}`, {
        method: 'GET',
      })
      .then((res) => {
        if (!active) return;
        setSubCounties(Array.isArray(res) ? res : []);
      })
      .catch(() => {
        if (!active) return;
        setSubCounties([]);
      })
      .finally(() => {
        if (active) setLoadingSubCounties(false);
      });

    return () => {
      active = false;
    };
  }, [apiClient, value.countyId]);

  // Load wards when subCountyId changes
  useEffect(() => {
    if (!value.subCountyId) {
      setWards([]);
      return;
    }

    let active = true;
    setLoadingWards(true);
    apiClient
      .request<AdministrativeAreaDto[]>(`/geography/children/${value.subCountyId}`, {
        method: 'GET',
      })
      .then((res) => {
        if (!active) return;
        setWards(Array.isArray(res) ? res : []);
      })
      .catch(() => {
        if (!active) return;
        setWards([]);
      })
      .finally(() => {
        if (active) setLoadingWards(false);
      });

    return () => {
      active = false;
    };
  }, [apiClient, value.subCountyId]);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      {/* County */}
      <div className="space-y-1.5">
        <label
          htmlFor="profile-county"
          className="block text-sm font-medium text-[var(--text-primary)]"
        >
          County
        </label>
        <select
          id="profile-county"
          name="countyId"
          disabled={disabled || loadingCounties}
          value={value.countyId ?? ''}
          onChange={(e) => {
            const nextCountyId = e.target.value || null;
            onChange({
              countyId: nextCountyId,
              subCountyId: null,
              wardId: null,
            });
          }}
          className="h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] disabled:opacity-60"
        >
          <option value="">
            {loadingCounties ? 'Loading counties...' : 'Select county'}
          </option>
          {counties.map((county) => (
            <option key={county.id} value={county.id}>
              {county.name}
            </option>
          ))}
        </select>
      </div>

      {/* Sub-County */}
      <div className="space-y-1.5">
        <label
          htmlFor="profile-sub-county"
          className="block text-sm font-medium text-[var(--text-primary)]"
        >
          Sub-County
        </label>
        <select
          id="profile-sub-county"
          name="subCountyId"
          disabled={disabled || !value.countyId || loadingSubCounties}
          value={value.subCountyId ?? ''}
          onChange={(e) => {
            const nextSubCountyId = e.target.value || null;
            onChange({
              countyId: value.countyId,
              subCountyId: nextSubCountyId,
              wardId: null,
            });
          }}
          className="h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] disabled:opacity-60"
        >
          <option value="">
            {loadingSubCounties
              ? 'Loading sub-counties...'
              : !value.countyId
                ? 'Select county first'
                : 'Select sub-county'}
          </option>
          {subCounties.map((sub) => (
            <option key={sub.id} value={sub.id}>
              {sub.name}
            </option>
          ))}
        </select>
      </div>

      {/* Ward */}
      <div className="space-y-1.5">
        <label
          htmlFor="profile-ward"
          className="block text-sm font-medium text-[var(--text-primary)]"
        >
          Ward
        </label>
        <select
          id="profile-ward"
          name="wardId"
          disabled={disabled || !value.subCountyId || loadingWards}
          value={value.wardId ?? ''}
          onChange={(e) => {
            onChange({
              countyId: value.countyId,
              subCountyId: value.subCountyId,
              wardId: e.target.value || null,
            });
          }}
          className="h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] disabled:opacity-60"
        >
          <option value="">
            {loadingWards
              ? 'Loading wards...'
              : !value.subCountyId
                ? 'Select sub-county first'
                : 'Select ward'}
          </option>
          {wards.map((ward) => (
            <option key={ward.id} value={ward.id}>
              {ward.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
