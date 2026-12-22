import { z } from 'zod';
export const itemSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    category: z.string().trim().min(1).max(100),
    price: z.number().int().min(0).max(100000000),
    stock: z.number().int().min(0).max(1000000),
  })
  .strict();
export const querySchema = z.object({
  search: z.string().max(200).default(''),
  category: z.string().optional(),
  min: z.coerce.number().int().nonnegative().default(0),
  max: z.coerce.number().int().nonnegative().default(100000000),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.enum(['name', 'price', 'stock']).default('name'),
  direction: z.enum(['asc', 'desc']).default('asc'),
});
export type Item = z.infer<typeof itemSchema>;
export type Query = z.infer<typeof querySchema>;
export interface Repository {
  init(): Promise<void>;
  list(query: Query): Promise<unknown>;
  get(id: string): Promise<unknown>;
  create(item: Item): Promise<unknown>;
  bulk(items: Item[]): Promise<unknown>;
  replace(id: string, item: Item): Promise<unknown>;
  patch(id: string, item: Partial<Item>): Promise<unknown>;
  remove(id: string): Promise<boolean>;
  aggregate(): Promise<unknown>;
  transfer(from: string, to: string, quantity: number): Promise<unknown>;
}
