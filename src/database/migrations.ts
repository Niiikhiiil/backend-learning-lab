import { db, transaction } from './sqlite.ts';

db.exec(
  'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT DEFAULT CURRENT_TIMESTAMP)',
);
const migrations = [
  {
    version: 1,
    name: 'product price index',
    up: () => db.exec('CREATE INDEX IF NOT EXISTS products_price_idx ON products(price)'),
  },
  {
    version: 2,
    name: 'order status index',
    up: () => db.exec('CREATE INDEX IF NOT EXISTS orders_status_idx ON orders(status)'),
  },
];
export function migrate() {
  for (const migration of migrations) {
    transaction(() => {
      if (
        db.prepare('SELECT version FROM schema_migrations WHERE version=?').get(migration.version)
      )
        return;
      migration.up();
      db.prepare('INSERT INTO schema_migrations(version,name) VALUES (?,?)').run(
        migration.version,
        migration.name,
      );
    });
  }
}
