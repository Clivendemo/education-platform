import crypto from 'node:crypto';
import argon2 from 'argon2';
import { eq, and, gt, isNull } from 'drizzle-orm';
import { env } from '../config/env.js';
import { db as defaultDb, type AppDatabase } from '../db/index.js';
import {
  users,
  authIdentities,
  userSessions,
  roles,
  userRoles,
  type User,
  type UserSession,
} from '../db/schemas.js';
import {
  defaultNotificationService,
  type NotificationService,
} from './notification.service.js';
import { scrubSensitiveString } from '../utils/log-redactor.js';

// Default session TTL: 30 days
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE_NAME = env.SESSION_COOKIE_NAME;

export interface RegisterInput {
  email: string;
  password: string;
  displayName?: string | null;
  deviceMetadata?: Record<string, unknown>;
}

export interface LoginInput {
  email: string;
  password: string;
  deviceMetadata?: Record<string, unknown>;
}

export interface ChangePasswordInput {
  userId: string;
  currentPassword: string;
  newPassword: string;
  deviceMetadata?: Record<string, unknown>;
}

export interface AuthResult {
  user: User;
  sessionToken: string;
  expiresAt: Date;
}

export interface SessionValidationResult {
  user: User;
  session: UserSession;
}

export class AuthError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = 'AuthError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class EmailAlreadyRegisteredError extends AuthError {
  constructor(message = 'An account with this email address already exists.') {
    super(message, 409, 'EMAIL_ALREADY_REGISTERED');
  }
}

export class InvalidCredentialsError extends AuthError {
  constructor(message = 'Invalid email or password.') {
    super(message, 401, 'INVALID_CREDENTIALS');
  }
}

export class AuthenticationRequiredError extends AuthError {
  constructor(message = 'Authentication is required to access this resource.') {
    super(message, 401, 'UNAUTHENTICATED');
  }
}

export class InvalidCbcGradeError extends AuthError {
  constructor(message = 'Invalid CBC grade designation.') {
    super(message, 400, 'INVALID_CBC_GRADE');
  }
}

export const CANONICAL_CBC_GRADES = [
  'PP1', 'PP2',
  'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6',
  'Grade 7', 'Grade 8', 'Grade 9',
  'Grade 10', 'Grade 11', 'Grade 12',
] as const;

export const TRANSITIONAL_GRADES = ['Form 4'] as const;

export function normalizeTeacherGrade(raw: string): string {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase().replace(/\s+/g, ' ');

  // 1. Pre-Primary
  if (lower === 'pp1' || lower === 'pre-primary 1' || lower === 'pp 1') return 'PP1';
  if (lower === 'pp2' || lower === 'pre-primary 2' || lower === 'pp 2') return 'PP2';

  // 2. CBC Grades 1 through 12
  const gradeMatch = lower.match(/^(?:grade|g)\s*([1-9]|1[0-2])$/);
  if (gradeMatch) {
    return `Grade ${gradeMatch[1]}`;
  }
  const numMatch = lower.match(/^([1-9]|1[0-2])$/);
  if (numMatch) {
    return `Grade ${numMatch[1]}`;
  }

  // 3. Temporary 2027 Transitional Exception: Form 4 ONLY
  if (lower === 'form 4' || lower === 'form-4' || lower === 'f4' || lower === 'form4') {
    return 'Form 4';
  }

  // 4. Explicit Rejection of Legacy 8-4-4 designations (Form 1-3, Standard 1-8)
  if (/^(?:form|f)\s*[1-3]$/.test(lower) || /^(?:form-)[1-3]$/.test(lower)) {
    throw new InvalidCbcGradeError(
      'Form 1, 2, and 3 are not permitted. Only Form 4 is permitted as a temporary transitional grade through 2027.',
    );
  }

  if (/^(?:standard|std|class)\s*[1-8]$/.test(lower) || /^(?:standard-|std-)[1-8]$/.test(lower)) {
    throw new InvalidCbcGradeError(
      'Standard 1 through 8 are not permitted. ElimuPin uses Kenya CBC (Grade 1 through 12).',
    );
  }

  throw new InvalidCbcGradeError(
    `Unsupported grade: "${raw}". Must be a valid Kenya CBC grade (PP1–PP2, Grade 1–12) or Form 4 transitional.`,
  );
}

export interface UpdateProfileInput {
  displayName?: string;
  phone?: string | null;
  title?: string | null;
  tscNumber?: string | null;
  schoolId?: string | null;
  countyId?: string | null;
  subCountyId?: string | null;
  wardId?: string | null;
  curriculum?: string;
  specialization?: string | null;
  bio?: string | null;
  selfDeclaredGrades?: string[];
  selfDeclaredSubjects?: string[];
  subjects?: string[];
}

export interface AuthService {
  register(input: RegisterInput): Promise<AuthResult>;
  login(input: LoginInput): Promise<AuthResult>;
  logout(rawToken: string): Promise<void>;
  validateSession(rawToken: string): Promise<SessionValidationResult | null>;
  updateProfile?(userId: string, input: UpdateProfileInput): Promise<User>;
  changePassword?(input: ChangePasswordInput): Promise<AuthResult>;
  revokeAllUserSessions?(userId: string): Promise<number>;
}

export class DefaultAuthService implements AuthService {
  private dummyHash: string | null = null;

  constructor(
    private readonly db: AppDatabase = defaultDb,
    private readonly notificationService: NotificationService = defaultNotificationService,
  ) {}

  /**
   * Lazily initialized dummy Argon2id hash used to mitigate timing attacks
   * when an unknown email is submitted to login.
   */
  private async getDummyHash(): Promise<string> {
    if (!this.dummyHash) {
      this.dummyHash = await argon2.hash('ElimuPinDummyPasswordTimingMitigation123!', {
        type: argon2.argon2id,
      });
    }
    return this.dummyHash;
  }

  /**
   * Hashes raw session token with SHA-256 for secure DB persistence.
   * Neither raw session tokens nor token hashes are ever logged.
   */
  public hashSessionToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }

  /**
   * Generates a cryptographically secure 256-bit random session token.
   */
  public generateSessionToken(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  /**
   * Register a new user atomically in a single database transaction.
   * Race-safe against duplicate emails via database unique constraints.
   */
  async register(input: RegisterInput): Promise<AuthResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const trimmedDisplayName = input.displayName?.trim() || null;

    // Hash password with Argon2id before beginning transaction
    const passwordHash = await argon2.hash(input.password, {
      type: argon2.argon2id,
    });

    const rawSessionToken = this.generateSessionToken();
    const tokenHash = this.hashSessionToken(rawSessionToken);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    try {
      return await this.db.transaction(async (tx) => {
        // 1. Resolve default standard_user role BEFORE inserting any rows (fails closed if missing)
        const [standardRole] = await tx
          .select({ id: roles.id })
          .from(roles)
          .where(eq(roles.slug, 'standard_user'))
          .limit(1);

        if (!standardRole) {
          throw new AuthError(
            'Registration failed: Default role standard_user is not configured.',
            500,
            'DEFAULT_ROLE_NOT_CONFIGURED',
          );
        }

        // 2. Create central user profile
        const [user] = await tx
          .insert(users)
          .values({
            email: normalizedEmail,
            displayName: trimmedDisplayName,
            status: 'ACTIVE',
          })
          .returning();

        // 3. Create authentication identity
        await tx.insert(authIdentities).values({
          userId: user.id,
          provider: 'LOCAL_PASSWORD',
          providerSubject: normalizedEmail,
          email: normalizedEmail,
          passwordHash,
          status: 'ACTIVE',
        });

        // 4. Create server-side session
        await tx.insert(userSessions).values({
          userId: user.id,
          tokenHash,
          expiresAt,
          deviceMetadata: input.deviceMetadata ?? {},
        });

        // 5. Assign default standard_user role atomically
        await tx.insert(userRoles).values({
          userId: user.id,
          roleId: standardRole.id,
          scopeType: null,
          scopeId: null,
          status: 'ACTIVE',
        });

        return {
          user,
          sessionToken: rawSessionToken,
          expiresAt,
        };
      });
    } catch (err: any) {
      const isUniqueViolation =
        err?.code === '23505' ||
        err?.cause?.code === '23505' ||
        err?.cause?.cause?.code === '23505' ||
        (typeof err?.message === 'string' &&
          err.message.includes('duplicate key value violates unique constraint'));

      if (isUniqueViolation) {
        throw new EmailAlreadyRegisteredError();
      }
      throw err;
    }
  }

  /**
   * Authenticate user with email and password.
   * Timing-safe, respects account status and logical deletion (deleted_at).
   */
  async login(input: LoginInput): Promise<AuthResult> {
    const normalizedEmail = input.email.trim().toLowerCase();

    const records = await this.db
      .select({
        authIdentity: authIdentities,
        user: users,
      })
      .from(authIdentities)
      .innerJoin(users, eq(authIdentities.userId, users.id))
      .where(
        and(
          eq(authIdentities.provider, 'LOCAL_PASSWORD'),
          eq(authIdentities.providerSubject, normalizedEmail),
        ),
      )
      .limit(1);

    if (records.length === 0) {
      await argon2.verify(await this.getDummyHash(), input.password);
      throw new InvalidCredentialsError();
    }

    const { authIdentity, user } = records[0];

    if (!authIdentity.passwordHash) {
      await argon2.verify(await this.getDummyHash(), input.password);
      throw new InvalidCredentialsError();
    }

    const passwordMatches = await argon2.verify(
      authIdentity.passwordHash,
      input.password,
    );

    if (!passwordMatches) {
      throw new InvalidCredentialsError();
    }

    if (user.deletedAt !== null || user.status !== 'ACTIVE' || authIdentity.status !== 'ACTIVE') {
      throw new InvalidCredentialsError();
    }

    const rawSessionToken = this.generateSessionToken();
    const tokenHash = this.hashSessionToken(rawSessionToken);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    await this.db.insert(userSessions).values({
      userId: user.id,
      tokenHash,
      expiresAt,
      deviceMetadata: input.deviceMetadata ?? {},
    });

    return {
      user,
      sessionToken: rawSessionToken,
      expiresAt,
    };
  }

  /**
   * Atomically updates a user's password, revokes ALL active sessions across every device,
   * and issues one fresh rotated session for the authenticated caller (W1-AC-10).
   */
  async changePassword(input: ChangePasswordInput): Promise<AuthResult> {
    const records = await this.db
      .select({
        authIdentity: authIdentities,
        user: users,
      })
      .from(authIdentities)
      .innerJoin(users, eq(authIdentities.userId, users.id))
      .where(
        and(
          eq(authIdentities.userId, input.userId),
          eq(authIdentities.provider, 'LOCAL_PASSWORD'),
        ),
      )
      .limit(1);

    if (records.length === 0) {
      await argon2.verify(await this.getDummyHash(), input.currentPassword);
      throw new InvalidCredentialsError('Current password is invalid.');
    }

    const { authIdentity, user } = records[0];

    if (
      !authIdentity.passwordHash ||
      user.deletedAt !== null ||
      user.status !== 'ACTIVE' ||
      authIdentity.status !== 'ACTIVE'
    ) {
      await argon2.verify(await this.getDummyHash(), input.currentPassword);
      throw new InvalidCredentialsError('Current password is invalid.');
    }

    const currentMatches = await argon2.verify(
      authIdentity.passwordHash,
      input.currentPassword,
    );
    if (!currentMatches) {
      throw new InvalidCredentialsError('Current password is invalid.');
    }

    if (input.currentPassword === input.newPassword) {
      throw new AuthError(
        'New password must differ from the current password.',
        400,
        'PASSWORD_UNCHANGED',
      );
    }

    const newPasswordHash = await argon2.hash(input.newPassword, {
      type: argon2.argon2id,
    });
    const rawSessionToken = this.generateSessionToken();
    const tokenHash = this.hashSessionToken(rawSessionToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

    const rotatedSessionId = await this.db.transaction(async (tx) => {
      await tx
        .update(authIdentities)
        .set({
          passwordHash: newPasswordHash,
          updatedAt: now,
        })
        .where(eq(authIdentities.id, authIdentity.id));

      // Revoke ALL existing active sessions for this user across all devices (W1-AC-10)
      await tx
        .update(userSessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(userSessions.userId, user.id),
            isNull(userSessions.revokedAt),
          ),
        );

      // Issue a single fresh rotated session for the caller
      const [insertedSession] = await tx
        .insert(userSessions)
        .values({
          userId: user.id,
          tokenHash,
          expiresAt,
          deviceMetadata: input.deviceMetadata ?? {},
        })
        .returning({ id: userSessions.id });

      return insertedSession?.id ?? crypto.randomUUID();
    });

    try {
      await this.notificationService.dispatch({
        userId: user.id,
        category: 'SECURITY',
        notificationType: 'PASSWORD_CHANGED',
        priority: 'HIGH',
        channels: ['IN_APP', 'EMAIL'],
        entityType: 'USER',
        entityId: user.id,
        deduplicationKey: `security:password-changed:${rotatedSessionId}`,
        title: 'Your password was changed',
        message:
          'Your ElimuPin account password was recently changed and all other active sessions were signed out. If you did not make this change, please contact support immediately.',
        metadata: {
          changedAt: now.toISOString(),
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? scrubSensitiveString(err.message) : 'Unknown error';
      console.warn(
        `[AuthService] Failed to dispatch password change notification for user ${user.id}: ${msg}`,
      );
    }

    return {
      user,
      sessionToken: rawSessionToken,
      expiresAt,
    };
  }

  /**
   * Revokes all active sessions for a user (used on administrative password reset / credential compromise).
   */
  async revokeAllUserSessions(userId: string): Promise<number> {
    const now = new Date();
    const revoked = await this.db
      .update(userSessions)
      .set({ revokedAt: now })
      .where(
        and(
          eq(userSessions.userId, userId),
          isNull(userSessions.revokedAt),
        ),
      )
      .returning({ id: userSessions.id });

    return revoked.length;
  }

  /**
   * Validates an active session token and verifies user status.
   * Returns null if session is expired, revoked, or if user account is deleted/suspended/disabled.
   */
  async validateSession(rawToken: string): Promise<SessionValidationResult | null> {
    if (!rawToken || typeof rawToken !== 'string') {
      return null;
    }

    const tokenHash = this.hashSessionToken(rawToken);
    const now = new Date();

    const records = await this.db
      .select({
        session: userSessions,
        user: users,
      })
      .from(userSessions)
      .innerJoin(users, eq(userSessions.userId, users.id))
      .where(
        and(
          eq(userSessions.tokenHash, tokenHash),
          isNull(userSessions.revokedAt),
          gt(userSessions.expiresAt, now),
        ),
      )
      .limit(1);

    if (records.length === 0) {
      return null;
    }

    const { session, user } = records[0];

    if (user.deletedAt !== null || user.status !== 'ACTIVE') {
      return null;
    }

    this.db
      .update(userSessions)
      .set({ lastSeenAt: now })
      .where(eq(userSessions.id, session.id))
      .catch(() => {
        // Non-critical background timestamp update failure ignored
      });

    return { session, user };
  }

  /**
   * Updates an authenticated teacher's profile details and self-declared specializations.
   * Enforces CBC grade normalization and Form 4 transitional exception.
   */
  async updateProfile(userId: string, input: UpdateProfileInput): Promise<User> {
    const [existing] = await this.db
      .select()
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .limit(1);

    if (!existing) {
      throw new AuthenticationRequiredError('User not found.');
    }

    const currentProfileData = (existing.profileData as Record<string, any>) || {};
    const updatedProfileData: Record<string, any> = {
      ...currentProfileData,
      curriculum: 'CBC',
    };

    if (input.selfDeclaredGrades !== undefined) {
      const normalizedGrades = input.selfDeclaredGrades.map(normalizeTeacherGrade);
      // Deduplicate preserving order
      updatedProfileData.selfDeclaredGrades = Array.from(new Set(normalizedGrades));
    }

    if (input.selfDeclaredSubjects !== undefined || input.subjects !== undefined) {
      const rawSubjects = input.subjects ?? input.selfDeclaredSubjects ?? [];
      const sanitizedSubjects = rawSubjects
        .map((s) => s.trim())
        .filter((s) => s.length >= 2 && s.length <= 100);

      // Deduplicate case-insensitively
      const seen = new Set<string>();
      const deduped: string[] = [];
      for (const subj of sanitizedSubjects) {
        const lower = subj.toLowerCase();
        if (!seen.has(lower)) {
          seen.add(lower);
          deduped.push(subj);
        }
      }
      updatedProfileData.selfDeclaredSubjects = deduped.slice(0, 20);
      updatedProfileData.subjects = deduped.slice(0, 20);
    }

    if (input.title !== undefined) {
      updatedProfileData.title = input.title?.trim() || null;
    }
    if (input.specialization !== undefined) {
      updatedProfileData.specialization = input.specialization || null;
    }
    if (input.tscNumber !== undefined) {
      updatedProfileData.tscNumber = input.tscNumber?.trim() || null;
    }
    if (input.schoolId !== undefined) {
      updatedProfileData.schoolId = input.schoolId || null;
    }
    if (input.countyId !== undefined) {
      updatedProfileData.countyId = input.countyId || null;
    }
    if (input.subCountyId !== undefined) {
      updatedProfileData.subCountyId = input.subCountyId || null;
    }
    if (input.wardId !== undefined) {
      updatedProfileData.wardId = input.wardId || null;
    }
    if (input.bio !== undefined) {
      updatedProfileData.bio = input.bio?.trim() || null;
    }

    const updateFields: Record<string, any> = {
      profileData: updatedProfileData,
      updatedAt: new Date(),
    };

    if (input.displayName !== undefined) {
      updateFields.displayName = input.displayName.trim();
    }
    if (input.phone !== undefined) {
      updateFields.phone = input.phone?.trim() || null;
    }

    const [updatedUser] = await this.db
      .update(users)
      .set(updateFields)
      .where(eq(users.id, userId))
      .returning();

    return updatedUser;
  }

  /**
   * Revoke an active session.
   */
  async logout(rawToken: string): Promise<void> {
    if (!rawToken || typeof rawToken !== 'string') {
      return;
    }

    const tokenHash = this.hashSessionToken(rawToken);
    await this.db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(userSessions.tokenHash, tokenHash),
          isNull(userSessions.revokedAt),
        ),
      );
  }
}

export const defaultAuthService: AuthService = new DefaultAuthService();
