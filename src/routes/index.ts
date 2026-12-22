import { Router } from 'express';
import { router as auth } from '../modules/auth/auth.routes.ts';
import { router as users } from '../modules/users/users.routes.ts';
import { router as categories } from '../modules/categories/categories.routes.ts';
import { router as products } from '../modules/products/products.routes.ts';
import { router as orders } from '../modules/orders/orders.routes.ts';
import { router as reports } from '../modules/reports/reports.routes.ts';
import { router as email } from '../modules/email/email.routes.ts';
import { router as lab } from '../modules/database-lab/lab.routes.ts';
import { router as advancedAuth } from '../modules/auth/advanced.routes.ts';
import { router as cache } from '../modules/cache/cache.routes.ts';
import { router as realtime } from '../modules/realtime/realtime.routes.ts';
import { router as files } from '../modules/files/files.routes.ts';
import { router as jobs } from '../modules/jobs/jobs.routes.ts';
import { router as payments } from '../modules/payments/payments.routes.ts';
import { router as graphql } from '../modules/graphql/graphql.routes.ts';
import { router as gateway } from '../modules/gateway/gateway.routes.ts';
import { router as messaging } from '../modules/messaging/messaging.routes.ts';
import { router as observability } from '../modules/observability/observability.routes.ts';
import { router as docs } from './docs.routes.ts';
import { router as version } from './version.routes.ts';

export const router = Router();
router.use(auth, users, categories, products, orders, reports, email);
router.use(lab);
router.use(advancedAuth);

router.use(
  cache,
  realtime,
  files,
  jobs,
  payments,
  graphql,
  gateway,
  messaging,
  observability,
  docs,
  version,
);
