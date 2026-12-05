import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import { recordError } from './core/error-events.js';
import { AppError } from './core/errors.js';

import { createMonitoringRoutes } from './modules/admin/monitoring.js';
import { createLeaderboardRoutes } from './modules/leaderboard/routes.js';
import { createInterviewRoutes } from './modules/interviews/routes.js';
import { createAiRoutes } from './modules/ai/routes.js';
import { createCredentialRoutes } from './modules/credentials/credentials.js';
import type { Keyring } from './infrastructure/encryption/credentials.js';
import type { Db, MongoClient } from 'mongodb';
import { createQuestionRoutes } from './modules/questions/questions.js';
import { createTopicRoutes } from './modules/topics/topics.js';
import type { Auth } from './modules/auth/auth.js';

import { requireSession, type AppContext } from './middleware/auth.js';
import { createRateLimiter, requireTrustedOrigin } from './middleware/security.js';

export function createApp(options: { frontendOrigin: string; logger: Logger; ready: () => Promise<boolean>; auth?: Auth; db?: Db; client?: MongoClient; ai?: { ring: Keyring; model: string; adminKey?: string | undefined; liveModel?: string | undefined } }) {
  const app = new Hono<AppContext>();

  app.use('*', async (c, next) => {
    const requestId = randomUUID();
    c.set('requestId', requestId);
    c.header('X-Request-ID', requestId);
    const started = performance.now();
    await next();
    options.logger.info({ requestId, method: c.req.method, status: c.res.status, durationMs: Math.round(performance.now() - started) }, 'request');
  });
  app.use('*', secureHeaders());
  app.use('/api/*', cors({ origin: options.frontendOrigin, credentials: true, allowHeaders: ['Content-Type', 'Idempotency-Key'], exposeHeaders: ['X-Request-ID'] }));
  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  });
  const normalBody = bodyLimit({
    maxSize: 128 * 1024,
    onError: () => { throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request payload too large'); },
  });
  const draftBody = bodyLimit({
    maxSize: 256 * 1024,
    onError: () => { throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Code draft exceeds payload limit'); },
  });
  const audioBody = bodyLimit({maxSize: 1024*1024, onError:()=>{throw new AppError(413,'PAYLOAD_TOO_LARGE','Voice answer exceeds 1 MB');}});
  app.use('/api/*',(c,next)=> {
    if (c.req.method==='POST' && /^\/api\/v1\/interviews\/[a-f0-9]{24}\/groq-turn$/i.test(c.req.path)) return audioBody(c,next);
    if (c.req.method==='PUT' && /^\/api\/v1\/interviews\/[a-f0-9]{24}\/draft$/i.test(c.req.path)) return draftBody(c,next);
    return normalBody(c,next);
  });

  app.use('/api/v1/*', requireTrustedOrigin(options.frontendOrigin));
  app.use('/api/v1/*', createRateLimiter());
  app.use('/api/v1/*',async(c,next)=>{
    if(['POST','PUT','PATCH','DELETE'].includes(c.req.method)&&c.req.header('content-type')?.toLowerCase().includes('application/json')){
      try{await c.req.json();}catch{throw new AppError(400,'INVALID_JSON','Request body must contain valid JSON');}
    }
    await next();
  });

  app.get('/health', (c) => c.json({ data: { status: 'ok' } }));
  app.get('/ready', async (c) => {
    if (!(await options.ready())) {
      throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database unavailable');
    }
    return c.json({ data: { status: 'ready' } });
  });

  const auth = options.auth;
  if (auth) {
    app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));
    app.get('/api/v1/me', requireSession(auth), (c) => {
      const { id, name, email, image, role } = c.get('user');
      return c.json({ data: { id, name, email, image, role: role === 'admin' ? 'admin' : 'user' } });
    });
  }

  if (auth && options.db) {
    app.route('/api/v1', createMonitoringRoutes(options.db, auth, options.client));
    app.route('/api/v1', createLeaderboardRoutes(auth));
    app.route('/api/v1', createTopicRoutes(options.db, auth));
    app.route('/api/v1', createQuestionRoutes(options.db, auth));
    if (options.ai) {
      app.route('/api/v1', createCredentialRoutes(options.db, auth, options.ai.ring, options.ai.model));
      app.route('/api/v1', createCredentialRoutes(options.db, auth, options.ai.ring, options.ai.model, true));
      app.route('/api/v1', createCredentialRoutes(options.db, auth, options.ai.ring, options.ai.model, false, 'groq'));
      app.route('/api/v1', createAiRoutes(options.db, auth, options.ai.model, options.ai.ring, options.ai.adminKey));
      app.route('/api/v1', createInterviewRoutes(options.db, auth, options.ai.ring, options.ai.model, options.ai.liveModel));
    }
  }

  app.get('/api/v1', (c) => c.json({ data: { version: 'v1' } }));
  app.notFound((c) => c.json({ error: { code: 'RESOURCE_NOT_FOUND', message: 'Endpoint not found', requestId: c.get('requestId') } }, 404));
  app.onError(async (error, c) => {
    const requestId = c.get('requestId');
    if (error instanceof AppError) {
      if(error.diagnostic||error.status>=500)await recordError(options.db,options.logger,{requestId,method:c.req.method,route:c.req.routePath,status:error.status,code:error.code,...(error.diagnostic?{provider:error.diagnostic}:{})});
      return c.json({ error: { code: error.code, message: error.message, requestId } }, error.status);
    }
    if (error instanceof ZodError) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid input', requestId } }, 400);
    }
    if (error instanceof HTTPException && error.status < 500) {
      return c.json({ error: { code: 'REQUEST_FAILED', message: 'Request rejected', requestId } }, error.status);
    }
    await recordError(options.db,options.logger,{requestId,method:c.req.method,route:c.req.routePath,status:500,code:'INTERNAL_SERVER_ERROR'});
    return c.json({ error: { code: 'INTERNAL_SERVER_ERROR', message: 'Something went wrong', requestId } }, 500);
  });
  return app;
}
