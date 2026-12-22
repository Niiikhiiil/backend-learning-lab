import { rateLimit } from 'express-rate-limit';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { db } from './database/sqlite.ts';
import { router } from './routes/index.ts';
import { notFound, errorHandler } from './middleware/error.middleware.ts';
import { requestLogger, metricsMiddleware } from './modules/observability/observability.routes.ts';
import { webhookRouter } from './modules/payments/payments.routes.ts';
import { invalidateCatalog } from './modules/cache/cache.routes.ts';
import { publishCatalog } from './modules/realtime/realtime.routes.ts';
export const app = express();
app.disable('x-powered-by');
app.use(requestLogger, metricsMiddleware);
app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
const origins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean);
app.use(
  cors({
    origin: origins,
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-CSRF-Protection',
      'X-API-Key',
      'X-MFA-Code',
    ],
  }),
);
app.use(
  rateLimit({ windowMs: 60000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false }),
);
app.use(webhookRouter); // Stripe needs the unparsed body for signature verification.
app.use(express.json({ limit: '1mb' }));
app.get('/health', (_, res) =>
  res.json({ status: 'ok', database: db.prepare('SELECT 1 AS ready').get() }),
);
app.options('*', (_, res) =>
  res.set('Allow', 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS').sendStatus(204),
);
app.use(
  '/auth',
  (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  },
  rateLimit({
    windowMs: 60000,
    limit: 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many authentication requests' },
  }),
);
app.use((req, res, next) => {
  if (
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
    /^\/(products|categories|orders)(\/|$)/.test(req.path)
  ) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        void invalidateCatalog();
        publishCatalog();
      }
    });
  }
  next();
});
app.use(router);
app.use(notFound);
app.use(errorHandler);
