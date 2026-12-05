import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/core/logger.js';

const app = createApp({ frontendOrigin: 'http://localhost:5173', logger: createLogger('silent'), ready: async () => false });

describe('API foundation', () => {
  it('responds to liveness without a database', async () => {
    const response = await app.request('/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { status: 'ok' } });
    expect(response.headers.get('x-request-id')).toBeTruthy();
  });
  it('returns 503 when the database is not ready', async () => {
    const response = await app.request('/ready');
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: 'DATABASE_UNAVAILABLE' } });
  });
  it('returns a structured error for unknown endpoints', async () => {
    const response = await app.request('/api/v1/missing');
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: 'RESOURCE_NOT_FOUND' } });
  });
});

it('rejects malformed JSON without returning a server error',async()=>{
 const response=await app.request('/api/v1/missing',{method:'POST',headers:{origin:'http://localhost:5173','content-type':'application/json'},body:'{'});
 expect(response.status).toBe(400);expect(await response.json()).toMatchObject({error:{code:'INVALID_JSON'}});
});
