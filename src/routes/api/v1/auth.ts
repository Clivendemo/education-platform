import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import {
  type AuthService,
  defaultAuthService,
  SESSION_COOKIE_NAME,
  AuthError,
  EmailAlreadyRegisteredError,
  InvalidCredentialsError,
  InvalidCbcGradeError,
} from '../../../services/auth.service.js';
import {
  defaultRbacService,
  type RbacService,
} from '../../../services/rbac.service.js';
import { db as defaultDb, type AppDatabase } from '../../../db/index.js';
import { schools, type User, type UserSession } from '../../../db/schemas.js';
import { issueCsrfBootstrap } from '../../middleware/csrf-guard.js';
import {
  type BoundedConcurrencyRegistry,
  defaultConcurrencyRegistry,
} from '../../../services/rate-limit.service.js';

export const AUTH_BODY_LIMIT_BYTES = 16_384; // 16 KiB

declare module 'fastify' {
  interface FastifyRequest {
    user?: User;
    session?: UserSession;
  }
}

export interface AuthRoutesOptions {
  authService?: AuthService;
  rbacService?: RbacService;
  db?: AppDatabase;
  concurrencyRegistry?: BoundedConcurrencyRegistry;
  nodeEnvOverride?: 'development' | 'test' | 'production';
  csrfSecretOverride?: string;
  csrfTokenTtlSecondsOverride?: number;
}

const UpdateProfileBodySchema = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(1, 'Display name cannot be empty')
      .max(100, 'Display name cannot exceed 100 characters')
      .optional(),
    phone: z.string().trim().max(30).nullable().optional(),
    title: z.string().trim().max(50).nullable().optional(),
    tscNumber: z.string().trim().max(50).nullable().optional(),
    schoolId: z.string().uuid('Invalid school UUID').nullable().optional(),
    countyId: z.string().uuid('Invalid county UUID').nullable().optional(),
    subCountyId: z.string().uuid('Invalid sub-county UUID').nullable().optional(),
    wardId: z.string().uuid('Invalid ward UUID').nullable().optional(),
    curriculum: z.literal('CBC').optional(),
    specialization: z
      .enum([
        'early_years',
        'primary',
        'junior_secondary',
        'senior_secondary',
        'tertiary',
        'special_needs',
      ])
      .nullable()
      .optional(),
    selfDeclaredGrades: z.array(z.string()).optional(),
    subjects: z.array(z.string()).optional(),
    selfDeclaredSubjects: z.array(z.string()).optional(),
    bio: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

const RegisterBodySchema = z
  .object({
    email: z
      .string({ required_error: 'Email is required' })
      .email('Invalid email address format')
      .max(255, 'Email cannot exceed 255 characters'),
    password: z
      .string({ required_error: 'Password is required' })
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password cannot exceed 128 characters'),
    displayName: z
      .string()
      .trim()
      .min(1, 'Display name cannot be empty')
      .max(100, 'Display name cannot exceed 100 characters')
      .optional(),
  })
  .strict();

const LoginBodySchema = z.object({
  email: z
    .string({ required_error: 'Email is required' })
    .email('Invalid email address format'),
  password: z
    .string({ required_error: 'Password is required' })
    .min(1, 'Password is required'),
});

const ChangePasswordBodySchema = z.object({
  currentPassword: z
    .string({ required_error: 'Current password is required' })
    .min(1, 'Current password is required'),
  newPassword: z
    .string({ required_error: 'New password is required' })
    .min(8, 'New password must be at least 8 characters')
    .max(128, 'New password cannot exceed 128 characters'),
});

/**
 * Extracts session token exclusively from the configured HttpOnly cookie.
 * Per API_SPEC Section 2 and SECURITY_RULES Section 11, session tokens
 * are strictly cookie-based, preventing client-side token persistence (XSS).
 */
export function extractSessionToken(request: FastifyRequest): string | null {
  const cookieToken = request.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim().length > 0) {
    return cookieToken.trim();
  }

  return null;
}

/**
 * Creates a Fastify preHandler hook to enforce valid session authentication.
 * Rejects requests if session is expired, revoked, or account is deleted/suspended.
 */
export function createRequireAuth(service: AuthService) {
  return async function requireAuth(
    request: FastifyRequest,
    reply: FastifyReply,
  ) {
    const rawToken = extractSessionToken(request);
    if (!rawToken) {
      return reply.status(401).send({
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Authentication is required to access this resource',
          requestId: request.id,
        },
      });
    }

    const validation = await service.validateSession(rawToken);
    if (!validation) {
      return reply.status(401).send({
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Authentication is required to access this resource',
          requestId: request.id,
        },
      });
    }

    request.user = validation.user;
    request.session = validation.session;
  };
}

export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (
  fastify,
  opts,
) => {
  const service = opts.authService ?? defaultAuthService;
  const rbac = opts.rbacService ?? defaultRbacService;
  const dbInstance = opts.db ?? defaultDb;
  const concurrencyRegistry = opts.concurrencyRegistry ?? defaultConcurrencyRegistry;
  const requireAuth = createRequireAuth(service);

  async function buildUserProfileResponse(targetUser: User) {
    const [roles, permissions] = await Promise.all([
      rbac.getUserRoles(targetUser.id).then((r) => r.map((role) => role.roleSlug)),
      rbac.getUserPermissions(targetUser.id),
    ]);

    const rawProfileData = (targetUser.profileData as Record<string, any>) || {};
    const profileData = {
      curriculum: 'CBC' as const,
      selfDeclaredGrades: Array.isArray(rawProfileData.selfDeclaredGrades)
        ? rawProfileData.selfDeclaredGrades
        : [],
      selfDeclaredSubjects: Array.isArray(rawProfileData.selfDeclaredSubjects)
        ? rawProfileData.selfDeclaredSubjects
        : Array.isArray(rawProfileData.subjects)
          ? rawProfileData.subjects
          : [],
      tscNumber: rawProfileData.tscNumber ?? null,
      schoolId: rawProfileData.schoolId ?? null,
      countyId: rawProfileData.countyId ?? null,
      subCountyId: rawProfileData.subCountyId ?? null,
      wardId: rawProfileData.wardId ?? null,
      bio: rawProfileData.bio ?? null,
      ...(rawProfileData.title !== undefined ? { title: rawProfileData.title } : {}),
      ...(rawProfileData.specialization !== undefined
        ? { specialization: rawProfileData.specialization }
        : {}),
    };

    let schoolDto = null;
    if (profileData.schoolId) {
      const [schoolRecord] = await dbInstance
        .select({
          id: schools.id,
          name: schools.name,
          code: schools.code,
          schoolType: schools.schoolType,
          administrativeAreaId: schools.administrativeAreaId,
        })
        .from(schools)
        .where(eq(schools.id, profileData.schoolId))
        .limit(1);

      if (schoolRecord) {
        schoolDto = {
          id: schoolRecord.id,
          name: schoolRecord.name,
          code: schoolRecord.code ?? null,
          schoolType: schoolRecord.schoolType,
          countyId: schoolRecord.administrativeAreaId ?? profileData.countyId ?? null,
          subCountyId: profileData.subCountyId ?? null,
        };
      }
    }

    return {
      user: {
        id: targetUser.id,
        email: targetUser.email,
        displayName: targetUser.displayName,
        phone: targetUser.phone ?? null,
        status: targetUser.status,
        roles,
        permissions: Array.isArray(permissions) ? permissions : [],
        savedResourceVersionIds: Array.isArray(targetUser.savedResourceVersionIds)
          ? targetUser.savedResourceVersionIds
          : [],
        school: schoolDto,
        profileData,
        createdAt: targetUser.createdAt,
        updatedAt: targetUser.updatedAt,
      },
    };
  }

  /**
   * GET /api/v1/auth/csrf
   * Issues stateless HMAC-SHA256 CSRF token bound to active HttpOnly session cookie digest
   * or mints an opaque HttpOnly `csrf_ctx` pre-authentication context cookie.
   */
  fastify.get('/auth/csrf', async (request, reply) => {
    const data = issueCsrfBootstrap(request, reply, {
      nodeEnv: opts.nodeEnvOverride,
      csrfSecret: opts.csrfSecretOverride,
      csrfTokenTtlSeconds: opts.csrfTokenTtlSecondsOverride,
    });
    return reply.status(200).send({ data });
  });

  /**
   * POST /api/v1/auth/register
   * Creates identity.users + auth_identities + user_sessions atomically in single transaction.
   * Race-safe duplicate email handling returns 409 EMAIL_ALREADY_REGISTERED.
   */
  fastify.post(
    '/auth/register',
    { bodyLimit: AUTH_BODY_LIMIT_BYTES },
    async (request, reply) => {
      const parseResult = RegisterBodySchema.safeParse(request.body);
      if (!parseResult.success) {
        return reply.status(400).send({
          error: {
            code: 'INVALID_REQUEST_BODY',
            message:
              parseResult.error.issues[0]?.message ?? 'Invalid registration body',
            requestId: request.id,
          },
        });
      }

      try {
        const result = await concurrencyRegistry.runWithPermit(
          'auth_argon2',
          { request, reply },
          () =>
            service.register({
              email: parseResult.data.email,
              password: parseResult.data.password,
              displayName: parseResult.data.displayName,
              deviceMetadata: {
                userAgent: request.headers['user-agent'] ?? null,
                ip: request.ip,
              },
            }),
        );

      // Set HttpOnly session cookie without signing secret
      reply.setCookie(SESSION_COOKIE_NAME, result.sessionToken, {
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        expires: result.expiresAt,
      });

      return reply.status(201).send({
        data: {
          user: {
            id: result.user.id,
            email: result.user.email,
            displayName: result.user.displayName,
            status: result.user.status,
            createdAt: result.user.createdAt,
          },
          session: {
            expiresAt: result.expiresAt.toISOString(),
          },
        },
      });
    } catch (err: any) {
      if (err instanceof EmailAlreadyRegisteredError) {
        return reply.status(409).send({
          error: {
            code: err.code,
            message: err.message,
            requestId: request.id,
          },
        });
      }
      if (err instanceof AuthError) {
        return reply.status(err.statusCode).send({
          error: {
            code: err.code,
            message: err.message,
            requestId: request.id,
          },
        });
      }
      throw err;
    }
  });

  /**
   * POST /api/v1/auth/login
   * Validates credentials with Argon2id, checks deleted_at IS NULL & status = ACTIVE.
   * Returns generic 401 INVALID_CREDENTIALS on any failure.
   */
  fastify.post(
    '/auth/login',
    { bodyLimit: AUTH_BODY_LIMIT_BYTES },
    async (request, reply) => {
      const parseResult = LoginBodySchema.safeParse(request.body);
      if (!parseResult.success) {
        return reply.status(400).send({
          error: {
            code: 'INVALID_REQUEST_BODY',
            message:
              parseResult.error.issues[0]?.message ?? 'Invalid login body',
            requestId: request.id,
          },
        });
      }

      try {
        const result = await concurrencyRegistry.runWithPermit(
          'auth_argon2',
          { request, reply },
          () =>
            service.login({
              email: parseResult.data.email,
              password: parseResult.data.password,
              deviceMetadata: {
                userAgent: request.headers['user-agent'] ?? null,
                ip: request.ip,
              },
            }),
        );

      // Set fresh HttpOnly session cookie (session fixation protection)
      reply.setCookie(SESSION_COOKIE_NAME, result.sessionToken, {
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        expires: result.expiresAt,
      });

      return reply.status(200).send({
        data: {
          user: {
            id: result.user.id,
            email: result.user.email,
            displayName: result.user.displayName,
            status: result.user.status,
            createdAt: result.user.createdAt,
          },
          session: {
            expiresAt: result.expiresAt.toISOString(),
          },
        },
      });
    } catch (err: any) {
      if (err instanceof InvalidCredentialsError) {
        return reply.status(401).send({
          error: {
            code: err.code,
            message: err.message,
            requestId: request.id,
          },
        });
      }
      throw err;
    }
  });

  /**
   * POST /api/v1/auth/logout
   * Revokes server-side session and clears the session cookie.
   */
  fastify.post(
    '/auth/logout',
    { bodyLimit: AUTH_BODY_LIMIT_BYTES },
    async (request, reply) => {
      const rawToken = extractSessionToken(request);
      if (rawToken) {
        await service.logout(rawToken);
      }

      reply.clearCookie(SESSION_COOKIE_NAME, {
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
      });

      return reply.status(200).send({
        data: {
          success: true,
          message: 'Logged out successfully',
        },
      });
    },
  );

  /**
   * GET /api/v1/auth/me
   * Returns current authenticated user profile with roles, permissions, profileData, and school.
   * Requires active session and active/non-deleted user.
   */
  fastify.get('/auth/me', { preHandler: [requireAuth] }, async (request, reply) => {
    const user = request.user!;
    const data = await buildUserProfileResponse(user);
    return reply.status(200).send({ data });
  });

  /**
   * PATCH /api/v1/auth/me
   * Updates teacher profile metadata, name, phone, school, and curriculum specializations.
   * Strictly rejects role/permission modifications.
   */
  fastify.patch(
    '/auth/me',
    { bodyLimit: AUTH_BODY_LIMIT_BYTES, preHandler: [requireAuth] },
    async (request, reply) => {
      const parseResult = UpdateProfileBodySchema.safeParse(request.body);
      if (!parseResult.success) {
        return reply.status(400).send({
          error: {
            code: 'INVALID_REQUEST_BODY',
            message:
              parseResult.error.issues[0]?.message ?? 'Invalid profile update body',
            requestId: request.id,
          },
        });
      }

      if (!service.updateProfile) {
        return reply.status(501).send({
          error: {
            code: 'NOT_IMPLEMENTED',
            message: 'Profile update is not implemented on active auth service',
            requestId: request.id,
          },
        });
      }

      try {
        const updatedUser = await service.updateProfile(
          request.user!.id,
          parseResult.data,
        );
        const data = await buildUserProfileResponse(updatedUser);
        return reply.status(200).send({ data });
      } catch (err: any) {
        if (err instanceof InvalidCbcGradeError) {
          return reply.status(400).send({
            error: {
              code: err.code,
              message: err.message,
              requestId: request.id,
            },
          });
        }
        if (err instanceof AuthError) {
          return reply.status(err.statusCode).send({
            error: {
              code: err.code,
              message: err.message,
              requestId: request.id,
            },
          });
        }
        throw err;
      }
    },
  );

  /**
   * POST /api/v1/auth/change-password
   * Verifies current password, updates Argon2id hash, revokes ALL active sessions across devices,
   * and sets a new rotated HttpOnly session cookie (W1-AC-10).
   */
  fastify.post(
    '/auth/change-password',
    { bodyLimit: AUTH_BODY_LIMIT_BYTES, preHandler: [requireAuth] },
    async (request, reply) => {
      const parseResult = ChangePasswordBodySchema.safeParse(request.body);
      if (!parseResult.success) {
        return reply.status(400).send({
          error: {
            code: 'INVALID_REQUEST_BODY',
            message:
              parseResult.error.issues[0]?.message ?? 'Invalid password change body',
            requestId: request.id,
          },
        });
      }

      if (!service.changePassword) {
        return reply.status(501).send({
          error: {
            code: 'NOT_IMPLEMENTED',
            message: 'Password change is not supported by the active auth service.',
            requestId: request.id,
          },
        });
      }

      try {
        const result = await concurrencyRegistry.runWithPermit(
          'auth_argon2',
          { actorKey: request.user!.id, request, reply },
          () =>
            service.changePassword!({
              userId: request.user!.id,
              currentPassword: parseResult.data.currentPassword,
              newPassword: parseResult.data.newPassword,
              deviceMetadata: {
                userAgent: request.headers['user-agent'] ?? null,
                ip: request.ip,
              },
            }),
        );

        reply.setCookie(SESSION_COOKIE_NAME, result.sessionToken, {
          path: '/',
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          expires: result.expiresAt,
        });

        return reply.status(200).send({
          data: {
            success: true,
            session: {
              expiresAt: result.expiresAt.toISOString(),
            },
          },
        });
      } catch (err: any) {
        if (err instanceof AuthError) {
          return reply.status(err.statusCode).send({
            error: {
              code: err.code,
              message: err.message,
              requestId: request.id,
            },
          });
        }
        throw err;
      }
    },
  );
};
