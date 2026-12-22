import type { Request, Response, NextFunction } from 'express';
import { db } from '../database/sqlite.ts';
import { hash } from '../utils/crypto.ts';
import { HttpError } from '../utils/http.ts';
import { cookie, jwtIdentity, safeUser } from '../modules/auth/advanced.service.ts';

export function currentUser(req: Request) {
  const bearer = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
  const sessionCookie = cookie(req, 'learning_session');
  const apiKey = req.get('x-api-key');
  if (bearer?.includes('.')) {
    const user = safeUser(jwtIdentity(bearer).id);
    if (user) return user;
  }
  if (apiKey && !bearer) {
    if (!['GET', 'HEAD'].includes(req.method) || req.path.startsWith('/auth/'))
      throw new HttpError(403, 'API key is read-only');
    const key = db
      .prepare('SELECT user_id FROM api_keys WHERE digest=? AND expires_at>?')
      .get(hash(apiKey), Date.now());
    if (key) {
      const user = safeUser(Number(key.user_id));
      if (user) return user;
    }
    throw new HttpError(401, 'Invalid API key');
  }
  if (
    !bearer &&
    sessionCookie &&
    !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
    req.get('x-csrf-protection') !== '1'
  ) {
    throw new HttpError(403, 'Cookie requests require X-CSRF-Protection: 1');
  }
  const token = bearer || sessionCookie;
  if (!token) throw new HttpError(401, 'Authentication required');
  const user = db
    .prepare(
      `SELECT u.id,u.name,u.email,u.role,u.verified FROM users u
    JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires_at>?`,
    )
    .get(hash(token), Date.now());
  if (!user) throw new HttpError(401, 'Invalid or expired session');
  return user;
}
export function authenticate(req: Request, res: Response, next: NextFunction) {
  res.locals.user = currentUser(req);
  next();
}
export function authorize(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = currentUser(req);
    if (!roles.includes(String(user.role))) throw new HttpError(403, 'Insufficient permissions');
    res.locals.user = user;
    next();
  };
}
