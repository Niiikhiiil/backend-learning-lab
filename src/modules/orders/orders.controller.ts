import type { Request, Response } from 'express';
import { z } from 'zod';
import { db, transaction } from '../../database/sqlite.ts';
import { sendEmail } from '../email/email.service.ts';
import { id } from '../../schemas/common.schemas.ts';

import { HttpError } from '../../utils/http.ts';

export const postOrders = async (req: Request, res: Response) => {
  const user = res.locals.user;
  const items = z
    .array(
      z.object({ product_id: z.number().int().positive(), quantity: z.number().int().positive() }),
    )
    .min(1)
    .max(100)
    .parse(req.body);
  const order = transaction(() => {
    const orderId = Number(
      db.prepare('INSERT INTO orders(user_id,total) VALUES (?,0)').run(Number(user.id))
        .lastInsertRowid,
    );
    let total = 0;
    for (const item of items) {
      const p = db
        .prepare(
          'UPDATE products SET stock=stock-? WHERE id=? AND stock>=? AND deleted_at IS NULL RETURNING price',
        )
        .get(item.quantity, item.product_id, item.quantity);
      if (!p) throw new HttpError(409, 'Product unavailable or insufficient stock');
      total += Number(p.price) * item.quantity;
      db.prepare(
        `INSERT INTO order_items VALUES (?,?,?,?) ON CONFLICT(order_id,product_id)
        DO UPDATE SET quantity=quantity+excluded.quantity`,
      ).run(orderId, item.product_id, item.quantity, Number(p.price));
    }
    return db.prepare('UPDATE orders SET total=? WHERE id=? RETURNING *').get(total, orderId);
  });
  try {
    await sendEmail(
      String(user.email),
      'Order received',
      'Order #' + order?.id + ' total: ' + order?.total,
    );
    res.status(201).json({ order, emailSent: true });
  } catch {
    res.status(201).json({ order, emailSent: false });
  }
};

export const getOrders = (_req: Request, res: Response) => {
  const user = res.locals.user;
  res.json(
    db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC').all(Number(user.id)),
  );
};

export const getOrdersId = (req: Request, res: Response) => {
  const user = res.locals.user;
  const order = db
    .prepare('SELECT * FROM orders WHERE id=? AND user_id=?')
    .get(id(req.params.id), Number(user.id));
  if (!order) throw new HttpError(404, 'Order not found');
  const items = db
    .prepare(
      'SELECT i.*,p.name FROM order_items i INNER JOIN products p ON p.id=i.product_id WHERE order_id=?',
    )
    .all(Number(order.id));
  res.json({ order, items });
};
