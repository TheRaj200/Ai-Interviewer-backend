import { AppError } from '../../core/errors.js';
export type Provider = 'gemini' | 'groq';
export const GROQ_MODEL = 'openai/gpt-oss-120b';
const GROQ_TRANSCRIPTION_MODEL = 'whisper-large-v3-turbo';
export const GROQ_TTS_MODEL = 'canopylabs/orpheus-v1-english';
const allowedGroqCodes = new Set([
  'model_not_found',
  'invalid_api_key',
  'rate_limit_exceeded',
  'insufficient_quota',
  'json_validate_failed',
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

async function groqRaw(key: string, path: 'chat/completions' | 'audio/transcriptions' | 'audio/speech', body: FormData | string, model: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(20000);
  const stage = path === 'audio/transcriptions' ? ('transcriptions' as const) : path === 'audio/speech' ? ('speech' as const) : ('chat' as const);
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
  return response;
}
async function groqRequest(key: string, path: 'chat/completions' | 'audio/transcriptions', body: FormData | string, model: string, signal?: AbortSignal) {
  return (await groqRaw(key, path, body, model, signal)).json();
}
function extractJson(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenced?.[1]) return fenced[1].trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) return trimmed.slice(start, end + 1);
  return trimmed;
}

export async function groqChat(key:string, model:string, instruction:string, input:unknown, json:boolean, signal?:AbortSignal, maxTokens=4096) {
  const requestBody = (useJsonMode: boolean, extraInstruction = '') => JSON.stringify({
    model,
    messages: [
      { role: 'system', content: extraInstruction ? instruction + ' ' + extraInstruction : instruction },
      { role: 'user', content: JSON.stringify(input) },
    ],
    max_completion_tokens: maxTokens,
    ...(model.startsWith('openai/gpt-oss-') ? { reasoning_effort: 'low' } : {}),
    ...(useJsonMode ? { response_format: { type: 'json_object' } } : {}),
  });

  let response: { choices?: Array<{ message?: { content?: unknown } }> };
  try {
    response = await groqRequest(key, 'chat/completions', requestBody(json), model, signal);
  } catch (error) {
    if (
      json &&
      error instanceof AppError &&
      error.diagnostic?.upstreamStatus === 400 &&
      (error.diagnostic.reason === 'json_validate_failed' || error.diagnostic.reason === 'invalid_request_error') &&
      !signal?.aborted
    ) {
      response = await groqRequest(
        key,
        'chat/completions',
        requestBody(false, 'Output ONLY a valid raw JSON object with no markdown fences or surrounding text.'),
        model,
        signal,
      );
      const fallbackContent = response?.choices?.[0]?.message?.content;
      if (typeof fallbackContent !== 'string' || !fallbackContent.trim()) {
        throw new AppError(502, 'INVALID_AI_OUTPUT', 'Groq returned an empty answer.');
      }
      return extractJson(fallbackContent);
    }
    throw error;
  }
  const content=response?.choices?.[0]?.message?.content;
  if(typeof content!=='string'||!content.trim())throw new AppError(502,'INVALID_AI_OUTPUT','Groq returned an empty answer.');
  return json ? extractJson(content) : content.trim();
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

function splitSpeechChunks(text: string, maxLen = 195, maxChunks = 3): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const chunks: string[] = [];
  let rest = clean;
  while (rest.length > 0 && chunks.length < maxChunks) {
    if (rest.length <= maxLen) { chunks.push(rest); break; }
    const slice = rest.slice(0, maxLen + 1);
    const sentenceEnd = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
    const cut = sentenceEnd >= 40 ? sentenceEnd + 1 : slice.lastIndexOf(' ');
    const splitAt = cut >= 20 ? cut : maxLen;
    chunks.push(rest.slice(0, splitAt).trim());
    rest = rest.slice(splitAt).trim();
  }
  return chunks.filter(Boolean);
}

function extractWavData(wav: Buffer): { header: Buffer; dataOffset: number; data: Buffer } | null {
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') return null;
  let offset = 12;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    if (id === 'data') {
      const start = offset + 8;
      const end = Math.min(wav.length, start + size);
      return { header: wav.subarray(0, start), dataOffset: offset, data: wav.subarray(start, end) };
    }
    offset += 8 + size + (size % 2);
  }
  return null;
}

export async function speakGroq(key: string, text: string, signal?: AbortSignal): Promise<Buffer> {
  const chunks = splitSpeechChunks(text);
  if (!chunks.length) throw new AppError(400, 'EMPTY_SPEECH', 'Provide text to speak.');
  const buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const res = await groqRaw(key, 'audio/speech', JSON.stringify({
      model: GROQ_TTS_MODEL, input: chunk, voice: 'troy', response_format: 'wav',
    }), GROQ_TTS_MODEL, signal);
    buffers.push(Buffer.from(await res.arrayBuffer()));
  }
  const first = buffers[0];
  if (!first) throw new AppError(502, 'AI_UNAVAILABLE', 'Groq speech returned empty audio.');
  if (buffers.length === 1) return first;
  const parsed = buffers.map(extractWavData);
  const head = parsed[0];
  if (!head || parsed.some(item => !item)) return first;
  const pcm = Buffer.concat(parsed.map(item => item!.data));
  const out = Buffer.allocUnsafe(head.header.length + pcm.length);
  head.header.copy(out, 0);
  pcm.copy(out, head.header.length);
  out.writeUInt32LE(out.length - 8, 4);
  out.writeUInt32LE(pcm.length, head.dataOffset + 4);
  return out;
}
