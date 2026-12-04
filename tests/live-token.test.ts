import { describe,it,expect } from 'vitest';
import { liveTokenWindow } from '../src/infrastructure/ai/live.js';
describe('Live token limits',()=>{
 const now=new Date('2026-01-01T00:00:00Z');
 it('limits lifetime to deadline and new connection to one minute',()=>{
   expect(liveTokenWindow(new Date(now.getTime()+120000),now)).toEqual({expireTime:new Date(now.getTime()+120000).toISOString(),newSessionExpireTime:new Date(now.getTime()+60000).toISOString()});
 });
 it('rejects nearly expired sessions',()=>expect(()=>liveTokenWindow(new Date(now.getTime()+1000),now)).toThrow());
 it('caps lifetime at ten minutes',()=>expect(liveTokenWindow(new Date(now.getTime()+1200000),now).expireTime).toBe(new Date(now.getTime()+600000).toISOString()));
});
