import { Queue, Worker } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { db } from '../../database/sqlite.ts';
import '../../database/advanced-schema.ts';
import { authenticate } from '../../middleware/auth.middleware.ts';
import { asyncRoute, HttpError } from '../../utils/http.ts';
const url = process.env.REDIS_URL;
function connection(worker = false) {
  if (!url) throw new HttpError(503, 'REDIS_URL not configured');
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    username: u.username || undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined,
    db: Number(u.pathname.slice(1) || 0),
    ...(u.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: worker ? null : 1,
    connectTimeout: 3000,
    enableOfflineQueue: worker,
  };
}
const queueName = 'learning-reports';
let queue: Queue | undefined;
function getQueue() {
  if (!queue) {
    queue = new Queue(queueName, { connection: connection() });
    queue.on('error', (error) => console.error('Queue:', error.message));
  }
  return queue;
}
function generate(id: string) {
  const report = db
    .prepare(
      'SELECT COUNT(*) AS products,COALESCE(SUM(stock),0) AS inventory FROM products WHERE deleted_at IS NULL',
    )
    .get();
  db.prepare(
    "UPDATE job_records SET status='completed',result=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
  ).run(JSON.stringify(report), id);
  return report;
}
export const router = Router();
router.post(
  '/jobs/report',
  authenticate,
  asyncRoute(async (_req, res) => {
    const id = randomUUID();
    db.prepare(
      "INSERT INTO job_records(id,user_id,kind,status) VALUES (?,?,'catalog-report','queued')",
    ).run(id, res.locals.user.id);
    if (url) {
      try {
        await getQueue().add(
          'catalog-report',
          { id },
          {
            jobId: id,
            attempts: 3,
            backoff: { type: 'exponential', delay: 1000 },
            removeOnComplete: 100,
            removeOnFail: 100,
          },
        );
      } catch {
        db.prepare("UPDATE job_records SET status='failed' WHERE id=?").run(id);
        throw new HttpError(503, 'Queue unavailable');
      }
    } else {
      // Local learning mode processes durable pending records in the API process.
      setImmediate(() => {
        try {
          generate(id);
        } catch {
          db.prepare("UPDATE job_records SET status='failed' WHERE id=?").run(id);
        }
      });
    }
    res.status(202).json({ id, status: 'queued', backend: url ? 'bullmq' : 'local' });
  }),
);
router.get('/jobs/:id', authenticate, (req, res) => {
  const row = db
    .prepare('SELECT * FROM job_records WHERE id=? AND user_id=?')
    .get(req.params.id, res.locals.user.id);
  if (!row) throw new HttpError(404, 'Job not found');
  res.json({ ...row, result: row.result ? JSON.parse(String(row.result)) : null });
});
export function startWorker() {
  if (!url) throw new Error('REDIS_URL required for BullMQ worker');
  const worker = new Worker(
    queueName,
    async (job) => {
      db.prepare(
        "UPDATE job_records SET status='running',updated_at=CURRENT_TIMESTAMP WHERE id=?",
      ).run(job.data.id);
      return generate(job.data.id);
    },
    { connection: connection(true), concurrency: 2 },
  );
  worker.on('failed', (job, error) => {
    if (job && job.attemptsMade >= (job.opts.attempts || 1))
      db.prepare(
        "UPDATE job_records SET status='failed',updated_at=CURRENT_TIMESTAMP WHERE id=?",
      ).run(job.data.id);
    console.error('Job failed:', error.message);
  });
  worker.on('error', (error) => console.error('Worker:', error.message));
  return worker;
}
export function recoverLocalJobs() {
  if (url) return;
  for (const row of db
    .prepare("SELECT id FROM job_records WHERE status IN ('queued','running')")
    .all()) {
    try {
      generate(String(row.id));
    } catch {
      db.prepare("UPDATE job_records SET status='failed' WHERE id=?").run(row.id);
    }
  }
}
export async function closeQueue() {
  await queue?.close();
}
