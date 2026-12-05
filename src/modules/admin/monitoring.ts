import {Hono} from 'hono';
import {ObjectId,type Db,type Filter,type Document,type MongoClient} from 'mongodb';
import {AppError} from '../../core/errors.js';
import {rubric,rubricVersion,rankingPolicy} from '../interviews/rubric.js';
import {z} from 'zod';
import type {Auth} from '../auth/auth.js';
import {requireSession,requireAdmin,type AppContext} from '../../middleware/auth.js';

const pageSchema=z.object({cursor:z.string().regex(/^[a-f0-9]{24}$/i).optional(),limit:z.coerce.number().int().min(1).max(50).default(20)});
const statuses=['generating','introduction','active','extension_offer','followup','submitted','terminated'] as const;
const requestIdSchema=z.string().uuid();
export async function ensureMonitoringIndexes(db:Db){
 await db.collection('audit_logs').createIndex({createdAt:1},{expireAfterSeconds:7776000});
 await db.collection('interviews').createIndex({createdAt:1});
 await db.collection('interviews').createIndex({active:1,deadline:1});
 await db.collection('interviews').createIndex({status:1,_id:-1});
}
async function page(db:Db,name:string,filter:Filter<Document>,projection:Document,query:z.infer<typeof pageSchema>){
 const rows=await db.collection(name).find({...filter,...(query.cursor?{_id:{$lt:new ObjectId(query.cursor)}}:{})},{projection,maxTimeMS:3000}).sort({_id:-1}).limit(query.limit+1).toArray();
 const data=rows.slice(0,query.limit);
 return {data,nextCursor:rows.length>query.limit?data.at(-1)?._id.toHexString()??null:null};
}
export function createMonitoringRoutes(db:Db,auth:Auth,client?:MongoClient){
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
  return c.json(await page(db,'users',{}, {name:1,email:1,emailVerified:1,role:1,suspended:1,createdAt:1},q));
 });
 router.patch('/admin/users/:id/status',session,admin,async c=>{
  if(!client)throw new AppError(503,'ADMIN_WRITE_UNAVAILABLE','Account management unavailable');
  const id=z.string().regex(/^[a-f0-9]{24}$/i).parse(c.req.param('id'));
  const input=z.object({suspended:z.boolean(),expectedSuspended:z.boolean()}).strict().parse(await c.req.json());
  const actorId=c.get('user').id;
  if(id.toLowerCase()===actorId.toLowerCase())throw new AppError(403,'SELF_MODIFICATION','Cannot suspend your own account');
  const tx=client.startSession();
  try{
   await tx.withTransaction(async()=>{
    const users=db.collection('users');
    const target=await users.findOne({_id:new ObjectId(id)},{session:tx,projection:{role:1,suspended:1}});
    if(!target)throw new AppError(404,'USER_NOT_FOUND','Account not found');
    if(target.role==='admin')throw new AppError(403,'ADMIN_PROTECTED','Administrator accounts are protected');
    if((target.suspended===true)!==input.expectedSuspended)throw new AppError(409,'ACCOUNT_CONFLICT','Account status changed. Refresh and retry');
    if(input.expectedSuspended===input.suspended)return;
    const updated=await users.updateOne({_id:target._id,role:{$ne:'admin'},...(input.expectedSuspended?{suspended:true}:{suspended:{$ne:true}})},{$set:{suspended:input.suspended}},{session:tx});
    if(!updated.matchedCount)throw new AppError(409,'ACCOUNT_CONFLICT','Account status changed. Refresh and retry');
    if(input.suspended){
     await db.collection('sessions').deleteMany({userId:{$in:[id,new ObjectId(id)]}},{session:tx});
     await db.collection('interviews').updateMany({userId:id,active:true},{$set:{active:false,status:'terminated',reason:'account_suspended',finishedAt:new Date(),question:null,draft:''},$inc:{revision:1}},{session:tx});
    }
    await db.collection('audit_logs').insertOne({actorId,targetId:id,action:input.suspended?'user_suspended':'user_restored',requestId:c.get('requestId'),createdAt:new Date()},{session:tx});
   });
  }finally{await tx.endSession();}
  return c.json({data:{suspended:input.suspended}});
 });
 router.get('/admin/audit-logs',session,admin,async c=>{
  const q=pageSchema.parse(c.req.query());
  return c.json(await page(db,'audit_logs',{createdAt:{$gte:new Date(Date.now()-7776000000)}},{actorId:1,targetId:1,action:1,requestId:1,createdAt:1},q));
 });
 router.get('/admin/interviews',session,admin,async c=>{
  const q=pageSchema.extend({status:z.enum(statuses).optional()}).parse(c.req.query());
  return c.json(await page(db,'interviews',q.status?{status:q.status}:{},{userId:1,'selection.topicSlug':1,'selection.kind':1,'selection.difficulty':1,'selection.language':1,status:1,active:1,createdAt:1,deadline:1,finishedAt:1,reason:1,model:1,'evaluation.assessedScore':1,'evaluation.assessedMax':1},q));
 });
 router.get('/admin/analytics',session,admin,async c=>{
  const {days}=z.object({days:z.coerce.number().int().refine(n=>[7,30,90].includes(n)).default(30)}).parse(c.req.query());
  const now=new Date();const since=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-days+1));
  const match={createdAt:{$gte:since,$lte:now}};
  const assessed={$and:[{$eq:['$status','submitted']},{$eq:['$evaluation.evidence','static_code_review']},{$eq:['$evaluation.assessedMax',45]},{$isNumber:'$evaluation.assessedScore'},{$gte:['$evaluation.assessedScore',0]},{$lte:['$evaluation.assessedScore',45]}]};
  const [result]=await db.collection('interviews').aggregate([
   {$match:match},
   {$project:{status:1,topic:'$selection.topicSlug',kind:'$selection.kind',difficulty:'$selection.difficulty',day:{$dateToString:{format:'%Y-%m-%d',date:'$createdAt',timezone:'UTC'}},percent:{$cond:[assessed,{$multiply:[{$divide:['$evaluation.assessedScore',45]},100]},null]}}},
   {$facet:{
    daily:[{$group:{_id:'$day',started:{$sum:1},submitted:{$sum:{$cond:[{$eq:['$status','submitted']},1,0]}},terminated:{$sum:{$cond:[{$eq:['$status','terminated']},1,0]}}}},{$sort:{_id:1}}],
    topics:[{$group:{_id:'$topic',started:{$sum:1},submitted:{$sum:{$cond:[{$eq:['$status','submitted']},1,0]}},assessed:{$sum:{$cond:[{$ne:['$percent',null]},1,0]}},average:{$avg:'$percent'}}},{$sort:{started:-1,_id:1}},{$limit:50}],
    difficulty:[{$group:{_id:'$difficulty',count:{$sum:1}}}],
    kinds:[{$group:{_id:'$kind',count:{$sum:1}}}]
   }}
  ],{maxTimeMS:5000}).toArray();
  return c.json({data:{days,since,asOf:now,daily:result?.daily??[],topics:result?.topics??[],difficulty:result?.difficulty??[],kinds:result?.kinds??[]}});
 });
 router.get('/admin/scoring',session,admin,c=>c.json({data:{version:rubricVersion,categories:rubric,total:rubric.reduce((sum,r)=>sum+r.max,0),currentAssessedMax:45,policy:rankingPolicy,editable:false}}));
 router.get('/admin/leaderboard-audit',session,admin,async c=>{
  const q=pageSchema.parse(c.req.query());
  const ledger=await page(db,'points_ledger',{}, {userId:1,topicSlug:1,interviewId:1,points:1,qualifiedAt:1},q);
  const [awards,standings]=await Promise.all([db.collection('points_ledger').countDocuments({},{maxTimeMS:3000}),db.collection('leaderboard_totals').countDocuments({},{maxTimeMS:3000})]);
  return c.json({...ledger,awards,standings,policy:rankingPolicy});
 });
 router.get('/admin/error-logs',session,admin,async c=>{
  const q=pageSchema.extend({requestId:requestIdSchema.optional()}).parse(c.req.query());
  const filter={createdAt:{$gte:new Date(Date.now()-604800000)},...(q.requestId?{requestId:q.requestId}:{})};
  return c.json(await page(db,'error_events',filter,{requestId:1,method:1,route:1,status:1,code:1,createdAt:1,'provider.provider':1,'provider.stage':1,'provider.upstreamStatus':1,'provider.reason':1,'provider.model':1},q));
 });
 return router;
}
