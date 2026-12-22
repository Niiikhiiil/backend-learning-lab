import amqp from 'amqplib';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '../../database/sqlite.ts';
import { Router } from 'express';
import { authorize } from '../../middleware/auth.middleware.ts';
import { asyncRoute, HttpError } from '../../utils/http.ts';
const eventSchema = z.object({
  id: z.string().uuid(),
  type: z.literal('catalog.audit'),
  message: z.string().min(1).max(500),
  createdAt: z.string(),
});
type Event = z.infer<typeof eventSchema>;
db.exec(
  'CREATE TABLE IF NOT EXISTS audit_events (id TEXT PRIMARY KEY,type TEXT NOT NULL,message TEXT NOT NULL,created_at TEXT NOT NULL)',
);
const queueName = 'learning.audit';
function persist(event: Event) {
  db.prepare('INSERT INTO audit_events VALUES (?,?,?,?) ON CONFLICT(id) DO NOTHING').run(
    event.id,
    event.type,
    event.message,
    event.createdAt,
  );
}
export const router = Router();
router.post(
  '/messages/audit',
  authorize('admin'),
  asyncRoute(async (req, res) => {
    const { message } = z.object({ message: z.string().min(1).max(500) }).parse(req.body);
    const event: Event = {
      id: randomUUID(),
      type: 'catalog.audit',
      message,
      createdAt: new Date().toISOString(),
    };
    if (process.env.AMQP_URL) {
      const connection = await amqp.connect(process.env.AMQP_URL, { timeout: 3000 }).catch(() => {
        throw new HttpError(503, 'RabbitMQ unavailable');
      });
      try {
        const channel = await connection.createConfirmChannel();
        await channel.assertQueue(queueName, { durable: true });
        channel.sendToQueue(queueName, Buffer.from(JSON.stringify(event)), {
          persistent: true,
          messageId: event.id,
          contentType: 'application/json',
        });
        await channel.waitForConfirms();
        await channel.close();
      } finally {
        await connection.close();
      }
    } else persist(event);
    res.status(202).json({ id: event.id, backend: process.env.AMQP_URL ? 'rabbitmq' : 'local' });
  }),
);
router.get('/messages/audit', authorize('admin'), (_req, res) =>
  res.json(db.prepare('SELECT * FROM audit_events ORDER BY created_at DESC LIMIT 100').all()),
);
export async function startConsumer() {
  if (!process.env.AMQP_URL) throw new Error('AMQP_URL required');
  const connection = await amqp.connect(process.env.AMQP_URL);
  const channel = await connection.createChannel();
  await channel.assertQueue(queueName, { durable: true });
  await channel.prefetch(5);
  await channel.consume(queueName, (message) => {
    if (!message) return;
    let event: Event;
    try {
      event = eventSchema.parse(JSON.parse(message.content.toString()));
    } catch {
      channel.nack(message, false, false);
      return;
    }
    try {
      persist(event);
      channel.ack(message);
    } catch (error) {
      console.error('Audit write failed', error);
      channel.nack(message, false, false);
    }
  });
  return connection;
}
