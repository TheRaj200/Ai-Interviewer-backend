import { Hono } from 'hono';
import { z } from 'zod';
import { MongoServerError, type Db } from 'mongodb';
import { AppError } from '../../core/errors.js';
import { requireAdmin, requireSession, type AppContext } from '../../middleware/auth.js';
import type { Auth } from '../auth/auth.js';

const slug = z.string().trim().min(1).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const topicInput = z.object({
  slug,
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500),
  order: z.number().int().min(0).max(10000).default(0),
}).strict();
const topicPatch = topicInput.omit({ slug: true }).partial().extend({ active: z.boolean().optional() }).strict().refine((value) => Object.keys(value).length > 0);
type Topic = z.infer<typeof topicInput> & { active: boolean; createdAt: Date; updatedAt: Date };

export async function ensureTopicIndexes(db: Db) {
  const topics = db.collection<Topic>('topics');
  await topics.createIndex({ slug: 1 }, { unique: true });
  await topics.createIndex({ active: 1, order: 1, slug: 1 });
}

export function createTopicRoutes(db: Db, auth: Auth) {
  const router = new Hono<AppContext>();
  const topics = db.collection<Topic>('topics');
  const projection = { _id: 0, slug: 1, name: 1, description: 1, order: 1, active: 1, updatedAt: 1 };

  router.get('/topics', requireSession(auth), async (c) => {
    const data = await topics.find({ active: true }, { projection }).sort({ order: 1, slug: 1 }).limit(200).toArray();
    return c.json({ data });
  });

  router.get('/admin/topics', requireSession(auth), requireAdmin(), async (c) => {
    const data = await topics.find({}, { projection }).sort({ order: 1, slug: 1 }).limit(200).toArray();
    return c.json({ data });
  });

  router.post('/admin/topics', requireSession(auth), requireAdmin(), async (c) => {
    const input = topicInput.parse(await c.req.json());
    const now = new Date();
    const topic: Topic = { ...input, active: true, createdAt: now, updatedAt: now };
    try {
      await topics.insertOne(topic);
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) throw new AppError(409, 'TOPIC_EXISTS', 'Topic slug is already in use');
      throw error;
    }
    return c.json({ data: { ...input, active: true, updatedAt: now } }, 201);
  });

  router.patch('/admin/topics/:slug', requireSession(auth), requireAdmin(), async (c) => {
    const id = slug.parse(c.req.param('slug'));
    const changes = topicPatch.parse(await c.req.json());
    const update: Partial<Topic> = { updatedAt: new Date() };
    if (changes.name !== undefined) update.name = changes.name;
    if (changes.description !== undefined) update.description = changes.description;
    if (changes.order !== undefined) update.order = changes.order;
    if (changes.active !== undefined) update.active = changes.active;
    const topic = await topics.findOneAndUpdate({ slug: id }, { $set: update }, { returnDocument: 'after', projection });
    if (!topic) throw new AppError(404, 'TOPIC_NOT_FOUND', 'Topic not found');
    return c.json({ data: topic });
  });
  return router;
}
