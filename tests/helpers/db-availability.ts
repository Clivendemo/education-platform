import { resolveDatabaseConnectionString } from '../../src/db/index.js';

export interface TestDatabaseResolution {
  available: boolean;
  connectionString?: string;
  error?: string;
}

/**
 * Resolves and validates `DATABASE_TEST_URL` without initializing a PostgreSQL pool.
 * Enforces all strict validation rules in `src/db/index.ts` and never falls back to `DATABASE_URL`.
 */
export function getTestDatabaseResolution(
  envMap: NodeJS.ProcessEnv = process.env,
): TestDatabaseResolution {
  try {
    const { connectionString } = resolveDatabaseConnectionString({
      nodeEnv: 'test',
      vitest: 'true',
      databaseTestUrl: envMap.DATABASE_TEST_URL,
      databaseUrl: envMap.DATABASE_URL,
    });
    return {
      available: true,
      connectionString,
    };
  } catch (error) {
    return {
      available: false,
      error:
        error instanceof Error
          ? error.message
          : 'Test database configuration is invalid.',
    };
  }
}

export function resolveTestDatabaseUrl(
  envMap: NodeJS.ProcessEnv = process.env,
): string | undefined {
  return getTestDatabaseResolution(envMap).connectionString;
}

export function isTestDatabaseAvailable(
  envMap: NodeJS.ProcessEnv = process.env,
): boolean {
  return getTestDatabaseResolution(envMap).available;
}
