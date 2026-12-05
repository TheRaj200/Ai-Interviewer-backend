import { MongoServerError, type Db, type MongoClient, type ObjectId } from 'mongodb';
import {rubricVersion} from '../interviews/rubric.js';
import { z } from 'zod';
import { AppError } from '../../core/errors.js';

const categoryScores=z.object({
 technical:z.number().int().min(0).max(30),
 coding:z.number().int().min(0).max(30),
 problemSolving:z.number().int().min(0).max(15),
 communication:z.number().int().min(0).max(10),
 english:z.number().int().min(0).max(10),
 explanation:z.number().int().min(0).max(5),
}).strict();
export const trustedAssessment=z.object({
 version:z.literal(rubricVersion),
 source:z.literal('trusted_server'),
 difficultyVerified:z.literal(true),
 executionVerified:z.literal(true),
 conversationVerified:z.literal(true),
 scores:categoryScores,
}).strict();
type LedgerEntry={userId:string;topicSlug:string;interviewId:ObjectId;points:number;qualifiedAt:Date};
type Standing={userId:string;total:number;reachedAt:Date;topics:number};
type Candidate={_id:ObjectId;userId:string;selection:{topicSlug:string;kind:string};status:string;active:boolean;finishedAt?:Date;trustedAssessment?:unknown};

export function qualifyingPoints(row:Candidate):number|null{
 if(row.status!=='submitted'||row.active||!row.finishedAt||!Number.isFinite(row.finishedAt.getTime())||!['coding','debugging'].includes(row.selection.kind))return null;
 const result=trustedAssessment.safeParse(row.trustedAssessment);
 if(!result.success)return null;
 return Object.values(result.data.scores).reduce((total,value)=>total+value,0);
}
export async function ensureLeaderboardIndexes(db:Db){
 await db.collection<LedgerEntry>('points_ledger').createIndex({userId:1,topicSlug:1},{unique:true});
 await db.collection<LedgerEntry>('points_ledger').createIndex({interviewId:1},{unique:true});
 await db.collection<Standing>('leaderboard_totals').createIndex({userId:1},{unique:true});
 await db.collection<Standing>('leaderboard_totals').createIndex({total:-1,reachedAt:1,userId:1});
}

// Deliberately not exposed through HTTP. A future trusted evaluator must
// populate server-owned evidence and process qualifying completions in order.
// The current browser/static-review pipeline cannot award points.
export async function awardFirstQualifyingAttempt(client:MongoClient,db:Db,interviewId:ObjectId){
 const session=client.startSession();
 try{
  return await session.withTransaction(async()=>{
   const candidate=await db.collection<Candidate>('interviews').findOne({_id:interviewId},{session});
   if(!candidate)throw new AppError(404,'INTERVIEW_NOT_FOUND','Interview not found');
   const points=qualifyingPoints(candidate);
   if(points===null||!candidate.finishedAt)return {awarded:false,points:0};
   const ledger=db.collection<LedgerEntry>('points_ledger');
   const key={userId:candidate.userId,topicSlug:candidate.selection.topicSlug};
   if(await ledger.findOne(key,{session}))return {awarded:false,points:0};
   await ledger.insertOne({...key,interviewId,points,qualifiedAt:candidate.finishedAt},{session});
   const totals=db.collection<Standing>('leaderboard_totals');
   const previous=await totals.findOne({userId:candidate.userId},{session});
   const reachedAt=points===0&&previous?previous.reachedAt:new Date(Math.max(previous?.reachedAt.getTime()??0,candidate.finishedAt.getTime()));
   await totals.updateOne({userId:candidate.userId},{$inc:{total:points,topics:1},$set:{reachedAt},$setOnInsert:{userId:candidate.userId}},{session,upsert:true});
   return {awarded:true,points};
  });
 }catch(error){
  if(error instanceof MongoServerError&&error.code===11000){
   const row=await db.collection<Candidate>('interviews').findOne({_id:interviewId});
   if(row&&await db.collection<LedgerEntry>('points_ledger').findOne({userId:row.userId,topicSlug:row.selection.topicSlug}))return {awarded:false,points:0};
  }
  throw error;
 }finally{await session.endSession();}
}
