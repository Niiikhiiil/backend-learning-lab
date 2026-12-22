import type { Request, Response } from 'express';
import { z } from 'zod';
import { db } from '../../database/sqlite.ts';
import { id } from '../../schemas/common.schemas.ts';

export const getCategories = (_: Request, res: Response) =>
  res.json(db.prepare('SELECT * FROM categories ORDER BY name').all());

export const postCategories = (req: Request, res: Response) => {
  const { name } = z.object({ name: z.string().min(1) }).parse(req.body);
  res
    .status(201)
    .json(
      db
        .prepare(
          'INSERT INTO categories(name) VALUES (?) ON CONFLICT(name) DO UPDATE SET name=excluded.name RETURNING *',
        )
        .get(name),
    );
};

export const deleteCategoriesId = (req: Request, res: Response) => {
  db.prepare('DELETE FROM categories WHERE id = ?').run(id(req.params.id));
  res.sendStatus(204);
};
