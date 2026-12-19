// SQLite database in one file (data.db in the app's data folder).
// Uses better-sqlite3 in the app; falls back to Node's built-in node:sqlite (used by the tests).
'use strict';

function openRaw(file) {
  try { const B = require('better-sqlite3'); return { db: new B(file), kind: 'better-sqlite3' }; }
  catch (e) {
    try { const { DatabaseSync } = require('node:sqlite'); return { db: new DatabaseSync(file), kind: 'node:sqlite' }; }
    catch (_) { throw e; }
  }
}
const norm = (v) => v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v;

class Db {
  constructor(file) {
    const { db, kind } = openRaw(file);
    this.raw = db; this.kind = kind; this.file = file; this.cache = new Map(); this.depth = 0;
    this.exec('PRAGMA foreign_keys = ON');
    if (file !== ':memory:') this.exec('PRAGMA journal_mode = WAL');
    migrate(this);
  }
  exec(sql) { this.raw.exec(sql); }
  st(sql) { let s = this.cache.get(sql); if (!s) { s = this.raw.prepare(sql); this.cache.set(sql, s); } return s; }
  run(sql, ...p) { const r = this.st(sql).run(...p.map(norm)); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; }
  get(sql, ...p) { return this.st(sql).get(...p.map(norm)) || null; }
  all(sql, ...p) { return this.st(sql).all(...p.map(norm)); }
  // nested calls join the outer transaction; any error rolls everything back
  tx(fn) {
    if (this.depth) { this.depth++; try { return fn(); } finally { this.depth--; } }
    this.exec('BEGIN'); this.depth = 1;
    try { const r = fn(); this.depth = 0; this.exec('COMMIT'); return r; }
    catch (e) { this.depth = 0; try { this.exec('ROLLBACK'); } catch (_) {} throw e; }
  }
  backupTo(file) { this.exec(`VACUUM INTO '${String(file).replace(/'/g, "''")}'`); }
  close() { try { this.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch (_) {} this.cache.clear(); this.raw.close(); }
}

// each entry runs once, in order; PRAGMA user_version remembers how far the file is
const MIGRATIONS = [
  `CREATE TABLE warehouses (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('main','own','external')),
    address TEXT, contact TEXT, phone TEXT, email TEXT,
    owner TEXT, settle TEXT CHECK (settle IN ('commission','fixed')), commission_pct REAL, fees_by TEXT NOT NULL DEFAULT 'me',
    in_catalog INTEGER NOT NULL DEFAULT 1, crosslist INTEGER NOT NULL DEFAULT 1, archived INTEGER NOT NULL DEFAULT 0,
    source TEXT, note TEXT, created_at TEXT NOT NULL);
  CREATE TABLE products (
    id INTEGER PRIMARY KEY, sku TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, brand TEXT, category TEXT,
    hide_catalog INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  CREATE TABLE product_images (id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, file TEXT NOT NULL, pos INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE purchases (
    id INTEGER PRIMARY KEY, date TEXT NOT NULL, supplier TEXT, warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
    total INTEGER NOT NULL DEFAULT 0, attachment TEXT, attachment_name TEXT, note TEXT, created_at TEXT NOT NULL);
  CREATE TABLE items (
    id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id), warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
    size TEXT NOT NULL, purchase_price INTEGER NOT NULL, condition TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'skladem',
    bought_at TEXT, supplier TEXT, location TEXT, note TEXT, purchase_id INTEGER REFERENCES purchases(id) ON DELETE SET NULL, batch_id INTEGER,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE INDEX items_wh ON items(warehouse_id, status);
  CREATE INDEX items_prod ON items(product_id, size);
  CREATE TABLE transfers (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, from_wh INTEGER REFERENCES warehouses(id), to_wh INTEGER REFERENCES warehouses(id), date TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL);
  CREATE INDEX transfers_item ON transfers(item_id);
  CREATE TABLE channels (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, kind TEXT NOT NULL CHECK (kind IN ('platform','other')), adapter TEXT, url TEXT, relist INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1, pos INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE sales (
    id INTEGER PRIMARY KEY, item_id INTEGER REFERENCES items(id) ON DELETE SET NULL, listing_id INTEGER, source TEXT NOT NULL DEFAULT 'app',
    product_id INTEGER REFERENCES products(id), name TEXT, sku TEXT, brand TEXT, size TEXT, condition TEXT,
    channel_id INTEGER REFERENCES channels(id), currency TEXT NOT NULL DEFAULT 'CZK', fx_rate REAL NOT NULL DEFAULT 1,
    price INTEGER NOT NULL, fees INTEGER NOT NULL DEFAULT 0, shipping INTEGER NOT NULL DEFAULT 0, purchase_price INTEGER,
    warehouse_id INTEGER REFERENCES warehouses(id), wh_kind TEXT, settle TEXT, commission_pct REAL, fees_by TEXT,
    payout_paid INTEGER NOT NULL DEFAULT 0, payout_paid_at TEXT,
    date TEXT NOT NULL, order_no TEXT, ship_status TEXT NOT NULL DEFAULT 'ceka', note TEXT, batch_id INTEGER, created_at TEXT NOT NULL);
  CREATE INDEX sales_date ON sales(date);
  CREATE INDEX sales_item ON sales(item_id);
  CREATE TABLE returns (
    id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    reported_at TEXT NOT NULL, received_at TEXT, reason TEXT NOT NULL, reason_note TEXT,
    status TEXT NOT NULL DEFAULT 'nahlaseno', status_at TEXT NOT NULL, goods_state TEXT, new_condition TEXT,
    refund INTEGER NOT NULL DEFAULT 0, cost_shipping INTEGER NOT NULL DEFAULT 0, cost_fees INTEGER NOT NULL DEFAULT 0, cost_other INTEGER NOT NULL DEFAULT 0,
    warehouse_id INTEGER REFERENCES warehouses(id), applied INTEGER NOT NULL DEFAULT 0, note TEXT, batch_id INTEGER, created_at TEXT NOT NULL);
  CREATE INDEX returns_sale ON returns(sale_id);
  CREATE TABLE return_photos (id INTEGER PRIMARY KEY, return_id INTEGER NOT NULL REFERENCES returns(id) ON DELETE CASCADE, file TEXT NOT NULL);
  CREATE TABLE fx_rates (currency TEXT NOT NULL, date TEXT NOT NULL, rate REAL NOT NULL, PRIMARY KEY (currency, date));
  CREATE TABLE activity (id INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, ref TEXT);
  CREATE INDEX activity_at ON activity(at);
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);`,
];

function migrate(db) {
  const v = Number(db.get('PRAGMA user_version').user_version || 0);
  for (let i = v; i < MIGRATIONS.length; i++) db.tx(() => { db.exec(MIGRATIONS[i]); db.exec(`PRAGMA user_version = ${i + 1}`); });
}

module.exports = { Db, MIGRATIONS };
