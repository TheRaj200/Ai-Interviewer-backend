import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { parseEnv } from './config/env.js';
import { createLogger } from './core/logger.js';
import { createDatabase } from './infrastructure/database/mongodb.js';

import { ensureMonitoringIndexes } from './modules/admin/monitoring.js';
import { ensureErrorEventIndexes } from './core/error-events.js';
import { ensureLeaderboardIndexes } from './modules/leaderboard/ledger.js';
import { ensureInterviewIndexes } from './modules/interviews/routes.js';
import { ensureCredentialIndexes } from './modules/credentials/credentials.js';
import { parseKeyring } from './infrastructure/encryption/credentials.js';
import { ensureQuestionIndexes } from './modules/questions/questions.js';
import { ensureTopicIndexes } from './modules/topics/topics.js';
import { createAuth } from './modules/auth/auth.js';

let startupStage = 'environment validation';
function safeErrorKind(error: unknown) {
  const name = error instanceof Error ? error.name : '';
  const allowed = ['MongoServerSelectionError','MongoServerError','MongoNetworkError','MongoParseError','MongoNetworkTimeoutError','SyntaxError','TypeError'];
  const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'number' ? error.code : undefined;
  return { kind: allowed.includes(name) ? name : 'Error', code };
}
async function main() {
  const config = parseEnv(process.env);
  const logger = createLogger(config.LOG_LEVEL);
  startupStage = 'AI_KEYRING validation';
  const ring = parseKeyring(config.AI_KEYRING, config.AI_KEY_VERSION);
  startupStage = 'MongoDB URI parsing';
  const database = createDatabase(config);
  try {
    startupStage = 'MongoDB connection and ping';
    await database.connect();
    startupStage = 'topic indexes';
    await ensureTopicIndexes(database.db);
    startupStage = 'question indexes';
    await ensureQuestionIndexes(database.db);
    startupStage = 'credential indexes';
    await ensureCredentialIndexes(database.db);
    if(config.BOOTSTRAP_ADMIN_EMAIL){
      startupStage = 'admin bootstrap';
      const result=await database.db.collection('users').updateOne({email:config.BOOTSTRAP_ADMIN_EMAIL.toLowerCase(),emailVerified:true},{$set:{role:'admin'}});
      logger.info({matched:result.matchedCount,modified:result.modifiedCount},'admin bootstrap result');
    }
    startupStage = 'interview indexes';
    await ensureInterviewIndexes(database.db);
    startupStage = 'leaderboard indexes';
    await ensureLeaderboardIndexes(database.db);
    startupStage = 'error event indexes';
    await ensureErrorEventIndexes(database.db);
    startupStage = 'admin monitoring indexes';
    await ensureMonitoringIndexes(database.db);
  } catch (error) {
    await database.close().catch(() => undefined);
    throw error;
  }
  startupStage = 'authentication and application initialization';
  const app = createApp({ frontendOrigin: config.FRONTEND_URL, logger, ready: database.ready, db: database.db, client: database.client, ai: { ring, model: config.GEMINI_MODEL, adminKey: config.ADMIN_GEMINI_API_KEY, liveModel: config.GEMINI_LIVE_MODEL }, auth: createAuth(config, database.db, database.client) });
  startupStage = 'HTTP server startup';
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

main().catch((error: unknown) => {
  const details = safeErrorKind(error);
  const envMessage = startupStage === 'environment validation' && error instanceof Error && /^Invalid environment variables: [A-Z_, ]+$/.test(error.message) ? error.message : undefined;
  console.error('Backend startup failed', { stage: startupStage, ...details, ...(envMessage ? { message: envMessage } : {}) });
  process.exit(1);
});
