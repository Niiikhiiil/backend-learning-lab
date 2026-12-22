import { Router } from 'express';
import { authorize } from '../../middleware/auth.middleware.ts';
import { asyncRoute } from '../../utils/http.ts';
import {
  getDatabasesDatabaseHealth,
  getDatabasesDatabaseItems,
  getDatabasesDatabaseReportsCategories,
  getDatabasesDatabaseItemsId,
  postDatabasesDatabaseItems,
  postDatabasesDatabaseItemsBulk,
  putDatabasesDatabaseItemsId,
  patchDatabasesDatabaseItemsId,
  deleteDatabasesDatabaseItemsId,
  postDatabasesDatabaseTransfer,
} from './lab.controller.ts';

export const router = Router();
router.get('/databases/:database/health', asyncRoute(getDatabasesDatabaseHealth));
router.get('/databases/:database/items', asyncRoute(getDatabasesDatabaseItems));
router.get(
  '/databases/:database/reports/categories',
  asyncRoute(getDatabasesDatabaseReportsCategories),
);
router.get('/databases/:database/items/:id', asyncRoute(getDatabasesDatabaseItemsId));
router.post(
  '/databases/:database/items',
  authorize('admin'),
  asyncRoute(postDatabasesDatabaseItems),
);
router.post(
  '/databases/:database/items/bulk',
  authorize('admin'),
  asyncRoute(postDatabasesDatabaseItemsBulk),
);
router.put(
  '/databases/:database/items/:id',
  authorize('admin'),
  asyncRoute(putDatabasesDatabaseItemsId),
);
router.patch(
  '/databases/:database/items/:id',
  authorize('admin'),
  asyncRoute(patchDatabasesDatabaseItemsId),
);
router.delete(
  '/databases/:database/items/:id',
  authorize('admin'),
  asyncRoute(deleteDatabasesDatabaseItemsId),
);
router.post(
  '/databases/:database/transfer',
  authorize('admin'),
  asyncRoute(postDatabasesDatabaseTransfer),
);
