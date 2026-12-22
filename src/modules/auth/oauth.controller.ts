import type { Request, Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { db, transaction } from '../../database/sqlite.ts';
import { hash, passwordHash } from '../../utils/crypto.ts';
import { HttpError } from '../../utils/http.ts';
import {
  cookie,
  cookieOptions,
  randomToken,
  cookieSession,
  mfaEnabled,
  requireMfa,
  createJwtSession,
} from './advanced.service.ts';
import { issueToken, consumeToken } from './token.service.ts';
import { codeSchema } from './advanced.schemas.ts';

const providers = {
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
  },
  github: {
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    scope: 'read:user user:email',
  },
};
function config(value: string) {
  const provider = z.enum(['google', 'github']).parse(value);
  const prefix = provider.toUpperCase();
  const clientId = process.env[prefix + '_CLIENT_ID'];
  const clientSecret = process.env[prefix + '_CLIENT_SECRET'];
  if (!clientId || !clientSecret) throw new HttpError(503, 'OAuth provider is not configured');
  const redirect =
    (process.env.PUBLIC_BASE_URL || 'http://localhost:3000') +
    '/auth/oauth/' +
    provider +
    '/callback';
  return { provider, clientId, clientSecret, redirect, ...providers[provider] };
}
async function json(url: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new HttpError(502, 'OAuth provider request failed');
  return response.json();
}
export function oauthStart(req: Request, res: Response) {
  const c = config(req.params.provider);
  const state = randomToken(),
    browser = randomToken(),
    verifier = randomBytes(48).toString('base64url');
  db.prepare('DELETE FROM oauth_states WHERE expires_at<?').run(Date.now());
  db.prepare('INSERT INTO oauth_states VALUES (?,?,?,?,?)').run(
    hash(state),
    c.provider,
    verifier,
    hash(browser),
    Date.now() + 600000,
  );
  res.cookie('oauth_browser', browser, { ...cookieOptions, maxAge: 600000 });
  const query = new URLSearchParams({
    client_id: c.clientId,
    redirect_uri: c.redirect,
    response_type: 'code',
    scope: c.scope,
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  });
  res.redirect(c.authorize + '?' + query);
}
export async function oauthCallback(req: Request, res: Response) {
  const c = config(req.params.provider);
  const query = z.object({ state: z.string(), code: z.string() }).parse(req.query);
  const browser = cookie(req, 'oauth_browser');
  if (!browser) throw new HttpError(400, 'OAuth browser cookie missing');
  const state = db
    .prepare(
      'DELETE FROM oauth_states WHERE state=? AND provider=? AND browser=? AND expires_at>? RETURNING verifier',
    )
    .get(hash(query.state), c.provider, hash(browser), Date.now());
  res.clearCookie('oauth_browser', cookieOptions);
  if (!state) throw new HttpError(400, 'Invalid OAuth state');
  const token = z.object({ access_token: z.string() }).parse(
    await json(c.token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        client_id: c.clientId,
        client_secret: c.clientSecret,
        redirect_uri: c.redirect,
        code: query.code,
        grant_type: 'authorization_code',
        code_verifier: String(state.verifier),
      }),
    }),
  );
  const headers = {
    Authorization: 'Bearer ' + token.access_token,
    Accept: 'application/json',
    'User-Agent': 'Backend-Learning-Lab',
  };
  let identity: { subject: string; email: string; name: string };
  if (c.provider === 'google') {
    const profile = z
      .object({
        sub: z.string(),
        email: z.string().email(),
        email_verified: z.literal(true),
        name: z.string().optional(),
      })
      .parse(await json('https://openidconnect.googleapis.com/v1/userinfo', { headers }));
    identity = {
      subject: profile.sub,
      email: profile.email.toLowerCase(),
      name: profile.name || profile.email,
    };
  } else {
    const profile = z
      .object({ id: z.number(), login: z.string(), name: z.string().nullable().optional() })
      .parse(await json('https://api.github.com/user', { headers }));
    const emails = z
      .array(z.object({ email: z.string().email(), primary: z.boolean(), verified: z.boolean() }))
      .parse(await json('https://api.github.com/user/emails', { headers }));
    const email = emails.find((e) => e.primary && e.verified);
    if (!email) throw new HttpError(403, 'Verified primary email required');
    identity = {
      subject: String(profile.id),
      email: email.email.toLowerCase(),
      name: profile.name || profile.login,
    };
  }
  const id = transaction(() => {
    const linked = db
      .prepare('SELECT user_id FROM oauth_accounts WHERE provider=? AND subject=?')
      .get(c.provider, identity.subject);
    if (linked) return Number(linked.user_id);
    // Avoid implicit account linking based only on email.
    if (db.prepare('SELECT id FROM users WHERE email=?').get(identity.email))
      throw new HttpError(409, 'Email already registered; use the original login method');
    const id = Number(
      db
        .prepare('INSERT INTO users(name,email,password,verified) VALUES (?,?,?,1)')
        .run(identity.name, identity.email, passwordHash(randomToken())).lastInsertRowid,
    );
    db.prepare('INSERT INTO oauth_accounts VALUES (?,?,?)').run(c.provider, identity.subject, id);
    return id;
  });
  if (mfaEnabled(id)) {
    const challenge = issueToken(id, 'mfa-login');
    res.json({ mfaRequired: true, challenge, endpoint: '/auth/oauth/mfa' });
    return;
  }
  cookieSession(res, id);
  res.json({ message: 'OAuth login successful', profile: '/me' });
}
export function oauthMfa(req: Request, res: Response) {
  const data = z.object({ challenge: z.string(), code: codeSchema }).parse(req.body);
  const id = transaction(() => {
    const id = consumeToken(data.challenge, 'mfa-login');
    requireMfa(id, data.code);
    return id;
  });
  res.json(createJwtSession(id));
}
