import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { AppError } from '../src/core/errors.js';
import { requireAdmin, requireSession, type AppContext } from '../src/middleware/auth.js';
import { createRateLimiter, requireTrustedOrigin } from '../src/middleware/security.js';

function createTestApp() {
  const app = new Hono<AppContext>();
  app.onError((error, c) => c.json({ error: error.message }, error instanceof AppError ? error.status : 500));
  return app;
}

describe('API security', () => {
  it('blocks suspended accounts before protected handlers',async()=>{
    const app=createTestApp();
    const auth={api:{getSession:async()=>({user:{id:'u',name:'Test',email:'test@example.com',role:'user',suspended:true}})}} as unknown as Parameters<typeof requireSession>[0];
    app.get('/',requireSession(auth),c=>c.json({ok:true}));
    expect((await app.request('/')).status).toBe(403);
  });
  it('rejects missing and foreign origins for writes', async () => {
    const app = createTestApp();
    app.use('*', requireTrustedOrigin('https://app.example.com'));
    app.post('/', (c) => c.json({ ok: true }));
    expect((await app.request('/', { method: 'POST' })).status).toBe(403);
    expect((await app.request('/', { method: 'POST', headers: { origin: 'https://evil.example.com' } })).status).toBe(403);
    expect((await app.request('/', { method: 'POST', headers: { origin: 'https://app.example.com' } })).status).toBe(200);
  });

  it('limits requests and resets after the window', async () => {
    let time = 100;
    const app = createTestApp();
    app.use('*', createRateLimiter({ max: 1, windowMs: 1000, now: () => time }));
    app.get('/', (c) => c.json({ ok: true }));
    expect((await app.request('/')).status).toBe(200);
    const rejected = await app.request('/');
    expect(rejected.status).toBe(429);
    expect(rejected.headers.get('retry-after')).toBe('1');
    time += 1000;
    expect((await app.request('/')).status).toBe(200);
  });

  it('rejects unauthenticated admin access', async () => {
    const app = createTestApp();
    app.get('/', requireAdmin(), (c) => c.json({ ok: true }));
    expect((await app.request('/')).status).toBe(401);
  });

  it('rejects regular users and accepts admins', async () => {
    for (const role of ['user', 'admin'] as const) {
      const app = createTestApp();
      app.use('*', async (c, next) => {
        c.set('user', { id: 'test', name: 'Test', email: 'test@example.com', role });
        await next();
      });
      app.get('/', requireAdmin(), (c) => c.json({ ok: true }));
      expect((await app.request('/')).status).toBe(role === 'admin' ? 200 : 403);
    }
  });
});
