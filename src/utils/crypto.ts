import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export function passwordHash(value: string) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + scryptSync(value, salt, 64).toString('hex');
}
export function matches(value: string, stored: string) {
  const [salt, digest] = stored.split(':');
  return timingSafeEqual(scryptSync(value, salt, 64), Buffer.from(digest, 'hex'));
}
