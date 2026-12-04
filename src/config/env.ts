import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\//),
  MONGODB_DATABASE: z.string().regex(/^[a-zA-Z0-9_-]+$/).default('ai_interviewer'),
  FRONTEND_URL: z.string().url().refine((value) => {
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
    } catch {
      return false;
    }
  }),
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.string().url(),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  AI_KEYRING: z.string().min(2),
  AI_KEY_VERSION: z.coerce.number().int().positive().default(1),
  BOOTSTRAP_ADMIN_EMAIL: z.string().trim().email().optional(),
  ADMIN_GEMINI_API_KEY: z.string().min(20).optional(),
  GEMINI_LIVE_MODEL: z.string().regex(/^gemini-[a-zA-Z0-9.-]+$/).optional(),
  GEMINI_MODEL: z.string().regex(/^gemini-[a-zA-Z0-9.-]+$/),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export function parseEnv(input: NodeJS.ProcessEnv) {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new Error('Invalid environment variables: ' + result.error.issues.map((issue) => issue.path.join('.')).join(', '));
  }
  return result.data;
}

export type Config = ReturnType<typeof parseEnv>;
