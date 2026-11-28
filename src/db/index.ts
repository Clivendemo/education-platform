import dns from 'node:dns';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { env } from '../config/env.js';
import * as schemas from './schemas.js';

// Prioritize IPv4 on Node 18+ to prevent dual-stack DNS resolution timeouts on Windows and restrictive networks
if (typeof dns.setDefaultResultOrder === 'function') {
  dns.setDefaultResultOrder('ipv4first');
}

const { Pool } = pg;

let poolInstance: pg.Pool | null = null;
let dbInstance: NodePgDatabase<typeof schemas> | null = null;

const LOOPBACK_TEST_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

const FORBIDDEN_TEST_DATABASE_NAMES = new Set([
  'postgres',
  'template0',
  'template1',
  'education_platform',
  'elimupin',
  'defaultdb',
  'neondb',
  'main',
  'app',
  'db',
  'database',
  'dev',
  'development',
  'stage',
  'staging',
  'prod',
  'production',
  'live',
]);

const FORBIDDEN_TEST_DATABASE_TOKENS = new Set([
  'prod',
  'production',
  'staging',
  'stage',
  'live',
  'dev',
  'development',
]);

const ALLOWED_DISPOSABLE_DATABASE_TOKENS = new Set([
  'test',
  'tests',
  'testing',
  'disposable',
  'verify',
  'verification',
]);

export interface DatabaseConnectionSelectionInput {
  nodeEnv?: string;
  vitest?: string;
  databaseTestUrl?: string;
  databaseUrl?: string;
}

function normalizeDatabaseEndpoint(rawUrl: string): {
  hostname: string;
  port: string;
  dbName: string;
} | null {
  try {
    const parsed = new URL(rawUrl);
    return {
      hostname: parsed.hostname.toLowerCase(),
      port: parsed.port || '5432',
      dbName: decodeURIComponent(parsed.pathname.replace(/^\/+/, '')),
    };
  } catch {
    return null;
  }
}

/**
 * Resolves and validates the PostgreSQL connection URI without logging or echoing secrets.
 * In test mode (`NODE_ENV === 'test'` or `VITEST === 'true'`), requires `DATABASE_TEST_URL`,
 * forbids any fallback to `DATABASE_URL`, and validates loopback host + disposable DB naming.
 */
export function resolveDatabaseConnectionString(
  input: DatabaseConnectionSelectionInput = {
    nodeEnv: process.env.NODE_ENV === 'test' ? 'test' : env.NODE_ENV,
    vitest: process.env.VITEST,
    databaseTestUrl: env.DATABASE_TEST_URL,
    databaseUrl: env.DATABASE_URL,
  },
): { connectionString: string; isTest: boolean } {
  const isTest = input.nodeEnv === 'test' || input.vitest === 'true';

  if (!isTest) {
    if (!input.databaseUrl) {
      throw new Error('DATABASE_URL is not configured.');
    }
    return { connectionString: input.databaseUrl, isTest: false };
  }

  const rawTestUrl = input.databaseTestUrl?.trim();
  if (!rawTestUrl) {
    throw new Error(
      'Test mode requires DATABASE_TEST_URL to be configured; fallback to DATABASE_URL is forbidden.',
    );
  }

  const rawDatabaseUrl = input.databaseUrl?.trim();
  if (rawDatabaseUrl && rawTestUrl === rawDatabaseUrl) {
    throw new Error(
      'Test mode rejects DATABASE_TEST_URL because it must not equal DATABASE_URL.',
    );
  }

  let parsedTestUrl: URL;
  try {
    parsedTestUrl = new URL(rawTestUrl);
  } catch {
    throw new Error('Test mode DATABASE_TEST_URL must be a valid PostgreSQL connection URI.');
  }

  if (parsedTestUrl.protocol !== 'postgres:' && parsedTestUrl.protocol !== 'postgresql:') {
    throw new Error(
      'Test mode DATABASE_TEST_URL must use the postgres:// or postgresql:// scheme.',
    );
  }

  const hostname = parsedTestUrl.hostname.toLowerCase();
  if (!hostname || !LOOPBACK_TEST_HOSTS.has(hostname)) {
    throw new Error(
      'Test mode DATABASE_TEST_URL must target an approved loopback host (localhost, 127.0.0.1, or ::1).',
    );
  }

  const rawPath = parsedTestUrl.pathname.replace(/^\/+/, '');
  if (!rawPath || rawPath.includes('/')) {
    throw new Error(
      'Test mode DATABASE_TEST_URL must specify a single PostgreSQL database name in its path.',
    );
  }

  let dbName: string;
  try {
    dbName = decodeURIComponent(rawPath);
  } catch {
    throw new Error('Test mode DATABASE_TEST_URL contains an invalid database pathname.');
  }

  if (!/^[a-zA-Z0-9_.-]+$/.test(dbName)) {
    throw new Error('Test mode DATABASE_TEST_URL database name contains unsupported characters.');
  }

  const dbNameLower = dbName.toLowerCase();
  if (FORBIDDEN_TEST_DATABASE_NAMES.has(dbNameLower)) {
    throw new Error(
      'Test mode DATABASE_TEST_URL rejects generic or production-like database names.',
    );
  }

  const tokens = dbNameLower.split(/[_.-]+/).filter(Boolean);
  if (tokens.some((token) => FORBIDDEN_TEST_DATABASE_TOKENS.has(token))) {
    throw new Error(
      'Test mode DATABASE_TEST_URL rejects non-test environment tokens in database name.',
    );
  }

  const hasDisposableMarker = tokens.some(
    (token) =>
      ALLOWED_DISPOSABLE_DATABASE_TOKENS.has(token) ||
      /^(?:test|testing|disposable|verify|verification)(?:db)?$/.test(token),
  );
  if (!hasDisposableMarker) {
    throw new Error(
      'Test mode DATABASE_TEST_URL must identify a test, disposable, or verification database.',
    );
  }

  if (rawDatabaseUrl) {
    const normalizedTestEndpoint = normalizeDatabaseEndpoint(rawTestUrl);
    const normalizedDatabaseEndpoint = normalizeDatabaseEndpoint(rawDatabaseUrl);
    if (
      normalizedTestEndpoint &&
      normalizedDatabaseEndpoint &&
      normalizedTestEndpoint.hostname === normalizedDatabaseEndpoint.hostname &&
      normalizedTestEndpoint.port === normalizedDatabaseEndpoint.port &&
      normalizedTestEndpoint.dbName.toLowerCase() ===
        normalizedDatabaseEndpoint.dbName.toLowerCase()
    ) {
      throw new Error(
        'Test mode rejects DATABASE_TEST_URL because it targets the same database endpoint as DATABASE_URL.',
      );
    }
  }

  return { connectionString: rawTestUrl, isTest: true };
}

/**
 * Returns the singleton pg.Pool instance, initializing it lazily on first access.
 */
export function getDatabasePool(): pg.Pool {
  if (!poolInstance) {
    const { connectionString, isTest } = resolveDatabaseConnectionString();

    poolInstance = new Pool({
      connectionString,
      min: isTest ? 0 : env.DATABASE_POOL_MIN,
      max: isTest ? 10 : env.DATABASE_POOL_MAX,
      idleTimeoutMillis: isTest ? 30000 : 15000,
      connectionTimeoutMillis: 45000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      allowExitOnIdle: true,
    });

    // Attach error handler to individual clients to prevent unhandled ECONNRESET exceptions
    poolInstance.on('connect', (client) => {
      client.on('error', (err: Error) => {
        const isExpected =
          err.message.includes('Connection terminated unexpectedly') ||
          (err as { code?: string }).code === 'ECONNRESET' ||
          err.message.includes('socket hang up');
        if (!isExpected) {
          console.error('Database client error:', err.message);
        }
      });
    });

    // Catch errors on idle clients to prevent unhandled process crashes
    poolInstance.on('error', (err: Error) => {
      // In serverless and cloud-hosted PostgreSQL environments (e.g. Neon, AWS, Cloud SQL),
      // remote proxies and serverless backends routinely reap idle connections.
      // node-postgres automatically discards the terminated client from the pool.
      const isExpectedIdleClosure =
        err.message.includes('Connection terminated unexpectedly') ||
        (err as { code?: string }).code === 'ECONNRESET' ||
        err.message.includes('socket hang up');

      if (!isExpectedIdleClosure) {
        // Unexpected database pool error; log without credential leakage
        console.error('Unexpected error on idle database client:', err.message);
      }
    });
  }

  return poolInstance;
}

/**
 * Returns the Drizzle ORM instance wrapping the pooled database connection.
 */
export function getDb(): NodePgDatabase<typeof schemas> {
  if (!dbInstance) {
    const pool = getDatabasePool();
    dbInstance = drizzle(pool, { schema: schemas });
  }
  return dbInstance;
}

/**
 * Convenience export for Drizzle DB instance using lazy proxy.
 */
export const db = new Proxy({} as NodePgDatabase<typeof schemas>, {
  get(_target, prop) {
    const activeDb = getDb();
    return Reflect.get(activeDb, prop);
  },
});

export type AppDatabase = NodePgDatabase<typeof schemas>;

export interface DatabaseHealthResult {
  status: 'healthy' | 'unhealthy';
  latencyMs?: number;
  error?: string;
}

/**
 * Performs a lightweight health check query (`SELECT 1;`) against PostgreSQL.
 * Ensures connection strings and credentials are never leaked in error messages.
 */
export async function checkDatabaseHealth(): Promise<DatabaseHealthResult> {
  try {
    resolveDatabaseConnectionString();
  } catch (error) {
    return {
      status: 'unhealthy',
      error: error instanceof Error ? error.message : 'Database configuration is invalid.',
    };
  }

  const startTime = Date.now();
  try {
    const pool = getDatabasePool();
    const client = await pool.connect();
    try {
      await client.query('SELECT 1;');
      const latencyMs = Date.now() - startTime;
      return { status: 'healthy', latencyMs };
    } finally {
      client.release();
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown database connection error';
    // Sanitize any potential URL credentials from the error message
    const sanitizedError = errorMessage.replace(/:\/\/[^@]+@/, '://[REDACTED]@');
    return {
      status: 'unhealthy',
      error: sanitizedError,
    };
  }
}

/**
 * Gracefully shuts down the PostgreSQL connection pool.
 */
export async function closeDatabase(): Promise<void> {
  if (poolInstance) {
    // During Vitest test runner execution, retain the warm connection pool across sequential suites.
    // Vitest process will exit cleanly without hanging because allowExitOnIdle: true is configured on the pool.
    if (process.env.VITEST === 'true') {
      return;
    }
    const poolToClose = poolInstance;
    poolInstance = null;
    dbInstance = null;
    await poolToClose.end();
  }
}
