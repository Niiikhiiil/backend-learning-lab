import type { Request, Response } from 'express';
import { z } from 'zod';
import { itemSchema, querySchema } from './lab.schemas.ts';
import { repository } from './lab.service.ts';

import { HttpError } from '../../utils/http.ts';

const uuid = z.string().uuid();
function found(item: unknown) {
  if (!item) throw new HttpError(404, 'Item not found');
  return item;
}

export const getDatabasesDatabaseHealth = async (req: Request, res: Response) => {
  await repository(req.params.database);
  res.json({ status: 'connected', database: req.params.database });
};

export const getDatabasesDatabaseItems = async (req: Request, res: Response) => {
  const db = await repository(req.params.database);
  res.json(await db.list(querySchema.parse(req.query)));
};

export const getDatabasesDatabaseReportsCategories = async (req: Request, res: Response) => {
  res.json(await (await repository(req.params.database)).aggregate());
};

export const getDatabasesDatabaseItemsId = async (req: Request, res: Response) => {
  res.json(found(await (await repository(req.params.database)).get(uuid.parse(req.params.id))));
};

export const postDatabasesDatabaseItems = async (req: Request, res: Response) => {
  res
    .status(201)
    .json(await (await repository(req.params.database)).create(itemSchema.parse(req.body)));
};

export const postDatabasesDatabaseItemsBulk = async (req: Request, res: Response) => {
  res
    .status(201)
    .json(
      await (
        await repository(req.params.database)
      ).bulk(z.array(itemSchema).min(1).max(100).parse(req.body)),
    );
};

export const putDatabasesDatabaseItemsId = async (req: Request, res: Response) => {
  res.json(
    found(
      await (
        await repository(req.params.database)
      ).replace(uuid.parse(req.params.id), itemSchema.parse(req.body)),
    ),
  );
};

export const patchDatabasesDatabaseItemsId = async (req: Request, res: Response) => {
  const patch = itemSchema.partial().parse(req.body);
  if (!Object.keys(patch).length) throw new HttpError(400, 'Supply at least one field');
  res.json(
    found(await (await repository(req.params.database)).patch(uuid.parse(req.params.id), patch)),
  );
};

export const deleteDatabasesDatabaseItemsId = async (req: Request, res: Response) => {
  const removed = await (await repository(req.params.database)).remove(uuid.parse(req.params.id));
  if (!removed) throw new HttpError(404, 'Item not found');
  res.sendStatus(204);
};

export const postDatabasesDatabaseTransfer = async (req: Request, res: Response) => {
  const data = z
    .object({ from: uuid, to: uuid, quantity: z.number().int().min(1).max(1000000) })
    .refine((p) => p.from !== p.to)
    .parse(req.body);
  res.json(
    await (await repository(req.params.database)).transfer(data.from, data.to, data.quantity),
  );
};
