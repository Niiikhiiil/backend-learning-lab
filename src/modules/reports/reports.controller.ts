import type { Request, Response } from 'express';
import { db } from '../../database/sqlite.ts';

export const getReportsCategories = (_: Request, res: Response) =>
  res.json(
    db
      .prepare(
        `SELECT c.name,COUNT(p.id) AS products,
  MIN(p.price) AS cheapest, MAX(p.price) AS highest, AVG(p.price) AS average, SUM(p.stock) AS inventory
  FROM categories c LEFT JOIN products p ON c.id=p.category_id AND p.deleted_at IS NULL
  GROUP BY c.id HAVING COUNT(p.id)>0 ORDER BY inventory DESC`,
      )
      .all(),
  );

export const getReportsSales = (_: Request, res: Response) =>
  res.json(
    db
      .prepare(
        `WITH ranked AS (
  SELECT p.name,s.units,s.revenue,DENSE_RANK() OVER(ORDER BY s.revenue DESC) AS rank
  FROM sales_summary s JOIN products p ON p.id=s.product_id)
  SELECT * FROM ranked ORDER BY rank`,
      )
      .all(),
  );

export const getReportsUnsold = (_: Request, res: Response) =>
  res.json(
    db
      .prepare(
        `SELECT p.* FROM products p WHERE p.deleted_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM order_items i WHERE i.product_id=p.id)`,
      )
      .all(),
  );

export const getReportsCatalog = (_: Request, res: Response) =>
  res.json(
    db
      .prepare(
        `SELECT name,'product' AS type FROM products WHERE deleted_at IS NULL
  UNION ALL SELECT name,'category' FROM categories ORDER BY name`,
      )
      .all(),
  );

export const getReportsPriceLevels = (_: Request, res: Response) =>
  res.json(
    db
      .prepare(
        `SELECT DISTINCT price,
  CASE WHEN price<1000 THEN 'budget' ELSE 'premium' END AS tier FROM products WHERE deleted_at IS NULL`,
      )
      .all(),
  );

export const getReportsQueryPlan = (_: Request, res: Response) =>
  res.json(db.prepare('EXPLAIN QUERY PLAN SELECT * FROM products WHERE category_id=?').all(1));
