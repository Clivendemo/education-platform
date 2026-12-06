import type { Metadata } from 'next';
import React from 'react';
import {
  LoginForm,
  resolvePostLoginDestination,
} from '@/components/auth/login-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Sign In | ElimuPin',
  description:
    'Sign in to your ElimuPin educator account to access your dashboard, saved resources, and personal term calendar.',
  robots: {
    index: false,
    follow: false,
  },
};

interface LoginPageProps {
  searchParams?: Promise<{ next?: string | string[] }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps = {}) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const rawNext = Array.isArray(resolvedSearchParams?.next)
    ? resolvedSearchParams.next[0]
    : resolvedSearchParams?.next;
  const nextDestination = rawNext ? resolvePostLoginDestination(rawNext) : null;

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
