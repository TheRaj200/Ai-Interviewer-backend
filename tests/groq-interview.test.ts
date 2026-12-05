import {afterEach,expect,it,vi} from 'vitest';
import {randomBytes} from 'node:crypto';
import {ObjectId,type Db} from 'mongodb';
import {AppError} from '../src/core/errors.js';
import {createInterviewRoutes} from '../src/modules/interviews/routes.js';
import {generateInterviewQuestion} from '../src/modules/ai/generation.js';
import {GROQ_MODEL,verifyGroq} from '../src/infrastructure/ai/groq.js';
import {encryptCredential,decryptCredential} from '../src/infrastructure/encryption/credentials.js';
import type {Auth} from '../src/modules/auth/auth.js';

afterEach(()=>vi.unstubAllGlobals());
const ring={current:1,keys:new Map([[1,randomBytes(32)]])};
const selection={provider:'groq',topicSlug:'react',difficulty:'easy',kind:'coding',language:'hinglish'} as const;
const key='test-groq-placeholder';
const encrypted=encryptCredential(key,'user',ring,'groq');
const chat=(content:string)=>Response.json({choices:[{message:{content}}]});
it('binds encrypted credentials to the provider',()=>{
  expect(decryptCredential(encrypted,'user',ring,'groq')).toBe(key);
  expect(()=>decryptCredential(encrypted,'user',ring)).toThrow();
});
it('generates fresh structured questions through Groq',async()=>{
  const cases=[1,2,3,4,5].map(x=>({input:String(x),expected:String(x+1)}));
  const question={title:'Increment',prompt:'Implement solve(input)',referenceAnswer:'Add one',rubric:['contract','output','complexity'],samples:cases.slice(0,2),hiddenTests:cases.slice(2)};
  const transport=vi.fn(async(url:string,init:RequestInit)=>{
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(JSON.parse(String(init.body))).toMatchObject({model:GROQ_MODEL,response_format:{type:'json_object'}});
    return chat(JSON.stringify(question));
  });
  vi.stubGlobal('fetch',transport);
  expect(await generateInterviewQuestion(key,GROQ_MODEL,selection,'React',[])).toEqual(question);
  expect(transport).toHaveBeenCalledTimes(1);
});
it('retries once when Groq generates invalid test cases',async()=>{
  const cases=[1,2,3,4,5].map(x=>({input:String(x),expected:String(x+1)}));
  const bad={title:'Bad',prompt:'Implement solve(input)',referenceAnswer:'Add',rubric:['a','b','c'],samples:[{input:'{bad:1}',expected:'2'},{input:'2',expected:'3'}],hiddenTests:cases.slice(2)};
  const good={title:'Good',prompt:'Implement solve(input)',referenceAnswer:'Add',rubric:['a','b','c'],samples:cases.slice(0,2),hiddenTests:cases.slice(2)};
  const transport=vi.fn().mockResolvedValueOnce(chat(JSON.stringify(bad))).mockResolvedValueOnce(chat(JSON.stringify(good)));
  vi.stubGlobal('fetch',transport);
  expect(await generateInterviewQuestion(key,GROQ_MODEL,selection,'React',[])).toEqual(good);
  expect(transport).toHaveBeenCalledTimes(2);
});
it('normalizes raw JSON test case objects and deduplicates extra cases in one call',async()=>{
  const rawQuestion={
    title:'Sum',prompt:'Implement solve(input)',referenceAnswer:'Sum array',rubric:['a','b','c'],
    samples:[{input:[1,2],expected:3},{input:[2,3],expected:5},{input:[1,2],expected:3}],
    hiddenTests:[{input:[0],expected:0},{input:[4,5],expected:9},{input:[-1,1],expected:0},{input:[10],expected:10}],
  };
  const transport=vi.fn(async()=>chat(JSON.stringify(rawQuestion)));
  vi.stubGlobal('fetch',transport);
  const out=await generateInterviewQuestion(key,GROQ_MODEL,selection,'React',[]);
  expect(out.samples).toEqual([{input:'[1,2]',expected:'3'},{input:'[2,3]',expected:'5'}]);
  expect(out.hiddenTests).toHaveLength(4);
  expect(transport).toHaveBeenCalledTimes(1);
});
function room(status='followup',provider='groq'){
  const id=new ObjectId();
  const summary={status:'completed',passed:2,failed:1,total:3,expectedValues:'ai_generated_unverified'};
  const row={_id:id,userId:'user',active:true,selection:{...selection,provider},status,deadline:new Date(Date.now()+90000),question:{prompt:'Implement solve(input)',hiddenTests:[{input:'private-case'}]},draft:'function solve(input){return input+1}',model:GROQ_MODEL,hiddenTestSummary:summary};
  const writes=vi.fn(async()=>({modifiedCount:1}));
  const db={collection:(name:string)=>name==='ai_credentials'?{findOne:async(filter:unknown)=>{expect(filter).toEqual({userId:'user',provider:'groq'});return encrypted;}}:{findOne:async()=>row,updateOne:writes}};
  const auth={api:{getSession:async()=>({user:{id:'user'}})}};
  const routes=createInterviewRoutes(db as unknown as Db,auth as unknown as Auth,ring,'gemini-test');
  routes.onError((err,c)=>err instanceof AppError?c.json({code:err.code},err.status):c.json({code:'unexpected'},500));
  const turn=(form:FormData)=>routes.request('/interviews/'+id+'/groq-turn',{method:'POST',body:form});
  const speak=(text:string)=>routes.request('/interviews/'+id+'/groq-speak',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})});
  return {turn,speak,writes};
}
it('uses the locked code, grade and transcribed answer without revealing hidden cases or persisting speech',async()=>{
  const {turn,writes}=room();
  const form=new FormData();
  form.set('audio',new File(['mock recording'],'answer.webm',{type:'audio/webm'}));
  form.set('consent','true');
  form.set('question','Why increment?');
  const calls:string[]=[];
  vi.stubGlobal('fetch',async(url:string,init:RequestInit)=>{
    calls.push(url);
    if(url.endsWith('/transcriptions'))return Response.json({text:'candidate explanation'});
    const payload=JSON.parse(String(init.body)).messages[1].content;
    expect(payload).toContain('candidate explanation');
    expect(payload).toContain('function solve');
    expect(payload).toContain('"passed":2');
    expect(payload).not.toContain('private-case');
    return chat('What happens with negative input?');
  });
  const response=await turn(form);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({data:{answer:'candidate explanation',question:'What happens with negative input?'}});
  expect(calls).toHaveLength(2);
  expect(JSON.stringify(writes.mock.calls)).not.toContain('candidate explanation');
});
it('gates voice by provider, phase and upload consent',async()=>{
  const transport=vi.fn();
  vi.stubGlobal('fetch',transport);
  expect((await room('active').turn(new FormData())).status).toBe(409);
  expect((await room('followup','gemini').turn(new FormData())).status).toBe(409);
  const form=new FormData();
  form.set('audio',new File(['audio'],'a.webm',{type:'audio/webm'}));
  expect((await room().turn(form)).status).toBe(400);
  expect(transport).not.toHaveBeenCalled();
});
it('terminates an active Groq turn on provider quota exhaustion',async()=>{
  const {turn,writes}=room();
  vi.stubGlobal('fetch',async()=>new Response(null,{status:429}));
  expect((await turn(new FormData())).status).toBe(429);
  expect(JSON.stringify(writes.mock.calls)).toContain('provider_quota');
});
it('verifies Groq keys with reasoning effort and sufficient token budget',async()=>{
  const transport=vi.fn(async(_url:string,init:RequestInit)=>{
    expect(JSON.parse(String(init.body))).toMatchObject({model:GROQ_MODEL,reasoning_effort:'low',max_completion_tokens:256});
    return chat('OK');
  });
  vi.stubGlobal('fetch',transport);
  expect(await verifyGroq(key)).toBe('OK');
});
it('maps retired or missing Groq models to 422 AI_MODEL_UNAVAILABLE',async()=>{
  vi.stubGlobal('fetch',async()=>Response.json({error:{code:'model_not_found',type:'invalid_request_error',message:'model missing'}},{status:404}));
  await expect(verifyGroq(key)).rejects.toMatchObject({status:422,code:'AI_MODEL_UNAVAILABLE'});
});
it('synthesizes WAV speech for active Groq interviews and blocks Gemini interviews',async()=>{
  const {speak}=room('introduction','groq');
  const wav=Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x80>\x00\x00\x00}\x00\x00\x02\x00\x10\x00data\x00\x00\x00\x00','binary');
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
    expect(url).toBe('https://api.groq.com/openai/v1/audio/speech');
    return new Response(wav,{status:200,headers:{'Content-Type':'audio/wav'}});
  }));
  const res=await speak('Hello! Let us solve this problem.');
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('audio/wav');
  expect((await room('introduction','gemini').speak('Hi')).status).toBe(409);
});
it('falls back without response_format when Groq returns 400 json_validate_failed',async()=>{
  const cases=[1,2,3,4,5].map(x=>({input:String(x),expected:String(x+1)}));
  const question={title:'Fallback',prompt:'Implement solve(input)',referenceAnswer:'Add one',rubric:['a','b','c'],samples:cases.slice(0,2),hiddenTests:cases.slice(2)};
  const transport=vi.fn()
    .mockResolvedValueOnce(Response.json({error:{code:'json_validate_failed',type:'invalid_request_error',message:'bad json'}},{status:400}))
    .mockResolvedValueOnce(chat('```json\n'+JSON.stringify(question)+'\n```'));
  vi.stubGlobal('fetch',transport);
  expect(await generateInterviewQuestion(key,GROQ_MODEL,selection,'React',[])).toEqual(question);
  expect(transport).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(transport.mock.calls[1]?.[1]?.body)).response_format).toBeUndefined();
});
