import {Hono} from 'hono';
import {ObjectId,type Db,type Filter,type Document} from 'mongodb';
import {z} from 'zod';
import type {Auth} from '../auth/auth.js';
import {requireSession,requireAdmin,type AppContext} from '../../middleware/auth.js';

const pageSchema=z.object({cursor:z.string().regex(/^[a-f0-9]{24}$/i).optional(),limit:z.coerce.number().int().min(1).max(50).default(20)});
const statuses=['generating','active','extension_offer','followup','submitted','terminated'] as const;
const requestIdSchema=z.string().uuid();
export async function ensureMonitoringIndexes(db:Db){
 await db.collection('interviews').createIndex({active:1,deadline:1});
 await db.collection('interviews').createIndex({status:1,_id:-1});
}
async function page(db:Db,name:string,filter:Filter<Document>,projection:Document,query:z.infer<typeof pageSchema>){
 const rows=await db.collection(name).find({...filter,...(query.cursor?{_id:{$lt:new ObjectId(query.cursor)}}:{})},{projection,maxTimeMS:3000}).sort({_id:-1}).limit(query.limit+1).toArray();
 const data=rows.slice(0,query.limit);
 return {data,nextCursor:rows.length>query.limit?data.at(-1)?._id.toHexString()??null:null};
}
export function createMonitoringRoutes(db:Db,auth:Auth){
 const router=new Hono<AppContext>();
 const session=requireSession(auth),admin=requireAdmin();
 router.get('/admin/dashboard',session,admin,async c=>{
  const now=new Date(),since=new Date(now.getTime()-86400000);
  const [users,topics,published,active,submitted,terminated,errors]=await Promise.all([
   db.collection('users').countDocuments({},{maxTimeMS:3000}),
   db.collection('topics').countDocuments({active:true},{maxTimeMS:3000}),
   db.collection('questions').countDocuments({archived:false,published:{$ne:null}},{maxTimeMS:3000}),
   db.collection('interviews').countDocuments({active:true,deadline:{$gt:now}},{maxTimeMS:3000}),
   db.collection('interviews').countDocuments({status:'submitted'},{maxTimeMS:3000}),
   db.collection('interviews').countDocuments({status:'terminated'},{maxTimeMS:3000}),
   db.collection('error_events').countDocuments({createdAt:{$gte:since}},{maxTimeMS:3000})
  ]);
  return c.json({data:{users,topics,published,active,submitted,terminated,errors,asOf:now}});
 });
 router.get('/admin/users',session,admin,async c=>{
  const q=pageSchema.parse(c.req.query());
  return c.json(await page(db,'users',{}, {name:1,email:1,emailVerified:1,role:1,createdAt:1},q));
 });
 router.get('/admin/interviews',session,admin,async c=>{
  const q=pageSchema.extend({status:z.enum(statuses).optional()}).parse(c.req.query());
  return c.json(await page(db,'interviews',q.status?{status:q.status}:{},{userId:1,'selection.topicSlug':1,'selection.kind':1,'selection.difficulty':1,'selection.language':1,status:1,active:1,createdAt:1,deadline:1,finishedAt:1,reason:1,model:1,'evaluation.assessedScore':1,'evaluation.assessedMax':1},q));
 });
 router.get('/admin/error-logs',session,admin,async c=>{
  const q=pageSchema.extend({requestId:requestIdSchema.optional()}).parse(c.req.query());
  const filter={createdAt:{$gte:new Date(Date.now()-604800000)},...(q.requestId?{requestId:q.requestId}:{})};
  return c.json(await page(db,'error_events',filter,{requestId:1,method:1,route:1,status:1,code:1,createdAt:1,'provider.provider':1,'provider.stage':1,'provider.upstreamStatus':1,'provider.reason':1,'provider.model':1},q));
 });
 return router;
}
