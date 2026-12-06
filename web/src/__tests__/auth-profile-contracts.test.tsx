import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DEFAULT_REDIRECT_FALLBACK,
  validateRedirectDestination,
} from '@/lib/auth/redirect-validator';
import { AuthProvider, useAuth } from '@/lib/auth/auth-context';
import { RegisterForm } from '@/components/auth/register-form';
import { BrowserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type AuthenticatedUserProfile,
  type CatalogueResourceDetailDto,
  type CatalogueResourceItemDto,
} from '@/lib/api/types';
import { TeacherProfileForm } from '@/components/profile/teacher-profile-form';
import { TeacherProfileShell } from '@/components/profile/teacher-profile-shell';
import { GeographySelector } from '@/components/profile/geography-selector';
import { SchoolCombobox } from '@/components/profile/school-combobox';
import { SiteHeader } from '@/components/layout/site-header';
import { SiteFooter } from '@/components/layout/site-footer';
import { DiscoveryResourceCard } from '@/components/discovery/discovery-resource-card';
import { ResourceDetailShell } from '@/components/resource-detail/resource-detail-shell';
import { ThemeProvider } from '@/providers/theme-provider';
import { resolveSecurityHeaders } from '../../next.config';

const mockNavPush = vi.fn();
const mockNavReplace = vi.fn();
const mockNavRefresh = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockNavPush,
    replace: mockNavReplace,
    refresh: mockNavRefresh,
  }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}));

const sampleTeacherUser: AuthenticatedUserProfile = {
  id: 'u-11111111-1111-4111-8111-111111111111',
  email: 'wanjiku@elimupin.ke',
  displayName: 'Wanjiku Kamau',
  phone: '+254712345678',
  status: 'ACTIVE',
  roles: ['standard_user'],
  permissions: ['resources:download', 'calendar:manage'],
  school: {
    id: 'sch-1',
    name: 'Alliance High School',
    code: 'AHS001',
    schoolType: 'SECONDARY',
    countyId: 'cnty-1',
  },
  profileData: {
    curriculum: 'CBC',
    selfDeclaredGrades: ['Grade 7'],
    selfDeclaredSubjects: ['Mathematics'],
    tscNumber: 'TSC-100200',
    schoolId: 'sch-1',
    countyId: 'cnty-1',
    subCountyId: null,
    wardId: null,
    bio: 'Junior school maths educator.',
    title: 'Senior Teacher',
    specialization: 'junior_secondary',
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('Phase 5 Redirect Security: validateRedirectDestination()', () => {
  it.each([
    // Preserved legitimate targets
    ['/resources?q=100%25', '/resources?q=100%25'],
    ['/resources?q=a%26b', '/resources?q=a%26b'],
    ['/resources?q=%2F', '/resources?q=%2F'],
    ['/resources?q=math%20test#top', '/resources?q=math%20test#top'],
    ['/resources?q=%E2%80%94', '/resources?q=%E2%80%94'],
    ['/resources?q=%E2%80%8B', '/resources?q=%E2%80%8B'],
    ['/dashboard/profile', '/dashboard/profile'],

    // Encoded control characters across path, query, and fragment -> rejected
    ['/resources?q=test%0d%0aSet-Cookie:evil', '/dashboard/profile'],
    ['/resources?q=test%0D%0A', '/dashboard/profile'],
    ['/resources?q=null%00byte', '/dashboard/profile'],
    ['/resources?q=esc%1Fbyte', '/dashboard/profile'],
    ['/resources#sec%7f', '/dashboard/profile'],
    ['/resources#sec%7F', '/dashboard/profile'],
    ['/resources?q=c1%C2%80ctrl', '/dashboard/profile'],
    ['/resources?q=c1%C2%9Fctrl', '/dashboard/profile'],
    ['/resources?q=c1%c2%80ctrl', '/dashboard/profile'],
    ['/dashboard%00/steal', '/dashboard/profile'],

    // Dot-segment normalization traversal bypasses -> rejected
    ['/%2e%2e//evil.com', '/dashboard/profile'],
    ['/%2E%2E//evil.com', '/dashboard/profile'],
    ['/a/..//evil.com', '/dashboard/profile'],
    ['/..//evil.com', '/dashboard/profile'],
    ['/a/../\\evil.com', '/dashboard/profile'],
    ['/a/..%5cevil.com', '/dashboard/profile'],

    // Literal control characters -> rejected before trimming
    ['\t/dashboard/profile', '/dashboard/profile'],
    ['/dashboard/profile\n', '/dashboard/profile'],

    // Malformed percent encoding in path -> rejected
    ['/path%2', '/dashboard/profile'],
    ['/path%zz', '/dashboard/profile'],

    // Backslash & multi-encoded backslash -> rejected
    ['/\\evil.com', '/dashboard/profile'],
    ['\\\\evil.com', '/dashboard/profile'],
    ['/%5cevil.com', '/dashboard/profile'],
    ['/%5Cevil.com', '/dashboard/profile'],
    ['/%255cevil.com', '/dashboard/profile'],
    ['/%255Cevil.com', '/dashboard/profile'],
    ['/%25255cevil.com', '/dashboard/profile'],
    ['/%25255Cevil.com', '/dashboard/profile'],

    // Protocol-relative & multiply-encoded protocol-relative -> rejected
    ['//evil.com/phish', '/dashboard/profile'],
    ['%2f%2fevil.com', '/dashboard/profile'],
    ['%2F%2Fevil.com', '/dashboard/profile'],
    ['%252f%252fevil.com', '/dashboard/profile'],
    ['%252F%252Fevil.com', '/dashboard/profile'],
    ['%25252f%25252fevil.com', '/dashboard/profile'],
    ['%2525252f%2525252fevil.com', '/dashboard/profile'],
    ['/%2fevil.com', '/dashboard/profile'],
    ['/%252fevil.com', '/dashboard/profile'],
    ['/%25252fevil.com', '/dashboard/profile'],
    ['/%2525252fevil.com', '/dashboard/profile'],

    // Scheme / external absolute URLs -> rejected
    ['javascript:alert(1)', '/dashboard/profile'],
    ['https://evil.com/landing', '/dashboard/profile'],

    // Auth / API loops -> fallback
    ['/login', '/dashboard/profile'],
    ['/Login?next=/', '/dashboard/profile'],
    ['/register', '/dashboard/profile'],
    ['/REGISTER', '/dashboard/profile'],
    ['/api/v1/auth/me', '/dashboard/profile'],
  ])('validates %s -> %s', (input, expected) => {
    expect(validateRedirectDestination(input)).toBe(expected);
  });
});

describe('Phase 5 AuthContext & SiteHeader Reactive Navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('hydrates roles & permissions and automatically calls calendar transfer on login', async () => {
    const requestMock = vi.fn().mockImplementation(async (path: string) => {
      if (path === '/auth/me') {
        return { user: sampleTeacherUser };
      }
      if (path === '/auth/login') {
        return { user: sampleTeacherUser };
      }
      if (path === '/calendar/session/transfer') {
        return { transferredCalendarId: 'cal-1', eventCount: 3 };
      }
      return {};
    });

    const mockApiClient = { request: requestMock } as unknown as BrowserApiClient;

    function TestHarness() {
      const { user, roles, permissions, hasPermission, login, lastCalendarTransfer } =
        useAuth();
      return (
        <div>
          <span data-testid="user-email">{user?.email ?? 'none'}</span>
          <span data-testid="user-roles">{roles.join(',')}</span>
          <span data-testid="can-download">
            {hasPermission('resources:download') ? 'yes' : 'no'}
          </span>
          <span data-testid="perm-count">{permissions.length}</span>
          <span data-testid="transferred-count">
            {lastCalendarTransfer?.eventCount ?? 0}
          </span>
          <button
            type="button"
            onClick={() =>
              void login({ email: 'wanjiku@elimupin.ke', password: 'Password123!' })
            }
          >
            Trigger Login
          </button>
        </div>
      );
    }

    render(
      <AuthProvider apiClient={mockApiClient}>
        <TestHarness />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('user-email')).toHaveTextContent('wanjiku@elimupin.ke');
    });
    expect(screen.getByTestId('user-roles')).toHaveTextContent('standard_user');
    expect(screen.getByTestId('can-download')).toHaveTextContent('yes');
    expect(screen.getByTestId('perm-count')).toHaveTextContent('2');

    await userEvent.click(screen.getByRole('button', { name: 'Trigger Login' }));

    await waitFor(() => {
      expect(requestMock).toHaveBeenCalledWith('/auth/login', expect.any(Object));
      expect(requestMock).toHaveBeenCalledWith(
        '/calendar/session/transfer',
        expect.objectContaining({ method: 'POST' }),
      );
      expect(screen.getByTestId('transferred-count')).toHaveTextContent('3');
    });
  });

  it('does not block login when calendar transfer returns NO_ANONYMOUS_SESSION_TO_TRANSFER', async () => {
    const requestMock = vi.fn().mockImplementation(async (path: string) => {
      if (path === '/auth/login') {
        return { user: sampleTeacherUser };
      }
      if (path === '/calendar/session/transfer') {
        throw new ApiClientError({
          status: 400,
          code: 'NO_ANONYMOUS_SESSION_TO_TRANSFER',
          message: 'No anonymous calendar session found to transfer.',
        });
      }
      if (path === '/auth/me') {
        return { user: sampleTeacherUser };
      }
      return {};
    });

    const mockApiClient = { request: requestMock } as unknown as BrowserApiClient;

    function LoginRunner() {
      const { user, login } = useAuth();
      return (
        <div>
          <span data-testid="auth-name">{user?.displayName ?? 'guest'}</span>
          <button
            type="button"
            onClick={() =>
              void login({ email: 'wanjiku@elimupin.ke', password: 'Password123!' })
            }
          >
            Login Now
          </button>
        </div>
      );
    }

    render(
      <AuthProvider apiClient={mockApiClient} skipInitialFetch>
        <LoginRunner />
      </AuthProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Login Now' }));

    await waitFor(() => {
      expect(screen.getByTestId('auth-name')).toHaveTextContent('Wanjiku Kamau');
    });
  });

  it('renders Sign In / Create Account in SiteHeader when guest and UserNav menu when authenticated', () => {
    const mockApiClient = { request: vi.fn() } as unknown as BrowserApiClient;

    const { rerender } = render(
      <ThemeProvider>
        <AuthProvider
          key="guest"
          apiClient={mockApiClient}
          initialUser={null}
          skipInitialFetch
        >
          <SiteHeader />
        </AuthProvider>
      </ThemeProvider>,
    );

    expect(screen.getByRole('link', { name: 'Sign In' })).toHaveAttribute('href', '/login');
    expect(screen.getByRole('link', { name: 'Create Account' })).toHaveAttribute(
      'href',
      '/register',
    );

    rerender(
      <ThemeProvider>
        <AuthProvider
          key="authed"
          apiClient={mockApiClient}
          initialUser={sampleTeacherUser}
          skipInitialFetch
        >
          <SiteHeader />
        </AuthProvider>
      </ThemeProvider>,
    );

    expect(
      screen.getByRole('button', { name: /Account menu for Wanjiku Kamau/i }),
    ).toBeInTheDocument();
  });

  it('exposes Sign In and Create Account during initial loading without exposing dashboard links when unauthenticated', async () => {
    let rejectMe!: (err: unknown) => void;
    const pendingMe = new Promise((_, reject) => {
      rejectMe = reject;
    });

    const requestMock = vi.fn().mockImplementation(async (path: string) => {
      if (path === '/auth/me') {
        return pendingMe;
      }
      return {};
    });

    const mockApiClient = { request: requestMock } as unknown as BrowserApiClient;

    render(
      <ThemeProvider>
        <AuthProvider apiClient={mockApiClient}>
          <SiteHeader />
          <SiteFooter />
        </AuthProvider>
      </ThemeProvider>,
    );

    // While /auth/me is still in-flight (isLoading=true), guest links must be immediately visible
    const signInLinksDuringLoad = screen.getAllByRole('link', { name: 'Sign In' });
    const registerLinksDuringLoad = screen.getAllByRole('link', { name: 'Create Account' });
    expect(signInLinksDuringLoad.length).toBeGreaterThanOrEqual(2);
    expect(registerLinksDuringLoad.length).toBeGreaterThanOrEqual(2);
    for (const link of signInLinksDuringLoad) {
      expect(link).toHaveAttribute('href', '/login');
    }
    for (const link of registerLinksDuringLoad) {
      expect(link).toHaveAttribute('href', '/register');
    }

    // Dashboard links must NEVER be exposed while loading or unauthenticated
    expect(screen.queryByRole('link', { name: 'Saved Library' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Teacher Profile' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Loading account status')).not.toBeInTheDocument();

    // Resolve as unauthenticated (401)
    rejectMe(
      new ApiClientError({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: 'Not signed in.',
      }),
    );

    await waitFor(() => {
      expect(requestMock).toHaveBeenCalledWith('/auth/me', expect.objectContaining({ method: 'GET' }));
    });

    expect(screen.getAllByRole('link', { name: 'Sign In' }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole('link', { name: 'Create Account' }).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole('link', { name: 'Saved Library' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Teacher Profile' })).not.toBeInTheDocument();
  });

  it('keeps guest links visible during initial loading and swaps to authenticated nav & footer once /auth/me resolves', async () => {
    let resolveMe!: (value: { user: AuthenticatedUserProfile }) => void;
    const pendingMe = new Promise<{ user: AuthenticatedUserProfile }>((resolve) => {
      resolveMe = resolve;
    });

    const requestMock = vi.fn().mockImplementation(async (path: string) => {
      if (path === '/auth/me') {
        return pendingMe;
      }
      return {};
    });

    const mockApiClient = { request: requestMock } as unknown as BrowserApiClient;

    render(
      <ThemeProvider>
        <AuthProvider apiClient={mockApiClient}>
          <SiteHeader />
          <SiteFooter />
        </AuthProvider>
      </ThemeProvider>,
    );

    // Before hydration completes: guest links visible, dashboard links hidden
    expect(screen.getAllByRole('link', { name: 'Sign In' }).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole('link', { name: 'Saved Library' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Teacher Profile' })).not.toBeInTheDocument();

    // Resolve authenticated session
    resolveMe({ user: sampleTeacherUser });

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Account menu for Wanjiku Kamau/i }),
      ).toBeInTheDocument();
    });

    const footerLibrary = screen.getByRole('link', { name: 'Saved Library' });
    const footerProfile = screen.getByRole('link', { name: 'Teacher Profile' });
    expect(footerLibrary).toHaveAttribute('href', '/dashboard/library');
    expect(footerProfile).toHaveAttribute('href', '/dashboard/profile');
    expect(screen.queryByRole('link', { name: 'Sign In' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Create Account' })).not.toBeInTheDocument();
  });

  it('exposes explicit Sign In and Create Account links in SiteHeader mobile drawer for guests and hides them when authenticated', async () => {
    const mockApiClient = { request: vi.fn() } as unknown as BrowserApiClient;

    const { rerender } = render(
      <ThemeProvider>
        <AuthProvider
          key="guest-drawer"
          apiClient={mockApiClient}
          initialUser={null}
          skipInitialFetch
        >
          <SiteHeader />
        </AuthProvider>
      </ThemeProvider>,
    );

    const themeButton = screen.getByRole('button', { name: /switch to dark theme/i });
    expect(themeButton.className).toContain('min-h-11');
    expect(themeButton.className).toContain('whitespace-nowrap');

    await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));
    const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    const mobileSignIn = within(mobileNav).getByRole('link', { name: 'Sign In' });
    const mobileRegister = within(mobileNav).getByRole('link', { name: 'Create Account' });

    expect(mobileSignIn).toHaveAttribute('href', '/login');
    expect(mobileSignIn.className).toContain('min-h-11');
    expect(mobileRegister).toHaveAttribute('href', '/register');
    expect(mobileRegister.className).toContain('min-h-11');
    expect(within(mobileNav).queryByRole('link', { name: 'Saved Library' })).not.toBeInTheDocument();
    expect(within(mobileNav).queryByRole('link', { name: 'Teacher Profile' })).not.toBeInTheDocument();

    rerender(
      <ThemeProvider>
        <AuthProvider
          key="authed-drawer"
          apiClient={mockApiClient}
          initialUser={sampleTeacherUser}
          skipInitialFetch
        >
          <SiteHeader />
        </AuthProvider>
      </ThemeProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));
    const authedMobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    expect(within(authedMobileNav).getByRole('link', { name: 'Saved Library' })).toHaveAttribute(
      'href',
      '/dashboard/library',
    );
    expect(within(authedMobileNav).getByRole('link', { name: 'Teacher Profile' })).toHaveAttribute(
      'href',
      '/dashboard/profile',
    );
    expect(within(authedMobileNav).queryByRole('link', { name: 'Sign In' })).not.toBeInTheDocument();
    expect(within(authedMobileNav).queryByRole('link', { name: 'Create Account' })).not.toBeInTheDocument();
  });

  it('renders SiteFooter cleanly standalone without AuthProvider and never exposes dashboard links', () => {
    render(<SiteFooter />);

    expect(screen.getByRole('link', { name: 'Sign In' })).toHaveAttribute('href', '/login');
    expect(screen.getByRole('link', { name: 'Create Account' })).toHaveAttribute('href', '/register');
    expect(screen.queryByRole('link', { name: 'Saved Library' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Teacher Profile' })).not.toBeInTheDocument();
  });
});

describe('Phase 5 Teacher Profile Form, Form 4 Transitional UI, Geography & School Combobox', () => {
  it('renders canonical CBC grades + temporary Form 4 transitional badge (no Form 1-3 or Standard 1-8) and submits PATCH /auth/me', async () => {
    const requestMock = vi.fn().mockImplementation(async (path: string, opts?: any) => {
      if (path === '/geography/areas?parentId=root&pageSize=100') {
        return [];
      }
      if (path.startsWith('/geography/children/')) {
        return [];
      }
      if (path === '/auth/me' && opts?.method === 'PATCH') {
        return {
          user: {
            ...sampleTeacherUser,
            displayName: opts.body.displayName,
            profileData: {
              ...sampleTeacherUser.profileData,
              selfDeclaredGrades: opts.body.selfDeclaredGrades,
              selfDeclaredSubjects: opts.body.selfDeclaredSubjects,
            },
          },
        };
      }
      return {};
    });

    const mockApiClient = { request: requestMock } as unknown as BrowserApiClient;

    render(
      <AuthProvider
        apiClient={mockApiClient}
        initialUser={sampleTeacherUser}
        skipInitialFetch
      >
        <TeacherProfileForm user={sampleTeacherUser} />
      </AuthProvider>,
    );

    // Canonical CBC grades present
    expect(screen.getByRole('button', { name: 'PP1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grade 12' })).toBeInTheDocument();

    // Form 4 transitional pill + 2027 sunset badge present
    expect(screen.getByRole('button', { name: 'Form 4' })).toBeInTheDocument();
    expect(screen.getByText(/Temporary until 2027/i)).toBeInTheDocument();

    // Legacy rejected grades must never be offered
    expect(screen.queryByRole('button', { name: 'Form 1' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Form 2' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Form 3' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Standard 8' })).not.toBeInTheDocument();

    // Toggle Form 4 and PP1, add a subject, and save
    await userEvent.click(screen.getByRole('button', { name: 'PP1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Form 4' }));

    const subjectInput = screen.getByLabelText(/Teaching Subjects/i);
    await userEvent.type(subjectInput, 'Kiswahili');
    await userEvent.click(screen.getByRole('button', { name: 'Add Subject' }));

    await userEvent.click(screen.getByRole('button', { name: 'Save Teacher Profile' }));

    await waitFor(() => {
      expect(requestMock).toHaveBeenCalledWith(
        '/auth/me',
        expect.objectContaining({
          method: 'PATCH',
          body: expect.objectContaining({
            curriculum: 'CBC',
            selfDeclaredGrades: expect.arrayContaining(['Grade 7', 'PP1', 'Form 4']),
            selfDeclaredSubjects: expect.arrayContaining(['Mathematics', 'Kiswahili']),
          }),
        }),
      );
    });

    expect(screen.getByRole('status')).toHaveTextContent(
      /Teacher profile saved successfully/i,
    );
  });

  it('cascades County -> Sub-County -> Ward in GeographySelector', async () => {
    const requestMock = vi.fn().mockImplementation(async (path: string) => {
      if (path === '/geography/areas?parentId=root&pageSize=100') {
        return [
          {
            id: 'cnty-47',
            countryId: 'ke',
            typeId: 't-county',
            parentTypeId: null,
            parentId: null,
            name: 'Nairobi',
            code: '047',
            slug: 'nairobi',
            status: 'ACTIVE',
          },
        ];
      }
      if (path === '/geography/children/cnty-47') {
        return [
          {
            id: 'sub-1',
            countryId: 'ke',
            typeId: 't-sub',
            parentTypeId: 't-county',
            parentId: 'cnty-47',
            name: 'Westlands',
            code: null,
            slug: 'westlands',
            status: 'ACTIVE',
          },
        ];
      }
      if (path === '/geography/children/sub-1') {
        return [
          {
            id: 'ward-1',
            countryId: 'ke',
            typeId: 't-ward',
            parentTypeId: 't-sub',
            parentId: 'sub-1',
            name: 'Kitisuru',
            code: null,
            slug: 'kitisuru',
            status: 'ACTIVE',
          },
        ];
      }
      return [];
    });

    const mockApiClient = { request: requestMock } as unknown as BrowserApiClient;

    function Wrapper() {
      const [val, setVal] = React.useState<{
        countyId: string | null;
        subCountyId: string | null;
        wardId: string | null;
      }>({ countyId: null, subCountyId: null, wardId: null });

      return (
        <GeographySelector value={val} onChange={setVal} apiClient={mockApiClient} />
      );
    }

    render(<Wrapper />);

    const countySelect = await screen.findByLabelText('County');
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Nairobi' })).toBeInTheDocument();
    });

    await userEvent.selectOptions(countySelect, 'cnty-47');
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Westlands' })).toBeInTheDocument();
    });

    const subSelect = screen.getByLabelText('Sub-County');
    await userEvent.selectOptions(subSelect, 'sub-1');
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Kitisuru' })).toBeInTheDocument();
    });
  });

  it('performs debounced school search in SchoolCombobox and selects a school', async () => {
    const requestMock = vi.fn().mockResolvedValue([
      {
        id: 'sch-alliance',
        name: 'Alliance High School',
        code: 'AHS001',
        schoolType: 'SECONDARY',
        status: 'ACTIVE',
        country: { id: 'ke', name: 'Kenya', isoCode: 'KE' },
        administrativeArea: {
          id: 'cnty-kiambu',
          name: 'Kiambu',
          code: '022',
          slug: 'kiambu',
        },
      },
    ]);
    const mockApiClient = { request: requestMock } as unknown as BrowserApiClient;
    const onSelect = vi.fn();

    render(
      <SchoolCombobox
        selectedSchool={null}
        schoolId={null}
        onSelect={onSelect}
        apiClient={mockApiClient}
      />,
    );

    const input = screen.getByRole('combobox', { name: /School \/ Institution/i });
    fireEvent.focus(input);
    await userEvent.type(input, 'Alliance');

    await waitFor(
      () => {
        expect(requestMock).toHaveBeenCalledWith(
          expect.stringContaining('/schools?q=Alliance'),
          expect.objectContaining({ method: 'GET' }),
        );
      },
      { timeout: 2000 },
    );

    const optionBtn = await screen.findByRole('button', {
      name: /Alliance High School/i,
    });
    await userEvent.click(optionBtn);

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'sch-alliance',
        name: 'Alliance High School',
        code: 'AHS001',
      }),
    );
  });
});

describe('WP1 Resource Discovery/Detail Styling Tokens & Security Header Contracts', () => {
  it('renders DiscoveryResourceCard and ResourceDetailShell using defined design tokens without undefined CSS vars', () => {
    const paidResourceItem: CatalogueResourceItemDto = {
      id: 'res-wp1-1',
      title: 'CBC Grade 8 Integrated Science Notes',
      slug: 'cbc-grade-8-integrated-science-notes',
      description: 'Structured classroom notes for Grade 8 learners.',
      qualityLabel: 'PREMIUM',
      quality: {
        label: 'PREMIUM',
        displayMark: '⭐',
        isVerified: false,
        verifiedAt: null,
      },
      resourceType: {
        id: 'rt-notes',
        code: 'NOTES_REVISION',
        name: 'Notes & Revision',
        slug: 'notes-revision',
        pillar: 'NOTES_REVISION',
      },
      country: {
        id: 'ke',
        name: 'Kenya',
        isoCode: 'KE',
        urlPrefix: 'ke',
      },
      curriculum: { id: 'cbc', code: 'CBC', name: 'CBC' },
      curriculumVersion: null,
      educationLevel: null,
      grade: { id: 'g8', code: 'GRADE_8', name: 'Grade 8' },
      pathway: null,
      subject: { id: 'sci', code: 'SCI', name: 'Integrated Science' },
      topic: null,
      school: null,
      academicYear: 2026,
      term: 2,
      publishedVersion: {
        id: 'pv-wp1-1',
        versionNumber: 1,
        versionLabel: 'v1.0',
        title: 'CBC Grade 8 Integrated Science Notes',
        publishedAt: '2026-03-01T08:00:00.000Z',
      },
      fileCount: 2,
      primaryFile: {
        id: 'file-primary',
        originalFilename: 'integrated-science-primary.pdf',
        fileExtension: 'pdf',
        fileType: 'MAIN_DOCUMENT',
        mimeType: 'application/pdf',
        fileSizeBytes: 245760,
      },
      commerce: {
        isPaid: true,
        isPurchasable: true,
        pricingStatus: 'PAID_AVAILABLE',
        currencyCode: 'KES',
        priceMinor: '25000',
        productId: 'prod-wp1',
        offerId: 'offer-wp1',
      },
    };

    const detailDto: CatalogueResourceDetailDto = {
      ...paidResourceItem,
      qualityLabel: 'PREMIUM',
      quality: {
        label: 'PREMIUM',
        displayMark: '⭐',
        isVerified: false,
        verifiedAt: null,
      },
      sourceName: null,
      sourceReference: null,
      publishedVersion: paidResourceItem.publishedVersion!,
      files: [
        {
          ...paidResourceItem.primaryFile!,
          isPrimary: true,
          sequenceOrder: 1,
        },
        {
          id: 'file-secondary',
          originalFilename: 'marking-scheme.pdf',
          fileExtension: 'pdf',
          fileType: 'SUPPLEMENTARY',
          mimeType: 'application/pdf',
          fileSizeBytes: 102400,
          isPrimary: false,
          sequenceOrder: 2,
        },
      ],
    };

    render(
      <>
        <DiscoveryResourceCard resource={paidResourceItem} />
        <ResourceDetailShell resource={detailDto} />
      </>,
    );

    const viewResourceLink = screen.getByRole('link', { name: /View Resource/i });
    expect(viewResourceLink.className).toContain('text-[var(--status-ok-text)]');

    const buyMpesaLink = screen.getByTestId('buy-with-mpesa-link');
    expect(buyMpesaLink.className).toContain('bg-[var(--accent-primary)]');
    expect(buyMpesaLink.className).toContain('text-[var(--text-on-accent)]');

    const primaryDownloadBtn = screen.getByTestId('download-button-file-primary');
    expect(primaryDownloadBtn.className).toContain('bg-[var(--accent-primary)]');
    expect(primaryDownloadBtn.className).toContain('text-[var(--text-on-accent)]');

    const secondaryDownloadBtn = screen.getByTestId('download-button-file-secondary');
    expect(secondaryDownloadBtn.className).toContain('hover:bg-[var(--bg-subtle)]');

    const srcRoot = path.resolve(process.cwd(), 'src');
    const styledFiles = [
      'components/discovery/discovery-resource-card.tsx',
      'components/resource-detail/resource-detail-shell.tsx',
      'components/resource-detail/download-button.tsx',
      'components/resource-detail/resource-file-download-list.tsx',
    ];

    for (const relPath of styledFiles) {
      const content = fs.readFileSync(path.join(srcRoot, relPath), 'utf8');
      expect(content).not.toMatch(/--primary(?:-foreground|-hover)?\b/);
      expect(content).not.toContain('--bg-surface-hover');
    }
  });

  it('enforces X-Frame-Options: DENY in production and strictly allowlisted preview frame-ancestors in non-production', () => {
    const prodHeaders = resolveSecurityHeaders({
      NODE_ENV: 'production',
      CSP_HEADER_VALUE:
        "frame-ancestors 'self' https://*.google.com https://localhost.corp.google.com:26001;",
    });
    expect(prodHeaders).toContainEqual({ key: 'X-Frame-Options', value: 'DENY' });
    expect(prodHeaders.find((h) => h.key === 'Content-Security-Policy')).toBeUndefined();
    expect(prodHeaders).toContainEqual({ key: 'X-Content-Type-Options', value: 'nosniff' });
    expect(prodHeaders).toContainEqual({
      key: 'Referrer-Policy',
      value: 'strict-origin-when-cross-origin',
    });

    const devPreviewHeaders = resolveSecurityHeaders({
      NODE_ENV: 'development',
      CSP_HEADER_VALUE:
        "frame-ancestors 'self' https://*.google.com https://localhost.corp.google.com:26001;",
    });
    expect(devPreviewHeaders.find((h) => h.key === 'X-Frame-Options')).toBeUndefined();
    expect(devPreviewHeaders).toContainEqual({
      key: 'Content-Security-Policy',
      value:
        "frame-ancestors 'self' https://*.google.com https://localhost.corp.google.com:26001",
    });

    // Wildcards, arbitrary origins, or extra directives fail closed to DENY
    for (const badCsp of [
      undefined,
      '',
      'frame-ancestors *;',
      "frame-ancestors 'self' https://evil.example;",
      "frame-ancestors 'self'; script-src 'unsafe-inline';",
    ]) {
      const fallbackHeaders = resolveSecurityHeaders({
        NODE_ENV: 'development',
        CSP_HEADER_VALUE: badCsp,
      });
      expect(fallbackHeaders).toContainEqual({ key: 'X-Frame-Options', value: 'DENY' });
      expect(fallbackHeaders.find((h) => h.key === 'Content-Security-Policy')).toBeUndefined();
    }
  });
});

describe('WP6-7A Registration Redirect Alignment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('defaults newly registered users without ?next= to /dashboard/profile (distinct from login /dashboard default) while preserving valid explicit ?next=', async () => {
    expect(DEFAULT_REDIRECT_FALLBACK).toBe('/dashboard/profile');

    const requestMock = vi.fn().mockImplementation(async (apiPath: string) => {
      if (apiPath === '/auth/register' || apiPath === '/auth/me') {
        return { user: sampleTeacherUser };
      }
      if (apiPath === '/calendar/session/transfer') {
        return { transferredCalendarId: 'cal-reg', eventCount: 0 };
      }
      return {};
    });
    const mockApiClient = { request: requestMock } as unknown as BrowserApiClient;

    const { unmount } = render(
      <AuthProvider apiClient={mockApiClient} initialUser={null} skipInitialFetch>
        <RegisterForm />
      </AuthProvider>,
    );

    await userEvent.type(screen.getByLabelText(/Full name \/ Display name/i), 'Wanjiku Kamau');
    await userEvent.type(screen.getByLabelText(/Email address/i), 'wanjiku@elimupin.ke');
    await userEvent.type(screen.getByLabelText(/^Password$/i), 'SecurePass123!');
    await userEvent.type(screen.getByLabelText(/Confirm password/i), 'SecurePass123!');
    await userEvent.click(screen.getByRole('button', { name: 'Create Educator Account' }));

    await waitFor(() => {
      expect(mockNavPush).toHaveBeenCalledWith('/dashboard/profile');
      expect(mockNavRefresh).toHaveBeenCalled();
    });
    expect(mockNavPush).not.toHaveBeenCalledWith('/dashboard');
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');

    unmount();
    vi.clearAllMocks();

    render(
      <AuthProvider apiClient={mockApiClient} initialUser={null} skipInitialFetch>
        <RegisterForm nextDestination="/dashboard/library?page=2" />
      </AuthProvider>,
    );

    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/login?next=%2Fdashboard%2Flibrary%3Fpage%3D2',
    );

    await userEvent.type(screen.getByLabelText(/Full name \/ Display name/i), 'Wanjiku Kamau');
    await userEvent.type(screen.getByLabelText(/Email address/i), 'wanjiku@elimupin.ke');
    await userEvent.type(screen.getByLabelText(/^Password$/i), 'SecurePass123!');
    await userEvent.type(screen.getByLabelText(/Confirm password/i), 'SecurePass123!');
    await userEvent.click(screen.getByRole('button', { name: 'Create Educator Account' }));

    await waitFor(() => {
      expect(mockNavPush).toHaveBeenCalledWith('/dashboard/library?page=2');
    });
  });
});

describe('WP-TW2A TeacherProfileShell Completeness & Discovery Shortcuts', () => {
  it('renders 5-dimension completeness checklist, switches tabs on incomplete link click, preserves existing summary pills/tabs, and builds safe discovery links', async () => {
    const incompleteUser: AuthenticatedUserProfile = {
      ...sampleTeacherUser,
      displayName: null,
      phone: '+254700998877',
      school: null,
      profileData: {
        curriculum: 'CBC',
        selfDeclaredGrades: ['Grade 10', 'Form 4'],
        selfDeclaredSubjects: ['Advanced Mathematics', 'Kiswahili'],
        tscNumber: 'TSC-PRIVATE-77',
        schoolId: null,
        countyId: null,
        subCountyId: null,
        wardId: null,
        bio: null,
        title: null,
        specialization: null,
      },
    };

    const requestMock = vi.fn().mockResolvedValue([]);
    const mockApiClient = { request: requestMock } as unknown as BrowserApiClient;

    render(
      <AuthProvider apiClient={mockApiClient} initialUser={incompleteUser} skipInitialFetch>
        <TeacherProfileShell user={incompleteUser} />
      </AuthProvider>,
    );

    // Existing summary pills and settings link preserved
    expect(screen.getByText(/Curriculum:/i)).toBeInTheDocument();
    expect(screen.getByText(/Grades:/i)).toBeInTheDocument();
    expect(screen.getByText(/Subjects:/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Account Settings' })).toHaveAttribute(
      'href',
      '/dashboard/settings',
    );

    // Existing 3 profile tabs preserved
    expect(screen.getByRole('tab', { name: 'Personal Details' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tab', { name: 'School & Location' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'CBC Specializations' })).toBeInTheDocument();

    // Completeness section: 2 of 5 (Grades + Subjects = 40%); Curriculum focus honest at unconfirmed
    const completenessSection = screen.getByTestId('profile-completeness-section');
    expect(screen.getByTestId('profile-completeness-percentage')).toHaveTextContent('40%');
    expect(within(completenessSection).getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '40',
    );
    expect(screen.getByTestId('profile-completeness-checklist').querySelectorAll('li')).toHaveLength(
      5,
    );
    expect(within(completenessSection).getByText('Not explicitly confirmed')).toBeInTheDocument();
    expect(
      within(completenessSection).getByText(/Phone number and TSC number are optional, private account details/i),
    ).toBeInTheDocument();
    expect(completenessSection.textContent?.toLowerCase()).not.toMatch(
      /\b(verified|approved|certified|qualified)\b/,
    );

    // Actionable checklist link switches tab cleanly to School & Location
    await userEvent.click(within(completenessSection).getByRole('link', { name: 'Add school or bio' }));
    expect(screen.getByRole('tab', { name: 'School & Location' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    // Discovery shortcuts section: canonical G10 / G10-ADV-MATH + safe fallbacks for Kiswahili and Form 4
    const discoverySection = screen.getByTestId('profile-discovery-shortcuts');
    expect(
      within(discoverySection).getByRole('link', { name: /Browse matching resources/i }),
    ).toHaveAttribute('href', '/ke/resources?curriculum=CBC&grade=G10&subject=G10-ADV-MATH');
    expect(
      within(discoverySection).getByRole('link', { name: /Grade 10 resources/i }),
    ).toHaveAttribute('href', '/ke/resources?curriculum=CBC&grade=G10');
    expect(
      within(discoverySection).getByRole('link', { name: /Form 4 resources/i }),
    ).toHaveAttribute('href', '/ke/resources?q=Form+4');
    expect(
      within(discoverySection).getByRole('link', { name: /Kiswahili resources/i }),
    ).toHaveAttribute('href', '/ke/resources?q=Kiswahili');

    // No private identifiers leaked into shortcut hrefs
    for (const link of within(discoverySection).getAllByRole('link')) {
      const href = link.getAttribute('href') ?? '';
      expect(href).not.toContain('TSC-PRIVATE-77');
      expect(href).not.toContain('254700998877');
    }
  });
});

