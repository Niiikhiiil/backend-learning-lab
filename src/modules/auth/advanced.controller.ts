import type { Request, Response } from 'express';
import { z } from 'zod';
import { randomInt, randomUUID } from 'node:crypto';
import { db, transaction } from '../../database/sqlite.ts';
import { hash } from '../../utils/crypto.ts';
import { HttpError } from '../../utils/http.ts';
import { currentUser } from '../../middleware/auth.middleware.ts';
import { sendEmail } from '../email/email.service.ts';
import { issueToken, consumeToken } from './token.service.ts';
import {
  credentials,
  requireMfa,
  createJwtSession,
  rotateRefresh,
  cookieSession,
  randomToken,
  otpDigest,
  setupMfa,
  verifyMfa,
  revokeUserCredentials,
  safeUser,
} from './advanced.service.ts';
import {
  loginSchema,
  tokenSchema,
  emailSchema,
  codeSchema,
  mfaSchema,
} from './advanced.schemas.ts';

function passwordLogin(req: Request) {
  const data = loginSchema.parse(req.body);
  const id = credentials(data.email, data.password);
  requireMfa(id, data.code);
  return id;
}
export function jwtLogin(req: Request, res: Response) {
  res.json(createJwtSession(passwordLogin(req)));
}
export function refresh(req: Request, res: Response) {
  const { refreshToken } = z.object({ refreshToken: z.string().min(1).max(512) }).parse(req.body);
  res.json(rotateRefresh(refreshToken));
}
export function cookieLogin(req: Request, res: Response) {
  if (req.get('x-csrf-protection') !== '1')
    throw new HttpError(403, 'X-CSRF-Protection: 1 required');
  cookieSession(res, passwordLogin(req));
  res.json({ message: 'Cookie session created' });
}
export function basicProfile(req: Request, res: Response) {
  const header = req.headers.authorization?.match(/^Basic (.+)$/i)?.[1];
  if (!header) {
    res.set('WWW-Authenticate', 'Basic realm="Learning Lab"');
    throw new HttpError(401, 'Basic credentials required');
  }
  const decoded = Buffer.from(header, 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 1) throw new HttpError(401, 'Invalid Basic credentials');
  const data = loginSchema.parse({
    email: decoded.slice(0, colon),
    password: decoded.slice(colon + 1),
    code: req.get('x-mfa-code'),
  });
  const id = credentials(data.email, data.password);
  requireMfa(id, data.code);
  res.json(safeUser(id));
}
export async function requestOtp(req: Request, res: Response) {
  const { email } = emailSchema.parse(req.body);
  const user = db.prepare('SELECT id FROM users WHERE email=? AND verified=1').get(email);
  if (user) {
    const id = randomUUID();
    const code = String(randomInt(0, 1000000)).padStart(6, '0');
    transaction(() => {
      db.prepare('DELETE FROM email_challenges WHERE user_id=?').run(user.id);
      db.prepare('INSERT INTO email_challenges(id,user_id,digest,expires_at) VALUES (?,?,?,?)').run(
        id,
        user.id,
        otpDigest(id, code),
        Date.now() + 300000,
      );
    });
    const delivery = await sendEmail(
      email,
      'Login code',
      'Your login code: ' + code + ' (challenge ' + id + ')',
    );
    if (!process.env.SMTP_HOST) {
      res.json({ message: 'Request received', delivery });
      return;
    }
  }
  res.json({ message: 'Request received' });
}
export function verifyOtp(req: Request, res: Response) {
  const data = z
    .object({ challenge: z.string().uuid(), code: codeSchema, mfaCode: codeSchema.optional() })
    .parse(req.body);
  const id = transaction(() => {
    const row = db
      .prepare('SELECT * FROM email_challenges WHERE id=? AND expires_at>? AND attempts<5')
      .get(data.challenge, Date.now());
    if (!row) return null;
    db.prepare('UPDATE email_challenges SET attempts=attempts+1 WHERE id=?').run(data.challenge);
    if (row.digest !== otpDigest(data.challenge, data.code)) return null;
    // Consume the email code before issuing a second-factor challenge or session.
    db.prepare('DELETE FROM email_challenges WHERE id=?').run(data.challenge);
    return Number(row.user_id);
  });
  if (id === null) throw new HttpError(401, 'Invalid or expired code');
  requireMfa(id, data.mfaCode);
  res.json(createJwtSession(id));
}
export async function requestMagic(req: Request, res: Response) {
  const { email } = emailSchema.parse(req.body);
  const user = db.prepare('SELECT id FROM users WHERE email=? AND verified=1').get(email);
  if (user) {
    const token = transaction(() => {
      db.prepare("DELETE FROM tokens WHERE user_id=? AND purpose='magic'").run(user.id);
      return issueToken(Number(user.id), 'magic');
    });
    const link =
      (process.env.PUBLIC_BASE_URL || 'http://localhost:3000') + '/auth/magic/open#token=' + token;
    const delivery = await sendEmail(
      email,
      'Passwordless sign-in',
      'Open ' + link + ' or submit the token: ' + token,
    );
    if (!process.env.SMTP_HOST) {
      res.json({ message: 'Request received', delivery });
      return;
    }
  }
  res.json({ message: 'Request received' });
}
export function magicPage(_req: Request, res: Response) {
  const nonce = randomToken();
  res.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'nonce-" +
      nonce +
      "'; object-src 'none'; frame-ancestors 'none'",
  );
  res
    .type('html')
    .send(
      `<!doctype html><meta charset="utf-8"><title>Sign in</title><h1>Sign in with magic link</h1><p>Enter your authenticator code if enabled.</p><input id="code" inputmode="numeric" placeholder="Authenticator code"><button id="go">Sign in</button><pre id="result"></pre><script nonce="${nonce}">go.onclick=async()=>{const token=new URLSearchParams(location.hash.slice(1)).get('token');const body={token};if(code.value)body.code=code.value;const r=await fetch('/auth/magic/verify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});result.textContent=JSON.stringify(await r.json(),null,2);if(r.ok)history.replaceState(null,'',location.pathname);};</script>`,
    );
}
export function verifyMagic(req: Request, res: Response) {
  const data = tokenSchema.extend({ code: codeSchema.optional() }).parse(req.body);
  const id = transaction(() => {
    const id = consumeToken(data.token, 'magic');
    requireMfa(id, data.code);
    return id;
  });
  res.json(createJwtSession(id));
}
export function enrollMfa(req: Request, res: Response) {
  const user = currentUser(req);
  const { password } = loginSchema.pick({ password: true }).parse(req.body);
  credentials(String(user.email), password);
  res.json(setupMfa(Number(user.id), String(user.email)));
}
export function enableMfa(req: Request, res: Response) {
  const user = currentUser(req);
  const data = mfaSchema.parse(req.body);
  credentials(String(user.email), data.password);
  transaction(() => {
    verifyMfa(Number(user.id), data.code, true);
    revokeUserCredentials(Number(user.id));
  });
  res.json({ message: 'MFA enabled. Sign in again.' });
}
export function disableMfa(req: Request, res: Response) {
  const user = currentUser(req);
  const data = mfaSchema.parse(req.body);
  credentials(String(user.email), data.password);
  transaction(() => {
    verifyMfa(Number(user.id), data.code);
    db.prepare('DELETE FROM mfa WHERE user_id=?').run(user.id);
    revokeUserCredentials(Number(user.id));
  });
  res.json({ message: 'MFA disabled. Sign in again.' });
}
export function createKey(req: Request, res: Response) {
  const user = currentUser(req);
  const { label } = z.object({ label: z.string().min(1).max(100) }).parse(req.body);
  const key = 'lab_' + randomToken();
  const id = randomUUID();
  db.prepare('INSERT INTO api_keys VALUES (?,?,?,?,?)').run(
    id,
    user.id,
    hash(key),
    label,
    Date.now() + 30 * 86400000,
  );
  res.status(201).json({ id, key, label, scope: 'read-only' });
}
export function listKeys(req: Request, res: Response) {
  const user = currentUser(req);
  res.json(db.prepare('SELECT id,label,expires_at FROM api_keys WHERE user_id=?').all(user.id));
}
export function deleteKey(req: Request, res: Response) {
  const user = currentUser(req);
  db.prepare('DELETE FROM api_keys WHERE id=? AND user_id=?').run(
    z.string().uuid().parse(req.params.id),
    user.id,
  );
  res.sendStatus(204);
}
