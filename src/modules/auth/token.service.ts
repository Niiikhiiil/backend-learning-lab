import { randomBytes } from 'node:crypto';
import { db } from '../../database/sqlite.ts';
import { hash } from '../../utils/crypto.ts';
import { HttpError } from '../../utils/http.ts';
export function issueToken(userId: number, purpose: string) {
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO tokens VALUES (?, ?, ?, ?)').run(
    hash(token),
    userId,
    purpose,
    Date.now() + 3600000,
  );
  return token;
}
export function consumeToken(token: string, purpose: string): number {
  const row = db
    .prepare(
      'DELETE FROM tokens WHERE token = ? AND purpose = ? AND expires_at > ? RETURNING user_id',
    )
    .get(hash(token), purpose, Date.now());
  if (!row) throw new HttpError(400, 'Invalid or expired token');
  return Number(row.user_id);
}
