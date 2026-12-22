import mysql, { type RowDataPacket, type ResultSetHeader } from 'mysql2/promise';
import { randomUUID } from 'node:crypto';
import { HttpError } from '../utils/http.ts';
import type { Query, Repository } from '../modules/database-lab/lab.schemas.ts';
export function mysqlRepository(url: string): Repository {
  const pool = mysql.createPool({ uri: url, connectTimeout: 5000, connectionLimit: 10 });
  async function get(id: string) {
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT * FROM lab_items WHERE id=?', [id]);
    return rows[0];
  }
  return {
    async init() {
      await pool.execute(`CREATE TABLE IF NOT EXISTS lab_items (
        id CHAR(36) PRIMARY KEY, name VARCHAR(200) NOT NULL, category VARCHAR(100) NOT NULL,
        price INT NOT NULL CHECK(price>=0),stock INT NOT NULL CHECK(stock>=0), INDEX lab_category_idx(category)
      ) ENGINE=InnoDB`);
    },
    async list(q: Query) {
      const filter = 'WHERE name LIKE ? AND price BETWEEN ? AND ? AND (? IS NULL OR category=?)';
      const args = ['%' + q.search + '%', q.min, q.max, q.category ?? null, q.category ?? null];
      const [items] = await pool.execute<RowDataPacket[]>(
        `SELECT * FROM lab_items ${filter} ORDER BY ${q.sort} ${q.direction},id LIMIT ? OFFSET ?`,
        [...args, q.limit, (q.page - 1) * q.limit],
      );
      const [count] = await pool.execute<RowDataPacket[]>(
        'SELECT COUNT(*) AS total FROM lab_items ' + filter,
        args,
      );
      return { items, total: Number(count[0].total), page: q.page };
    },
    get,
    async create(p) {
      const id = randomUUID();
      await pool.execute('INSERT INTO lab_items VALUES (?,?,?,?,?)', [
        id,
        p.name,
        p.category,
        p.price,
        p.stock,
      ]);
      return { id, ...p };
    },
    async bulk(items) {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const rows = [];
        for (const p of items) {
          const id = randomUUID();
          await connection.execute('INSERT INTO lab_items VALUES (?,?,?,?,?)', [
            id,
            p.name,
            p.category,
            p.price,
            p.stock,
          ]);
          rows.push({ id, ...p });
        }
        await connection.commit();
        return rows;
      } catch (e) {
        await connection.rollback();
        throw e;
      } finally {
        connection.release();
      }
    },
    async replace(id, p) {
      await pool.execute('UPDATE lab_items SET name=?,category=?,price=?,stock=? WHERE id=?', [
        p.name,
        p.category,
        p.price,
        p.stock,
        id,
      ]);
      return get(id);
    },
    async patch(id, p) {
      const entries = Object.entries(p);
      await pool.execute(
        'UPDATE lab_items SET ' + entries.map(([key]) => key + '=?').join(',') + ' WHERE id=?',
        [...entries.map(([, v]) => v), id],
      );
      return get(id);
    },
    async remove(id) {
      const [result] = await pool.execute<ResultSetHeader>('DELETE FROM lab_items WHERE id=?', [
        id,
      ]);
      return result.affectedRows > 0;
    },
    async aggregate() {
      const [rows] = await pool.execute(`SELECT category,COUNT(*) AS count,AVG(price) AS average,
        SUM(stock) AS inventory,MIN(price) AS minimum,MAX(price) AS maximum,
        DENSE_RANK() OVER(ORDER BY SUM(stock) DESC) AS \`rank\` FROM lab_items GROUP BY category HAVING COUNT(*)>0`);
      return rows;
    },
    async transfer(from, to, quantity) {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [locked] = await connection.execute<RowDataPacket[]>(
          'SELECT * FROM lab_items WHERE id IN (?,?) ORDER BY id FOR UPDATE',
          [from, to],
        );
        if (locked.length !== 2) throw new HttpError(404, 'Item missing');
        const [debit] = await connection.execute<ResultSetHeader>(
          'UPDATE lab_items SET stock=stock-? WHERE id=? AND stock>=?',
          [quantity, from, quantity],
        );
        if (!debit.affectedRows) throw new HttpError(409, 'Insufficient stock');
        await connection.execute('UPDATE lab_items SET stock=stock+? WHERE id=?', [quantity, to]);
        const [rows] = await connection.execute('SELECT * FROM lab_items WHERE id IN (?,?)', [
          from,
          to,
        ]);
        await connection.commit();
        return rows;
      } catch (e) {
        await connection.rollback();
        throw e;
      } finally {
        connection.release();
      }
    },
  };
}
