import type { MiddlewareHandler } from 'hono';
import { AppError } from '../core/errors.js';
import type { AppContext } from './auth.js';

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

export function requireTrustedOrigin(frontendOrigin: string): MiddlewareHandler<AppContext> {
  return async (c, next) => {
    if (!safeMethods.has(c.req.method) && c.req.header('origin') !== frontendOrigin) {
      throw new AppError(403, 'UNTRUSTED_ORIGIN', 'Request origin is not allowed');
    }
    await next();
  };
}

// Process-wide overload guard. Per-user limits belong after session verification.
export function createRateLimiter(options: { max?: number; windowMs?: number; now?: () => number } = {}): MiddlewareHandler<AppContext> {
  const max = options.max ?? 600;
  const windowMs = options.windowMs ?? 60_000;
  const now = options.now ?? Date.now;
  let expiresAt = 0;
  let count = 0;
  return async (c, next) => {
    if (c.req.method === 'OPTIONS') return next();
    const time = now();
    if (time >= expiresAt) {
      count = 0;
      expiresAt = time + windowMs;
    }
    if (count >= max) {
      c.header('Retry-After', String(Math.max(1, Math.ceil((expiresAt - time) / 1000))));
      throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Try again shortly.');
    }
    count += 1;
    await next();
  };
}
