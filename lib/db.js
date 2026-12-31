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
  run(sql, ...p) { const r = this.st(sql).run(...p.map(norm)); if (this.onWrite && r.changes) this.onWrite(sql); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; }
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
  // 1.1: SKU is optional (clothing, bags), money received from the platform, import history
  { fkOff: true, sql: `CREATE TABLE products_new (
    id INTEGER PRIMARY KEY, sku TEXT COLLATE NOCASE, name TEXT NOT NULL, brand TEXT, category TEXT,
    hide_catalog INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  INSERT INTO products_new (id, sku, name, brand, category, hide_catalog, created_at) SELECT id, sku, name, brand, category, hide_catalog, created_at FROM products;
  DROP TABLE products;
  ALTER TABLE products_new RENAME TO products;
  CREATE UNIQUE INDEX products_sku ON products(sku) WHERE sku IS NOT NULL;
  CREATE INDEX products_name ON products(name COLLATE NOCASE);
  ALTER TABLE sales ADD COLUMN received INTEGER;
  CREATE TABLE import_batches (id INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, source TEXT, sheets TEXT,
    created INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0, warehouse_id INTEGER, undone_at TEXT, summary TEXT);
  CREATE INDEX items_batch ON items(batch_id);
  CREATE INDEX sales_batch ON sales(batch_id);` },
  // 1.2: running costs (boxes, tape, paper, toner…)
  `CREATE TABLE expenses (
    id INTEGER PRIMARY KEY, date TEXT NOT NULL, category TEXT NOT NULL, description TEXT, supplier TEXT,
    currency TEXT NOT NULL DEFAULT 'CZK', fx_rate REAL NOT NULL DEFAULT 1, amount INTEGER NOT NULL,
    attachment TEXT, attachment_name TEXT, note TEXT, created_at TEXT NOT NULL);
  CREATE INDEX expenses_date ON expenses(date);`,
  // 1.3: condition = combination of marks (box without lid, B-grade, orange box); old values mapped
  `UPDATE items SET condition = CASE condition WHEN 'nove_bez' THEN 'nove' WHEN 'pouzite' THEN 'bgrade' WHEN 'poskozena' THEN 'bez_vika' ELSE condition END;
  UPDATE sales SET condition = CASE condition WHEN 'nove_bez' THEN 'nove' WHEN 'pouzite' THEN 'bgrade' WHEN 'poskozena' THEN 'bez_vika' ELSE condition END WHERE condition IS NOT NULL;
  CREATE TABLE IF NOT EXISTS image_misses (product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE, at TEXT NOT NULL, reason TEXT);`,
  // 1.4: parcel tracking numbers on sales, returns and purchases
  `ALTER TABLE sales ADD COLUMN tracking_no TEXT; ALTER TABLE sales ADD COLUMN carrier TEXT;
  ALTER TABLE returns ADD COLUMN tracking_no TEXT; ALTER TABLE returns ADD COLUMN carrier TEXT;
  ALTER TABLE purchases ADD COLUMN tracking_no TEXT; ALTER TABLE purchases ADD COLUMN carrier TEXT;`,
  // 1.5: where the money from a sale went, which platforms a piece is listed on
  `ALTER TABLE sales ADD COLUMN paid_to TEXT;
  ALTER TABLE channels ADD COLUMN listing INTEGER NOT NULL DEFAULT 1;
  CREATE TABLE IF NOT EXISTS item_listings (item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE, at TEXT NOT NULL, PRIMARY KEY (item_id, channel_id));
  CREATE INDEX IF NOT EXISTS item_listings_ch ON item_listings(channel_id);`,
  // 1.6: calendar with reminders
  `CREATE TABLE IF NOT EXISTS reminders (id INTEGER PRIMARY KEY, date TEXT NOT NULL, time TEXT, title TEXT NOT NULL, note TEXT,
    color TEXT NOT NULL DEFAULT 'yellow', done INTEGER NOT NULL DEFAULT 0, notify INTEGER NOT NULL DEFAULT 1, notified_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS reminders_date ON reminders(date);`,
  // 1.8: photos of a sale
  `CREATE TABLE IF NOT EXISTS sale_photos (id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE, file TEXT NOT NULL, created_at TEXT);`,
  // 1.9: reminders a week and a day ahead
  `ALTER TABLE reminders ADD COLUMN remind_week INTEGER NOT NULL DEFAULT 0; ALTER TABLE reminders ADD COLUMN remind_day INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE reminders ADD COLUMN week_notified_at TEXT; ALTER TABLE reminders ADD COLUMN day_notified_at TEXT;`,
  // 2.1: what to do on the platforms after a sale (take down / put up again)
  `CREATE TABLE IF NOT EXISTS listing_tasks (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    item_id INTEGER REFERENCES items(id) ON DELETE SET NULL, sold_item_id INTEGER, sale_id INTEGER REFERENCES sales(id) ON DELETE SET NULL,
    name TEXT, sku TEXT, size TEXT, status TEXT NOT NULL DEFAULT 'open', note TEXT, created_at TEXT NOT NULL, done_at TEXT);
  CREATE INDEX IF NOT EXISTS listing_tasks_status ON listing_tasks(status);`,
  // 2.3: what the app read from the seller accounts (the platform's own listing id and price per piece, the last reading)
  `ALTER TABLE item_listings ADD COLUMN ext_id TEXT; ALTER TABLE item_listings ADD COLUMN ext_price INTEGER; ALTER TABLE item_listings ADD COLUMN ext_currency TEXT;
  ALTER TABLE item_listings ADD COLUMN seen_at TEXT;
  CREATE TABLE IF NOT EXISTS platform_syncs (channel_id INTEGER PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE, at TEXT NOT NULL, total INTEGER NOT NULL DEFAULT 0,
    matched INTEGER NOT NULL DEFAULT 0, added INTEGER NOT NULL DEFAULT 0, unmatched TEXT, gone TEXT, error TEXT);`,
  // 2.4: SKUs a platform does not have in its catalog (cannot be listed there; the person asks the shop to add them)
  `CREATE TABLE IF NOT EXISTS platform_skus (id INTEGER PRIMARY KEY, channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE, sku TEXT NOT NULL, name TEXT,
    status TEXT NOT NULL DEFAULT 'missing', source TEXT NOT NULL DEFAULT 'auto', note TEXT, found_at TEXT NOT NULL, checked_at TEXT, requested_at TEXT, UNIQUE(channel_id, sku));
  CREATE TABLE IF NOT EXISTS sku_checks (channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE, sku TEXT NOT NULL, found INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (channel_id, sku));`,
  // 2.5: the platform's listing id travels with the after-sale task; pairings made by hand are remembered for the next reading
  `ALTER TABLE listing_tasks ADD COLUMN ext_id TEXT;
  CREATE TABLE IF NOT EXISTS platform_aliases (channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE, key TEXT NOT NULL, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    at TEXT NOT NULL, PRIMARY KEY (channel_id, key));`,
  // 2.6: orders read through a platform API, waiting to be written down as sales
  `ALTER TABLE platform_syncs ADD COLUMN orders TEXT; ALTER TABLE platform_syncs ADD COLUMN via TEXT;`,
  // 2.6.2: what the piece looked like before the return put it back, so the return can go back a step
  `ALTER TABLE returns ADD COLUMN prev_condition TEXT; ALTER TABLE returns ADD COLUMN prev_warehouse_id INTEGER; ALTER TABLE returns ADD COLUMN prev_status TEXT;`,
  // 2.7: private orders (not part of the business), investments (ETF, crypto), shipping labels
  `CREATE TABLE IF NOT EXISTS private_orders (id INTEGER PRIMARY KEY, date TEXT NOT NULL, shop TEXT, item TEXT NOT NULL, price INTEGER, currency TEXT NOT NULL DEFAULT 'CZK',
    status TEXT NOT NULL DEFAULT 'objednano', eta TEXT, tracking_no TEXT, carrier TEXT, url TEXT, order_no TEXT, note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS inv_assets (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, symbol TEXT, currency TEXT NOT NULL DEFAULT 'EUR', price REAL, price_at TEXT, manual_price REAL, note TEXT, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS inv_tx (id INTEGER PRIMARY KEY, asset_id INTEGER NOT NULL REFERENCES inv_assets(id) ON DELETE CASCADE, date TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'buy',
    qty REAL NOT NULL, price REAL NOT NULL, fees REAL NOT NULL DEFAULT 0, fx_rate REAL, note TEXT, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS inv_prices (asset_id INTEGER NOT NULL REFERENCES inv_assets(id) ON DELETE CASCADE, date TEXT NOT NULL, close REAL NOT NULL, PRIMARY KEY (asset_id, date));
  CREATE TABLE IF NOT EXISTS inv_fx (currency TEXT NOT NULL, date TEXT NOT NULL, close REAL NOT NULL, PRIMARY KEY (currency, date));
  CREATE TABLE IF NOT EXISTS ship_labels (id INTEGER PRIMARY KEY, carrier TEXT NOT NULL, packet_id TEXT, barcode TEXT, barcode_text TEXT, number TEXT, name TEXT, surname TEXT, email TEXT, phone TEXT,
    point_id TEXT, street TEXT, house_number TEXT, city TEXT, zip TEXT, country TEXT, value REAL, cod REAL, currency TEXT, weight REAL, sale_id INTEGER REFERENCES sales(id) ON DELETE SET NULL,
    file TEXT, status TEXT NOT NULL DEFAULT 'created', error TEXT, created_at TEXT NOT NULL);`,
  // 2.7: goals (short and long term) with a target amount and what is saved so far
  `CREATE TABLE IF NOT EXISTS goals (id INTEGER PRIMARY KEY, horizon TEXT NOT NULL DEFAULT 'short', name TEXT NOT NULL, target INTEGER NOT NULL, saved INTEGER NOT NULL DEFAULT 0,
    deadline TEXT, note TEXT, color TEXT, done_at TEXT, pos INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS goal_moves (id INTEGER PRIMARY KEY, goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE, date TEXT NOT NULL, amount INTEGER NOT NULL, note TEXT, created_at TEXT NOT NULL);`,
  // 2.8: positions read from Trading 212 (quantity, average and current price as the broker shows them)
  `ALTER TABLE inv_assets ADD COLUMN t212_ticker TEXT; ALTER TABLE inv_assets ADD COLUMN t212_qty REAL; ALTER TABLE inv_assets ADD COLUMN t212_avg REAL;
  ALTER TABLE inv_assets ADD COLUMN t212_price REAL; ALTER TABLE inv_assets ADD COLUMN t212_value REAL; ALTER TABLE inv_assets ADD COLUMN t212_cost REAL; ALTER TABLE inv_assets ADD COLUMN t212_wallet TEXT; ALTER TABLE inv_assets ADD COLUMN t212_at TEXT;
  ALTER TABLE goals ADD COLUMN currency TEXT NOT NULL DEFAULT 'CZK';`,
  // 2.9: trades and dividends imported from Trading 212 (one row per fill / payment, never twice)
  `ALTER TABLE inv_tx ADD COLUMN ext_ref TEXT; CREATE UNIQUE INDEX IF NOT EXISTS inv_tx_ext ON inv_tx(ext_ref) WHERE ext_ref IS NOT NULL;
  CREATE TABLE IF NOT EXISTS inv_dividends (id INTEGER PRIMARY KEY, ref TEXT UNIQUE, asset_id INTEGER REFERENCES inv_assets(id) ON DELETE SET NULL, ticker TEXT, name TEXT, paid_on TEXT NOT NULL, amount REAL NOT NULL, currency TEXT, amount_eur REAL, type TEXT, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS inv_goals (id INTEGER PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'monthly', name TEXT, scope TEXT NOT NULL DEFAULT 'all', asset_id INTEGER REFERENCES inv_assets(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'CZK', measure TEXT NOT NULL DEFAULT 'value', deadline TEXT, start TEXT, created_at TEXT NOT NULL);`,
  // 3.0: notebook (folders, pinned notes, checklists, recently deleted)
  `CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, folder TEXT, body TEXT NOT NULL DEFAULT '', pinned INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);
  CREATE TABLE IF NOT EXISTS note_folders (name TEXT PRIMARY KEY, created_at TEXT NOT NULL);`,
  // 3.2: a sale can be ticked as packed
  `ALTER TABLE sales ADD COLUMN packed INTEGER NOT NULL DEFAULT 0;`,
];

function migrate(db) {
  const v = Number(db.get('PRAGMA user_version').user_version || 0);
  for (let i = v; i < MIGRATIONS.length; i++) {
    const m = typeof MIGRATIONS[i] === 'string' ? { sql: MIGRATIONS[i] } : MIGRATIONS[i];
    // rebuilding a table needs foreign keys off for a moment (the SQLite way of changing a column)
    if (m.fkOff) db.exec('PRAGMA foreign_keys = OFF');
    try {
      db.tx(() => {
        db.exec(m.sql); db.exec(`PRAGMA user_version = ${i + 1}`);
        if (m.fkOff && db.all('PRAGMA foreign_key_check').length) throw new Error('Kontrola databáze po úpravě selhala.');
      });
    } finally { if (m.fkOff) db.exec('PRAGMA foreign_keys = ON'); }
    db.cache.clear();
  }
}

module.exports = { Db, MIGRATIONS };
