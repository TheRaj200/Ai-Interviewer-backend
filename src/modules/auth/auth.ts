import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import type { Db, MongoClient } from 'mongodb';
import type { Config } from '../../config/env.js';

export function createAuth(config: Config, db: Db, client: MongoClient) {
  return betterAuth({
    database: mongodbAdapter(db, { client }),
    baseURL: config.BETTER_AUTH_URL,
    secret: config.BETTER_AUTH_SECRET,
    trustedOrigins: [config.FRONTEND_URL],
    socialProviders: {
      google: { clientId: config.GOOGLE_CLIENT_ID, clientSecret: config.GOOGLE_CLIENT_SECRET },
    },
    user: {
      modelName: 'users',
      additionalFields: {
        suspended: { type: 'boolean', required: false, defaultValue: false, input: false },
        role: { type: 'string', required: false, defaultValue: 'user', input: false },
      },
    },
    session: { modelName: 'sessions', expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
    account: { modelName: 'accounts', encryptOAuthTokens: true },
    verification: { modelName: 'verifications' },
    rateLimit: { enabled: true, window: 60, max: 30, storage: 'memory' },
    advanced: { useSecureCookies: config.NODE_ENV === 'production' },
  });
}

export type Auth = ReturnType<typeof createAuth>;
