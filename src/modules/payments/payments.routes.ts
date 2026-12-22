import Stripe from 'stripe';
import { Router, raw } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db, transaction } from '../../database/sqlite.ts';
import '../../database/advanced-schema.ts';
import { authenticate, authorize } from '../../middleware/auth.middleware.ts';
import { asyncRoute, HttpError } from '../../utils/http.ts';
const key = process.env.STRIPE_SECRET_KEY;
const stripe = key?.startsWith('sk_test_') ? new Stripe(key) : undefined;
const base = process.env.PUBLIC_BASE_URL || 'http://localhost:3000';
export const router = Router();
export const webhookRouter = Router();
function updatePaid(paymentId: string, intent: string | null) {
  const result = db
    .prepare(
      "UPDATE payments SET status='paid',intent_id=? WHERE id=? AND status='pending' RETURNING order_id",
    )
    .get(intent, paymentId);
  if (result) db.prepare("UPDATE orders SET status='paid' WHERE id=?").run(result.order_id);
}
router.post(
  '/payments/checkout',
  authenticate,
  asyncRoute(async (req, res) => {
    const { orderId } = z.object({ orderId: z.number().int().positive() }).parse(req.body);
    if (key && !stripe) throw new HttpError(503, 'Learning lab requires a Stripe test key');
    const order = db
      .prepare('SELECT * FROM orders WHERE id=? AND user_id=?')
      .get(orderId, res.locals.user.id);
    if (!order) throw new HttpError(404, 'Order not found');
    if (Number(order.total) <= 0) throw new HttpError(400, 'Order total must be positive');
    const provider = stripe ? 'stripe' : 'mock';
    const payment = transaction(() => {
      db.prepare(
        "INSERT INTO payments(id,order_id,amount,currency,provider,status) VALUES (?,?,?,'usd',?,'pending') ON CONFLICT(order_id) DO NOTHING",
      ).run(randomUUID(), orderId, order.total, provider);
      return db.prepare('SELECT * FROM payments WHERE order_id=?').get(orderId)!;
    });
    if (payment.provider !== provider) throw new HttpError(409, 'Payment provider changed');
    if (stripe && payment.status === 'pending' && !payment.checkout_id) {
      const session = await stripe.checkout.sessions.create(
        {
          mode: 'payment',
          line_items: [
            {
              price_data: {
                currency: 'usd',
                unit_amount: Number(payment.amount),
                product_data: { name: 'Order #' + orderId },
              },
              quantity: 1,
            },
          ],
          metadata: { paymentId: String(payment.id) },
          success_url: base + '/payments/return?result=success',
          cancel_url: base + '/payments/return?result=cancelled',
        },
        { idempotencyKey: 'checkout-' + payment.id },
      );
      db.prepare('UPDATE payments SET checkout_id=?,checkout_url=? WHERE id=?').run(
        session.id,
        session.url,
        payment.id,
      );
    }
    res.status(201).json(db.prepare('SELECT * FROM payments WHERE id=?').get(payment.id));
  }),
);
router.get('/payments/return', (_req, res) =>
  res.json({ message: 'Check the authenticated payment status endpoint for confirmation' }),
);
router.get('/payments/:id', authenticate, (req, res) => {
  const row = db
    .prepare(
      'SELECT p.* FROM payments p JOIN orders o ON p.order_id=o.id WHERE p.id=? AND o.user_id=?',
    )
    .get(req.params.id, res.locals.user.id);
  if (!row) throw new HttpError(404, 'Payment not found');
  res.json(row);
});
router.post('/payments/:id/mock-complete', authenticate, (req, res) => {
  if (key) throw new HttpError(409, 'Mock payment disabled when Stripe is configured');
  const row = db
    .prepare(
      "SELECT p.* FROM payments p JOIN orders o ON p.order_id=o.id WHERE p.id=? AND o.user_id=? AND p.provider='mock'",
    )
    .get(req.params.id, res.locals.user.id);
  if (!row) throw new HttpError(404, 'Mock payment not found');
  transaction(() => updatePaid(String(row.id), null));
  res.json(db.prepare('SELECT * FROM payments WHERE id=?').get(row.id));
});
router.post(
  '/payments/:id/refund',
  authorize('admin'),
  asyncRoute(async (req, res) => {
    const row = db.prepare('SELECT * FROM payments WHERE id=?').get(req.params.id);
    if (!row) throw new HttpError(404, 'Payment not found');
    if (row.status === 'refunded') {
      res.json(row);
      return;
    }
    if (!['paid', 'refund_pending'].includes(String(row.status)))
      throw new HttpError(409, 'Payment not refundable');
    if (row.provider === 'stripe') {
      if (!stripe || !row.intent_id) throw new HttpError(503, 'Stripe not configured');
      const refund = row.refund_id
        ? await stripe.refunds.retrieve(String(row.refund_id))
        : await stripe.refunds.create(
            { payment_intent: String(row.intent_id) },
            { idempotencyKey: 'refund-' + row.id },
          );
      const status =
        refund.status === 'succeeded'
          ? 'refunded'
          : refund.status === 'pending'
            ? 'refund_pending'
            : 'paid';
      transaction(() => {
        db.prepare('UPDATE payments SET status=?,refund_id=? WHERE id=?').run(
          status,
          refund.id,
          row.id,
        );
        if (status === 'refunded')
          db.prepare("UPDATE orders SET status='refunded' WHERE id=?").run(row.order_id);
      });
    } else
      transaction(() => {
        db.prepare("UPDATE payments SET status='refunded' WHERE id=?").run(row.id);
        db.prepare("UPDATE orders SET status='refunded' WHERE id=?").run(row.order_id);
      });
    res.json(db.prepare('SELECT * FROM payments WHERE id=?').get(row.id));
  }),
);
webhookRouter.post('/payments/webhook', raw({ type: 'application/json' }), (req, res) => {
  if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET)
    throw new HttpError(503, 'Stripe webhook not configured');
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      req.get('stripe-signature') || '',
      process.env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    throw new HttpError(400, 'Invalid webhook signature');
  }
  transaction(() => {
    const inserted = db
      .prepare('INSERT INTO payment_events(id) VALUES (?) ON CONFLICT(id) DO NOTHING')
      .run(event.id);
    if (!inserted.changes) return;
    if (
      event.type === 'checkout.session.completed' ||
      event.type === 'checkout.session.async_payment_succeeded'
    ) {
      const session = event.data.object;
      const row = db
        .prepare("SELECT * FROM payments WHERE id=? AND provider='stripe'")
        .get(session.metadata?.paymentId || '');
      if (
        row &&
        session.payment_status === 'paid' &&
        session.amount_total === row.amount &&
        session.currency === row.currency &&
        (!row.checkout_id || row.checkout_id === session.id)
      ) {
        updatePaid(
          String(row.id),
          typeof session.payment_intent === 'string'
            ? session.payment_intent
            : session.payment_intent?.id || null,
        );
      }
    }
    if (event.type === 'refund.updated' || event.type === 'refund.created') {
      const refund = event.data.object;
      if (refund.status === 'succeeded' && refund.payment_intent) {
        const intent =
          typeof refund.payment_intent === 'string'
            ? refund.payment_intent
            : refund.payment_intent.id;
        const row = db
          .prepare("SELECT * FROM payments WHERE intent_id=? AND provider='stripe'")
          .get(intent);
        if (row && refund.amount === row.amount) {
          db.prepare("UPDATE payments SET status='refunded',refund_id=? WHERE id=?").run(
            refund.id,
            row.id,
          );
          db.prepare("UPDATE orders SET status='refunded' WHERE id=?").run(row.order_id);
        }
      }
    }
  });
  res.json({ received: true });
});
