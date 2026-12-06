import 'server-only';
import { z } from 'zod';

const DEFAULT_FASTIFY_INTERNAL_URL = 'http://127.0.0.1:3001';

const ServerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  FASTIFY_INTERNAL_URL: z
    .string()
    .trim()
    .url('FASTIFY_INTERNAL_URL must be a valid URL')
    .refine((val) => {
      const parsed = new URL(val);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    }, 'FASTIFY_INTERNAL_URL must use http: or https: protocol')
    .transform((val) => val.replace(/\/+$/, ''))
    .default(DEFAULT_FASTIFY_INTERNAL_URL),
});

export type ServerEnv = z.infer<typeof ServerEnvSchema>;

function isNextBuildPhase(envMap: NodeJS.ProcessEnv): boolean {
  if (envMap.NEXT_PHASE === 'phase-production-build') {
    return true;
  }
  if (envMap === process.env) {
    return process.argv.some(
      (arg) => arg === 'build' || arg === 'typegen' || arg.endsWith('next-build.js'),
    );
  }
  return false;
}

export function getServerEnv(envMap: NodeJS.ProcessEnv = process.env): ServerEnv {
  const rawInternalUrl = envMap.FASTIFY_INTERNAL_URL?.trim();
  if (
    !rawInternalUrl &&
    envMap.NODE_ENV === 'production' &&
    !isNextBuildPhase(envMap) &&
    envMap.ALLOW_DEFAULT_FASTIFY_INTERNAL_URL !== 'true'
  ) {
    throw new Error(
      'FASTIFY_INTERNAL_URL must be configured in production runtime unless ALLOW_DEFAULT_FASTIFY_INTERNAL_URL=true',
    );
  }

  return ServerEnvSchema.parse({
    NODE_ENV: envMap.NODE_ENV || undefined,
    FASTIFY_INTERNAL_URL: rawInternalUrl || undefined,
  });
}
