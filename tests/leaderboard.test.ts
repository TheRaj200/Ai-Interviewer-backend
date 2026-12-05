import { describe,it,expect } from 'vitest';
import { ObjectId } from 'mongodb';
import { qualifyingPoints } from '../src/modules/leaderboard/ledger.js';
const evidence={version:1,source:'trusted_server',difficultyVerified:true,executionVerified:true,conversationVerified:true,scores:{technical:30,coding:25,problemSolving:12,communication:8,english:7,explanation:5}};
const row={_id:new ObjectId(),userId:'u',selection:{topicSlug:'javascript',kind:'coding'},status:'submitted',active:false,finishedAt:new Date(),trustedAssessment:evidence};
describe('Leaderboard qualification',()=>{
 it('computes points on the server',()=>expect(qualifyingPoints(row)).toBe(87));
 it('rejects unverified evidence',()=>expect(qualifyingPoints({...row,trustedAssessment:{...evidence,conversationVerified:false}})).toBeNull());
 it('rejects browser and static review evidence',()=>expect(qualifyingPoints({...row,trustedAssessment:{...evidence,source:'browser'}})).toBeNull());
 it('rejects terminated or active sessions',()=>{expect(qualifyingPoints({...row,status:'terminated'})).toBeNull();expect(qualifyingPoints({...row,active:true})).toBeNull();});
 it('rejects missing evidence and unsupported theory scoring',()=>{expect(qualifyingPoints({...row,trustedAssessment:null})).toBeNull();expect(qualifyingPoints({...row,selection:{topicSlug:'javascript',kind:'theory'}})).toBeNull();});
 it('rejects unknown question kinds',()=>expect(qualifyingPoints({...row,selection:{topicSlug:'javascript',kind:'unknown'}})).toBeNull());
 it('rejects scores beyond category limits',()=>expect(qualifyingPoints({...row,trustedAssessment:{...evidence,scores:{...evidence.scores,coding:31}}})).toBeNull());
});
