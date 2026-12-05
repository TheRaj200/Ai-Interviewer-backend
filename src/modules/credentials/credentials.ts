import { Hono } from 'hono';
import { z } from 'zod';
import { MongoServerError, type Db } from 'mongodb';
import { AppError } from '../../core/errors.js';
import { requireSession, requireAdmin, type AppContext } from '../../middleware/auth.js';
import type { Auth } from '../auth/auth.js';
import { encryptCredential, decryptCredential, type EncryptedCredential, type Keyring } from '../../infrastructure/encryption/credentials.js';
import { validateGeminiKey, verifyGenerationAccess } from '../../infrastructure/ai/gemini.js';

import { verifyGroq, type Provider } from '../../infrastructure/ai/groq.js';

type Credential = EncryptedCredential & { userId: string; provider: Provider; updatedAt: Date; revision: number };
const input = z.object({ apiKey: z.string().trim().min(20).max(256).regex(/^[A-Za-z0-9_.-]+$/) }).strict();

export async function ensureCredentialIndexes(db: Db) {
  await db.collection<Credential>('ai_credentials').createIndex({ userId: 1, provider: 1 }, { unique: true });
  await db.collection<Credential>('admin_ai_credentials').createIndex({ userId: 1, provider: 1 }, { unique: true });
}

export async function getProviderKey(db: Db, userId: string, ring: Keyring, admin = false, provider:Provider='gemini') {
  const row = await db.collection<Credential>(admin?'admin_ai_credentials':'ai_credentials').findOne({ userId, provider });
  if (!row) throw new AppError(409, 'AI_KEY_REQUIRED', 'Connect your '+provider+' API key first');
  return decryptCredential(row, admin?'admin:'+userId:userId, ring, provider);
}

export function createCredentialRoutes(db: Db, auth: Auth, ring: Keyring, model: string, admin = false, provider:Provider='gemini') {
  const router = new Hono<AppContext>();
  const store = db.collection<Credential>(admin?'admin_ai_credentials':'ai_credentials');
  const path=admin?'/admin/ai/credentials':provider==='groq'?'/ai/groq/credentials':'/ai/credentials';
  if(admin){router.use(path,requireSession(auth),requireAdmin());router.use(path+'/*',requireSession(auth),requireAdmin());}
  const session = requireSession(auth);
  const attempts = new Map<string, { count: number; until: number }>();
  function limit(userId: string) {
    const now = Date.now();
    for (const [id, item] of attempts) if (item.until <= now) attempts.delete(id);
    let item = attempts.get(userId);
    if (!item) {
      if (attempts.size >= 5000) throw new AppError(429, 'RATE_LIMITED', 'Try again shortly');
      item = { count: 0, until: now + 60_000 };
      attempts.set(userId, item);
    }
    if (++item.count > 5) throw new AppError(429, 'RATE_LIMITED', 'Try again in a minute');
  }
  async function recent(headers: Headers) {
    const data = await auth.api.getSession({ headers });
    if (!data || Date.now() - new Date(data.session.createdAt).getTime() > 10 * 60_000) throw new AppError(403, 'REAUTH_REQUIRED', 'Sign in again before changing your API key');
  }
  router.get(path, session, async c => {
    const row = await store.findOne({ userId: c.get('user').id, provider }, { projection: { updatedAt: 1 } });
    return c.json({ data: { connected: !!row, updatedAt: row?.updatedAt ?? null } });
  });
  router.put(path, session, async c => {
    const userId = c.get('user').id;
    await recent(c.req.raw.headers);
    limit(userId);
    const { apiKey } = input.parse(await c.req.json());
    const filter = { userId, provider };
    const old = await store.findOne(filter, { projection: { revision: 1 } });
    if(provider==='groq') await verifyGroq(apiKey);
    else await validateGeminiKey(apiKey, model);
    const encrypted = encryptCredential(apiKey, admin?'admin:'+userId:userId, ring, provider);
    const updatedAt = new Date();
    if (old) {
      const result = await store.updateOne({ ...filter, revision: old.revision }, { $set: { ...encrypted, updatedAt }, $inc: { revision: 1 } });
      if (!result.matchedCount) throw new AppError(409, 'CREDENTIAL_CONFLICT', 'Credential changed. Refresh and try again');
    } else {
      try { await store.insertOne({ ...filter, ...encrypted, updatedAt, revision: 1 }); }
      catch (error) {
        if (error instanceof MongoServerError && error.code === 11000) throw new AppError(409, 'CREDENTIAL_CONFLICT', 'Credential changed. Refresh and try again');
        throw error;
      }
    }
    return c.json({ data: { connected: true, updatedAt } });
  });
  router.delete(path, session, async c => {
    await recent(c.req.raw.headers);
    await store.deleteOne({ userId: c.get('user').id, provider });
    return c.json({ data: { connected: false } });
  });
  router.post(path+'/validate', session, async c => {
    const userId = c.get('user').id;
    limit(userId);
    const key = await getProviderKey(db, userId, ring, admin, provider);
    if(provider==='groq') await verifyGroq(key);
    else if (!admin && c.req.query('generation') === '1') await verifyGenerationAccess(key, model);
    else await validateGeminiKey(key, model);
    return c.json({ data: { valid: true } });
  });
  return router;
}
