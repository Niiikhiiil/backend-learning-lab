import { createClient } from 'redis';
import { db } from '../../database/sqlite.ts';
import { Router } from 'express';
import { asyncRoute } from '../../utils/http.ts';
import { authorize } from '../../middleware/auth.middleware.ts';
const key = 'learning:products:summary';
const ttl = 30;
let local: { value: string; expires: number } | undefined;
const redis = process.env.REDIS_URL
  ? createClient({
      url: process.env.REDIS_URL,
      socket: { connectTimeout: 3000, reconnectStrategy: false },
    })
  : undefined;
redis?.on('error', (error) => console.error('Redis:', error.message));
let connecting: Promise<unknown> | undefined;
async function client() {
  if (!redis) return undefined;
  if (!redis.isReady) {
    connecting ??= redis.connect().finally(() => {
      connecting = undefined;
    });
    await connecting;
  }
  return redis;
}
export async function invalidateCatalog() {
  local = undefined;
  try {
    await (await client())?.del(key);
  } catch (error) {
    console.error('Cache invalidation:', error);
  }
}
export const router = Router();
router.get(
  '/cache/products',
  asyncRoute(async (_req, res) => {
    let storage;
    try {
      storage = await client();
    } catch {
      storage = undefined;
    }
    let cached: string | null | undefined;
    try {
      cached = storage
        ? await storage.get(key)
        : local && local.expires > Date.now()
          ? local.value
          : undefined;
    } catch {
      cached = undefined;
    }
    if (cached) {
      res.json({ source: storage ? 'redis' : 'memory', data: JSON.parse(cached) });
      return;
    }
    const data = db
      .prepare(
        'SELECT COUNT(*) AS products,COALESCE(SUM(stock),0) AS stock,COALESCE(AVG(price),0) AS averagePrice FROM products WHERE deleted_at IS NULL',
      )
      .get();
    const value = JSON.stringify(data);
    try {
      if (storage) await storage.set(key, value, { EX: ttl });
      else local = { value, expires: Date.now() + ttl * 1000 };
    } catch {
      /* cache failure leaves database response usable */
    }
    res.json({ source: 'database', data });
  }),
);
router.delete(
  '/cache/products',
  authorize('admin'),
  asyncRoute(async (_req, res) => {
    await invalidateCatalog();
    res.sendStatus(204);
  }),
);
export async function closeCache() {
  if (redis?.isOpen) await redis.close();
}
