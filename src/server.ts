import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { parseEnv } from './config/env.js';
import { createLogger } from './core/logger.js';
import { createDatabase } from './infrastructure/database/mongodb.js';

import { ensureInterviewIndexes } from './modules/interviews/routes.js';
import { ensureCredentialIndexes } from './modules/credentials/credentials.js';
import { parseKeyring } from './infrastructure/encryption/credentials.js';
import { ensureQuestionIndexes } from './modules/questions/questions.js';
import { ensureTopicIndexes } from './modules/topics/topics.js';
import { createAuth } from './modules/auth/auth.js';

async function main() {
  const config = parseEnv(process.env);
  const logger = createLogger(config.LOG_LEVEL);
  const ring = parseKeyring(config.AI_KEYRING, config.AI_KEY_VERSION);
  const database = createDatabase(config);
  try {
    await database.connect();
    await ensureTopicIndexes(database.db);
    await ensureQuestionIndexes(database.db);
    await ensureCredentialIndexes(database.db);
    await ensureInterviewIndexes(database.db);
  } catch {
    await database.close();
    throw new Error('Database connection failed');
  }
  const app = createApp({ frontendOrigin: config.FRONTEND_URL, logger, ready: database.ready, db: database.db, ai: { ring, model: config.GEMINI_MODEL, adminKey: config.ADMIN_GEMINI_API_KEY }, auth: createAuth(config, database.db, database.client) });
  const server = serve({ fetch: app.fetch, port: config.PORT, hostname: '0.0.0.0' });
  let closing = false;
  function shutdown() {
    if (closing) return;
    closing = true;
    const timer = setTimeout(() => process.exit(1), 10_000);
    timer.unref();
    server.close((error) => {
      void database.close().then(() => {
        clearTimeout(timer);
        process.exit(error ? 1 : 0);
      }).catch(() => process.exit(1));
    });
  }
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  logger.info({ port: config.PORT }, 'server started');
}

main().catch(() => {
  console.error('Backend startup failed; check environment and database connectivity');
  process.exit(1);
});
