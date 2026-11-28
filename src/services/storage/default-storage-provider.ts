import { env } from '../../config/env.js';
import type { StorageProvider } from './storage-provider.interface.js';
import { CloudflareR2StorageProvider } from './r2-storage-provider.js';
import { MemoryStorageProvider } from './memory-storage-provider.js';

export function createDefaultStorageProvider(): StorageProvider {
  if (
    env.R2_ACCOUNT_ID &&
    env.R2_ACCESS_KEY_ID &&
    env.R2_SECRET_ACCESS_KEY
  ) {
    return new CloudflareR2StorageProvider({
      accountId: env.R2_ACCOUNT_ID,
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      bucketName: env.R2_BUCKET_NAME,
      endpoint: env.R2_ENDPOINT,
    });
  }

  if (env.NODE_ENV === 'production') {
    throw new Error(
      'SECURITY_CONFIG_ERROR: MemoryStorageProvider fallback is strictly prohibited in production; configure Cloudflare R2 credentials.',
    );
  }

  return new MemoryStorageProvider(env.R2_BUCKET_NAME);
}

export const defaultStorageProvider: StorageProvider = createDefaultStorageProvider();
