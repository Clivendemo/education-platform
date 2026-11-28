import React from 'react';
import Link from 'next/link';
import { FooterAccountLinks } from '@/components/auth/user-nav';
import { ElimuPinLogo } from '@/components/brand/elimupin-logo';

export function SiteFooter() {
  return (
    <footer className="mt-10 sm:mt-14 lg:mt-16 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 sm:gap-8 px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          <div className="space-y-3 md:col-span-5">
            <ElimuPinLogo />
            <p className="max-w-md text-sm leading-relaxed text-[var(--text-secondary)]">
              Curriculum-aligned learning infrastructure for Kenyan educators across
              Competency-Based Curriculum (CBC) and 8-4-4 classrooms.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:gap-6 md:col-span-7 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold tracking-wider uppercase text-[var(--text-primary)]">
                Curriculum
              </p>
              <ul className="space-y-0.5 text-xs text-[var(--text-secondary)]">
                <li>
                  <Link
                    href="/ke/resources"
                    className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Explore All Resources
                  </Link>
                </li>
                <li>
                  <a
                    href="/#pillars"
                    className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    8 Content Pillars
                  </a>
                </li>
                <li>
                  <a
                    href="/#trending"
                    className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    CBC &amp; KCSE Materials
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-1">
              <p className="text-xs font-semibold tracking-wider uppercase text-[var(--text-primary)]">
                Notices
              </p>
              <ul className="space-y-0.5 text-xs text-[var(--text-secondary)]">
                <li>
                  <Link
                    href="/ke/updates"
                    className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Education Updates
                  </Link>
                </li>
                <li>
                  <Link
                    href="/ke/calendar"
                    className="inline-flex min-h-11 items-center rounded-xs transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    Academic Calendar
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold tracking-wider uppercase text-[var(--text-primary)]">
                Account
              </p>
              <FooterAccountLinks />
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold tracking-wider uppercase text-[var(--text-primary)]">
                Standards
              </p>
              <ul className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                <li>Kenya Baseline (KE)</li>
                <li>Commercial-Safe Media</li>
              </ul>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-hairline)] pt-6 text-xs text-[var(--text-muted)]">
          <span>Kenya National Curriculum Platform</span>
          <span className="font-mono-tabular">&copy; 2026 ElimuPin</span>
        </div>
      </div>
    </footer>
  );
}
