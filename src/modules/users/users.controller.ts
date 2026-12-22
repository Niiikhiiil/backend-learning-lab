import type { Request, Response } from 'express';
import { z } from 'zod';
import { db } from '../../database/sqlite.ts';

export const getMe = (_req: Request, res: Response) => res.json(res.locals.user);

export const patchMe = (req: Request, res: Response) => {
  const user = res.locals.user;
  const { name } = z.object({ name: z.string().min(1) }).parse(req.body);
  res.json(
    db
      .prepare('UPDATE users SET name = ? WHERE id = ? RETURNING id,name,email')
      .get(name, Number(user.id)),
  );
};
