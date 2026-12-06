import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => '/dashboard',
  useSearchParams: () => new URLSearchParams(),
}));

import { UserNav } from '@/components/auth/user-nav';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { LearnerDashboardShell } from '@/components/dashboard/learner-dashboard-shell';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { AccountSettingsShell } from '@/components/settings/account-settings-shell';
import { BrowserApiClient } from '@/lib/api/browser-client';
import type {
  AuthenticatedUserProfile,
  NotificationPreferencesDto,
} from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';
import { getAccountRoleDisplay } from '@/lib/auth/role-display';
import { buildSafeAccountSummary } from '@/lib/learner/learner-commerce';
import { ThemeProvider } from '@/providers/theme-provider';

const USER_ID = '11111111-1111-4111-8111-111111111111';

const EMPTY_PROFILE_DATA: AuthenticatedUserProfile['profileData'] = {
  curriculum: 'CBC',
  selfDeclaredGrades: [],
  selfDeclaredSubjects: [],
  tscNumber: null,
  schoolId: null,
  countyId: null,
  subCountyId: null,
  wardId: null,
  bio: null,
};

const COMPLETE_PROFILE_DATA: AuthenticatedUserProfile['profileData'] = {
  curriculum: 'CBC',
  selfDeclaredGrades: ['Grade 7', 'Grade 8'],
  selfDeclaredSubjects: ['Mathematics', 'Integrated Science'],
  tscNumber: 'TSC-554433',
  schoolId: 'school-1',
  countyId: 'county-kiambu',
  subCountyId: 'subcounty-ruiru',
  wardId: null,
  bio: 'Senior STEM facilitator in Kiambu County.',
};

function makeProfileUser(
  overrides: Partial<AuthenticatedUserProfile> = {},
): AuthenticatedUserProfile {
  return {
    id: USER_ID,
    email: 'amina.teacher@elimupin.ke',
    displayName: 'Amina Teacher',
    phone: '+254712345678',
    status: 'ACTIVE',
    roles: ['standard_user'],
    permissions: ['resource.read'],
    savedResourceVersionIds: [],
    school: null,
    profileData: EMPTY_PROFILE_DATA,
    createdAt: '2026-01-15T08:00:00.000Z',
    updatedAt: '2026-02-01T10:00:00.000Z',
    ...overrides,
  };
}

function createDashboardMockApiClient() {
  return {
    request: vi.fn().mockResolvedValue({}),
    requestEnvelope: vi.fn().mockResolvedValue({
      data: [],
      pagination: { page: 1, pageSize: 1, total: 0, hasMore: false },
    }),
    getUserOrders: vi.fn().mockResolvedValue([]),
    getUserEntitlements: vi.fn().mockResolvedValue([]),
    getPersonalCalendar: vi.fn().mockResolvedValue({
      country: 'ke',
      academicYear: '2026',
      items: [],
    }),
    listNotifications: vi.fn().mockResolvedValue({
      items: [],
      pagination: { page: 1, pageSize: 5, total: 0, hasMore: false },
      unreadCount: 0,
    }),
    getRecommendations: vi.fn().mockResolvedValue([]),
    getNotificationPreferences: vi.fn().mockResolvedValue({
      id: 'pref-1',
      userId: USER_ID,
      emailEnabled: true,
      marketingEmailEnabled: false,
      inAppEnabled: true,
      createdAt: '2026-01-15T08:00:00.000Z',
      updatedAt: '2026-02-01T10:00:00.000Z',
    } satisfies NotificationPreferencesDto),
    updateNotificationPreferences: vi.fn(),
  } as unknown as BrowserApiClient;
}

describe('WP-TW1: Workspace Identity, Navigation Terminology & Truthful Role Presentation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('A. Canonical role display helper (getAccountRoleDisplay)', () => {
    it('maps every canonical role slug to its exact Title Case label and precedence', () => {
      expect(getAccountRoleDisplay(['standard_user'])).toEqual({
        primaryLabel: 'Member',
        additionalLabels: [],
        summaryLabel: 'Member',
        hasVerifiedTeacherRole: false,
        hasContributorRole: false,
      });

      expect(getAccountRoleDisplay(['verified_teacher'])).toEqual({
        primaryLabel: 'Verified Teacher',
        additionalLabels: [],
        summaryLabel: 'Verified Teacher',
        hasVerifiedTeacherRole: true,
        hasContributorRole: false,
      });

      expect(getAccountRoleDisplay(['contributor'])).toEqual({
        primaryLabel: 'Approved Contributor',
        additionalLabels: [],
        summaryLabel: 'Approved Contributor',
        hasVerifiedTeacherRole: false,
        hasContributorRole: true,
      });

      expect(getAccountRoleDisplay(['system_admin'])).toEqual({
        primaryLabel: 'System Administrator',
        additionalLabels: [],
        summaryLabel: 'System Administrator',
        hasVerifiedTeacherRole: false,
        hasContributorRole: false,
      });

      expect(getAccountRoleDisplay(['content_manager'])).toEqual({
        primaryLabel: 'Content Manager',
        additionalLabels: [],
        summaryLabel: 'Content Manager',
        hasVerifiedTeacherRole: false,
        hasContributorRole: false,
      });

      expect(getAccountRoleDisplay(['content_reviewer'])).toEqual({
        primaryLabel: 'Content Reviewer',
        additionalLabels: [],
        summaryLabel: 'Content Reviewer',
        hasVerifiedTeacherRole: false,
        hasContributorRole: false,
      });
    });

    it('enforces deterministic precedence regardless of input order and omits baseline Member when elevated roles exist', () => {
      expect(getAccountRoleDisplay(['standard_user', 'verified_teacher'])).toEqual({
        primaryLabel: 'Verified Teacher',
        additionalLabels: [],
        summaryLabel: 'Verified Teacher',
        hasVerifiedTeacherRole: true,
        hasContributorRole: false,
      });

      expect(getAccountRoleDisplay(['standard_user', 'contributor'])).toEqual({
        primaryLabel: 'Approved Contributor',
        additionalLabels: [],
        summaryLabel: 'Approved Contributor',
        hasVerifiedTeacherRole: false,
        hasContributorRole: true,
      });

      const forward = getAccountRoleDisplay(['verified_teacher', 'contributor']);
      const reversed = getAccountRoleDisplay(['contributor', 'verified_teacher']);
      const withStandardAndDuplicates = getAccountRoleDisplay([
        'standard_user',
        'contributor',
        'verified_teacher',
        'verified_teacher',
        'standard_user',
      ]);

      expect(forward).toEqual({
        primaryLabel: 'Verified Teacher',
        additionalLabels: ['Approved Contributor'],
        summaryLabel: 'Verified Teacher · Approved Contributor',
        hasVerifiedTeacherRole: true,
        hasContributorRole: true,
      });
      expect(reversed).toEqual(forward);
      expect(withStandardAndDuplicates).toEqual(forward);
    });

    it('normalizes whitespace and casing for lookup and never leaks unknown or malformed role slugs', () => {
      expect(getAccountRoleDisplay(['  VERIFIED_TEACHER  '])).toEqual({
        primaryLabel: 'Verified Teacher',
        additionalLabels: [],
        summaryLabel: 'Verified Teacher',
        hasVerifiedTeacherRole: true,
        hasContributorRole: false,
      });

      for (const safeFallbackInput of [
        ['internal_flag_v2'],
        ['TEACHER'],
        ['creator'],
        ['secret_staff_override'],
        [],
        null,
        undefined,
        [''],
        ['   '],
      ]) {
        const result = getAccountRoleDisplay(safeFallbackInput);
        expect(result).toEqual({
          primaryLabel: 'Member',
          additionalLabels: [],
          summaryLabel: 'Member',
          hasVerifiedTeacherRole: false,
          hasContributorRole: false,
        });
        expect(result.summaryLabel).not.toMatch(/internal|flag|teacher|creator|staff|educator/i);
      }

      // Unknown role alongside a canonical role must still be ignored cleanly
      const mixed = getAccountRoleDisplay(['internal_flag_v2', 'contributor']);
      expect(mixed).toEqual({
        primaryLabel: 'Approved Contributor',
        additionalLabels: [],
        summaryLabel: 'Approved Contributor',
        hasVerifiedTeacherRole: false,
        hasContributorRole: true,
      });
      expect(mixed.summaryLabel).not.toContain('internal_flag_v2');
      expect(mixed.summaryLabel).not.toContain('internal flag v2');
    });
  });

  describe('B. Navigation & Workspace Terminology across surfaces', () => {
    it('aligns authenticated navigation copy across SiteHeader, SiteFooter (FooterAccountLinks), UserNav, and LearnerDashboardNav while preserving guest gating and min-h-11', async () => {
      const apiClient = createDashboardMockApiClient();

      const { rerender } = render(
        <ThemeProvider>
          <AuthProvider
            key="guest-wp-tw1"
            apiClient={apiClient}
            initialUser={null}
            skipInitialFetch
          >
            <SiteHeader />
            <SiteFooter />
          </AuthProvider>
        </ThemeProvider>,
      );

      // Guest gating: workspace links hidden in footer, header, and mobile drawer
      expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Saved Library' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Teacher Profile' })).not.toBeInTheDocument();

      rerender(
        <ThemeProvider>
          <AuthProvider
            key="authed-wp-tw1"
            apiClient={apiClient}
            initialUser={makeProfileUser({ roles: ['standard_user'] })}
            skipInitialFetch
          >
            <SiteHeader />
            <LearnerDashboardNav activeSection="profile" />
            <SiteFooter />
          </AuthProvider>
        </ThemeProvider>,
      );

      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: /Account menu for Amina Teacher/i }),
        ).toBeInTheDocument();
      });

      // LearnerDashboardNav aria-label and active Teacher Profile tab
      const dashNav = screen.getByRole('navigation', { name: 'Dashboard workspace navigation' });
      const profileTab = within(dashNav).getByRole('link', { name: 'Teacher Profile' });
      expect(profileTab).toHaveAttribute('href', '/dashboard/profile');
      expect(profileTab).toHaveAttribute('aria-current', 'page');
      expect(profileTab.className).toContain('min-h-11');
      expect(within(dashNav).getByRole('link', { name: 'Overview' })).toHaveAttribute(
        'href',
        '/dashboard',
      );

      // FooterAccountLinks terminology & 44px touch targets
      const footer = screen.getByRole('contentinfo');
      const footerDashboard = within(footer).getByRole('link', { name: 'Dashboard' });
      const footerLibrary = within(footer).getByRole('link', { name: 'Saved Library' });
      const footerProfile = within(footer).getByRole('link', { name: 'Teacher Profile' });
      expect(footerDashboard).toHaveAttribute('href', '/dashboard');
      expect(footerLibrary).toHaveAttribute('href', '/dashboard/library');
      expect(footerProfile).toHaveAttribute('href', '/dashboard/profile');
      expect(footerDashboard.className).toContain('min-h-11');
      expect(footerLibrary.className).toContain('min-h-11');

      // Mobile SiteHeader drawer terminology
      await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));
      const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
      expect(within(mobileNav).getByRole('link', { name: 'Dashboard' })).toHaveAttribute(
        'href',
        '/dashboard',
      );
      expect(within(mobileNav).getByRole('link', { name: 'Saved Library' })).toHaveAttribute(
        'href',
        '/dashboard/library',
      );
      expect(within(mobileNav).getByRole('link', { name: 'Teacher Profile' })).toHaveAttribute(
        'href',
        '/dashboard/profile',
      );

      // Desktop UserNav menu terminology
      await userEvent.click(screen.getByRole('button', { name: /Account menu for Amina Teacher/i }));
      const menu = screen.getByRole('menu', { name: 'Account actions' });
      expect(within(menu).getByRole('menuitem', { name: 'Dashboard' })).toHaveAttribute(
        'href',
        '/dashboard',
      );
      expect(within(menu).getByRole('menuitem', { name: 'Saved Library' })).toHaveAttribute(
        'href',
        '/dashboard/library',
      );
      expect(within(menu).getByRole('menuitem', { name: 'Teacher Profile' })).toHaveAttribute(
        'href',
        '/dashboard/profile',
      );

      // Legacy learner terminology removed from navigation
      expect(screen.queryByRole('link', { name: 'Learner Dashboard' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'My Library' })).not.toBeInTheDocument();
    });

    it('updates LearnerDashboardShell header to ElimuPin Workspace, Dashboard heading, preserved greeting, and Teacher Profile CTA', async () => {
      const apiClient = createDashboardMockApiClient();

      render(
        <AuthProvider
          apiClient={apiClient}
          initialUser={makeProfileUser({ roles: ['standard_user'] })}
          skipInitialFetch
        >
          <LearnerDashboardShell apiClient={apiClient} />
        </AuthProvider>,
      );

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
      });

      expect(screen.getByText('ElimuPin Workspace')).toBeInTheDocument();
      expect(screen.getByText('Welcome back, Amina Teacher')).toBeInTheDocument();
      expect(screen.queryByText('Learner Workspace')).not.toBeInTheDocument();

      const profileCta = screen.getByRole('link', { name: 'Teacher Profile' });
      expect(profileCta).toHaveAttribute('href', '/dashboard/profile');
      expect(profileCta.className).toContain('min-h-11');
      expect(screen.queryByRole('link', { name: 'Account Profile' })).not.toBeInTheDocument();
    });
  });

  describe('C. Truthful single-role, multi-role, and unknown-role UI rendering', () => {
    it('renders Verified Teacher · Approved Contributor across UserNav, LearnerDashboardShell, and AccountSettingsShell without CSS case distortion', async () => {
      const apiClient = createDashboardMockApiClient();
      const dualRoleUser = makeProfileUser({
        roles: ['contributor', 'verified_teacher', 'standard_user'],
      });

      render(
        <ThemeProvider>
          <AuthProvider
            apiClient={apiClient}
            initialUser={dualRoleUser}
            skipInitialFetch
          >
            <UserNav />
            <LearnerDashboardShell apiClient={apiClient} />
            <AccountSettingsShell apiClient={apiClient} />
          </AuthProvider>
        </ThemeProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('settings-account-role')).toBeInTheDocument();
      });

      // Open UserNav dropdown
      await userEvent.click(screen.getByRole('button', { name: /Account menu for Amina Teacher/i }));
      const menu = screen.getByRole('menu', { name: 'Account actions' });
      const userNavRole = within(menu).getByText('Verified Teacher · Approved Contributor');
      expect(userNavRole).toBeInTheDocument();
      expect(userNavRole.className).not.toContain('uppercase');
      expect(userNavRole.className).not.toContain('capitalize');

      // LearnerDashboardShell meta
      const dashMeta = screen.getByTestId('dashboard-account-meta');
      expect(dashMeta).toHaveTextContent('Verified Teacher · Approved Contributor');
      expect(dashMeta.innerHTML).not.toContain('capitalize');

      // AccountSettingsShell Account Role card
      expect(screen.getByText('Account Role')).toBeInTheDocument();
      const settingsRole = screen.getByTestId('settings-account-role');
      expect(settingsRole).toHaveTextContent('Verified Teacher · Approved Contributor');
      expect(settingsRole.className).not.toContain('capitalize');
    });

    it('renders Member safely and omits unrecognized internal role slugs across all three UI components', async () => {
      const apiClient = createDashboardMockApiClient();
      const unknownRoleUser = makeProfileUser({
        roles: ['internal_flag_v2', 'TEACHER'],
      });

      const { container } = render(
        <ThemeProvider>
          <AuthProvider
            apiClient={apiClient}
            initialUser={unknownRoleUser}
            skipInitialFetch
          >
            <UserNav />
            <LearnerDashboardShell apiClient={apiClient} />
            <AccountSettingsShell apiClient={apiClient} />
          </AuthProvider>
        </ThemeProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('settings-account-role')).toHaveTextContent('Member');
      });

      await userEvent.click(screen.getByRole('button', { name: /Account menu for Amina Teacher/i }));
      const menu = screen.getByRole('menu', { name: 'Account actions' });
      expect(within(menu).getByText('Member')).toBeInTheDocument();

      expect(screen.getByTestId('dashboard-account-meta')).toHaveTextContent('Member');

      // Unknown raw slugs must never leak anywhere into DOM
      expect(container.textContent).not.toContain('internal_flag_v2');
      expect(container.textContent).not.toContain('internal flag v2');
      expect(container.textContent).not.toContain('TEACHER');
      expect(container.textContent).not.toContain('Verified Teacher');
      expect(container.textContent).not.toContain('Approved Contributor');
    });
  });

  describe('D. Profile-completeness non-escalation integration', () => {
    it('keeps standard_user as Member and never implies Verified Teacher or Approved Contributor even with a complete teacher profile', async () => {
      const completeProfileStandardUser = makeProfileUser({
        roles: ['standard_user'],
        school: {
          id: 'school-1',
          name: 'Alliance High School',
          code: 'AHS001',
          schoolType: 'SECONDARY',
          countyId: 'county-kiambu',
        },
        profileData: COMPLETE_PROFILE_DATA,
      });

      const summary = buildSafeAccountSummary(completeProfileStandardUser, 2);
      expect(summary.primaryRoleLabel).toBe('Member');
      expect(summary.additionalRoleLabels).toEqual([]);
      expect(summary.roleSummaryLabel).toBe('Member');
      expect(summary.gradeCount).toBe(2);
      expect(summary.subjectCount).toBe(2);

      const apiClient = createDashboardMockApiClient();
      render(
        <ThemeProvider>
          <AuthProvider
            apiClient={apiClient}
            initialUser={completeProfileStandardUser}
            skipInitialFetch
          >
            <UserNav />
            <LearnerDashboardShell apiClient={apiClient} />
            <AccountSettingsShell apiClient={apiClient} />
          </AuthProvider>
        </ThemeProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('settings-account-role')).toHaveTextContent('Member');
      });
      await userEvent.click(screen.getByRole('button', { name: /Account menu for Amina Teacher/i }));

      const menu = screen.getByRole('menu', { name: 'Account actions' });
      expect(within(menu).getByText('Member')).toBeInTheDocument();
      expect(screen.getByTestId('dashboard-account-meta')).toHaveTextContent('Member');
      expect(screen.queryByText(/Verified Teacher/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/Approved Contributor/i)).not.toBeInTheDocument();
    });

    it('keeps verified_teacher as Verified Teacher even with an incomplete profile, without implying Approved Contributor', async () => {
      const incompleteProfileVerifiedTeacher = makeProfileUser({
        displayName: null,
        phone: null,
        roles: ['verified_teacher'],
        school: null,
        profileData: EMPTY_PROFILE_DATA,
      });

      const summary = buildSafeAccountSummary(incompleteProfileVerifiedTeacher, 0);
      expect(summary.primaryRoleLabel).toBe('Verified Teacher');
      expect(summary.additionalRoleLabels).toEqual([]);
      expect(summary.roleSummaryLabel).toBe('Verified Teacher');

      const apiClient = createDashboardMockApiClient();
      render(
        <ThemeProvider>
          <AuthProvider
            apiClient={apiClient}
            initialUser={incompleteProfileVerifiedTeacher}
            skipInitialFetch
          >
            <LearnerDashboardShell apiClient={apiClient} />
            <AccountSettingsShell apiClient={apiClient} />
          </AuthProvider>
        </ThemeProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('settings-account-role')).toHaveTextContent('Verified Teacher');
      });
      expect(screen.getByTestId('dashboard-account-meta')).toHaveTextContent('Verified Teacher');
      expect(screen.queryByText(/Approved Contributor/i)).not.toBeInTheDocument();
    });

    it('never labels a complete profile without contributor role as Approved Contributor', async () => {
      const completeProfileVerifiedTeacherOnly = makeProfileUser({
        roles: ['verified_teacher', 'standard_user'],
        school: {
          id: 'school-1',
          name: 'Alliance High School',
          code: 'AHS001',
          schoolType: 'SECONDARY',
          countyId: 'county-kiambu',
        },
        profileData: COMPLETE_PROFILE_DATA,
      });

      const summary = buildSafeAccountSummary(completeProfileVerifiedTeacherOnly, 1);
      expect(summary.roleSummaryLabel).toBe('Verified Teacher');

      const apiClient = createDashboardMockApiClient();
      render(
        <ThemeProvider>
          <AuthProvider
            apiClient={apiClient}
            initialUser={completeProfileVerifiedTeacherOnly}
            skipInitialFetch
          >
            <UserNav />
            <LearnerDashboardShell apiClient={apiClient} />
            <AccountSettingsShell apiClient={apiClient} />
          </AuthProvider>
        </ThemeProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('settings-account-role')).toHaveTextContent('Verified Teacher');
      });
      await userEvent.click(screen.getByRole('button', { name: /Account menu for Amina Teacher/i }));

      expect(screen.getByTestId('dashboard-account-meta')).toHaveTextContent('Verified Teacher');
      expect(screen.queryByText(/Approved Contributor/i)).not.toBeInTheDocument();
    });
  });
});
