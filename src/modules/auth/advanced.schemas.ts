import { z } from 'zod';
import { email, password } from '../../schemas/common.schemas.ts';
export const codeSchema = z.string().regex(/^\d{6}$/);
export const loginSchema = z.object({ email, password, code: codeSchema.optional() });
export const tokenSchema = z.object({ token: z.string().min(1).max(512) });
export const emailSchema = z.object({ email });
export const mfaSchema = z.object({ password, code: codeSchema });
