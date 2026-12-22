import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import { z } from 'zod';
import { db, transaction } from '../../database/sqlite.ts';
import '../../database/advanced-schema.ts';
import { authenticate, authorize } from '../../middleware/auth.middleware.ts';
import { asyncRoute, HttpError } from '../../utils/http.ts';
import { publishCatalog } from '../realtime/realtime.routes.ts';
import { invalidateCatalog } from '../cache/cache.routes.ts';
export const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});
const folder = resolve(process.env.UPLOAD_DIR || 'uploads');
const bucket = process.env.S3_BUCKET;
const s3 = bucket ? new S3Client({ region: process.env.AWS_REGION || 'us-east-1' }) : undefined;
function owned(id: string, userId: number) {
  const row = db
    .prepare('SELECT * FROM file_assets WHERE id=? AND user_id=?')
    .get(z.string().uuid().parse(id), userId);
  if (!row) throw new HttpError(404, 'File not found');
  return row;
}
router.post(
  '/files',
  authenticate,
  upload.single('file'),
  asyncRoute(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'File required');
    const id = randomUUID(),
      filename = basename(req.file.originalname.replaceAll('\\', '/')).replace(/[\r\n"]/g, '_');
    const backend = s3 ? 's3' : 'local';
    if (s3)
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: 'learning/' + id,
          Body: req.file.buffer,
          ContentType: 'application/octet-stream',
        }),
      );
    else {
      await mkdir(folder, { recursive: true });
      await writeFile(resolve(folder, id), req.file.buffer, { flag: 'wx' });
    }
    try {
      db.prepare(
        'INSERT INTO file_assets(id,user_id,filename,size,mime,backend) VALUES (?,?,?,?,?,?)',
      ).run(id, res.locals.user.id, filename, req.file.size, req.file.mimetype, backend);
    } catch (error) {
      if (s3) await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: 'learning/' + id }));
      else await unlink(resolve(folder, id));
      throw error;
    }
    res.status(201).json({ id, filename, size: req.file.size, backend });
  }),
);
router.get('/files', authenticate, (_req, res) =>
  res.json(
    db
      .prepare('SELECT * FROM file_assets WHERE user_id=? ORDER BY created_at DESC')
      .all(res.locals.user.id),
  ),
);
router.get(
  '/files/:id',
  authenticate,
  asyncRoute(async (req, res) => {
    const row = owned(req.params.id, Number(res.locals.user.id));
    let data: Uint8Array;
    if (row.backend === 's3') {
      if (!s3) throw new HttpError(503, 'S3 not configured');
      const result = await s3.send(
        new GetObjectCommand({ Bucket: bucket, Key: 'learning/' + row.id }),
      );
      data = await result.Body!.transformToByteArray();
    } else data = await readFile(resolve(folder, String(row.id)));
    res.attachment(String(row.filename)).type('application/octet-stream').send(Buffer.from(data));
  }),
);
router.delete(
  '/files/:id',
  authenticate,
  asyncRoute(async (req, res) => {
    const row = owned(req.params.id, Number(res.locals.user.id));
    if (row.backend === 's3') {
      if (!s3) throw new HttpError(503, 'S3 not configured');
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: 'learning/' + row.id }));
    } else
      await unlink(resolve(folder, String(row.id))).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
      });
    db.prepare('DELETE FROM file_assets WHERE id=?').run(row.id);
    res.sendStatus(204);
  }),
);
const csvProduct = z.object({
  name: z.string().trim().min(1).max(200),
  price: z.coerce.number().int().nonnegative(),
  stock: z.coerce.number().int().nonnegative(),
});
router.post(
  '/csv/products/import',
  authorize('admin'),
  upload.single('file'),
  asyncRoute(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'CSV file required');
    let raw: unknown;
    try {
      raw = parse(req.file.buffer, { columns: true, skip_empty_lines: true, bom: true });
    } catch {
      throw new HttpError(400, 'Invalid CSV');
    }
    const rows = z.array(csvProduct).min(1).max(1000).parse(raw);
    transaction(() => {
      const insert = db.prepare('INSERT INTO products(name,price,stock) VALUES (?,?,?)');
      for (const row of rows) insert.run(row.name, row.price, row.stock);
    });
    await invalidateCatalog();
    publishCatalog();
    res.status(201).json({ inserted: rows.length });
  }),
);
router.get('/csv/products/export', authorize('admin'), (_req, res) => {
  const rows = db
    .prepare('SELECT id,name,price,stock FROM products WHERE deleted_at IS NULL ORDER BY id')
    .all();
  res
    .attachment('products.csv')
    .type('text/csv')
    .send(
      stringify(rows, {
        header: true,
        columns: ['id', 'name', 'price', 'stock'],
        escape_formulas: true,
      }),
    );
});
