const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(path.join(config.dataDir, 'logos'), { recursive: true });

const db = new DatabaseSync(path.join(config.dataDir, 'fidpass.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS businesses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  card_title TEXT NOT NULL DEFAULT 'Carte de fidélité',
  stamps_required INTEGER NOT NULL DEFAULT 10,
  reward_text TEXT NOT NULL DEFAULT 'Un produit offert',
  bg_color TEXT NOT NULL DEFAULT '#1f2937',
  fg_color TEXT NOT NULL DEFAULT '#ffffff',
  stamp_color TEXT NOT NULL DEFAULT '#f59e0b',
  logo_file TEXT,
  address TEXT,
  phone TEXT,
  website TEXT,
  terms TEXT,
  merchant_email TEXT UNIQUE NOT NULL,
  merchant_password_hash TEXT NOT NULL,
  plan_note TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  serial TEXT UNIQUE NOT NULL,
  auth_token TEXT NOT NULL,
  first_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  stamps INTEGER NOT NULL DEFAULT 0,
  rewards_available INTEGER NOT NULL DEFAULT 0,
  total_stamps INTEGER NOT NULL DEFAULT 0,
  rewards_redeemed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (business_id, phone)
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  type TEXT NOT NULL, -- signup | stamp | reward_unlocked | redeem | undo
  qty INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS apple_registrations (
  device_library_id TEXT NOT NULL,
  push_token TEXT NOT NULL,
  serial TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (device_library_id, serial)
);

CREATE INDEX IF NOT EXISTS idx_events_business ON events(business_id, created_at);
CREATE INDEX IF NOT EXISTS idx_customers_business ON customers(business_id);
`);

// Petit utilitaire de transaction (node:sqlite n'a pas de db.transaction())
function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const plain = (row) => (row ? { ...row } : row);
const q = {
  get: (sql, ...p) => plain(db.prepare(sql).get(...p)),
  all: (sql, ...p) => db.prepare(sql).all(...p).map(plain),
  run: (sql, ...p) => db.prepare(sql).run(...p),
};

module.exports = { db, tx, ...q };
