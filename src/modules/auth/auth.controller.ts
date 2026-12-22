import {
  credentials,
  requireMfa,
  createSession,
  cookie,
  cookieOptions,
  jwtIdentity,
  revokeUserCredentials,
} from './advanced.service.ts';
import { loginSchema } from './advanced.schemas.ts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { db, transaction } from '../../database/sqlite.ts';
import { sendEmail } from '../email/email.service.ts';

import { hash, passwordHash } from '../../utils/crypto.ts';
import { email, password } from '../../schemas/common.schemas.ts';
import { issueToken, consumeToken } from '../auth/token.service.ts';

import { currentUser } from '../../middleware/auth.middleware.ts';

export const postAuthRegister = async (req: Request, res: Response) => {
  const data = z.object({ name: z.string().min(1), email, password }).parse(req.body);
  const userId = transaction(() =>
    Number(
      db
        .prepare('INSERT INTO users(name,email,password) VALUES (?,?,?)')
        .run(data.name, data.email, passwordHash(data.password)).lastInsertRowid,
    ),
  );
  const token = issueToken(userId, 'verify');
  const delivery = await sendEmail(
    data.email,
    'Verify your account',
    'Verification token: ' + token,
  );
  res.status(201).json({ id: userId, delivery });
};

export const postAuthLogin = (req: Request, res: Response) => {
  const data = loginSchema.parse(req.body);
  const userId = credentials(data.email, data.password);
  requireMfa(userId, data.code);
  const token = createSession(userId);
  res.json({ token });
};

export const postAuthLogout = (req: Request, res: Response) => {
  currentUser(req);
  const bearer = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (bearer?.includes('.')) {
    db.prepare('DELETE FROM jwt_families WHERE id=?').run(jwtIdentity(bearer).family);
  } else {
    const token = bearer || cookie(req, 'learning_session');
    if (token) db.prepare('DELETE FROM sessions WHERE token=?').run(hash(token));
  }
  res.clearCookie('learning_session', cookieOptions);
  res.sendStatus(204);
};

export const postAuthVerify = (req: Request, res: Response) => {
  const { token } = z.object({ token: z.string() }).parse(req.body);
  transaction(() =>
    db.prepare('UPDATE users SET verified = 1 WHERE id = ?').run(consumeToken(token, 'verify')),
  );
  res.sendStatus(204);
};

export const postAuthForgotPassword = async (req: Request, res: Response) => {
  const data = z.object({ email }).parse(req.body);
  const user = db.prepare('SELECT id FROM users WHERE email = ?').get(data.email);
  if (user) {
    const token = issueToken(Number(user.id), 'reset');
    const delivery = await sendEmail(data.email, 'Reset password', 'Reset token: ' + token);
    if (!process.env.SMTP_HOST) {
      res.json({ message: 'Request received', delivery });
      return;
    }
  }
  res.json({ message: 'Request received' });
};

export const postAuthResetPassword = (req: Request, res: Response) => {
  const data = z.object({ token: z.string(), password }).parse(req.body);
  transaction(() => {
    const userId = consumeToken(data.token, 'reset');
    db.prepare('UPDATE users SET password = ? WHERE id = ?').run(
      passwordHash(data.password),
      userId,
    );
    revokeUserCredentials(userId);
    db.prepare("DELETE FROM tokens WHERE user_id = ? AND purpose = 'reset'").run(userId);
  });
  res.sendStatus(204);
};
