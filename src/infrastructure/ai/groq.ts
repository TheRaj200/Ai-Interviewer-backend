import { AppError } from '../../core/errors.js';
export type Provider = 'gemini' | 'groq';
export const GROQ_MODEL = 'llama-3.3-70b-versatile';

async function groqRequest(key: string, path: string, body: FormData | string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(20000);
  let response: Response;
  try {
    response = await fetch('https://api.groq.com/openai/v1/' + path, {
      method: 'POST', redirect:'error', body,
      headers: {Authorization:'Bearer '+key, ...(typeof body==='string'?{'Content-Type':'application/json'}:{})},
      signal: signal ? AbortSignal.any([timeout,signal]) : timeout,
    });
  } catch { throw new AppError(503,'AI_UNAVAILABLE','Groq could not be reached. Try again.'); }
  if (response.status===429) throw new AppError(429,'AI_RATE_LIMITED','Groq quota or rate limit reached.');
  if (response.status===401 || response.status===403) throw new AppError(422,'AI_GENERATION_DENIED','Groq denied access. Check your Groq key and model access.');
  if (!response.ok) throw new AppError(502,'AI_UNAVAILABLE','Groq could not process this request (HTTP '+response.status+').');
  return response.json();
}
export async function groqChat(key:string, model:string, instruction:string, input:unknown, json:boolean, signal?:AbortSignal, maxTokens=4096) {
  const response = await groqRequest(key,'chat/completions',JSON.stringify({
    model, messages:[{role:'system',content:instruction},{role:'user',content:JSON.stringify(input)}],
    max_completion_tokens:maxTokens, ...(json?{response_format:{type:'json_object'}}:{}),
  }),signal);
  const content=response?.choices?.[0]?.message?.content;
  if(typeof content!=='string'||!content.trim())throw new AppError(502,'INVALID_AI_OUTPUT','Groq returned an empty answer.');
  return content.trim();
}
export function verifyGroq(key:string) {
  return groqChat(key,GROQ_MODEL,'Reply OK.','Ready?',false,undefined,8);
}
export async function transcribeGroq(key:string, recording:File, signal:AbortSignal) {
  const form = new FormData();
  form.set('file',recording,recording.type.includes('mp4')?'answer.mp4':'answer.webm');
  form.set('model','whisper-large-v3-turbo');
  const response=await groqRequest(key,'audio/transcriptions',form,signal);
  const text=response?.text;
  if(typeof text!=='string'||!text.trim()||text.length>6000)throw new AppError(422,'EMPTY_ANSWER','No usable answer was transcribed. Try a shorter recording.');
  return text.trim();
}
