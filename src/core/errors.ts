import type { ContentfulStatusCode } from 'hono/utils/http-status';

export class AppError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message: string,
    readonly diagnostic?: {
      provider: 'gemini' | 'groq';
      stage: 'list_models' | 'get_model' | 'generate_content' | 'chat' | 'transcriptions' | 'speech';
      upstreamStatus: number;
      reason: string;
      model: string;
    },
  ) {
    super(message);
    this.name = 'AppError';
  }
}
