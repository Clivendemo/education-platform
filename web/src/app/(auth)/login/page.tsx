'use client';

import { useSearchParams } from 'next/navigation';
import React, { Suspense } from 'react';
import { LoginForm } from '@/components/auth/login-form';
import { validateRedirectDestination } from '@/lib/auth/redirect-validator';

function LoginPageContent() {
  const searchParams = useSearchParams();
  const rawNext = searchParams.get('next');
  const nextDestination = rawNext ? validateRedirectDestination(rawNext) : null;

  return (
    <div className="mx-auto flex w-full max-w-md flex-col justify-center px-4 py-12 sm:py-16">
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-xs sm:p-8">
        <div className="mb-6 space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            ElimuPin Educator Portal
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Sign in to your account
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Access your CBC teacher profile, saved resources, and personal term calendar.
          </p>
        </div>

        <LoginForm nextDestination={nextDestination} />
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-md px-4 py-16">
          <div className="h-96 animate-pulse rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
        </div>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
