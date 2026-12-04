import { Hono } from 'hono';
import { z } from 'zod';
import { ObjectId, type Db, type Filter } from 'mongodb';
import { AppError } from '../../core/errors.js';
import { requireSession, requireAdmin, type AppContext } from '../../middleware/auth.js';
import type { Auth } from '../auth/auth.js';

const difficulty = z.enum(['easy', 'medium', 'hard']);
const kind = z.enum(['theory', 'coding', 'debugging']);
const idSchema = z.string().regex(/^[a-f0-9]{24}$/i);
export const practiceCase=z.object({input:z.string().min(1).max(2000),expected:z.string().min(1).max(2000)}).strict();
export const questionInput = z.object({
  topicSlug: z.string().min(1).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: z.string().trim().min(1).max(160),
  prompt: z.string().trim().min(1).max(12000),
  answer: z.string().trim().min(1).max(20000),
  difficulty,
  kind,
  samples:z.array(practiceCase).max(3).optional(),
  hiddenTests:z.array(practiceCase).max(5).optional(),
}).strict();
type Content = z.infer<typeof questionInput>;
function canonical(value:unknown):string{
 if(value===null||typeof value!=='object')return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 const obj=value as Record<string,unknown>;
 return '{'+Object.keys(obj).sort().map(k=>JSON.stringify(k)+':'+canonical(obj[k])).join(',')+'}';
}
export function validatePracticeCases(content:Content){
 const cases=[...(content.samples??[]),...(content.hiddenTests??[])];
 if(content.kind==='theory'&&cases.length)throw new AppError(422,'INVALID_TEST_CASES','Theory questions cannot contain test cases');
 const seen=new Set<string>();
 for(const item of cases){
  try{
   const key=canonical(JSON.parse(item.input));canonical(JSON.parse(item.expected));
   if(seen.has(key))throw new Error('duplicate');seen.add(key);
  }catch{throw new AppError(422,'INVALID_TEST_CASES','Test cases must contain valid JSON and distinct inputs');}
 }
}
export function publicPractice(published:Content & {version:number;publishedAt:Date}){
 const {topicSlug,title,prompt,answer,difficulty,kind,version,publishedAt}=published;
 return {topicSlug,title,prompt,answer,difficulty,kind,version,publishedAt,samples:published.samples??[]};
}
type Question = {
  draft: Content;
  revision: number;
  published: (Content & { version: number; publishedAt: Date }) | null;
  archived: boolean;
  createdBy: string;
  updatedAt: Date;
};
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const editInput = z.object({ expectedRevision: revision, content: questionInput }).strict();
const publishInput = z.object({ expectedRevision: revision }).strict();
const archiveInput = z.object({ expectedRevision: revision, archived: z.boolean() }).strict();
const queryInput = z.object({
  topic: z.string().max(60).optional(),
  difficulty: difficulty.optional(),
  kind: kind.optional(),
  cursor: idSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

export async function ensureQuestionIndexes(db: Db) {
  const questions = db.collection<Question>('questions');
  await questions.createIndex({ archived: 1, 'published.topicSlug': 1, _id: 1 });
  await questions.createIndex({ archived: 1, _id: 1 });
}

export function createQuestionRoutes(db: Db, auth: Auth) {
  const router = new Hono<AppContext>();
  const questions = db.collection<Question>('questions');
  const session = requireSession(auth);
  const admin = requireAdmin();

  async function requireTopic(slug: string) {
    const topic = await db.collection('topics').findOne({ slug, active: true }, { projection: { _id: 1 } });
    if (!topic) throw new AppError(422, 'INVALID_TOPIC', 'Choose an active topic');
  }

  async function activeSlugs() {
    const rows = await db.collection('topics').find({ active: true }, { projection: { slug: 1 } }).limit(201).toArray();
    if (rows.length > 200) throw new AppError(503, 'TOPIC_LIMIT', 'Topic catalogue exceeds supported size');
    return rows.map(row => String(row.slug));
  }

  router.get('/practice/questions', session, async (c) => {
    const query = queryInput.parse(c.req.query());
    const slugs = await activeSlugs();
    const filter: Filter<Question> = {
      archived: false,
      'published.topicSlug': { $in: query.topic ? slugs.filter(slug => slug === query.topic) : slugs },
    };
    if (query.difficulty) filter['published.difficulty'] = query.difficulty;
    if (query.kind) filter['published.kind'] = query.kind;
    if (query.cursor) filter._id = { $gt: new ObjectId(query.cursor) };
    const rows = await questions.find(filter, { projection: { published: 1 } }).sort({ _id: 1 }).limit(query.limit + 1).toArray();
    const page = rows.slice(0, query.limit);
    return c.json({ data: page.flatMap(row => row.published ? [{
      id: row._id.toHexString(), title: row.published.title, topicSlug: row.published.topicSlug,
      difficulty: row.published.difficulty, kind: row.published.kind, version: row.published.version,
    }] : []), nextCursor: rows.length > query.limit ? page.at(-1)?._id.toHexString() : null });
  });

  router.get('/practice/questions/:id', session, async (c) => {
    const id = new ObjectId(idSchema.parse(c.req.param('id')));
    const row = await questions.findOne({ _id: id, archived: false, 'published.topicSlug': { $in: await activeSlugs() } }, { projection: { published: 1 } });
    if (!row?.published) throw new AppError(404, 'QUESTION_NOT_FOUND', 'Question not found');
    return c.json({ data: { id: row._id.toHexString(), ...publicPractice(row.published) } });
  });

  router.get('/admin/questions', session, admin, async (c) => {
    const query = z.object({ cursor: idSchema.optional(), limit: z.coerce.number().int().min(1).max(50).default(20) }).strict().parse(c.req.query());
    const filter: Filter<Question> = query.cursor ? { _id: { $gt: new ObjectId(query.cursor) } } : {};
    const rows = await questions.find(filter).sort({ _id: 1 }).limit(query.limit + 1).toArray();
    const page = rows.slice(0, query.limit);
    return c.json({ data: page, nextCursor: rows.length > query.limit ? page.at(-1)?._id.toHexString() : null });
  });

  router.post('/admin/questions', session, admin, async (c) => {
    const draft = questionInput.parse(await c.req.json());
    validatePracticeCases(draft);
    await requireTopic(draft.topicSlug);
    const row: Question = { draft, revision: 1, published: null, archived: false, createdBy: c.get('user').id, updatedAt: new Date() };
    const result = await questions.insertOne(row);
    return c.json({ data: { id: result.insertedId.toHexString(), ...row } }, 201);
  });

  router.put('/admin/questions/:id/draft', session, admin, async (c) => {
    const id = new ObjectId(idSchema.parse(c.req.param('id')));
    const input = editInput.parse(await c.req.json());
    validatePracticeCases(input.content);
    await requireTopic(input.content.topicSlug);
    const row = await questions.findOneAndUpdate({ _id: id, revision: input.expectedRevision, archived: false },
      { $set: { draft: input.content, updatedAt: new Date() }, $inc: { revision: 1 } }, { returnDocument: 'after' });
    if (!row) throw new AppError(409, 'QUESTION_CONFLICT', 'Question changed or is unavailable. Refresh and try again.');
    return c.json({ data: row });
  });

  router.post('/admin/questions/:id/publish', session, admin, async (c) => {
    const id = new ObjectId(idSchema.parse(c.req.param('id')));
    const input = publishInput.parse(await c.req.json());
    const row = await questions.findOne({ _id: id, revision: input.expectedRevision, archived: false });
    if (!row) throw new AppError(409, 'QUESTION_CONFLICT', 'Question changed or is unavailable');
    validatePracticeCases(row.draft);
    await requireTopic(row.draft.topicSlug);
    const published = { ...row.draft, version: (row.published?.version ?? 0) + 1, publishedAt: new Date() };
    const updated = await questions.findOneAndUpdate({ _id: id, revision: input.expectedRevision, archived: false },
      { $set: { published, updatedAt: new Date() }, $inc: { revision: 1 } }, { returnDocument: 'after' });
    if (!updated) throw new AppError(409, 'QUESTION_CONFLICT', 'Question changed. Refresh and try again.');
    return c.json({ data: updated });
  });

  router.patch('/admin/questions/:id/archive', session, admin, async (c) => {
    const id = new ObjectId(idSchema.parse(c.req.param('id')));
    const input = archiveInput.parse(await c.req.json());
    const row = await questions.findOneAndUpdate({ _id: id, revision: input.expectedRevision },
      { $set: { archived: input.archived, updatedAt: new Date() }, $inc: { revision: 1 } }, { returnDocument: 'after' });
    if (!row) throw new AppError(409, 'QUESTION_CONFLICT', 'Question changed or is unavailable');
    return c.json({ data: row });
  });

  return router;
}
