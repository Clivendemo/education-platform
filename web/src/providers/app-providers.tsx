'use client';

import React from 'react';
import { AuthProvider } from '@/lib/auth/auth-context';
import { SessionCsrfProvider } from './session-csrf-provider';
import { ThemeProvider } from './theme-provider';

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <SessionCsrfProvider>
        <AuthProvider>{children}</AuthProvider>
      </SessionCsrfProvider>
    </ThemeProvider>
  );
}
