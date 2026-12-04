import { describe, expect, it } from 'vitest';
import { ObjectId } from 'mongodb';
import { durationMs, expired, deadlineTransition, reconnectTransition, publicInterview, type Interview } from '../src/modules/interviews/state.js';
const now = new Date('2026-01-01T00:00:00Z');
const row: Interview & { _id: ObjectId } = {
  _id: new ObjectId(), userId:'user', requestId:'request', selection:{ topicSlug:'javascript', kind:'coding', difficulty:'hard', language:'english' },
  status:'active', active:true, revision:2, question:{ title:'Question',prompt:'Prompt',referenceAnswer:'Secret',rubric:['Private'] },
  model:'gemini',createdAt:now,deadline:new Date(now.getTime()+1000),reason:null,extensionUsed:false,
};
describe('Interview state', () => {
  it('sets server duration', () => {
    expect(durationMs(row.selection)).toBe(20*60_000);
    expect(durationMs({...row.selection,difficulty:'easy'})).toBe(10*60_000);
  });
  it('expires at the exact deadline', () => {
    expect(expired(row,now)).toBe(false);
    expect(expired(row,row.deadline)).toBe(true);
  });
  it('never exposes private answers or rubric', () => {
    const view=publicInterview(row,now);
    expect(view.question).toEqual({title:'Question',prompt:'Prompt',samples:[]});
    expect(JSON.stringify(view)).not.toContain('Secret');
    expect(JSON.stringify(view)).not.toContain('Private');
    expect(view.ranked).toBe(false);
  });
  it('hides question when terminated', () => expect(publicInterview({...row,status:'terminated'}).question).toBeNull());
});

describe('Coding lifecycle',()=>{
 it('offers one extension and freezes the draft',()=>{
   const next=deadlineTransition(row,row.deadline);
   expect(next?.status).toBe('extension_offer');
   expect(next?.deadline?.getTime()).toBe(row.deadline.getTime()+30000);
   expect(deadlineTransition({...row,extensionUsed:true},row.deadline)?.status).toBe('submitted');
 });
 it('submits if extension is unanswered',()=>{
   expect(deadlineTransition(row,new Date(row.deadline.getTime()+30000))?.status).toBe('submitted');
 });
 it('terminates after reconnect allowance is exceeded',()=>{
   expect(reconnectTransition({...row,lastSeenAt:now},new Date(now.getTime()+41000))?.status).toBe('terminated');
   expect(reconnectTransition({...row,lastSeenAt:now,reconnectUsedMs:55000},new Date(now.getTime()+16000))?.status).toBe('terminated');
 });
});

it('exposes sample cases but never hidden test cases',()=>{
 const view=publicInterview({...row,question:{...row.question!,samples:[{input:'1',expected:'2'}],hiddenTests:[{input:'12345678',expected:'87654321'}]}});
 expect(view.question?.samples).toEqual([{input:'1',expected:'2'}]);
 expect(JSON.stringify(view)).not.toContain('12345678');
 expect(JSON.stringify(view)).not.toContain('hiddenTests');
});
