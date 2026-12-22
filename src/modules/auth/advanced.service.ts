import {
  randomBytes,
  randomUUID,
  createHmac,
  createCipheriv,
  createDecipheriv,
  createHash,
} from 'node:crypto';
import jwt from 'jsonwebtoken';
import { TOTP, Secret } from 'otpauth';
import type { Request, Response } from 'express';
import { db, transaction } from '../../database/sqlite.ts';
import '../../database/auth-schema.ts';
import { hash, matches } from '../../utils/crypto.ts';
import { HttpError } from '../../utils/http.ts';

const configuredSecret = process.env.AUTH_SECRET;
if (configuredSecret && configuredSecret.length < 32)
  throw new Error('AUTH_SECRET must contain at least 32 characters');
const secret = configuredSecret || randomBytes(32).toString('hex');
const encryptionKey = createHash('sha256').update(secret).digest();
export const randomToken = () => randomBytes(32).toString('hex');
export const cookieOptions = {
  httpOnly: true,
  secure: process.env.COOKIE_SECURE === 'true',
  sameSite: 'lax' as const,
  path: '/',
};
export const safeUser = (id: number) =>
  db.prepare('SELECT id,name,email,role,verified FROM users WHERE id=?').get(id);
export function credentials(email: string, password: string) {
  const user = db.prepare('SELECT id,password FROM users WHERE email=?').get(email);
  if (!user || !matches(password, String(user.password)))
    throw new HttpError(401, 'Invalid credentials');
  return Number(user.id);
}
export function cookie(req: Request, name: string) {
  return req.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(name + '='))
    ?.slice(name.length + 1);
}
export function otpDigest(id: string, code: string) {
  return createHmac('sha256', secret)
    .update(id + ':' + code)
    .digest('hex');
}
function encrypt(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((x) => x.toString('hex')).join('.');
}
function decrypt(value: string) {
  const [iv, tag, data] = value.split('.').map((x) => Buffer.from(x, 'hex'));
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}
function totp(secret: string, label: string) {
  return new TOTP({
    issuer: 'Backend Learning Lab',
    label,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secret),
  });
}
export function setupMfa(id: number, label: string) {
  if (!configuredSecret)
    throw new HttpError(503, 'Set AUTH_SECRET to a persistent secret before enabling MFA');
  if (mfaEnabled(id)) throw new HttpError(409, 'MFA already enabled');
  const secret = new Secret({ size: 20 }).base32;
  db.prepare(
    'INSERT INTO mfa(user_id,secret) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET secret=excluded.secret,last_step=-1',
  ).run(id, encrypt(secret));
  return { secret, uri: totp(secret, label).toString() };
}
export function mfaEnabled(id: number) {
  return Boolean(db.prepare('SELECT enabled FROM mfa WHERE user_id=? AND enabled=1').get(id));
}
export function verifyMfa(id: number, code: string, enrollment = false) {
  const row = db.prepare('SELECT * FROM mfa WHERE user_id=?').get(id);
  if (!row || (!enrollment && !row.enabled) || (enrollment && row.enabled))
    throw new HttpError(400, 'MFA state invalid');
  const now = Date.now();
  const delta = totp(decrypt(String(row.secret)), String(id)).validate({
    token: code,
    window: 1,
    timestamp: now,
  });
  if (delta === null) throw new HttpError(401, 'Invalid authenticator code');
  const step = Math.floor(now / 30000) + delta;
  const result = db
    .prepare('UPDATE mfa SET last_step=?,enabled=1 WHERE user_id=? AND last_step<?')
    .run(step, id, step);
  if (!result.changes) throw new HttpError(401, 'Authenticator code already used');
}
export function requireMfa(id: number, code?: string) {
  if (mfaEnabled(id)) {
    if (!code) throw new HttpError(401, 'Authenticator code required');
    verifyMfa(id, code);
  }
}
export function revokeUserCredentials(id: number) {
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
  db.prepare('DELETE FROM jwt_families WHERE user_id=?').run(id);
  db.prepare('DELETE FROM api_keys WHERE user_id=?').run(id);
  db.prepare('DELETE FROM email_challenges WHERE user_id=?').run(id);
  db.prepare("DELETE FROM tokens WHERE user_id=? AND purpose IN ('magic','mfa-login')").run(id);
}
export function createSession(id: number) {
  const token = randomToken();
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hash(token), id, Date.now() + 86400000);
  return token;
}
function pair(id: number, family: string) {
  const refreshToken = randomToken();
  db.prepare('INSERT INTO refresh_tokens(token,family_id) VALUES (?,?)').run(
    hash(refreshToken),
    family,
  );
  const accessToken = jwt.sign({ sid: family }, secret, {
    subject: String(id),
    issuer: 'backend-learning',
    audience: 'learning-api',
    expiresIn: '15m',
    algorithm: 'HS256',
  });
  return { accessToken, refreshToken, expiresIn: 900 };
}
export function createJwtSession(id: number) {
  return transaction(() => {
    const family = randomUUID();
    db.prepare('INSERT INTO jwt_families VALUES (?,?,?)').run(
      family,
      id,
      Date.now() + 7 * 86400000,
    );
    return pair(id, family);
  });
}
export function rotateRefresh(token: string) {
  const result = transaction(() => {
    const row = db
      .prepare(
        `SELECT r.used,f.id,f.user_id,f.expires_at FROM refresh_tokens r
      JOIN jwt_families f ON f.id=r.family_id WHERE r.token=?`,
      )
      .get(hash(token));
    if (!row || Number(row.expires_at) <= Date.now()) return null;
    if (row.used) {
      db.prepare('DELETE FROM jwt_families WHERE id=?').run(row.id);
      return null;
    }
    db.prepare('UPDATE refresh_tokens SET used=1 WHERE token=?').run(hash(token));
    return pair(Number(row.user_id), String(row.id));
  });
  if (!result) throw new HttpError(401, 'Invalid, expired or reused refresh token');
  return result;
}
export function jwtIdentity(token: string) {
  try {
    const claims = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      issuer: 'backend-learning',
      audience: 'learning-api',
    });
    if (typeof claims === 'string' || typeof claims.sid !== 'string' || !claims.sub)
      throw new Error('Invalid claims');
    const row = db
      .prepare('SELECT user_id FROM jwt_families WHERE id=? AND user_id=? AND expires_at>?')
      .get(claims.sid, Number(claims.sub), Date.now());
    if (!row) throw new Error('Revoked session');
    return { id: Number(row.user_id), family: claims.sid };
  } catch {
    throw new HttpError(401, 'Invalid or expired JWT');
  }
}
export function cookieSession(res: Response, id: number) {
  res.cookie('learning_session', createSession(id), { ...cookieOptions, maxAge: 86400000 });
}
