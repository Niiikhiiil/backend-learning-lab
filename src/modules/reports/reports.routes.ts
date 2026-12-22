import { Router } from 'express';
import {
  getReportsCategories,
  getReportsSales,
  getReportsUnsold,
  getReportsCatalog,
  getReportsPriceLevels,
  getReportsQueryPlan,
} from './reports.controller.ts';

export const router = Router();
router.get('/reports/categories', getReportsCategories);
router.get('/reports/sales', getReportsSales);
router.get('/reports/unsold', getReportsUnsold);
router.get('/reports/catalog', getReportsCatalog);
router.get('/reports/price-levels', getReportsPriceLevels);
router.get('/reports/query-plan', getReportsQueryPlan);
