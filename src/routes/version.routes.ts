import { Router } from 'express';
import { db } from '../database/sqlite.ts';
export const router = Router();
router.get('/v1/products', (_req, res) =>
  res.json({
    version: 1,
    items: db
      .prepare(
        'SELECT id,name,price,stock FROM products WHERE deleted_at IS NULL ORDER BY id LIMIT 100',
      )
      .all(),
  }),
);
