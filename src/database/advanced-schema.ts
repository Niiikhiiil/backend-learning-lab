import { db } from './sqlite.ts';
db.exec(`
CREATE TABLE IF NOT EXISTS file_assets (
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), filename TEXT NOT NULL,
  size INTEGER NOT NULL, mime TEXT NOT NULL, backend TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY, order_id INTEGER UNIQUE NOT NULL REFERENCES orders(id), amount INTEGER NOT NULL,
  currency TEXT NOT NULL, provider TEXT NOT NULL, status TEXT NOT NULL,
  checkout_id TEXT UNIQUE, intent_id TEXT UNIQUE, checkout_url TEXT, refund_id TEXT
);
CREATE TABLE IF NOT EXISTS payment_events (
  id TEXT PRIMARY KEY, received_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS job_records (
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL,
  status TEXT NOT NULL, result TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);
