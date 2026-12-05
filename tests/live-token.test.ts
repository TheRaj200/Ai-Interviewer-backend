import { describe,it,expect } from 'vitest';
import { followupTestContext, liveTokenWindow } from '../src/infrastructure/ai/live.js';
describe('Live token limits',()=>{
 it('only supplies aggregate evidence from completed runs',()=>{
   const grade = {passed:1, total:3, failed:2, status:'completed', expectedValues:'ai_generated_unverified'} as const;
   expect(followupTestContext(grade)).toContain('1 of 3');
   expect(followupTestContext({...grade,status:'unavailable'})).toEqual(followupTestContext());
   expect(followupTestContext()).not.toMatch(/\d/);
 });
 const now=new Date('2026-01-01T00:00:00Z');
 it('limits lifetime to deadline and new connection to one minute',()=>{
   expect(liveTokenWindow(new Date(now.getTime()+120000),now)).toEqual({expireTime:new Date(now.getTime()+120000).toISOString(),newSessionExpireTime:new Date(now.getTime()+60000).toISOString()});
 });
 it('rejects nearly expired sessions',()=>expect(()=>liveTokenWindow(new Date(now.getTime()+1000),now)).toThrow());
 it('caps lifetime at ten minutes',()=>expect(liveTokenWindow(new Date(now.getTime()+1200000),now).expireTime).toBe(new Date(now.getTime()+600000).toISOString()));
});
