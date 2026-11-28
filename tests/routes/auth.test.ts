import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildApp } from '../../src/app.js';
import { enableTestCsrfAutoInject } from '../helpers/build-test-app.js';
import {
  type AuthService,
  type AuthResult,
  type SessionValidationResult,
  DefaultAuthService,
  InvalidCbcGradeError,
  SESSION_COOKIE_NAME,
  EmailAlreadyRegisteredError,
  InvalidCredentialsError,
  normalizeTeacherGrade,
} from '../../src/services/auth.service.js';
import { defaultRbacService } from '../../src/services/rbac.service.js';
import type { User, UserSession } from '../../src/db/schemas.js';

describe('Auth API Routes (/api/v1/auth)', () => {
  const mockUser: User = {
    id: 'u0000000-0000-0000-0000-000000000001',
    email: 'teacher@example.com',
    displayName: 'Wanjiku Teacher',
    phone: null,
    status: 'ACTIVE',
    profileData: {},
    savedResourceVersionIds: [],
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    deletedAt: null,
  };

  const mockSession: UserSession = {
    id: 's0000000-0000-0000-0000-000000000001',
    userId: mockUser.id,
    tokenHash: 'mock-sha256-hash',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    expiresAt: new Date(Date.now() + 86400000),
    revokedAt: null,
    lastSeenAt: null,
    deviceMetadata: {},
  };

  const mockAuthResult: AuthResult = {
    user: mockUser,
    sessionToken: 'mock-raw-256-bit-session-token-value',
    expiresAt: new Date(Date.now() + 86400000),
  };

  const createMockAuthService = (
    overrides: Partial<AuthService> = {},
  ): AuthService => ({
    register: vi.fn().mockResolvedValue(mockAuthResult),
    login: vi.fn().mockResolvedValue(mockAuthResult),
    logout: vi.fn().mockResolvedValue(undefined),
    validateSession: vi.fn().mockImplementation(async (token: string) => {
      if (token === 'valid-token') {
        return { user: mockUser, session: mockSession } as SessionValidationResult;
      }
      return null;
    }),
    updateProfile: vi.fn().mockImplementation(async (_userId, input) => {
      const normalizedGrades = input.selfDeclaredGrades
        ? Array.from(new Set(input.selfDeclaredGrades.map(normalizeTeacherGrade)))
        : [];
      return {
        ...mockUser,
        displayName: input.displayName ?? mockUser.displayName,
        phone: input.phone !== undefined ? input.phone : mockUser.phone,
        profileData: {
          curriculum: 'CBC',
          selfDeclaredGrades: normalizedGrades,
          selfDeclaredSubjects: input.selfDeclaredSubjects ?? input.subjects ?? [],
          tscNumber: input.tscNumber ?? null,
          schoolId: input.schoolId ?? null,
          countyId: input.countyId ?? null,
          subCountyId: input.subCountyId ?? null,
          wardId: input.wardId ?? null,
          bio: input.bio ?? null,
        },
      };
    }),
    ...overrides,
  });

  beforeEach(() => {
    vi.spyOn(defaultRbacService, 'getUserRoles').mockResolvedValue([
      {
        id: 'ur-1',
        userId: mockUser.id,
        roleId: 'role-1',
        scopeType: null,
        scopeId: null,
        status: 'ACTIVE',
        startsAt: null,
        endsAt: null,
        createdBy: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        roleSlug: 'standard_user',
        roleName: 'Standard User',
        roleType: 'SYSTEM',
      },
    ]);
    vi.spyOn(defaultRbacService, 'getUserPermissions').mockResolvedValue([
      'resources:download',
      'calendar:manage',
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('POST /api/v1/auth/register', () => {
    it('returns 201 Created with user info and sets HttpOnly cookie', async () => {
      const mockService = createMockAuthService();
      const app = enableTestCsrfAutoInject(buildApp({ services: { authService: mockService } }));

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: 'teacher@example.com',
          password: 'Password123!',
          displayName: 'Wanjiku Teacher',
        },
      });

      expect(response.statusCode).toBe(201);
      const json = response.json();
      expect(json.data.user.id).toBe(mockUser.id);
      expect(json.data.user.email).toBe(mockUser.email);
      expect(json.data.user.displayName).toBe('Wanjiku Teacher');
      expect(json.data.session.expiresAt).toBeDefined();

      // Ensure raw token is NOT in response body
      expect(json.data.sessionToken).toBeUndefined();
      expect(json.data.token).toBeUndefined();

      // Verify Set-Cookie header contains HttpOnly session cookie
      const setCookie = response.headers['set-cookie'];
      expect(setCookie).toBeDefined();
      const cookieStr = Array.isArray(setCookie) ? setCookie[0] : (setCookie as string);
      expect(cookieStr).toContain(`${SESSION_COOKIE_NAME}=${mockAuthResult.sessionToken}`);
      expect(cookieStr.toLowerCase()).toContain('httponly');
      expect(cookieStr.toLowerCase()).toContain('samesite=lax');
    });

    it('returns 400 Bad Request if password is shorter than 8 characters', async () => {
      const mockService = createMockAuthService();
      const app = enableTestCsrfAutoInject(buildApp({ services: { authService: mockService } }));

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: 'teacher@example.com',
          password: 'short',
        },
      });

      expect(response.statusCode).toBe(400);
      const json = response.json();
      expect(json.error.code).toBe('INVALID_REQUEST_BODY');
      expect(json.error.message).toContain('at least 8 characters');
      expect(mockService.register).not.toHaveBeenCalled();
    });

    it('returns 400 Bad Request if email format is invalid', async () => {
      const mockService = createMockAuthService();
      const app = enableTestCsrfAutoInject(buildApp({ services: { authService: mockService } }));

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: 'not-an-email',
          password: 'ValidPassword123!',
        },
      });

      expect(response.statusCode).toBe(400);
      const json = response.json();
      expect(json.error.code).toBe('INVALID_REQUEST_BODY');
      expect(json.error.message).toContain('email');
    });

    it('returns 409 Conflict with EMAIL_ALREADY_REGISTERED on duplicate registration', async () => {
      const mockService = createMockAuthService({
        register: vi.fn().mockRejectedValue(new EmailAlreadyRegisteredError()),
      });
      const app = enableTestCsrfAutoInject(buildApp({ services: { authService: mockService } }));

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: 'existing@example.com',
          password: 'ValidPassword123!',
        },
      });

      expect(response.statusCode).toBe(409);
      const json = response.json();
      expect(json.error.code).toBe('EMAIL_ALREADY_REGISTERED');
      expect(json.error.message).toBe('An account with this email address already exists.');
      expect(json.error.requestId).toBeDefined();
    });
  });

  describe('POST /api/v1/auth/login', () => {
    it('returns 200 OK and sets fresh session cookie on valid credentials', async () => {
      const mockService = createMockAuthService();
      const app = enableTestCsrfAutoInject(buildApp({ services: { authService: mockService } }));

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: 'teacher@example.com',
          password: 'Password123!',
        },
      });

      expect(response.statusCode).toBe(200);
      const json = response.json();
      expect(json.data.user.id).toBe(mockUser.id);
      expect(json.data.session.expiresAt).toBeDefined();

      const setCookie = response.headers['set-cookie'];
      expect(setCookie).toBeDefined();
      const cookieStr = Array.isArray(setCookie) ? setCookie[0] : (setCookie as string);
      expect(cookieStr).toContain(`${SESSION_COOKIE_NAME}=${mockAuthResult.sessionToken}`);
    });

    it('returns 401 Unauthorized with generic INVALID_CREDENTIALS on bad credentials', async () => {
      const mockService = createMockAuthService({
        login: vi.fn().mockRejectedValue(new InvalidCredentialsError()),
      });
      const app = enableTestCsrfAutoInject(buildApp({ services: { authService: mockService } }));

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: 'teacher@example.com',
          password: 'WrongPassword!',
        },
      });

      expect(response.statusCode).toBe(401);
      const json = response.json();
      expect(json.error.code).toBe('INVALID_CREDENTIALS');
      expect(json.error.message).toBe('Invalid email or password.');
      expect(json.error.requestId).toBeDefined();
    });

    it('returns 400 Bad Request when missing password or email', async () => {
      const mockService = createMockAuthService();
      const app = enableTestCsrfAutoInject(buildApp({ services: { authService: mockService } }));

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: 'teacher@example.com',
        },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('INVALID_REQUEST_BODY');
    });
  });

  describe('POST /api/v1/auth/logout', () => {
    it('returns 200 OK and clears session cookie', async () => {
      const mockService = createMockAuthService();
      const app = enableTestCsrfAutoInject(buildApp({ services: { authService: mockService } }));

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        cookies: {
          [SESSION_COOKIE_NAME]: 'valid-token',
        },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.success).toBe(true);
      expect(mockService.logout).toHaveBeenCalledWith('valid-token');

      const setCookie = response.headers['set-cookie'];
      expect(setCookie).toBeDefined();
      const cookieStr = Array.isArray(setCookie) ? setCookie[0] : (setCookie as string);
      // Cleared cookies typically have Max-Age=0 or Expires in past
      expect(cookieStr).toContain(`${SESSION_COOKIE_NAME}=;`);
    });
  });

  describe('GET /api/v1/auth/me', () => {
    it('returns 200 OK with authenticated user profile when session cookie is valid', async () => {
      const mockService = createMockAuthService();
      const app = buildApp({ services: { authService: mockService } });

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        cookies: {
          [SESSION_COOKIE_NAME]: 'valid-token',
        },
      });

      expect(response.statusCode).toBe(200);
      const json = response.json();
      expect(json.data.user.id).toBe(mockUser.id);
      expect(json.data.user.email).toBe(mockUser.email);
      expect(mockService.validateSession).toHaveBeenCalledWith('valid-token');
    });

    it('returns 401 Unauthorized when token is sent in Bearer header (cookies strictly enforced)', async () => {
      const mockService = createMockAuthService();
      const app = buildApp({ services: { authService: mockService } });

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: {
          authorization: 'Bearer valid-token',
        },
      });

      expect(response.statusCode).toBe(401);
      const json = response.json();
      expect(json.error.code).toBe('UNAUTHENTICATED');
      expect(mockService.validateSession).not.toHaveBeenCalled();
    });

    it('returns 401 Unauthorized when unauthenticated (no cookie)', async () => {
      const mockService = createMockAuthService();
      const app = buildApp({ services: { authService: mockService } });

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
      });

      expect(response.statusCode).toBe(401);
      const json = response.json();
      expect(json.error.code).toBe('UNAUTHENTICATED');
      expect(mockService.validateSession).not.toHaveBeenCalled();
    });

    it('returns 401 Unauthorized when session token is invalid or expired', async () => {
      const mockService = createMockAuthService();
      const app = buildApp({ services: { authService: mockService } });

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        cookies: {
          [SESSION_COOKIE_NAME]: 'expired-or-invalid-token',
        },
      });

      expect(response.statusCode).toBe(401);
      const json = response.json();
      expect(json.error.code).toBe('UNAUTHENTICATED');
    });

    it('includes server-derived roles, permissions, and empty array when permissions are none', async () => {
      const mockService = createMockAuthService();
      const app = buildApp({ services: { authService: mockService } });

      const populatedRes = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        cookies: { [SESSION_COOKIE_NAME]: 'valid-token' },
      });
      expect(populatedRes.statusCode).toBe(200);
      const popUser = populatedRes.json().data.user;
      expect(popUser.roles).toEqual(['standard_user']);
      expect(popUser.permissions).toEqual(['resources:download', 'calendar:manage']);
      expect(popUser.profileData.curriculum).toBe('CBC');

      vi.spyOn(defaultRbacService, 'getUserRoles').mockResolvedValueOnce([]);
      vi.spyOn(defaultRbacService, 'getUserPermissions').mockResolvedValueOnce([]);

      const emptyRes = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        cookies: { [SESSION_COOKIE_NAME]: 'valid-token' },
      });
      expect(emptyRes.statusCode).toBe(200);
      const emptyUser = emptyRes.json().data.user;
      expect(emptyUser.roles).toEqual([]);
      expect(emptyUser.permissions).toEqual([]);
      expect(emptyUser.savedResourceVersionIds).toEqual([]);
    });

    it('returns empty savedResourceVersionIds when user has no bookmarks and populated IDs when saved', async () => {
      const savedIds = [
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
      ];
      const emptyService = createMockAuthService();
      const emptyApp = buildApp({ services: { authService: emptyService } });

      const emptyRes = await emptyApp.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        cookies: { [SESSION_COOKIE_NAME]: 'valid-token' },
      });
      expect(emptyRes.statusCode).toBe(200);
      expect(emptyRes.json().data.user.savedResourceVersionIds).toEqual([]);

      const populatedService = createMockAuthService({
        validateSession: vi.fn().mockResolvedValue({
          user: { ...mockUser, savedResourceVersionIds: savedIds },
          session: mockSession,
        }),
      });
      const populatedApp = buildApp({ services: { authService: populatedService } });

      const populatedRes = await populatedApp.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        cookies: { [SESSION_COOKIE_NAME]: 'valid-token' },
      });
      expect(populatedRes.statusCode).toBe(200);
      expect(populatedRes.json().data.user.savedResourceVersionIds).toEqual(savedIds);
    });
  });

  describe('PATCH /api/v1/auth/me', () => {
    it('updates displayName, phone, and normalizes CBC grades + Form 4 transitional grade', async () => {
      const mockService = createMockAuthService();
      const app = enableTestCsrfAutoInject(buildApp({ services: { authService: mockService } }));

      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/auth/me',
        cookies: { [SESSION_COOKIE_NAME]: 'valid-token' },
        payload: {
          displayName: 'Mwalimu Amani',
          phone: '+254712345678',
          selfDeclaredGrades: ['pp1', 'grade 7', 'f4', 'FORM 4'],
          selfDeclaredSubjects: ['Mathematics', 'Integrated Science'],
        },
      });

      expect(res.statusCode).toBe(200);
      const user = res.json().data.user;
      expect(user.displayName).toBe('Mwalimu Amani');
      expect(user.phone).toBe('+254712345678');
      expect(user.profileData.curriculum).toBe('CBC');
      expect(user.profileData.selfDeclaredGrades).toEqual(['PP1', 'Grade 7', 'Form 4']);
      expect(user.profileData.selfDeclaredSubjects).toEqual([
        'Mathematics',
        'Integrated Science',
      ]);
      expect(user.roles).toEqual(['standard_user']);
      expect(user.permissions).toEqual(['resources:download', 'calendar:manage']);
    });

    it.each(['Form 1', 'Form 2', 'Form 3', 'Standard 1', 'Standard 8'])(
      'rejects legacy non-transitional grade %s with 400 INVALID_CBC_GRADE',
      async (legacyGrade) => {
        const mockService = createMockAuthService();
        const app = enableTestCsrfAutoInject(buildApp({ services: { authService: mockService } }));

        const res = await app.inject({
          method: 'PATCH',
          url: '/api/v1/auth/me',
          cookies: { [SESSION_COOKIE_NAME]: 'valid-token' },
          payload: {
            selfDeclaredGrades: [legacyGrade],
          },
        });

        expect(res.statusCode).toBe(400);
        expect(res.json().error.code).toBe('INVALID_CBC_GRADE');
      },
    );

    it('rejects client-supplied roles or permissions in PATCH /auth/me with 400', async () => {
      const mockService = createMockAuthService();
      const app = enableTestCsrfAutoInject(buildApp({ services: { authService: mockService } }));

      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/auth/me',
        cookies: { [SESSION_COOKIE_NAME]: 'valid-token' },
        payload: {
          displayName: 'Escalation Attempt',
          roles: ['super_admin'],
        },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('INVALID_REQUEST_BODY');
      expect(mockService.updateProfile).not.toHaveBeenCalled();
    });

    it('returns savedResourceVersionIds consistently on PATCH /auth/me and rejects client-supplied savedResourceVersionIds', async () => {
      const savedIds = ['33333333-3333-4333-8333-333333333333'];
      const mockService = createMockAuthService({
        updateProfile: vi.fn().mockResolvedValue({
          ...mockUser,
          displayName: 'Mwalimu Saved',
          savedResourceVersionIds: savedIds,
        }),
      });
      const app = enableTestCsrfAutoInject(buildApp({ services: { authService: mockService } }));

      const okRes = await app.inject({
        method: 'PATCH',
        url: '/api/v1/auth/me',
        cookies: { [SESSION_COOKIE_NAME]: 'valid-token' },
        payload: { displayName: 'Mwalimu Saved' },
      });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.json().data.user.savedResourceVersionIds).toEqual(savedIds);

      const rejectedRes = await app.inject({
        method: 'PATCH',
        url: '/api/v1/auth/me',
        cookies: { [SESSION_COOKIE_NAME]: 'valid-token' },
        payload: {
          displayName: 'Tamper Attempt',
          savedResourceVersionIds: ['44444444-4444-4444-8444-444444444444'],
        },
      });
      expect(rejectedRes.statusCode).toBe(400);
      expect(rejectedRes.json().error.code).toBe('INVALID_REQUEST_BODY');
      expect(mockService.updateProfile).toHaveBeenCalledTimes(1);
    });
  });

  describe('Registration Security & Fail-Closed Role Assignment', () => {
    it('rejects client-supplied role fields on POST /api/v1/auth/register', async () => {
      const mockService = createMockAuthService();
      const app = enableTestCsrfAutoInject(buildApp({ services: { authService: mockService } }));

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: 'attacker@example.com',
          password: 'Password123!',
          role: 'admin',
        },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('INVALID_REQUEST_BODY');
      expect(mockService.register).not.toHaveBeenCalled();
    });

    it('fails closed with DEFAULT_ROLE_NOT_CONFIGURED and aborts transaction when standard_user is missing', async () => {
      const insertedTables: string[] = [];
      const mockTx = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => [],
            }),
          }),
        }),
        insert: (table: unknown) => {
          insertedTables.push(String(table));
          return {
            values: () => ({
              returning: async () => [],
            }),
          };
        },
      };

      const fakeDb = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => [],
            }),
          }),
        }),
        transaction: async (cb: (tx: any) => Promise<any>) => cb(mockTx),
      } as any;

      const realService = new DefaultAuthService(fakeDb);
      await expect(
        realService.register({
          email: 'new-teacher@example.com',
          password: 'Password123!',
          displayName: 'New Teacher',
        }),
      ).rejects.toMatchObject({
        statusCode: 500,
        code: 'DEFAULT_ROLE_NOT_CONFIGURED',
      });
      // Role lookup occurs before any user/identity/session insert executes
      expect(insertedTables).toHaveLength(0);
    });

    it('rejects invalid CBC grades directly via InvalidCbcGradeError', () => {
      expect(normalizeTeacherGrade('form-4')).toBe('Form 4');
      expect(normalizeTeacherGrade('f4')).toBe('Form 4');
      expect(normalizeTeacherGrade('pp2')).toBe('PP2');
      expect(normalizeTeacherGrade('grade 10')).toBe('Grade 10');
      expect(() => normalizeTeacherGrade('Form 2')).toThrow(InvalidCbcGradeError);
      expect(() => normalizeTeacherGrade('Standard 8')).toThrow(InvalidCbcGradeError);
    });
  });
});
