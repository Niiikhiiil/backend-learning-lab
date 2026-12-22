import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import { Registry, Counter, Histogram, collectDefaultMetrics } from 'prom-client';
import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { asyncRoute } from '../../utils/http.ts';
export const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  redact: [
    'req.headers.authorization',
    'req.headers.cookie',
    'req.headers.x-api-key',
    'res.headers.set-cookie',
  ],
});
export const requestLogger = pinoHttp({
  logger,
  genReqId: (_req, res) => {
    const id = randomUUID();
    res.setHeader('X-Request-Id', id);
    return id;
  },
  serializers: {
    req(req) {
      return { id: req.id, method: req.method, url: req.url?.split('?')[0] };
    },
    res(res) {
      return { statusCode: res.statusCode };
    },
  },
});
const registry = new Registry();
collectDefaultMetrics({ register: registry, prefix: 'learning_' });
const requests = new Counter({
  name: 'learning_http_requests_total',
  help: 'Completed HTTP requests',
  labelNames: ['method', 'route', 'status'],
  registers: [registry],
});
const duration = new Histogram({
  name: 'learning_http_duration_seconds',
  help: 'HTTP request duration',
  labelNames: ['method', 'route'],
  registers: [registry],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
});
export function metricsMiddleware(req: Request, res: Response, next: NextFunction) {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const route = typeof req.route?.path === 'string' ? req.route.path : 'other';
    requests.inc({ method: req.method, route, status: String(res.statusCode) });
    duration.observe({ method: req.method, route }, Number(process.hrtime.bigint() - start) / 1e9);
  });
  next();
}
export const router = Router();
router.get(
  '/metrics',
  asyncRoute(async (_req, res) => {
    res.type(registry.contentType).send(await registry.metrics());
  }),
);
router.get('/ready', (_req, res) =>
  res.json({ status: 'ready', uptimeSeconds: Math.floor(process.uptime()) }),
);
