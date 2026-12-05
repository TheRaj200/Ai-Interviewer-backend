import { AppError } from '../../core/errors.js';
export type Provider = 'gemini' | 'groq';
export const GROQ_MODEL = 'openai/gpt-oss-120b';
const GROQ_TRANSCRIPTION_MODEL = 'whisper-large-v3-turbo';
const allowedGroqCodes = new Set([
  'model_not_found',
  'invalid_api_key',
  'rate_limit_exceeded',
  'insufficient_quota',
  'invalid_request_error',
  'context_length_exceeded',
]);

function groqErrorReason(body: unknown): string {
  if (!body || typeof body !== 'object' || !('error' in body)) return 'UNKNOWN';
  const err = body.error;
  if (!err || typeof err !== 'object') return 'UNKNOWN';
  const code = 'code' in err && typeof err.code === 'string' ? err.code : '';
  if (allowedGroqCodes.has(code)) return code;
  const type = 'type' in err && typeof err.type === 'string' ? err.type : '';
  return allowedGroqCodes.has(type) ? type : 'UNKNOWN';
}

async function groqRequest(key: string, path: 'chat/completions' | 'audio/transcriptions', body: FormData | string, model: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(20000);
  const stage = path === 'audio/transcriptions' ? ('transcriptions' as const) : ('chat' as const);
  let response: Response;
  try {
    response = await fetch('https://api.groq.com/openai/v1/' + path, {
      method: 'POST', redirect:'error', body,
      headers: {Authorization:'Bearer '+key, ...(typeof body==='string'?{'Content-Type':'application/json'}:{})},
      signal: signal ? AbortSignal.any([timeout,signal]) : timeout,
    });
  } catch {
    throw new AppError(503, 'AI_UNAVAILABLE', 'Groq could not be reached. Try again.', { provider: 'groq', stage, upstreamStatus: 0, reason: 'NETWORK_OR_TIMEOUT', model });
  }
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const reason = groqErrorReason(payload);
    const diagnostic = { provider: 'groq' as const, stage, upstreamStatus: response.status, reason, model };
    const suffix = ` (Groq HTTP ${response.status}, ${reason}).`;
    if (response.status === 429) throw new AppError(429, 'AI_RATE_LIMITED', 'Groq quota or rate limit reached' + suffix, diagnostic);
    if (response.status === 401 || response.status === 403 || reason === 'invalid_api_key') {
      throw new AppError(422, 'AI_GENERATION_DENIED', 'Groq denied access. Check your Groq key and model access' + suffix, diagnostic);
    }
    if (response.status === 404 || reason === 'model_not_found') {
      throw new AppError(422, 'AI_MODEL_UNAVAILABLE', `Configured Groq model ${model} is unavailable for this key` + suffix, diagnostic);
    }
    if (response.status === 400) {
      throw new AppError(422, 'AI_VALIDATION_FAILED', 'Groq rejected the request' + suffix, diagnostic);
    }
    throw new AppError(502, 'AI_UNAVAILABLE', 'Groq could not process this request' + suffix, diagnostic);
  }
  return response.json();
}
export async function groqChat(key:string, model:string, instruction:string, input:unknown, json:boolean, signal?:AbortSignal, maxTokens=4096) {
  const response = await groqRequest(key,'chat/completions',JSON.stringify({
    model, messages:[{role:'system',content:instruction},{role:'user',content:JSON.stringify(input)}],
    max_completion_tokens:maxTokens,
    ...(model.startsWith('openai/gpt-oss-') ? { reasoning_effort: 'low' } : {}),
    ...(json?{response_format:{type:'json_object'}}:{}),
  }), model, signal);
  const content=response?.choices?.[0]?.message?.content;
  if(typeof content!=='string'||!content.trim())throw new AppError(502,'INVALID_AI_OUTPUT','Groq returned an empty answer.');
  return content.trim();
}
export function verifyGroq(key:string) {
  return groqChat(key,GROQ_MODEL,'Reply OK.','Ready?',false,undefined,256);
}
export async function transcribeGroq(key:string, recording:File, signal:AbortSignal) {
  const form = new FormData();
  form.set('file',recording,recording.type.includes('mp4')?'answer.mp4':'answer.webm');
  form.set('model',GROQ_TRANSCRIPTION_MODEL);
  const response=await groqRequest(key,'audio/transcriptions',form,GROQ_TRANSCRIPTION_MODEL,signal);
  const text=response?.text;
  if(typeof text!=='string'||!text.trim()||text.length>6000)throw new AppError(422,'EMPTY_ANSWER','No usable answer was transcribed. Try a shorter recording.');
  return text.trim();
}
