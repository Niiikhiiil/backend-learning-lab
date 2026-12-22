import { db } from '../database/sqlite.ts';
import { passwordHash } from '../utils/crypto.ts';
import { z } from 'zod';

const email = z
  .string()
  .email()
  .transform((value) => value.toLowerCase())
  .parse(process.env.ADMIN_EMAIL);
const password = z.string().min(12).max(128).parse(process.env.ADMIN_PASSWORD);
const name = process.env.ADMIN_NAME || 'Administrator';
const existing = db.prepare('SELECT id,role FROM users WHERE email=?').get(email);
if (existing) {
  if (existing.role !== 'admin')
    throw new Error(
      'Email already belongs to a regular user; choose a separate administrator email',
    );
  console.log('Administrator already exists');
} else {
  db.prepare("INSERT INTO users(name,email,password,role,verified) VALUES (?,?,?,'admin',1)").run(
    name,
    email,
    passwordHash(password),
  );
  console.log('Administrator created');
}
