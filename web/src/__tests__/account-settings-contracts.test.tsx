import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AccountSettingsPage from '@/app/(dashboard)/dashboard/settings/page';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { TeacherProfileShell } from '@/components/profile/teacher-profile-shell';
import { AccountSettingsShell } from '@/components/settings/account-settings-shell';
import { BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type NotificationPreferencesDto,
} from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';
import { ThemeProvider } from '@/providers/theme-provider';

const { mockPush, mockReplace, mockRefresh, mockRedirect, mockGetServerAuthenticatedUser } =
  vi.hoisted(() => ({
    mockPush: vi.fn(),
    mockReplace: vi.fn(),
    mockRefresh: vi.fn(),
    mockRedirect: vi.fn((url: string) => {
      throw new Error(`NEXT_REDIRECT:${url}`);
    }),
    mockGetServerAuthenticatedUser: vi.fn(),
  }));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: vi.fn(),
    getAll: vi.fn(() => []),
  })),
}));
vi.mock('@/lib/auth/server-auth', () => ({
  getServerAuthenticatedUser: mockGetServerAuthenticatedUser,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    refresh: mockRefresh,
  }),
  usePathname: () => '/dashboard/settings',
  useSearchParams: () => new URLSearchParams(),
  redirect: mockRedirect,
}));

const emptyProfileData = {
  curriculum: 'CBC' as const,
  selfDeclaredGrades: [],
  selfDeclaredSubjects: [],
  tscNumber: null,
  schoolId: null,
  countyId: null,
  subCountyId: null,
  wardId: null,
  bio: null,
};

const sampleUserA: AuthenticatedUserProfile = {
  id: 'user-a-11111111-1111-4111-8111-111111111111',
  email: 'wanjiku@elimupin.ke',
  displayName: 'Wanjiku Kamau',
  phone: '+254712345678',
  status: 'ACTIVE',
  roles: ['standard_user'],
  permissions: ['resources:download'],
  school: null,
  profileData: emptyProfileData,
  createdAt: '2026-01-15T08:00:00.000Z',
  updatedAt: '2026-02-01T10:00:00.000Z',
};

const sampleUserB: AuthenticatedUserProfile = {
  id: 'user-b-22222222-2222-4222-8222-222222222222',
  email: 'otieno@elimupin.ke',
  displayName: null,
  phone: null,
  status: 'ACTIVE',
  roles: ['creator'],
  permissions: ['resources:download'],
  school: null,
  profileData: emptyProfileData,
  createdAt: '2026-03-10T09:00:00.000Z',
  updatedAt: '2026-03-10T09:00:00.000Z',
};

const samplePrefsA: NotificationPreferencesDto = {
  id: 'pref-a-1',
  userId: sampleUserA.id,
  emailEnabled: true,
  marketingEmailEnabled: false,
  inAppEnabled: true,
  createdAt: '2026-01-15T08:00:00.000Z',
  updatedAt: '2026-02-01T10:00:00.000Z',
};

const samplePrefsB: NotificationPreferencesDto = {
  id: 'pref-b-1',
  userId: sampleUserB.id,
  emailEnabled: false,
  marketingEmailEnabled: true,
  inAppEnabled: false,
  createdAt: '2026-03-10T09:00:00.000Z',
  updatedAt: '2026-03-10T09:00:00.000Z',
};

function createShellApiClient(overrides?: {
  getNotificationPreferences?: (signal?: AbortSignal) => Promise<NotificationPreferencesDto>;
  updateNotificationPreferences?: (
    input: {
      emailEnabled?: boolean;
      marketingEmailEnabled?: boolean;
      inAppEnabled?: boolean;
    },
    signal?: AbortSignal,
  ) => Promise<NotificationPreferencesDto>;
}) {
  return {
    getNotificationPreferences:
      overrides?.getNotificationPreferences ?? vi.fn().mockResolvedValue(samplePrefsA),
    updateNotificationPreferences:
      overrides?.updateNotificationPreferences ??
      vi.fn().mockImplementation(async (input) => ({
        ...samplePrefsA,
        ...input,
        updatedAt: '2026-03-20T12:00:00.000Z',
      })),
  };
}

describe('Account Settings Track 1 Contracts (/dashboard/settings)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('1. gates /dashboard/settings server-side for unauthenticated visitors and redirects to /login?next=%2Fdashboard%2Fsettings', async () => {
    mockGetServerAuthenticatedUser.mockResolvedValueOnce(null);

    await expect(AccountSettingsPage()).rejects.toThrow(
      'NEXT_REDIRECT:/login?next=%2Fdashboard%2Fsettings',
    );
    expect(mockRedirect).toHaveBeenCalledWith('/login?next=%2Fdashboard%2Fsettings');
    expect(screen.queryByTestId('account-settings-shell')).not.toBeInTheDocument();
  });

  it('2. renders read-only account identity fields honestly without fabricated verification badges', async () => {
    const authClient = {
      request: vi.fn().mockResolvedValue({ user: sampleUserA }),
    } as unknown as BrowserApiClient;
    const settingsClient = createShellApiClient();

    const { rerender } = render(
      <AuthProvider
        key="identity-a"
        apiClient={authClient}
        initialUser={sampleUserA}
        skipInitialFetch
      >
        <AccountSettingsShell apiClient={settingsClient} />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('settings-account-email')).toHaveTextContent(
        'wanjiku@elimupin.ke',
      );
    });

    expect(screen.getByTestId('settings-account-display-name')).toHaveTextContent(
      'Wanjiku Kamau',
    );
    expect(screen.getByTestId('settings-account-phone')).toHaveTextContent('+254712345678');
    expect(screen.getByTestId('settings-account-status')).toHaveTextContent('ACTIVE');
    expect(screen.getByTestId('settings-account-role')).toHaveTextContent('Member');
    expect(screen.getByTestId('settings-account-created-at')).toHaveTextContent('15 Jan 2026');

    expect(
      screen.getByText(/Primary email addresses cannot currently be changed/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/email verified/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/phone verified/i)).not.toBeInTheDocument();

    const profileLinks = screen
      .getAllByRole('link', { name: /Teacher Profile|Update educator profile/i });
    expect(profileLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of profileLinks) {
      expect(link).toHaveAttribute('href', '/dashboard/profile');
    }

    // Re-render with user lacking phone & displayName -> omits phone card cleanly
    const settingsClientB = createShellApiClient({
      getNotificationPreferences: vi.fn().mockResolvedValue(samplePrefsB),
    });
    rerender(
      <AuthProvider
        key="identity-b"
        apiClient={authClient}
        initialUser={sampleUserB}
        skipInitialFetch
      >
        <AccountSettingsShell apiClient={settingsClientB} />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('settings-account-email')).toHaveTextContent(
        'otieno@elimupin.ke',
      );
    });
    expect(screen.getByTestId('settings-account-display-name')).toHaveTextContent('Not set');
    expect(screen.queryByTestId('settings-account-phone')).not.toBeInTheDocument();
  });

  it('3. validates password length constraints (missing current, < 8 chars, > 128 chars) without calling API', async () => {
    const requestMock = vi.fn();
    const authClient = { request: requestMock } as unknown as BrowserApiClient;
    const settingsClient = createShellApiClient();

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <AccountSettingsShell apiClient={settingsClient} />
      </AuthProvider>,
    );

    const submitBtn = screen.getByRole('button', { name: 'Update Password' });

    // Missing current password
    await userEvent.click(submitBtn);
    expect(screen.getByTestId('password-change-error')).toHaveTextContent(
      /Please enter your current password/i,
    );

    // Too short (< 8 characters)
    await userEvent.type(screen.getByLabelText('Current password'), 'OldPassword123!');
    await userEvent.type(screen.getByLabelText('New password'), 'Short1!');
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'Short1!');
    await userEvent.click(submitBtn);

    expect(screen.getByTestId('password-change-error')).toHaveTextContent(
      /at least 8 characters/i,
    );

    // Too long (> 128 characters)
    const overMax = 'A'.repeat(129);
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: overMax },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: overMax },
    });
    await userEvent.click(submitBtn);

    expect(screen.getByTestId('password-change-error')).toHaveTextContent(
      /must not exceed 128 characters/i,
    );
    expect(requestMock).not.toHaveBeenCalled();
  });

  it('4. prevents submission when new password and confirmation do not match', async () => {
    const requestMock = vi.fn();
    const authClient = { request: requestMock } as unknown as BrowserApiClient;
    const settingsClient = createShellApiClient();

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <AccountSettingsShell apiClient={settingsClient} />
      </AuthProvider>,
    );

    await userEvent.type(screen.getByLabelText('Current password'), 'OldPassword123!');
    await userEvent.type(screen.getByLabelText('New password'), 'NewSecurePass123!');
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'DifferentPass123!');
    await userEvent.click(screen.getByRole('button', { name: 'Update Password' }));

    expect(screen.getByTestId('password-change-error')).toHaveTextContent(
      /do not match/i,
    );
    expect(requestMock).not.toHaveBeenCalled();
  });

  it('5. submits POST /auth/change-password, refreshes current user, clears fields, and reports revocation of other sessions', async () => {
    const requestMock = vi.fn().mockImplementation(async (path: string) => {
      if (path === '/auth/change-password') {
        return {
          success: true,
          session: { expiresAt: '2026-04-01T00:00:00.000Z' },
        };
      }
      if (path === '/auth/me') {
        return { user: sampleUserA };
      }
      return {};
    });
    const authClient = { request: requestMock } as unknown as BrowserApiClient;
    const settingsClient = createShellApiClient();

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <AccountSettingsShell apiClient={settingsClient} />
      </AuthProvider>,
    );

    const currentInput = screen.getByLabelText('Current password') as HTMLInputElement;
    const newInput = screen.getByLabelText('New password') as HTMLInputElement;
    const confirmInput = screen.getByLabelText('Confirm new password') as HTMLInputElement;

    await userEvent.type(currentInput, 'OldPassword123!');
    await userEvent.type(newInput, 'FreshPassword987!');
    await userEvent.type(confirmInput, 'FreshPassword987!');
    await userEvent.click(screen.getByRole('button', { name: 'Update Password' }));

    await waitFor(() => {
      expect(requestMock).toHaveBeenCalledWith(
        '/auth/change-password',
        expect.objectContaining({
          method: 'POST',
          body: {
            currentPassword: 'OldPassword123!',
            newPassword: 'FreshPassword987!',
          },
        }),
      );
      expect(requestMock).toHaveBeenCalledWith(
        '/auth/me',
        expect.objectContaining({ method: 'GET' }),
      );
    });

    expect(screen.getByTestId('password-change-success')).toHaveTextContent(
      /other active sessions and devices have been signed out/i,
    );
    expect(currentInput.value).toBe('');
    expect(newInput.value).toBe('');
    expect(confirmInput.value).toBe('');
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('6. displays wrong current password error for 401 INVALID_CREDENTIALS without treating session as expired', async () => {
    const requestMock = vi.fn().mockRejectedValue(
      new ApiClientError({
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Current password is incorrect.',
      }),
    );
    const authClient = { request: requestMock } as unknown as BrowserApiClient;
    const settingsClient = createShellApiClient();

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <AccountSettingsShell apiClient={settingsClient} />
      </AuthProvider>,
    );

    await userEvent.type(screen.getByLabelText('Current password'), 'WrongPassword!');
    await userEvent.type(screen.getByLabelText('New password'), 'FreshPassword987!');
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'FreshPassword987!');
    await userEvent.click(screen.getByRole('button', { name: 'Update Password' }));

    await waitFor(() => {
      expect(screen.getByTestId('password-change-error')).toHaveTextContent(
        /current password is incorrect/i,
      );
    });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('7. surfaces 400 PASSWORD_UNCHANGED error clearly', async () => {
    const requestMock = vi.fn().mockRejectedValue(
      new ApiClientError({
        status: 400,
        code: 'PASSWORD_UNCHANGED',
        message: 'New password must differ from current password.',
      }),
    );
    const authClient = { request: requestMock } as unknown as BrowserApiClient;
    const settingsClient = createShellApiClient();

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <AccountSettingsShell apiClient={settingsClient} />
      </AuthProvider>,
    );

    await userEvent.type(screen.getByLabelText('Current password'), 'SamePassword123!');
    await userEvent.type(screen.getByLabelText('New password'), 'SamePassword123!');
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'SamePassword123!');
    await userEvent.click(screen.getByRole('button', { name: 'Update Password' }));

    await waitFor(() => {
      expect(screen.getByTestId('password-change-error')).toHaveTextContent(
        /must differ from your current password/i,
      );
    });
  });

  it('8. surfaces 429 RATE_LIMITED error cleanly on password change', async () => {
    const requestMock = vi.fn().mockRejectedValue(
      new ApiClientError({
        status: 429,
        code: 'RATE_LIMITED',
        message: 'Rate limit exceeded.',
      }),
    );
    const authClient = { request: requestMock } as unknown as BrowserApiClient;
    const settingsClient = createShellApiClient();

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <AccountSettingsShell apiClient={settingsClient} />
      </AuthProvider>,
    );

    await userEvent.type(screen.getByLabelText('Current password'), 'OldPassword123!');
    await userEvent.type(screen.getByLabelText('New password'), 'FreshPassword987!');
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'FreshPassword987!');
    await userEvent.click(screen.getByRole('button', { name: 'Update Password' }));

    await waitFor(() => {
      expect(screen.getByTestId('password-change-error')).toHaveTextContent(
        /Too many password change attempts/i,
      );
    });
  });

  it('9. loads notification preferences without fabricated defaults and supports unavailable retry', async () => {
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;
    let rejectFirst!: (err: unknown) => void;
    const firstPromise = new Promise<NotificationPreferencesDto>((_, reject) => {
      rejectFirst = reject;
    });

    const getPrefsMock = vi
      .fn()
      .mockReturnValueOnce(firstPromise)
      .mockResolvedValueOnce(samplePrefsA);
    const settingsClient = createShellApiClient({
      getNotificationPreferences: getPrefsMock,
    });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <AccountSettingsShell apiClient={settingsClient} />
      </AuthProvider>,
    );

    // Loading skeleton shown; switches are not rendered with assumed defaults yet
    expect(screen.getByTestId('notification-preferences-loading')).toBeInTheDocument();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);

    // Initial GET fails -> explicit unavailable state with Retry button
    rejectFirst(
      new ApiClientError({
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Preferences service temporarily unavailable.',
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId('notification-preferences-unavailable')).toHaveTextContent(
        /temporarily unavailable/i,
      );
    });

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      const switches = screen.getAllByRole('switch');
      expect(switches).toHaveLength(3);
      expect(switches[0]).toHaveAttribute('aria-checked', 'true');
      expect(switches[1]).toHaveAttribute('aria-checked', 'false');
      expect(switches[2]).toHaveAttribute('aria-checked', 'true');
    });
  });

  it('10. updates notification preferences via PATCH /me/notification-preferences with min-h-11 touch targets and policy disclosure', async () => {
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;
    const updatePrefsMock = vi.fn().mockResolvedValue({
      ...samplePrefsA,
      emailEnabled: false,
      marketingEmailEnabled: true,
      inAppEnabled: true,
    });
    const settingsClient = createShellApiClient({
      updateNotificationPreferences: updatePrefsMock,
    });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <AccountSettingsShell apiClient={settingsClient} />
      </AuthProvider>,
    );

    const switches = await screen.findAllByRole('switch');
    for (const sw of switches) {
      expect(sw.className).toContain('min-h-11');
    }
    const saveBtn = screen.getByRole('button', { name: 'Save Preferences' });
    expect(saveBtn.className).toContain('min-h-11');

    expect(
      screen.getByText(/Transactional receipts.*and account security alerts remain enabled/i),
    ).toBeInTheDocument();

    // Toggle first two switches and save
    await userEvent.click(switches[0]);
    await userEvent.click(switches[1]);
    await userEvent.click(saveBtn);

    await waitFor(() => {
      expect(updatePrefsMock).toHaveBeenCalledWith(
        {
          emailEnabled: false,
          marketingEmailEnabled: true,
          inAppEnabled: true,
        },
        expect.any(AbortSignal),
      );
    });

    expect(screen.getByTestId('notification-preferences-saved')).toHaveTextContent(
      /Notification preferences saved/i,
    );
    expect(switches[0]).toHaveAttribute('aria-checked', 'false');
    expect(switches[1]).toHaveAttribute('aria-checked', 'true');
  });

  it('11. reverts unsaved switch toggles to last confirmed server state when PATCH fails', async () => {
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;
    const updatePrefsMock = vi.fn().mockRejectedValue(
      new ApiClientError({
        status: 500,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Could not save notification preferences.',
      }),
    );
    const settingsClient = createShellApiClient({
      updateNotificationPreferences: updatePrefsMock,
    });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <AccountSettingsShell apiClient={settingsClient} />
      </AuthProvider>,
    );

    const switches = await screen.findAllByRole('switch');
    expect(switches[0]).toHaveAttribute('aria-checked', 'true');
    expect(switches[1]).toHaveAttribute('aria-checked', 'false');

    // Modify draft state
    await userEvent.click(switches[0]);
    await userEvent.click(switches[1]);
    expect(switches[0]).toHaveAttribute('aria-checked', 'false');
    expect(switches[1]).toHaveAttribute('aria-checked', 'true');

    await userEvent.click(screen.getByRole('button', { name: 'Save Preferences' }));

    await waitFor(() => {
      expect(screen.getByTestId('notification-preferences-error')).toHaveTextContent(
        /Could not save notification preferences/i,
      );
    });

    // Switches reverted to persisted server state; no saved banner shown
    expect(screen.queryByTestId('notification-preferences-saved')).not.toBeInTheDocument();
    expect(switches[0]).toHaveAttribute('aria-checked', 'true');
    expect(switches[1]).toHaveAttribute('aria-checked', 'false');
  });

  it('12. signs out current browser session cleanly using useAuth().logout() and redirects to /login', async () => {
    const requestMock = vi.fn().mockResolvedValue({});
    const authClient = { request: requestMock } as unknown as BrowserApiClient;
    const settingsClient = createShellApiClient();

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <AccountSettingsShell apiClient={settingsClient} />
      </AuthProvider>,
    );

    expect(
      screen.getByText(/Sign out of ElimuPin on this browser only/i),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Sign Out' }));

    await waitFor(() => {
      expect(requestMock).toHaveBeenCalledWith(
        '/auth/logout',
        expect.objectContaining({ method: 'POST' }),
      );
      expect(mockReplace).toHaveBeenCalledWith('/login');
      expect(mockRefresh).toHaveBeenCalled();
    });
  });

  it('13. integrates Account Settings navigation across authenticated surfaces and hides it from guests', async () => {
    const authClient = { request: vi.fn() } as unknown as BrowserApiClient;

    // Guest header & footer must NOT expose settings links
    const { rerender } = render(
      <ThemeProvider>
        <AuthProvider
          key="guest-nav"
          apiClient={authClient}
          initialUser={null}
          skipInitialFetch
        >
          <SiteHeader />
          <SiteFooter />
        </AuthProvider>
      </ThemeProvider>,
    );

    expect(screen.queryByRole('link', { name: /Account Settings/i })).not.toBeInTheDocument();

    // Authenticated header, UserNav dropdown, mobile drawer, footer, LearnerDashboardNav, TeacherProfileShell
    rerender(
      <ThemeProvider>
        <AuthProvider
          key="authed-nav"
          apiClient={authClient}
          initialUser={sampleUserA}
          skipInitialFetch
        >
          <SiteHeader />
          <LearnerDashboardNav activeSection="settings" />
          <TeacherProfileShell user={sampleUserA} />
          <SiteFooter />
        </AuthProvider>
      </ThemeProvider>,
    );

    const dashNav = screen.getByTestId('learner-dashboard-nav');
    const dashSettingsLink = within(dashNav).getByRole('link', { name: 'Settings' });
    expect(dashSettingsLink).toHaveAttribute('href', '/dashboard/settings');
    expect(dashSettingsLink).toHaveAttribute('aria-current', 'page');

    // UserNav menuitem
    await userEvent.click(
      screen.getByRole('button', { name: /Account menu for Wanjiku Kamau/i }),
    );
    const menu = screen.getByRole('menu', { name: 'Account actions' });
    expect(within(menu).getByRole('menuitem', { name: 'Account Settings' })).toHaveAttribute(
      'href',
      '/dashboard/settings',
    );

    // Mobile drawer
    await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));
    const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    expect(
      within(mobileNav).getByRole('link', { name: 'Account Settings' }),
    ).toHaveAttribute('href', '/dashboard/settings');

    // Footer + TeacherProfileShell
    const footerAndProfileSettingsLinks = screen.getAllByRole('link', {
      name: 'Account Settings',
    });
    expect(footerAndProfileSettingsLinks.length).toBeGreaterThanOrEqual(3);
    for (const link of footerAndProfileSettingsLinks) {
      expect(link).toHaveAttribute('href', '/dashboard/settings');
    }
  });

  it('14. prevents stale user preference responses from overwriting a switched account and handles 401 session expiry cleanly', async () => {
    const authRequestMock = vi.fn().mockImplementation(async (path: string) => {
      if (path === '/auth/login') {
        return { user: sampleUserB };
      }
      if (path === '/auth/me') {
        return { user: sampleUserB };
      }
      if (path === '/calendar/session/transfer') {
        return { transferredCalendarId: 'cal-1', eventCount: 0 };
      }
      return {};
    });
    const authClient = { request: authRequestMock } as unknown as BrowserApiClient;

    let resolveUserAPrefs!: (prefs: NotificationPreferencesDto) => void;
    const deferredUserAPrefs = new Promise<NotificationPreferencesDto>((resolve) => {
      resolveUserAPrefs = resolve;
    });

    const getPrefsMock = vi
      .fn()
      .mockReturnValueOnce(deferredUserAPrefs)
      .mockResolvedValueOnce(samplePrefsB);
    const settingsClient = createShellApiClient({
      getNotificationPreferences: getPrefsMock,
    });

    const { useAuth } = await import('@/lib/auth/auth-context');
    function SwitchAccountHarness() {
      const { login } = useAuth();
      return (
        <>
          <button
            type="button"
            onClick={() => void login({ email: sampleUserB.email, password: 'Password123!' })}
          >
            Switch To User B
          </button>
          <AccountSettingsShell apiClient={settingsClient} />
        </>
      );
    }

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <SwitchAccountHarness />
      </AuthProvider>,
    );

    // Confirm User A preference request is still pending
    expect(screen.getByTestId('notification-preferences-loading')).toBeInTheDocument();

    // Switch authenticated user to User B in-place before User A's preference request settles
    await userEvent.click(screen.getByRole('button', { name: 'Switch To User B' }));

    // Wait for User B's switches to load
    const userBSwitches = await screen.findAllByRole('switch');
    expect(userBSwitches[0]).toHaveAttribute('aria-checked', 'false');
    expect(userBSwitches[1]).toHaveAttribute('aria-checked', 'true');
    expect(userBSwitches[2]).toHaveAttribute('aria-checked', 'false');

    // Late resolution of User A's preference payload must NOT overwrite User B
    resolveUserAPrefs(samplePrefsA);
    await waitFor(() => {
      const currentSwitches = screen.getAllByRole('switch');
      expect(currentSwitches[0]).toHaveAttribute('aria-checked', 'false');
      expect(currentSwitches[1]).toHaveAttribute('aria-checked', 'true');
      expect(currentSwitches[2]).toHaveAttribute('aria-checked', 'false');
    });

    // Now simulate 401 UNAUTHENTICATED on preference load for a fresh user session -> triggers single redirect
    const unauthSettingsClient = createShellApiClient({
      getNotificationPreferences: vi.fn().mockRejectedValue(
        new ApiClientError({
          status: 401,
          code: 'UNAUTHENTICATED',
          message: 'Session expired.',
        }),
      ),
    });

    render(
      <AuthProvider apiClient={authClient} initialUser={sampleUserA} skipInitialFetch>
        <AccountSettingsShell apiClient={unauthSettingsClient} />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/login?next=%2Fdashboard%2Fsettings');
      expect(mockReplace).toHaveBeenCalledTimes(1);
    });
  });
});
