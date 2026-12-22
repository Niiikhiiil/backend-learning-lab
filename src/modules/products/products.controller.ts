import type { Request, Response } from 'express';
import { z } from 'zod';
import { db, transaction } from '../../database/sqlite.ts';
import { id, product } from '../../schemas/common.schemas.ts';

import { HttpError } from '../../utils/http.ts';

export const getProducts = (req: Request, res: Response) => {
  const q = z
    .object({
      search: z.string().default(''),
      min: z.coerce.number().nonnegative().default(0),
      max: z.coerce.number().nonnegative().default(Number.MAX_SAFE_INTEGER),
      category: z.coerce.number().int().positive().optional(),
      page: z.coerce.number().int().positive().default(1),
      limit: z.coerce.number().int().min(1).max(100).default(10),
      sort: z.enum(['name', 'price', 'created_at']).default('created_at'),
      direction: z.enum(['ASC', 'DESC']).default('DESC'),
    })
    .parse(req.query);
  const where =
    'p.deleted_at IS NULL AND p.name LIKE ? AND p.price BETWEEN ? AND ? AND (? IS NULL OR p.category_id = ?)';
  const params = ['%' + q.search + '%', q.min, q.max, q.category ?? null, q.category ?? null];
  const items = db
    .prepare(
      `SELECT p.*, c.name AS category FROM products p LEFT JOIN categories c ON p.category_id=c.id
    WHERE ${where} ORDER BY p.${q.sort} ${q.direction}, p.id LIMIT ? OFFSET ?`,
    )
    .all(...params, q.limit, (q.page - 1) * q.limit);
  const total = db
    .prepare(`SELECT COUNT(*) AS total FROM products p WHERE ${where}`)
    .get(...params);
  res.json({ items, page: q.page, limit: q.limit, total: total?.total });
};

export const getProductsId = (req: Request, res: Response) => {
  const row = db
    .prepare('SELECT * FROM products WHERE id = ? AND deleted_at IS NULL')
    .get(id(req.params.id));
  if (!row) throw new HttpError(404, 'Product not found');
  res.json(row);
};

export const postProducts = (req: Request, res: Response) => {
  const p = product.parse(req.body);
  res
    .status(201)
    .json(
      db
        .prepare('INSERT INTO products(name,price,stock,category_id) VALUES (?,?,?,?) RETURNING *')
        .get(p.name, p.price, p.stock, p.category_id),
    );
};

export const postProductsBulk = (req: Request, res: Response) => {
  const items = z.array(product).min(1).max(100).parse(req.body);
  const stmt = db.prepare(
    'INSERT INTO products(name,price,stock,category_id) VALUES (?,?,?,?) RETURNING *',
  );
  res
    .status(201)
    .json(transaction(() => items.map((p) => stmt.get(p.name, p.price, p.stock, p.category_id))));
};

export const putProductsId = (req: Request, res: Response) => {
  const p = product.parse(req.body);
  const row = db
    .prepare(
      'UPDATE products SET name=?,price=?,stock=?,category_id=? WHERE id=? AND deleted_at IS NULL RETURNING *',
    )
    .get(p.name, p.price, p.stock, p.category_id, id(req.params.id));
  if (!row) throw new HttpError(404, 'Product not found');
  res.json(row);
};

export const patchProductsId = (req: Request, res: Response) => {
  const p = product.partial().strict().parse(req.body);
  const entries = Object.entries(p);
  if (!entries.length) throw new HttpError(400, 'Supply at least one field');
  const row = db
    .prepare(
      'UPDATE products SET ' +
        entries.map(([key]) => key + '=?').join(', ') +
        ' WHERE id=? AND deleted_at IS NULL RETURNING *',
    )
    .get(...entries.map(([, value]) => value), id(req.params.id));
  if (!row) throw new HttpError(404, 'Product not found');
  res.json(row);
};

export const deleteProductsId = (req: Request, res: Response) => {
  db.prepare('UPDATE products SET deleted_at=CURRENT_TIMESTAMP WHERE id=?').run(id(req.params.id));
  res.sendStatus(204);
};

export const postProductsIdRestore = (req: Request, res: Response) => {
  const row = db
    .prepare('UPDATE products SET deleted_at=NULL WHERE id=? RETURNING *')
    .get(id(req.params.id));
  if (!row) throw new HttpError(404, 'Product not found');
  res.json(row);
};
