import { z } from 'zod';
export const id = (value: unknown) => z.coerce.number().int().positive().parse(value);
export const email = z
  .string()
  .email()
  .transform((value) => value.toLowerCase());
export const password = z.string().min(8).max(128);
export const product = z.object({
  name: z.string().min(1),
  price: z.number().int().nonnegative(),
  stock: z.number().int().nonnegative(),
  category_id: z.number().int().positive().nullable().default(null),
});
