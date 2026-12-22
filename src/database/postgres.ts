import { Pool } from 'pg';
import { HttpError } from '../utils/http.ts';
import type { Query, Repository } from '../modules/database-lab/lab.schemas.ts';
import { randomUUID } from 'node:crypto';

export function postgresRepository(url: string): Repository {
  const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 5000 });
  return {
    async init() {
      await pool.query(`CREATE TABLE IF NOT EXISTS lab_items (
        id UUID PRIMARY KEY, name VARCHAR(200) NOT NULL, category VARCHAR(100) NOT NULL,
        price INTEGER NOT NULL CHECK(price>=0), stock INTEGER NOT NULL CHECK(stock>=0));
        CREATE INDEX IF NOT EXISTS lab_category_idx ON lab_items(category)`);
    },
    async list(q: Query) {
      const filter =
        'WHERE name ILIKE $1 AND price BETWEEN $2 AND $3 AND ($4::text IS NULL OR category=$4)';
      const args = ['%' + q.search + '%', q.min, q.max, q.category ?? null];
      const rows = await pool.query(
        `SELECT * FROM lab_items ${filter} ORDER BY ${q.sort} ${q.direction},id LIMIT $5 OFFSET $6`,
        [...args, q.limit, (q.page - 1) * q.limit],
      );
      const count = await pool.query(
        'SELECT COUNT(*)::int AS total FROM lab_items ' + filter,
        args,
      );
      return { items: rows.rows, total: count.rows[0].total, page: q.page };
    },
    async get(id) {
      return (await pool.query('SELECT * FROM lab_items WHERE id=$1', [id])).rows[0];
    },
    async create(p) {
      return (
        await pool.query('INSERT INTO lab_items VALUES ($1,$2,$3,$4,$5) RETURNING *', [
          randomUUID(),
          p.name,
          p.category,
          p.price,
          p.stock,
        ])
      ).rows[0];
    },
    async bulk(items) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const rows = [];
        for (const p of items)
          rows.push(
            (
              await client.query('INSERT INTO lab_items VALUES ($1,$2,$3,$4,$5) RETURNING *', [
                randomUUID(),
                p.name,
                p.category,
                p.price,
                p.stock,
              ])
            ).rows[0],
          );
        await client.query('COMMIT');
        return rows;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
    async replace(id, p) {
      return (
        await pool.query(
          'UPDATE lab_items SET name=$1,category=$2,price=$3,stock=$4 WHERE id=$5 RETURNING *',
          [p.name, p.category, p.price, p.stock, id],
        )
      ).rows[0];
    },
    async patch(id, p) {
      const entries = Object.entries(p);
      return (
        await pool.query(
          'UPDATE lab_items SET ' +
            entries.map(([key], i) => key + '=$' + (i + 1)).join(',') +
            ' WHERE id=$' +
            (entries.length + 1) +
            ' RETURNING *',
          [...entries.map(([, v]) => v), id],
        )
      ).rows[0];
    },
    async remove(id) {
      return Boolean((await pool.query('DELETE FROM lab_items WHERE id=$1', [id])).rowCount);
    },
    async aggregate() {
      return (
        await pool.query(`SELECT category,COUNT(*)::int AS count,AVG(price) AS average,
      SUM(stock) AS inventory, MIN(price) AS minimum,MAX(price) AS maximum,
      DENSE_RANK() OVER(ORDER BY SUM(stock) DESC) AS rank FROM lab_items GROUP BY category HAVING COUNT(*)>0`)
      ).rows;
    },
    async transfer(from, to, quantity) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const locked = await client.query(
          'SELECT * FROM lab_items WHERE id IN ($1,$2) ORDER BY id FOR UPDATE',
          [from, to],
        );
        if (locked.rowCount !== 2) throw new HttpError(404, 'Item missing');
        const debit = await client.query(
          'UPDATE lab_items SET stock=stock-$1 WHERE id=$2 AND stock >= $1 RETURNING *',
          [quantity, from],
        );
        if (!debit.rowCount) throw new HttpError(409, 'Insufficient stock');
        const credit = await client.query(
          'UPDATE lab_items SET stock=stock+$1 WHERE id=$2 RETURNING *',
          [quantity, to],
        );
        await client.query('COMMIT');
        return { from: debit.rows[0], to: credit.rows[0] };
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
  };
}
