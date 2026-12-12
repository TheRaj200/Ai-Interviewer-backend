import { describe, expect, it } from 'vitest';
import { ObjectId } from 'mongodb';
import { openingPhase, durationMs, expired, deadlineTransition, expirationTransition, lockCode, reconnectTransition, publicInterview, type Interview } from '../src/modules/interviews/state.js';
const now = new Date('2026-01-01T00:00:00Z');
const row: Interview & { _id: ObjectId } = {
  _id: new ObjectId(), userId:'user', requestId:'request', selection:{ topicSlug:'javascript', kind:'coding', difficulty:'hard', language:'english' },
  status:'active', active:true, revision:2, question:{ title:'Question',prompt:'Prompt',referenceAnswer:'Secret',rubric:['Private'] },
  model:'gemini',createdAt:now,deadline:new Date(now.getTime()+1000),reason:null,extensionUsed:false,
};
describe('Interview state', () => {
  it.each(['coding', 'debugging'] as const)('opens %s with a bounded introduction', kind => {
    const opening = openingPhase({...row.selection, kind}, now, true);
    expect(opening.status).toBe('introduction');
    expect(opening.deadline.getTime() - now.getTime()).toBe(120_000);
    const intro = {...row, ...opening};
    expect(publicInterview(intro).question).toEqual({title:'Question',prompt:'Prompt',samples:[]});
    expect(deadlineTransition(intro, now)).toBeNull();
    expect(deadlineTransition(intro, opening.deadline)).toMatchObject({status:'terminated',active:false,reason:'introduction_expired'});
  });
  it('preserves the coding timer for older clients', () => {
    expect(openingPhase(row.selection, now, false)).toEqual({status:'active',deadline:new Date(now.getTime()+durationMs(row.selection))});
  });
  it('starts theory immediately', () => {
    const selection = {...row.selection, kind:'theory' as const};
    expect(openingPhase(selection, now, true)).toEqual({status:'active',deadline:new Date(now.getTime()+durationMs(selection))});
  });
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
   expect(deadlineTransition({...row,extensionUsed:true},row.deadline)?.status).toBe('followup');
 });
 it('locks code for follow-up if extension is unanswered',()=>{
   expect(deadlineTransition(row,new Date(row.deadline.getTime()+30000))?.status).toBe('followup');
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

it('locks code and preserves the submitted draft during a five minute follow-up',()=>{
 const locked={...row,...lockCode(now,'user_submitted'),draft:'function solve(x){return x;}'};
 expect(locked.status).toBe('followup');
 expect(locked.deadline.getTime()).toBe(now.getTime()+300000);
 expect(publicInterview(locked).draft).toBe(locked.draft);
 expect(deadlineTransition(locked,locked.deadline)?.status).toBe('submitted');
 expect(deadlineTransition(locked,locked.deadline)?.submittedAt).toBeUndefined();
});

it('records scheduled completion when both coding and follow-up deadlines elapsed',()=>{
 const result=deadlineTransition(row,new Date(row.deadline.getTime()+360000));
 expect(result?.status).toBe('submitted');expect(result?.finishedAt?.getTime()).toBe(row.deadline.getTime()+330000);
});
it('records termination timestamp when connection allowance is exceeded',()=>{
 const later=new Date(now.getTime()+41000);expect(reconnectTransition({...row,lastSeenAt:now},later)?.finishedAt).toEqual(later);
});

describe('Expiration precedence',()=>{
 it('preserves a completed follow-up even after the reconnect allowance expires',()=>{
  const followup:Interview={...row,...lockCode(now,'user_submitted'),status:'followup',lastSeenAt:now};
  expect(expirationTransition(followup,new Date(now.getTime()+360000))).toMatchObject({status:'submitted',active:false,finishedAt:followup.deadline});
 });
 it('preserves scheduled theory completion on a late read',()=>{
  const theory:Interview={...row,selection:{...row.selection,kind:'theory'},lastSeenAt:now};
  expect(expirationTransition(theory,new Date(now.getTime()+60000))).toMatchObject({status:'submitted',finishedAt:theory.deadline});
 });
 it('preserves the introduction expiry reason',()=>{
  const intro:Interview={...row,status:'introduction',lastSeenAt:now};
  expect(expirationTransition(intro,new Date(now.getTime()+60000))).toMatchObject({status:'terminated',reason:'introduction_expired',finishedAt:intro.deadline});
 });
 it('still terminates a disconnected interview before its deadline',()=>{
  const active={...row,lastSeenAt:now,deadline:new Date(now.getTime()+600000)};
  expect(expirationTransition(active,new Date(now.getTime()+41000))).toMatchObject({status:'terminated',reason:'connection_lost'});
 });
 it('still offers an extension for a connected coding interview',()=>{
  expect(expirationTransition({...row,lastSeenAt:now},row.deadline)).toMatchObject({status:'extension_offer'});
 });
 it('does not change an already inactive interview',()=>{
  expect(expirationTransition({...row,active:false,status:'submitted',lastSeenAt:now},new Date(now.getTime()+60000))).toBeNull();
 });
});
