import type { MiddlewareHandler } from 'hono';
import type { Auth } from '../modules/auth/auth.js';
import { AppError } from '../core/errors.js';

export type Principal = {
  id: string;
  name: string;
  email: string;
  image?: string | null | undefined;
  role: 'user' | 'admin';
};
export type AppContext = { Variables: { requestId: string; user: Principal } };
type SessionReader = Pick<Auth['api'], 'getSession'>;

export function requireSession(auth: { api: SessionReader }): MiddlewareHandler<AppContext> {
  return async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');
    if(session.user.suspended===true)throw new AppError(403,'ACCOUNT_SUSPENDED','Your account is suspended. Contact support.');
    const { id, name, email, image, role } = session.user;
    c.set('user', { id, name, email, image, role: role === 'admin' ? 'admin' : 'user' });
    await next();
  };
}

export function requireAdmin(): MiddlewareHandler<AppContext> {
  return async (c, next) => {
    const user = c.get('user');
    if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');
    if (user.role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Admin access required');
    await next();
  };
}
