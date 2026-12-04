import { GoogleGenAI } from '@google/genai';
import { AppError } from '../../core/errors.js';

export function geminiClient(apiKey: string) {
  return new GoogleGenAI({ apiKey, vertexai: false });
}

export async function validateGeminiKey(apiKey: string, model: string) {
  try {
    await geminiClient(apiKey).models.get({ model, config: { abortSignal: AbortSignal.timeout(10_000) } });
  } catch (error) {
    const status = typeof error === 'object' && error !== null && 'status' in error ? Number(error.status) : 0;
    if ([400, 401, 403].includes(status)) throw new AppError(422, 'INVALID_AI_KEY', 'Key rejected or lacks model access');
    if (status === 429) throw new AppError(429, 'AI_RATE_LIMITED', 'Gemini rate limit reached');
    throw new AppError(503, 'AI_UNAVAILABLE', 'Could not verify Gemini access');
  }
}
