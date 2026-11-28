import React from 'react';
import type {
  ResourceCommerceSummaryDto,
  ResourceFileItemDto,
} from '@/lib/api/types';
import { DownloadButton } from './download-button';

export interface ResourceFileDownloadListProps {
  resourceId: string;
  qualityLabel: 'STANDARD' | 'VERIFIED' | 'PREMIUM';
  files: ResourceFileItemDto[];
  primaryFile: {
    id: string;
    originalFilename: string;
    fileExtension: string;
    fileType: string;
    mimeType: string;
    fileSizeBytes: number;
  } | null;
  commerce?: ResourceCommerceSummaryDto;
  resourceSlug?: string;
  countryPrefix?: string;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

function formatFileType(type: string): string {
  return type
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function ResourceFileDownloadList({
  resourceId,
  qualityLabel,
  files,
  primaryFile,
  commerce,
  resourceSlug,
  countryPrefix,
}: ResourceFileDownloadListProps) {
  if (!files || files.length === 0) {
    return (
      <div
        data-testid="no-files-notice"
        className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-center text-sm text-[var(--text-muted)]"
      >
        <p>No downloadable files are currently attached to this published version.</p>
      </div>
    );
  }

  return (
    <section aria-labelledby="downloads-heading" className="space-y-4">
      <div className="flex items-center justify-between">
        <h2
          id="downloads-heading"
          className="text-lg font-semibold text-[var(--text-primary)]"
        >
          Resource Files ({files.length})
        </h2>
        <span className="text-xs text-[var(--text-muted)] font-mono-tabular">
          {files.reduce((acc, f) => acc + f.fileSizeBytes, 0) > 0
            ? `Total: ${formatBytes(files.reduce((acc, f) => acc + f.fileSizeBytes, 0))}`
            : null}
        </span>
      </div>

      <ul role="list" className="space-y-3">
        {files.map((file) => {
          const isPrimary = file.isPrimary || (primaryFile && primaryFile.id === file.id);

          return (
            <li
              key={file.id}
              data-testid={`file-row-${file.id}`}
              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border p-4 transition-colors ${
                isPrimary
                  ? 'border-[var(--accent-primary)]/40 bg-[var(--bg-surface)] shadow-xs ring-1 ring-[var(--focus-ring)]/25'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                {/* File Icon Badge */}
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold uppercase ${
                    isPrimary
                      ? 'border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok-text)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-hairline)]'
                  }`}
                  aria-hidden="true"
                >
                  {file.fileExtension || 'FILE'}
                </div>

                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                      {file.originalFilename}
                    </p>
                    {isPrimary ? (
                      <span className="inline-flex items-center rounded-md border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-ok-text)]">
                        Primary Document
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <span>{formatFileType(file.fileType)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{formatBytes(file.fileSizeBytes)}</span>
                  </div>
                </div>
              </div>

              {/* Action Button */}
              <div className="shrink-0 self-end sm:self-center">
                <DownloadButton
                  resourceId={resourceId}
                  fileId={file.id}
                  filename={file.originalFilename}
                  qualityLabel={qualityLabel}
                  commerce={commerce}
                  resourceSlug={resourceSlug}
                  countryPrefix={countryPrefix}
                  isPrimary={Boolean(isPrimary)}
                  label={isPrimary ? 'Download Primary File' : 'Download'}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
