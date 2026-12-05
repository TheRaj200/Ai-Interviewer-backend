import { afterEach, expect, it, vi } from 'vitest';
import { verifyGenerationAccess } from '../src/infrastructure/ai/gemini.js';

afterEach(() => vi.unstubAllGlobals());

it('checks generateContent on the selected model using the supplied key', async () => {
  const transport = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(url, init);
    expect(new URL(request.url).pathname).toBe('/v1beta/models/gemini-test:generateContent');
    expect(request.headers.get('x-goog-api-key')).toBe('test-placeholder');
    expect((await request.json()).generationConfig.maxOutputTokens).toBe(8);
    return Response.json({candidates:[{content:{parts:[{text:'OK'}]}}]});
  });
  vi.stubGlobal('fetch', transport);
  await verifyGenerationAccess('test-placeholder', 'gemini-test');
  expect(transport).toHaveBeenCalledTimes(1);
});

it('fails readiness when the provider denies inference', async () => {
  vi.stubGlobal('fetch', async () => Response.json({
    error:{status:'PERMISSION_DENIED',message:'The Gemini API free tier is not available for this project.'},
  }, {status:403}));
  await expect(verifyGenerationAccess('test-placeholder','gemini-test')).rejects.toMatchObject({
    code:'AI_GENERATION_DENIED',diagnostic:{stage:'generate_content',upstreamStatus:403,reason:'FREE_TIER_UNAVAILABLE'},
  });
});
