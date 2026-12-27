// All the app's data logic. Every exported function takes the database first; main.js calls them
// over IPC (names starting with "_" are internal). No Electron here, so all of it is tested in test/run.js.
'use strict';
const C = require('./calc');

const now = () => new Date().toISOString();
const notices = [];
const notice = (title, body, nav) => notices.push({ title, body, nav });
function drainNotices() { return notices.splice(0); }
class UserError extends Error {}
const fail = (msg) => { throw new UserError(msg); };
const money = (v, label, { required = false, allowNeg = false } = {}) => {
  const h = typeof v === 'number' && Number.isInteger(v) ? v : C.parseMoney(v);
  if (h == null) { if (required) fail(`Vyplň: ${label}.`); return null; }
  if (isNaN(h)) fail(`${label}: „${v}“ není platná částka.`);
  if (!allowNeg && h < 0) fail(`${label} nemůže být záporná.`);
  return h;
};
const txt = (v) => { const s = String(v ?? '').trim(); return s || null; };
const day = (v, label, required = false) => {
  const s = txt(v); if (!s) { if (required) fail(`Vyplň: ${label}.`); return null; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(Date.parse(s))) fail(`${label}: neplatné datum.`);
  return s;
};
const ids = (list) => [...new Set((Array.isArray(list) ? list : [list]).map(Number).filter(Boolean))];
const qmarks = (n) => Array(n).fill('?').join(',');

// tracking number of a parcel (sales, returns, purchases); only touched when the form sent it
function setTracking(db, table, id, a) {
  if (!a || !('tracking_no' in a || 'carrier' in a)) return;
  const no = txt(a.tracking_no); const carrier = no ? (C.CARRIERS[a.carrier] ? a.carrier : 'auto') : null;
  db.run(`UPDATE ${table} SET tracking_no = ?, carrier = ? WHERE id = ?`, no ? no.replace(/\s+/g, '') : null, carrier, id);
}
// where the money from a sale went: "Banka" or a person typed by hand
function setPaidTo(db, id, a) { if (a && 'paid_to' in a) db.run('UPDATE sales SET paid_to = ? WHERE id = ?', txt(a.paid_to), id); }
function setSalesPaidTo(db, list, paidTo, { received } = {}) {
  const L = ids(list); if (!L.length) fail('Vyber prodeje.');
  return db.tx(() => { let n = 0; for (const id of L) { n += db.run('UPDATE sales SET paid_to = ? WHERE id = ?', txt(paidTo), id).changes; if (received) db.run('UPDATE sales SET received = 1 WHERE id = ?', id); }
    log(db, 'prodej', `U ${n} prodejů nastaveno, kam šly peníze: ${txt(paidTo) || 'nezadáno'}`); return n; });
}
function payees(db) { const v = db.all("SELECT paid_to AS v, COUNT(*) AS n FROM sales WHERE paid_to IS NOT NULL AND paid_to != '' GROUP BY paid_to COLLATE NOCASE ORDER BY n DESC").map(r => r.v); return ['Banka', ...v.filter(x => x.toLowerCase() !== 'banka')]; }
function log(db, kind, text, ref) { db.run('INSERT INTO activity (at, kind, text, ref) VALUES (?,?,?,?)', now(), kind, text, ref || null); }

// ---------- first start ----------
const PLATFORMS = [
  ['NordicSneakers', 'https://cdn.nordicsneakers.dk/seller/dashboard'], ['PIKASTORE (ConsignThem)', 'https://pikastore.consignthem.com/seller/items'],
  ['Hypeboost', 'https://hypeboost.com/en/account/sales/current'], ['PureKickz', 'https://sell.purekickz.cz/consignor-portal/add'],
  ['Sellect', 'https://partner.sellect.cz/nabidky/aktualni'], ['The Beast', 'https://sell.thebeast.cz/'], ['SneakerAsk', 'https://sell.sneakerask.com/seller/listings'],
];
const OTHER_CHANNELS = ['Instagram', 'Vinted', 'Facebook', 'Osobní předání', 'Jiné'];
function _seed(db) {
  db.tx(() => {
    if (!db.get('SELECT id FROM warehouses LIMIT 1')) db.run("INSERT INTO warehouses (name, kind, created_at) VALUES ('Hlavní sklad', 'main', ?)", now());
    if (!db.get('SELECT id FROM channels LIMIT 1')) {
      PLATFORMS.forEach(([n, u], i) => db.run("INSERT INTO channels (name, kind, url, pos) VALUES (?, 'platform', ?, ?)", n, u, i));
      OTHER_CHANNELS.forEach((n, i) => db.run("INSERT INTO channels (name, kind, pos) VALUES (?, 'other', ?)", n, 100 + i));
    }
  });
}

// ---------- settings ----------
const SETTING_DEFAULTS = { openAtLogin: false, background: true, returnStuckDays: 7, autoBackup: true, notifyExternalSale: true };
function getSettings(db) {
  const out = { ...SETTING_DEFAULTS };
  for (const r of db.all('SELECT key, value FROM settings')) { try { out[r.key] = JSON.parse(r.value); } catch (_) { out[r.key] = r.value; } }
  return out;
}
function setSettings(db, patch) {
  db.tx(() => { for (const [k, v] of Object.entries(patch || {})) db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, JSON.stringify(v)); });
  return getSettings(db);
}

// ---------- warehouses ----------
function listWarehouses(db, { archived = false } = {}) {
  const rows = db.all(`SELECT w.*,
      (SELECT COUNT(*) FROM items i WHERE i.warehouse_id = w.id AND i.status IN ('skladem','vystaveno')) AS in_stock,
      (SELECT COUNT(*) FROM items i WHERE i.warehouse_id = w.id AND i.status = 'vystaveno') AS listed,
      (SELECT COALESCE(SUM(purchase_price),0) FROM items i WHERE i.warehouse_id = w.id AND i.status IN ('skladem','vystaveno')) AS value,
      (SELECT COUNT(*) FROM items i WHERE i.warehouse_id = w.id) AS total_items
    FROM warehouses w ${archived ? '' : 'WHERE w.archived = 0'} ORDER BY CASE w.kind WHEN 'main' THEN 0 WHEN 'own' THEN 1 ELSE 2 END, w.name COLLATE NOCASE`);
  return rows;
}
function saveWarehouse(db, w) {
  const name = txt(w.name); if (!name) fail('Vyplň název skladu.');
  const kind = ['main', 'own', 'external'].includes(w.kind) ? w.kind : 'own';
  const ext = kind === 'external';
  const settle = ext ? (w.settle === 'fixed' ? 'fixed' : 'commission') : null;
  let pct = null;
  if (ext && settle === 'commission') { const raw = String(w.commission_pct ?? '').trim(); if (!raw) fail('Vyplň provizi v %.'); pct = Number(raw.replace(',', '.')); if (!(pct >= 0 && pct <= 100)) fail('Provize musí být číslo od 0 do 100 %.'); }
  const vals = [name, kind, txt(w.address), txt(w.contact), txt(w.phone), txt(w.email), ext ? txt(w.owner) : null, settle, pct, ext && w.fees_by === 'owner' ? 'owner' : 'me',
    w.in_catalog === false || w.in_catalog === 0 ? 0 : 1, w.crosslist === false || w.crosslist === 0 ? 0 : 1, txt(w.source), txt(w.note)];
  return db.tx(() => {
    let id = Number(w.id) || null;
    if (id) {
      const old = db.get('SELECT * FROM warehouses WHERE id = ?', id); if (!old) fail('Sklad neexistuje.');
      if (old.kind === 'main' && kind !== 'main' && !db.get("SELECT id FROM warehouses WHERE kind = 'main' AND id != ?", id)) fail('Jeden sklad musí zůstat hlavní. Nejdřív nastav jako hlavní jiný sklad.');
      db.run(`UPDATE warehouses SET name=?, kind=?, address=?, contact=?, phone=?, email=?, owner=?, settle=?, commission_pct=?, fees_by=?, in_catalog=?, crosslist=?, source=?, note=? WHERE id=?`, ...vals, id);
      log(db, 'sklad', `Upraven sklad ${name}`, 'wh:' + id);
    } else {
      id = db.run(`INSERT INTO warehouses (name, kind, address, contact, phone, email, owner, settle, commission_pct, fees_by, in_catalog, crosslist, source, note, created_at) VALUES (${qmarks(15)})`, ...vals, now()).id;
      log(db, 'sklad', `Založen sklad ${name}`, 'wh:' + id);
    }
    if (kind === 'main') { db.run("UPDATE warehouses SET kind = 'own' WHERE kind = 'main' AND id != ?", id); db.run('UPDATE warehouses SET archived = 0 WHERE id = ?', id); }
    return db.get('SELECT * FROM warehouses WHERE id = ?', id);
  });
}
function archiveWarehouse(db, id, archived = true) {
  const w = db.get('SELECT * FROM warehouses WHERE id = ?', id); if (!w) fail('Sklad neexistuje.');
  if (archived && w.kind === 'main') fail('Hlavní sklad nejde archivovat. Nejdřív nastav jako hlavní jiný sklad.');
  if (archived && db.get("SELECT id FROM items WHERE warehouse_id = ? AND status IN ('skladem','vystaveno','vraceno') LIMIT 1", id)) fail('Ve skladu jsou kusy skladem. Nejdřív je přesuň do jiného skladu.');
  db.run('UPDATE warehouses SET archived = ? WHERE id = ?', archived ? 1 : 0, id);
  log(db, 'sklad', `${archived ? 'Archivován' : 'Obnoven'} sklad ${w.name}`, 'wh:' + id); return true;
}
function deleteWarehouse(db, id) {
  const w = db.get('SELECT * FROM warehouses WHERE id = ?', id); if (!w) fail('Sklad neexistuje.');
  if (w.kind === 'main') fail('Hlavní sklad nejde smazat.');
  if (db.get('SELECT id FROM items WHERE warehouse_id = ? LIMIT 1', id) || db.get('SELECT id FROM sales WHERE warehouse_id = ? LIMIT 1', id) || db.get('SELECT id FROM purchases WHERE warehouse_id = ? LIMIT 1', id) || db.get('SELECT id FROM transfers WHERE from_wh = ? OR to_wh = ? LIMIT 1', id, id))
    fail('Sklad už má zboží nebo historii, proto ho nejde smazat. Můžeš ho archivovat.');
  db.run('DELETE FROM warehouses WHERE id = ?', id); log(db, 'sklad', `Smazán sklad ${w.name}`); return true;
}
function warehouseTransfers(db, id, limit = 100) {
  return db.all(`SELECT t.*, p.name, p.sku, i.size, wf.name AS from_name, wt.name AS to_name FROM transfers t JOIN items i ON i.id = t.item_id JOIN products p ON p.id = i.product_id
    LEFT JOIN warehouses wf ON wf.id = t.from_wh LEFT JOIN warehouses wt ON wt.id = t.to_wh WHERE t.from_wh = ? OR t.to_wh = ? ORDER BY t.date DESC, t.id DESC LIMIT ?`, id, id, limit);
}
const mainWarehouse = (db) => db.get("SELECT * FROM warehouses WHERE kind = 'main'") || db.get('SELECT * FROM warehouses WHERE archived = 0 ORDER BY id LIMIT 1');

// ---------- products ----------
function findProducts(db, q = '', limit = 20) {
  const like = `%${String(q).trim()}%`;
  return db.all(`SELECT p.*, (SELECT file FROM product_images WHERE product_id = p.id ORDER BY pos, id LIMIT 1) AS image FROM products p
    WHERE p.sku LIKE ? OR p.name LIKE ? ORDER BY p.name COLLATE NOCASE LIMIT ?`, like, like, limit);
}
function productBySku(db, sku) { const s = cleanSku(sku); return s ? db.get('SELECT * FROM products WHERE sku = ?', s) : null; }
// brand from the product name: "Nike Air Max…" → Nike, "adidas Yeezy…" → adidas
const BRANDS = [['new balance', 'New Balance'], ['jordan', 'Jordan'], ['nike', 'Nike'], ['adidas', 'adidas'], ['yeezy', 'adidas'], ['asics', 'ASICS'], ['ugg', 'UGG'], ['supreme', 'Supreme'],
  ['corteiz', 'Corteiz'], ['converse', 'Converse'], ['puma', 'Puma'], ['vans', 'Vans'], ['salomon', 'Salomon'], ['crocs', 'Crocs'], ['hoka', 'HOKA'], ['on ', 'On'], ['kaws', 'KAWS'], ['travis scott', 'Jordan'],
  ['stussy', 'Stüssy'], ['stüssy', 'Stüssy'], ['palace', 'Palace'], ['bape', 'BAPE'], ['essentials', 'Fear of God'], ['fear of god', 'Fear of God'], ['moncler', 'Moncler'], ['the north face', 'The North Face'], ['carhartt', 'Carhartt']];
function guessBrand(name) { const n = String(name || '').trim().toLowerCase() + ' '; const b = BRANDS.find(([k]) => n.startsWith(k)); return b ? b[1] : null; }
function getProduct(db, id) {
  const p = db.get('SELECT * FROM products WHERE id = ?', id); if (!p) fail('Produkt neexistuje.');
  p.images = db.all('SELECT * FROM product_images WHERE product_id = ? ORDER BY pos, id', id);
  p.counts = db.get("SELECT SUM(status IN ('skladem','vystaveno')) AS in_stock, COUNT(*) AS total FROM items WHERE product_id = ?", id);
  return p;
}
// finds the product by SKU or creates it; fills in missing name/brand/category on an existing one
const NO_SKU = /^(neni|není|n\/a|na|-+|x|\?|bez sku)$/i;
const cleanSku = (v) => { const s = txt(typeof v === 'number' ? String(Math.round(v)) : v); return s && !NO_SKU.test(s) ? s : null; };
function ensureProduct(db, { sku, name, brand, category }) {
  const s = cleanSku(sku);
  const p = s ? db.get('SELECT * FROM products WHERE sku = ?', s) : (txt(name) ? db.get('SELECT * FROM products WHERE sku IS NULL AND name = ? COLLATE NOCASE', txt(name)) : null);
  if (p) {
    const nb = txt(brand), nc = txt(category);
    if ((!p.brand && nb) || (!p.category && nc)) db.run('UPDATE products SET brand = COALESCE(brand, ?), category = COALESCE(category, ?) WHERE id = ?', nb, nc, p.id);
    return p.id;
  }
  const n = txt(name); if (!n) fail(s ? `Vyplň název produktu (SKU ${s} je nové).` : 'Vyplň název produktu nebo SKU.');
  return db.run('INSERT INTO products (sku, name, brand, category, created_at) VALUES (?,?,?,?,?)', s, n, txt(brand) || guessBrand(n), txt(category), now()).id;
}
function saveProduct(db, p) {
  const id = Number(p.id); const old = db.get('SELECT * FROM products WHERE id = ?', id); if (!old) fail('Produkt neexistuje.');
  const sku = cleanSku(p.sku), name = txt(p.name); if (!name) fail('Vyplň název produktu.');
  const clash = sku && db.get('SELECT id FROM products WHERE sku = ? AND id != ?', sku, id); if (clash) fail(`SKU ${sku} už má jiný produkt.`);
  db.run('UPDATE products SET sku=?, name=?, brand=?, category=?, hide_catalog=? WHERE id=?', sku, name, txt(p.brand), txt(p.category), p.hide_catalog ? 1 : 0, id);
  db.run('UPDATE sales SET sku = ?, name = ?, brand = ? WHERE product_id = ? AND source = \'app\'', sku, name, txt(p.brand), id);
  log(db, 'produkt', `Upraven produkt ${name} (${sku})`, 'product:' + id); return getProduct(db, id);
}
// products that have something in stock and no picture yet (for finding pictures on StockX)
function productsMissingImages(db, { retryMisses = false } = {}) {
  return db.all(`SELECT p.id, p.sku, p.name, (SELECT COUNT(*) FROM items i WHERE i.product_id = p.id AND i.status IN ('skladem','vystaveno')) AS in_stock,
      m.at AS missed_at FROM products p LEFT JOIN image_misses m ON m.product_id = p.id
    WHERE NOT EXISTS (SELECT 1 FROM product_images im WHERE im.product_id = p.id) AND EXISTS (SELECT 1 FROM items i WHERE i.product_id = p.id AND i.status IN ('skladem','vystaveno'))
    ${retryMisses ? '' : 'AND m.product_id IS NULL'} ORDER BY in_stock DESC, p.name COLLATE NOCASE`);
}
function imageStats(db) { const all = productsMissingImages(db, { retryMisses: true }); return { missing: all.length, notFound: all.filter(p => p.missed_at).length }; }
function markImageMiss(db, productId, reason) { db.run('INSERT OR REPLACE INTO image_misses (product_id, at, reason) VALUES (?,?,?)', productId, now(), reason || null); }
function addProductImage(db, productId, file) {
  db.run('DELETE FROM image_misses WHERE product_id = ?', productId);
  const pos = (db.get('SELECT MAX(pos) AS m FROM product_images WHERE product_id = ?', productId)?.m ?? -1) + 1;
  db.run('INSERT INTO product_images (product_id, file, pos) VALUES (?,?,?)', productId, file, pos); return getProduct(db, productId);
}
// shoes get their picture turned toe-right; clothing and accessories are left alone
function isShoeProduct(db, productId) {
  const p = db.get('SELECT category FROM products WHERE id = ?', productId); if (!p) return false;
  if (p.category && /oble|dopl|acces|apparel|cloth/i.test(p.category)) return false;
  const sizes = db.all('SELECT DISTINCT size FROM items WHERE product_id = ?', productId).map(r => String(r.size || '').trim().toUpperCase());
  if (sizes.length && sizes.every(s => C.isClothing(s) || s === 'OS' || s === 'ONE SIZE')) return false;
  return true;
}
function setProductImageFile(db, imageId, file) { db.run('UPDATE product_images SET file = ? WHERE id = ?', file, imageId); const im = db.get('SELECT product_id FROM product_images WHERE id = ?', imageId); return im ? getProduct(db, im.product_id) : null; }
function mainImages(db) { return db.all('SELECT im.id, im.file, im.product_id, p.name, p.sku FROM product_images im JOIN products p ON p.id = im.product_id WHERE im.id = (SELECT id FROM product_images WHERE product_id = im.product_id ORDER BY pos, id LIMIT 1)'); }
function removeProductImage(db, imageId) {
  const im = db.get('SELECT * FROM product_images WHERE id = ?', imageId); if (!im) return null;
  db.run('DELETE FROM product_images WHERE id = ?', imageId); return { file: im.file, product: getProduct(db, im.product_id) };
}
function moveProductImageFirst(db, imageId) {
  const im = db.get('SELECT * FROM product_images WHERE id = ?', imageId); if (!im) return null;
  db.run('UPDATE product_images SET pos = pos + 1 WHERE product_id = ?', im.product_id); db.run('UPDATE product_images SET pos = 0 WHERE id = ?', imageId);
  return getProduct(db, im.product_id);
}

// ---------- items ----------
const ITEM_SELECT = `SELECT i.*, p.sku, p.name, p.brand, p.category, w.name AS warehouse_name, w.kind AS wh_kind,
  (SELECT file FROM product_images WHERE product_id = p.id ORDER BY pos, id LIMIT 1) AS image
  FROM items i JOIN products p ON p.id = i.product_id JOIN warehouses w ON w.id = i.warehouse_id`;
function listItems(db, f = {}) {
  const where = [], p = [];
  if (f.warehouse_id) { where.push('i.warehouse_id = ?'); p.push(f.warehouse_id); }
  const st = f.status || 'aktivni';
  if (st === 'aktivni') where.push("i.status IN ('skladem','vystaveno')");
  else if (st === 'prodane') where.push("i.status IN ('prodano','odeslano','dokonceno')");
  else if (st !== 'vse') { where.push('i.status = ?'); p.push(st); }
  if (f.condition === 'nove') where.push("i.condition = 'nove'");
  else if (f.condition) { where.push("('+' || i.condition || '+') LIKE ?"); p.push(`%+${f.condition}+%`); }
  if (f.size) { where.push('i.size = ?'); p.push(f.size); }
  if (f.brand) { where.push('p.brand = ?'); p.push(f.brand); }
  if (f.product_id) { where.push('i.product_id = ?'); p.push(f.product_id); }
  if (txt(f.q)) { where.push('(p.name LIKE ? OR p.sku LIKE ? OR i.note LIKE ? OR i.location LIKE ?)'); const q = `%${txt(f.q)}%`; p.push(q, q, q, q); }
  const sort = { name: 'p.name COLLATE NOCASE, i.id', new: 'i.id DESC', price: 'i.purchase_price DESC, i.id DESC', bought: 'COALESCE(i.bought_at, i.created_at) DESC, i.id DESC' }[f.sort] || 'i.id DESC';
  let rows = db.all(`${ITEM_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${sort}`, ...p);
  if (f.sort === 'size') rows.sort((a, b) => C.sizeKey(a.size) - C.sizeKey(b.size));
  // platforms: where each piece is listed and, for pieces in stock, where it is still missing
  const plats = listingChannels(db).map(c => c.id); const byItem = new Map();
  for (const l of db.all('SELECT item_id, channel_id FROM item_listings')) { if (!byItem.has(l.item_id)) byItem.set(l.item_id, []); byItem.get(l.item_id).push(l.channel_id); }
  for (const r of rows) { r.listed = byItem.get(r.id) || []; r.missing = C.IN_STOCK.includes(r.status) ? plats.filter(c => !r.listed.includes(c)) : []; }
  if (f.missing === 'any') rows = rows.filter(r => r.missing.length);
  else if (f.missing === 'none') rows = rows.filter(r => C.IN_STOCK.includes(r.status) && !r.listed.length);
  else if (f.missing) rows = rows.filter(r => r.missing.includes(Number(f.missing)));
  if (f.listed) rows = rows.filter(r => r.listed.includes(Number(f.listed)));
  return { rows, count: rows.length, value: rows.reduce((a, r) => a + r.purchase_price, 0) };
}
function getItem(db, id) {
  const it = db.get(`${ITEM_SELECT} WHERE i.id = ?`, id); if (!it) fail('Kus neexistuje.');
  it.transfers = db.all('SELECT t.*, wf.name AS from_name, wt.name AS to_name FROM transfers t LEFT JOIN warehouses wf ON wf.id = t.from_wh LEFT JOIN warehouses wt ON wt.id = t.to_wh WHERE t.item_id = ? ORDER BY t.date DESC, t.id DESC', id);
  it.sales = db.all('SELECT s.*, c.name AS channel_name FROM sales s LEFT JOIN channels c ON c.id = s.channel_id WHERE s.item_id = ? ORDER BY s.date DESC, s.id DESC', id);
  it.history = db.all("SELECT * FROM activity WHERE ref = ? ORDER BY at DESC, id DESC LIMIT 50", 'item:' + id);
  it.listed = db.all('SELECT channel_id FROM item_listings WHERE item_id = ?', id).map(r => r.channel_id);
  return it;
}
function filterOptions(db) {
  const col = (sql) => db.all(sql).map(r => r.v).filter(Boolean);
  return {
    brands: col('SELECT DISTINCT brand AS v FROM products WHERE brand IS NOT NULL ORDER BY brand COLLATE NOCASE'),
    categories: col('SELECT DISTINCT category AS v FROM products WHERE category IS NOT NULL ORDER BY category COLLATE NOCASE'),
    sizes: C.sortSizes(col('SELECT DISTINCT size AS v FROM items')),
    suppliers: col('SELECT DISTINCT v FROM (SELECT supplier AS v FROM items UNION SELECT supplier AS v FROM purchases) WHERE v IS NOT NULL ORDER BY v COLLATE NOCASE'),
    payees: payees(db),
  };
}
function checkItemFields(it) {
  if (!txt(it.size)) fail('Vyplň velikost.');
  it.condition = C.normCondition(it.condition);
}
// { sku, name, brand, category, warehouse_id, condition, bought_at, supplier, location, note, lines: [{ size, qty, purchase_price }] }
function addItems(db, a, { purchaseId = null, batchId = null, quiet = false } = {}) {
  return db.tx(() => {
    const productId = ensureProduct(db, a);
    const wh = db.get('SELECT * FROM warehouses WHERE id = ?', a.warehouse_id || mainWarehouse(db)?.id); if (!wh) fail('Vyber sklad.');
    if (wh.archived) fail(`Sklad ${wh.name} je archivovaný.`);
    const lines = (a.lines && a.lines.length ? a.lines : [{ size: a.size, qty: a.qty, purchase_price: a.purchase_price }]).filter(l => txt(l.size) || l.purchase_price !== '' && l.purchase_price != null);
    if (!lines.length) fail('Přidej aspoň jednu velikost.');
    const bought = day(a.bought_at, 'Datum nákupu'); const t = now(); const created = [];
    for (const l of lines) {
      const it = { size: txt(l.size), condition: l.condition || a.condition }; checkItemFields(it);
      const price = money(l.purchase_price, `nákupní cena (velikost ${it.size})`, { required: true });
      const qty = Number(l.qty || 1); if (!Number.isInteger(qty) || qty < 1 || qty > 500) fail(`Počet kusů u velikosti ${it.size} musí být 1 až 500.`);
      for (let k = 0; k < qty; k++) created.push(db.run(`INSERT INTO items (product_id, warehouse_id, size, purchase_price, condition, status, bought_at, supplier, location, note, purchase_id, batch_id, created_at, updated_at)
        VALUES (?,?,?,?,?, 'skladem', ?,?,?,?,?,?,?,?)`, productId, wh.id, it.size, price, it.condition, bought, txt(l.supplier ?? a.supplier), txt(a.location), txt(a.note), purchaseId, batchId, t, t).id);
    }
    if (!quiet) { const p = db.get('SELECT name, sku FROM products WHERE id = ?', productId); log(db, 'sklad', `Přidáno ${created.length} ks: ${p.name} (${p.sku}) do skladu ${wh.name}`, created.length === 1 ? 'item:' + created[0] : null); }
    return created;
  });
}
const EDITABLE_STATUS = ['skladem', 'vystaveno'];
function updateItem(db, id, patch) {
  return db.tx(() => {
    const it = db.get('SELECT * FROM items WHERE id = ?', id); if (!it) fail('Kus neexistuje.');
    const n = { ...it };
    if ('size' in patch) n.size = txt(patch.size);
    if ('condition' in patch) n.condition = C.normCondition(patch.condition);
    if ('purchase_price' in patch) n.purchase_price = money(patch.purchase_price, 'Nákupní cena', { required: true });
    for (const k of ['bought_at']) if (k in patch) n[k] = day(patch[k], 'Datum nákupu');
    for (const k of ['supplier', 'location', 'note']) if (k in patch) n[k] = txt(patch[k]);
    if ('status' in patch && patch.status !== it.status) {
      if (!EDITABLE_STATUS.includes(patch.status) || !EDITABLE_STATUS.includes(it.status)) fail('Ručně jde přepínat jen mezi Skladem a Vystaveno. Prodej a vratka mění status samy.');
      n.status = patch.status;
    }
    checkItemFields(n);
    if ('sku' in patch || 'name' in patch) { const pid = ensureProduct(db, { sku: patch.sku, name: patch.name, brand: patch.brand, category: patch.category }); n.product_id = pid; }
    db.run('UPDATE items SET product_id=?, size=?, condition=?, purchase_price=?, status=?, bought_at=?, supplier=?, location=?, note=?, updated_at=? WHERE id=?',
      n.product_id, n.size, n.condition, n.purchase_price, n.status, n.bought_at, n.supplier, n.location, n.note, now(), id);
    if ('warehouse_id' in patch && Number(patch.warehouse_id) !== it.warehouse_id) moveItems(db, [id], patch.warehouse_id, {});
    log(db, 'sklad', `Upraven kus #${id}`, 'item:' + id);
    return getItem(db, id);
  });
}
function setItemsStatus(db, list, status) {
  const L = ids(list); if (!EDITABLE_STATUS.includes(status)) fail('Ručně jde nastavit jen Skladem nebo Vystaveno.');
  return db.tx(() => { let n = 0; for (const id of L) n += db.run(`UPDATE items SET status = ?, updated_at = ? WHERE id = ? AND status IN ('skladem','vystaveno')`, status, now(), id).changes; log(db, 'sklad', `Status ${C.STATUSES[status]} u ${n} ks`); return n; });
}
// ---------- calendar: reminders ----------
const REMINDER_COLORS = ['yellow', 'green', 'blue', 'red', 'violet'];
function listReminders(db, { from, to, open = false } = {}) {
  const where = [], p = [];
  if (from) { where.push('date >= ?'); p.push(from); } if (to) { where.push('date <= ?'); p.push(to); }
  if (open) where.push('done = 0');
  return db.all(`SELECT * FROM reminders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY date, COALESCE(time, '99:99'), id`, ...p);
}
function saveReminder(db, a) {
  const title = txt(a.title); if (!title) fail('Napiš, co si chceš připomenout.');
  const date = day(a.date, 'Datum'); if (!date) fail('Vyber datum.');
  let time = txt(a.time); if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail('Čas napiš jako 14:30.');
  const color = REMINDER_COLORS.includes(a.color) ? a.color : 'yellow'; const notify = a.notify === false || a.notify === 0 ? 0 : 1; const t = now();
  const flag = (k, old) => k in a ? (a[k] ? 1 : 0) : (old ? old[k] : 0);
  if (a.id) {
    const old = db.get('SELECT * FROM reminders WHERE id = ?', a.id); if (!old) fail('Připomínka neexistuje.');
    const moved = old.date !== date || (old.time || null) !== (time || null);
    db.run('UPDATE reminders SET date=?, time=?, title=?, note=?, color=?, notify=?, remind_week=?, remind_day=?, done=?, notified_at=?, week_notified_at=?, day_notified_at=?, updated_at=? WHERE id=?',
      date, time, title, txt(a.note), color, notify, flag('remind_week', old), flag('remind_day', old), 'done' in a ? (a.done ? 1 : 0) : old.done,
      moved ? null : old.notified_at, moved ? null : old.week_notified_at, moved ? null : old.day_notified_at, t, a.id);
    return db.get('SELECT * FROM reminders WHERE id = ?', a.id);
  }
  const id = db.run('INSERT INTO reminders (date, time, title, note, color, notify, remind_week, remind_day, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    date, time, title, txt(a.note), color, notify, flag('remind_week'), flag('remind_day'), t, t).id;
  log(db, 'kalendar', `Připomínka ${C.fmtDate(date)}${time ? ' ' + time : ''}: ${title}`);
  return db.get('SELECT * FROM reminders WHERE id = ?', id);
}
// the same day of the month in the next months (31st → last day of a shorter month)
function sameDayInMonth(date, plus) {
  const [y, m, d] = date.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + plus, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
function copyReminderMonths(db, id, months) {
  const r = db.get('SELECT * FROM reminders WHERE id = ?', id); if (!r) fail('Připomínka neexistuje.');
  const n = Math.round(Number(months)); if (!(n >= 1 && n <= 36)) fail('Počet měsíců zadej od 1 do 36.');
  return db.tx(() => {
    const t = now(); const dates = [];
    for (let k = 1; k <= n; k++) {
      const d = sameDayInMonth(r.date, k); dates.push(d);
      db.run('INSERT INTO reminders (date, time, title, note, color, notify, remind_week, remind_day, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)', d, r.time, r.title, r.note, r.color, r.notify, r.remind_week, r.remind_day, t, t);
    }
    log(db, 'kalendar', `Připomínka „${r.title}“ zkopírována na ${n} dalších měsíců (do ${C.fmtDate(dates[dates.length - 1])})`);
    return dates;
  });
}
function setReminderDone(db, id, done) { db.run('UPDATE reminders SET done = ?, updated_at = ? WHERE id = ?', done ? 1 : 0, now(), id); return db.get('SELECT * FROM reminders WHERE id = ?', id); }
function deleteReminder(db, id) { db.run('DELETE FROM reminders WHERE id = ?', id); return true; }
// what should pop up now. On the day: at its time (without a time from 8:00). A week / a day ahead: the same hour, 7 / 1 days before.
// A week-ahead notice is skipped once the day-ahead one is due, so the same thing does not ring twice.
function dueReminders(db, at = new Date()) {
  const today = C.isoDay(at); const hm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const reached = (d, time) => d < today || (d === today && (time || '08:00') <= hm);
  const shift = (d, k) => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() - k); return C.isoDay(x); };
  const out = [];
  for (const r of db.all('SELECT * FROM reminders WHERE done = 0 AND notify = 1 ORDER BY date, time')) {
    if (!r.notified_at && reached(r.date, r.time)) { out.push({ ...r, when: 'now' }); continue; }
    if (r.date <= today) continue;
    if (r.remind_day && !r.day_notified_at && reached(shift(r.date, 1), r.time)) out.push({ ...r, when: 'day' });
    else if (r.remind_week && !r.week_notified_at && String(r.created_at).slice(0, 10) <= shift(r.date, 7) && reached(shift(r.date, 7), r.time) && !reached(shift(r.date, 1), r.time)) out.push({ ...r, when: 'week' });
  }
  return out;
}
// list: ids (notice on the day) or { id, when } from dueReminders
function markRemindersNotified(db, list) {
  const col = { now: 'notified_at', day: 'day_notified_at', week: 'week_notified_at' };
  for (const x of list || []) { const id = Number(typeof x === 'object' ? x.id : x); const c = col[typeof x === 'object' ? x.when : 'now'] || 'notified_at'; if (id) db.run(`UPDATE reminders SET ${c} = ?${c === 'day_notified_at' ? ', week_notified_at = COALESCE(week_notified_at, ?)' : ''} WHERE id = ?`, ...(c === 'day_notified_at' ? [now(), now()] : [now()]), id); }
}
// for the menu badge and the overview: undone reminders for today and earlier
function reminderBadge(db) { return db.get('SELECT COUNT(*) AS n FROM reminders WHERE done = 0 AND date <= ?', C.isoDay()).n; }

// ---------- listings: on which platforms a piece is put up for sale (marked by hand for now) ----------
function listingChannels(db) { return db.all("SELECT id, name, url FROM channels WHERE kind = 'platform' AND active = 1 AND listing = 1 ORDER BY pos, name COLLATE NOCASE"); }
// listed somewhere → Vystaveno, listed nowhere → Skladem (only for pieces still in stock)
function syncListedStatus(db, id) {
  const n = db.get('SELECT COUNT(*) AS n FROM item_listings WHERE item_id = ?', id).n;
  db.run("UPDATE items SET status = ?, updated_at = ? WHERE id = ? AND status IN ('skladem','vystaveno') AND status != ?", n ? 'vystaveno' : 'skladem', now(), id, n ? 'vystaveno' : 'skladem');
}
function setItemListings(db, id, channelIds) {
  return db.tx(() => {
    const it = db.get('SELECT * FROM items WHERE id = ?', id); if (!it) fail('Kus neexistuje.');
    if (!C.IN_STOCK.includes(it.status)) fail('Zalistovat jde jen kus, který je skladem.');
    const want = new Set(ids(channelIds || [])); const have = db.all('SELECT channel_id FROM item_listings WHERE item_id = ?', id).map(r => r.channel_id);
    for (const c of have) if (!want.has(c)) db.run('DELETE FROM item_listings WHERE item_id = ? AND channel_id = ?', id, c);
    for (const c of want) if (!have.includes(c)) db.run('INSERT OR IGNORE INTO item_listings (item_id, channel_id, at) VALUES (?,?,?)', id, c, now());
    syncListedStatus(db, id);
    const names = listingChannels(db).filter(c => want.has(c.id)).map(c => c.name);
    log(db, 'sklad', `Kus #${id} zalistován: ${names.join(', ') || 'nikde'}`, 'item:' + id);
    return db.all('SELECT channel_id FROM item_listings WHERE item_id = ?', id).map(r => r.channel_id);
  });
}
// bulk: { add: [channelId], remove: [channelId] }
function bulkListings(db, list, { add = [], remove = [] } = {}) {
  const L = ids(list), A = ids(add), R = ids(remove); if (!A.length && !R.length) fail('Vyber platformu, kterou přidat nebo odebrat.');
  return db.tx(() => {
    let n = 0;
    for (const id of L) {
      const it = db.get('SELECT status FROM items WHERE id = ?', id); if (!it || !C.IN_STOCK.includes(it.status)) continue;
      for (const c of A) db.run('INSERT OR IGNORE INTO item_listings (item_id, channel_id, at) VALUES (?,?,?)', id, c, now());
      for (const c of R) db.run('DELETE FROM item_listings WHERE item_id = ? AND channel_id = ?', id, c);
      syncListedStatus(db, id); n++;
    }
    const nm = (x) => listingChannels(db).filter(c => x.includes(c.id)).map(c => c.name).join(', ');
    log(db, 'sklad', `Zalistování u ${n} ks${A.length ? `, přidáno: ${nm(A)}` : ''}${R.length ? `, odebráno: ${nm(R)}` : ''}`);
    return n;
  });
}
// bulk edit of the same fields on many pieces: condition, location, purchase price, note
function setItemsFields(db, list, patch = {}) {
  const L = ids(list); const keys = ['condition', 'location', 'purchase_price', 'note', 'supplier', 'bought_at'].filter(k => k in patch);
  if (!L.length) fail('Vyber kusy.'); if (!keys.length) fail('Vyber, co se má změnit.');
  return db.tx(() => {
    const set = {}; if ('condition' in patch) set.condition = C.normCondition(patch.condition);
    if ('purchase_price' in patch) set.purchase_price = money(patch.purchase_price, 'Nákupní cena', { required: true });
    if ('bought_at' in patch) set.bought_at = day(patch.bought_at, 'Datum nákupu');
    for (const k of ['location', 'note', 'supplier']) if (k in patch) set[k] = txt(patch[k]);
    let n = 0;
    for (const id of L) n += db.run(`UPDATE items SET ${Object.keys(set).map(k => k + ' = ?').join(', ')}, updated_at = ? WHERE id = ?`, ...Object.values(set), now(), id).changes;
    const what = { condition: `stav zboží ${C.condLabel(set.condition)}`, purchase_price: 'nákupní cena', location: 'umístění', note: 'poznámka', supplier: 'dodavatel', bought_at: set.bought_at ? `datum nákupu ${C.fmtDate(set.bought_at)}` : 'datum nákupu smazáno' };
    log(db, 'sklad', `Hromadná úprava ${n} ks: ${Object.keys(set).map(k => what[k]).join(', ')}`);
    return n;
  });
}
// ---------- cross-listing: what to do on the platforms after a piece sold ----------
// The sold piece was listed on some platforms. If an identical piece is in stock (same product, size, purchase price and condition),
// those listings now stand for it, and it is put up again where the sale happened. Otherwise the other listings are taken down.
function planAfterSale(db, it, soldChannelId, saleId) {
  const ext = new Map(db.all('SELECT channel_id, ext_id, ext_price, ext_currency FROM item_listings WHERE item_id = ?', it.id).map(r => [r.channel_id, r]));
  const listed = [...ext.keys()];
  db.run('DELETE FROM item_listings WHERE item_id = ?', it.id);
  const plats = new Set(listingChannels(db).map(c => c.id));
  const twin = db.get(`SELECT i.id FROM items i WHERE i.product_id = ? AND i.size = ? AND i.purchase_price = ? AND i.condition = ? AND i.id != ? AND i.status IN ('skladem','vystaveno')
    ORDER BY (SELECT COUNT(*) FROM item_listings l WHERE l.item_id = i.id), i.id LIMIT 1`, it.product_id, it.size, it.purchase_price, it.condition, it.id);
  const task = (kind, ch, itemId, note) => db.run('INSERT INTO listing_tasks (kind, channel_id, item_id, sold_item_id, sale_id, name, sku, size, note, created_at, ext_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    kind, ch, itemId, it.id, saleId, it.name, it.sku, it.size, note || null, now(), kind === 'delist' && ext.get(ch) ? ext.get(ch).ext_id : null);
  const out = { twin: twin ? twin.id : null, delist: [], relist: [], moved: [] };
  if (twin) {
    for (const c of listed) if (c !== soldChannelId) { const e = ext.get(c);
      db.run('INSERT OR IGNORE INTO item_listings (item_id, channel_id, at, ext_id, ext_price, ext_currency) VALUES (?,?,?,?,?,?)', twin.id, c, now(), e.ext_id || null, e.ext_price ?? null, e.ext_currency || null); out.moved.push(c); }
    if (listed.includes(soldChannelId) && plats.has(soldChannelId)) { task('relist', soldChannelId, twin.id, 'Stejný kus je skladem, ostatní inzeráty zůstávají'); out.relist.push(soldChannelId); }
    syncListedStatus(db, twin.id);
  } else {
    for (const c of listed) if (c !== soldChannelId) { task('delist', c, null, 'Poslední kus, prodáno jinde'); out.delist.push(c); }
  }
  return out;
}
function listListingTasks(db, { status = 'open' } = {}) {
  const rows = db.all(`SELECT t.*, c.name AS channel_name, c.url AS channel_url, s.date AS sale_date, sc.name AS sold_on, i.status AS item_status, i.purchase_price
    FROM listing_tasks t JOIN channels c ON c.id = t.channel_id LEFT JOIN sales s ON s.id = t.sale_id LEFT JOIN channels sc ON sc.id = s.channel_id LEFT JOIN items i ON i.id = t.item_id
    ${status === 'all' ? '' : status === 'open' ? "WHERE t.status = 'open'" : "WHERE t.status != 'open'"} ORDER BY ${status === 'open' ? 't.id' : 't.done_at DESC, t.id DESC'} LIMIT 300`);
  // putting up again only makes sense while that piece is still in stock
  for (const r of rows) r.stale = r.kind === 'relist' && r.status === 'open' && !C.IN_STOCK.includes(r.item_status);
  return rows;
}
// done: the change was made on the platform (by hand or by the app); skipped: not needed
function setListingTask(db, id, status, note) {
  if (!['done', 'skipped', 'open', 'failed'].includes(status)) fail('Neznámý stav úkolu.');
  return db.tx(() => {
    const t = db.get('SELECT * FROM listing_tasks WHERE id = ?', id); if (!t) fail('Úkol neexistuje.');
    db.run('UPDATE listing_tasks SET status = ?, done_at = ?, note = COALESCE(?, note) WHERE id = ?', status, status === 'open' ? null : now(), txt(note), id);
    if (t.kind === 'relist' && t.item_id) {
      if (status === 'done') { const it = db.get('SELECT status FROM items WHERE id = ?', t.item_id); if (it && C.IN_STOCK.includes(it.status)) { db.run('INSERT OR IGNORE INTO item_listings (item_id, channel_id, at) VALUES (?,?,?)', t.item_id, t.channel_id, now()); syncListedStatus(db, t.item_id); } }
      if (t.status === 'done' && status === 'open') { db.run('DELETE FROM item_listings WHERE item_id = ? AND channel_id = ?', t.item_id, t.channel_id); syncListedStatus(db, t.item_id); }
    }
    const ch = db.get('SELECT name FROM channels WHERE id = ?', t.channel_id);
    if (status !== 'open') log(db, 'sklad', `${t.kind === 'relist' ? 'Znovu vystaveno' : 'Staženo'} na ${ch ? ch.name : '?'}: ${t.name} vel. ${t.size}${status === 'skipped' ? ' (přeskočeno)' : status === 'failed' ? ' (nepovedlo se)' : ''}`, t.item_id ? 'item:' + t.item_id : null);
    return db.get('SELECT * FROM listing_tasks WHERE id = ?', id);
  });
}
// ---- reading the seller accounts: what the platform shows becomes the listing marks ----
const PL = require('./platforms');
function stockForMatching(db, channelId) {
  return db.all(`SELECT i.id, i.product_id, i.size, p.name, p.sku, EXISTS(SELECT 1 FROM item_listings l WHERE l.item_id = i.id AND l.channel_id = ?) AS listed
    FROM items i JOIN products p ON p.id = i.product_id WHERE i.status IN ('skladem','vystaveno') ORDER BY i.id`, channelId);
}
// marks every piece the platform shows; pieces marked here that the platform no longer shows are only reported
// (they may have sold there, or the reading may have missed a page), the person unmarks them with one click
function applyPlatformSync(db, channelId, rows, { error } = {}) {
  const ch = db.get('SELECT * FROM channels WHERE id = ?', channelId); if (!ch) fail('Platforma neexistuje.');
  if (error) { db.run(`INSERT INTO platform_syncs (channel_id, at, error) VALUES (?,?,?) ON CONFLICT(channel_id) DO UPDATE SET at = excluded.at, error = excluded.error`, channelId, now(), String(error)); return { error: String(error) }; }
  return db.tx(() => {
    const aliases = new Map(db.all('SELECT key, product_id FROM platform_aliases WHERE channel_id = ?', channelId).map(r => [r.key, r.product_id]));
    const m = PL.matchListings(rows || [], stockForMatching(db, channelId), aliases);
    let added = 0; const t = now();
    for (const a of m.assigned) {
      const had = db.get('SELECT 1 FROM item_listings WHERE item_id = ? AND channel_id = ?', a.item_id, channelId);
      if (!had) { db.run('INSERT INTO item_listings (item_id, channel_id, at) VALUES (?,?,?)', a.item_id, channelId, t); added++; }
      db.run('UPDATE item_listings SET ext_id = ?, ext_price = ?, ext_currency = ?, seen_at = ? WHERE item_id = ? AND channel_id = ?',
        a.row.id || null, PL.parsePrice(a.row.price), a.row.currency || null, t, a.item_id, channelId);
      syncListedStatus(db, a.item_id);
    }
    const unmatched = m.unmatched.map(r => ({ id: r.id || '', name: r.name, sku: r.sku || '', size: r.size, price: r.price || '', currency: r.currency || '', reason: r.reason }));
    db.run(`INSERT INTO platform_syncs (channel_id, at, total, matched, added, unmatched, gone, error) VALUES (?,?,?,?,?,?,?,NULL)
      ON CONFLICT(channel_id) DO UPDATE SET at = excluded.at, total = excluded.total, matched = excluded.matched, added = excluded.added, unmatched = excluded.unmatched, gone = excluded.gone, error = NULL`,
      channelId, t, (rows || []).reduce((n, r) => n + Math.max(1, r.qty || 1), 0), m.assigned.length, added, JSON.stringify(unmatched), JSON.stringify(m.gone));
    addLog(db, 'sklad', `Načteny inzeráty z ${ch.name}: ${m.assigned.length} spárováno, ${added} nově označeno, ${unmatched.length} nespárováno, ${m.gone.length} už nevystaveno`);
    return platformSyncReport(db, channelId);
  });
}
function platformSyncReport(db, channelId) {
  const r = db.get('SELECT s.*, c.name AS channel_name FROM platform_syncs s JOIN channels c ON c.id = s.channel_id WHERE s.channel_id = ?', channelId); if (!r) return null;
  r.unmatched = JSON.parse(r.unmatched || '[]');
  // orders not yet written down as sales (a sale with that order number exists → done)
  const ignored = new Set(((getSettings(db).ignoredOrders || {})[channelId]) || []);
  r.orders = JSON.parse(r.orders || '[]').filter(o => !ignored.has(o.ref) && !db.get('SELECT 1 FROM sales WHERE order_no = ? AND channel_id = ?', o.ref, channelId));
  for (const o of r.orders) o.candidates = orderSaleCandidates(db, channelId, o, { strict: true }).length;
  for (const o of r.orders) { if (o.item_id) { const it = db.get('SELECT status FROM items WHERE id = ?', o.item_id); if (!it || !C.IN_STOCK.includes(it.status)) o.item_id = null; } }
  // only pieces that are still in stock and still marked here
  const ids = JSON.parse(r.gone || '[]');
  r.gone = ids.length ? db.all(`SELECT i.id, i.size, i.status, p.name, p.sku FROM items i JOIN products p ON p.id = i.product_id JOIN item_listings l ON l.item_id = i.id AND l.channel_id = ?
    WHERE i.id IN (${ids.map(() => '?').join(',')}) AND i.status IN ('skladem','vystaveno') ORDER BY p.name, i.size`, channelId, ...ids) : [];
  return r;
}
// orders from a platform API: [{ ref, status, sold_at, listing_id, sku, name, size, payout, currency, consigned }] → paired with the piece listed there
function storePlatformOrders(db, channelId, orders, { via } = {}) {
  const list = (orders || []).map(o => {
    let it = o.listing_id ? db.get(`SELECT i.id FROM item_listings l JOIN items i ON i.id = l.item_id WHERE l.channel_id = ? AND l.ext_id = ? AND i.status IN ('skladem','vystaveno')`, channelId, o.listing_id) : null;
    if (!it) { const cand = db.all(`SELECT i.id, i.size, p.sku, EXISTS(SELECT 1 FROM item_listings l WHERE l.item_id = i.id AND l.channel_id = ?) AS listed FROM items i JOIN products p ON p.id = i.product_id WHERE i.status IN ('skladem','vystaveno')`, channelId)
      .filter(c => PL.normSku(c.sku) === PL.normSku(o.sku) && PL.normSize(c.size) === PL.normSize(o.size)).sort((a, b) => b.listed - a.listed || a.id - b.id); it = cand[0] || null; }
    return { ...o, item_id: it ? it.id : null };
  });
  db.run(`INSERT INTO platform_syncs (channel_id, at, orders, via) VALUES (?,?,?,?) ON CONFLICT(channel_id) DO UPDATE SET orders = excluded.orders, via = COALESCE(excluded.via, via)`, channelId, now(), JSON.stringify(list), via || null);
  return platformSyncReport(db, channelId);
}
// ---- orders already written down as sales (imported or by hand, without the order number): pair them instead of a second sale ----
function pendingOrder(db, channelId, ref) { const s = db.get('SELECT orders FROM platform_syncs WHERE channel_id = ?', channelId); const o = JSON.parse((s && s.orders) || '[]').find(x => x.ref === ref); if (!o) fail('Objednávka už v seznamu není, načti inzeráty znovu.'); return o; }
// sales without an order number: same SKU and size first, then this platform, then the closest date
function orderSaleCandidates(db, channelId, o, { strict = false, q } = {}) {
  const day0 = (o.sold_at || '').slice(0, 10);
  const rows = db.all(`SELECT s.id, s.date, s.name, s.sku, s.size, s.channel_id, s.price, s.currency, s.source, c.name AS channel_name FROM sales s LEFT JOIN channels c ON c.id = s.channel_id
    WHERE (s.order_no IS NULL OR s.order_no = '')`);
  const needle = String(q || '').toLowerCase().trim();
  return rows.map(r => { const same = PL.normSku(r.sku) === PL.normSku(o.sku) && PL.normSize(r.size) === PL.normSize(o.size); const dd = day0 && r.date ? Math.abs(daysBetween(r.date, day0)) : 999;
      return { ...r, same, days: dd, score: (same ? 100 : PL.normSku(r.sku) === PL.normSku(o.sku) ? 40 : PL.nameScore(o.name, r.name) * 30) + (r.channel_id === channelId ? 20 : !r.channel_id ? 5 : 0) - Math.min(dd, 60) / 3 }; })
    .filter(r => strict ? r.same && (r.channel_id === channelId || !r.channel_id || r.source === 'import') && r.days <= 31 : needle ? (r.name + ' ' + (r.sku || '')).toLowerCase().includes(needle) : r.score > 20)
    .sort((a, b) => b.score - a.score).slice(0, 40);
}
function linkOrderToSale(db, channelId, ref, saleId) {
  return db.tx(() => {
    const o = pendingOrder(db, channelId, ref); const s = db.get('SELECT * FROM sales WHERE id = ?', saleId); if (!s) fail('Prodej neexistuje.');
    if (s.order_no) fail(`Prodej už má objednávku ${s.order_no}.`);
    db.run('UPDATE sales SET order_no = ?, channel_id = ? WHERE id = ?', ref, channelId, saleId);
    log(db, 'prodej', `Objednávka ${ref} napárována k prodeji ${s.name}${s.size ? ' vel. ' + s.size : ''} (${C.fmtDate(s.date)})`, 'sale:' + saleId);
    return platformSyncReport(db, channelId);
  });
}
// pairs every order that has exactly one fitting sale (same SKU and size, this platform or imported, within a month)
function autoLinkOrders(db, channelId) {
  return db.tx(() => {
    const rep = platformSyncReport(db, channelId); let n = 0; const used = new Set();
    for (const o of rep ? rep.orders : []) { const c = orderSaleCandidates(db, channelId, o, { strict: true }).filter(x => !used.has(x.id)); if (c.length === 1) { used.add(c[0].id); linkOrderToSale(db, channelId, o.ref, c[0].id); n++; } }
    return { linked: n, report: platformSyncReport(db, channelId) };
  });
}
function ignoreOrder(db, channelId, ref, on = true) {
  const all = { ...(getSettings(db).ignoredOrders || {}) }; const set = new Set(all[channelId] || []); if (on) set.add(ref); else set.delete(ref);
  all[channelId] = [...set]; setSettings(db, { ignoredOrders: all }); return platformSyncReport(db, channelId);
}
// write an order down as a sale (payout = what the platform pays, so no fees on top); other platforms get their after-sale tasks
function recordPlatformOrder(db, channelId, { ref, item_id, fx_rate }) {
  const s = db.get('SELECT orders FROM platform_syncs WHERE channel_id = ?', channelId); const o = JSON.parse((s && s.orders) || '[]').find(x => x.ref === ref);
  if (!o) fail('Objednávka už v seznamu není, načti inzeráty znovu.');
  if (db.get('SELECT 1 FROM sales WHERE order_no = ? AND channel_id = ?', ref, channelId)) fail('Tahle objednávka už je zapsaná.');
  const sale = sellItem(db, { item_id: item_id || o.item_id, channel_id: channelId, price: String(o.payout), currency: o.currency, fx_rate, date: (o.sold_at || '').slice(0, 10) || C.isoDay(), order_no: ref, note: `Objednávka ${ref} (načteno přes API)` });
  return { sale, report: platformSyncReport(db, channelId) };
}
// a listing created through the API: mark the piece as listed there with the platform's id
function markListedVia(db, itemId, channelId, ext) {
  db.run('INSERT OR IGNORE INTO item_listings (item_id, channel_id, at) VALUES (?,?,?)', itemId, channelId, now());
  db.run('UPDATE item_listings SET ext_id = ?, ext_price = ?, ext_currency = ?, seen_at = ? WHERE item_id = ? AND channel_id = ?', ext.id || null, ext.price != null ? Math.round(ext.price * 100) : null, ext.currency || null, now(), itemId, channelId);
  syncListedStatus(db, itemId); return true;
}
const itemForListing = (db, id) => db.get(`SELECT i.id, i.size, i.status, i.purchase_price, p.name, p.sku FROM items i JOIN products p ON p.id = i.product_id WHERE i.id = ?`, id);
const platformSyncReports = (db) => db.all('SELECT channel_id FROM platform_syncs').map(r => platformSyncReport(db, r.channel_id));
// a listing the reading could not pair: the person picks the piece; the pairing is remembered for the next readings
function pairListing(db, channelId, { row, item_id, remember = true }) {
  const it = db.get(`SELECT i.id, i.product_id, i.status FROM items i WHERE i.id = ?`, item_id); if (!it) fail('Kus neexistuje.');
  if (!C.IN_STOCK.includes(it.status)) fail('Tenhle kus už není skladem.');
  return db.tx(() => {
    db.run('INSERT OR IGNORE INTO item_listings (item_id, channel_id, at) VALUES (?,?,?)', it.id, channelId, now());
    db.run('UPDATE item_listings SET ext_id = ?, ext_price = ?, ext_currency = ?, seen_at = ? WHERE item_id = ? AND channel_id = ?', row.id || null, PL.parsePrice(row.price), row.currency || null, now(), it.id, channelId);
    if (remember) db.run('INSERT INTO platform_aliases (channel_id, key, product_id, at) VALUES (?,?,?,?) ON CONFLICT(channel_id, key) DO UPDATE SET product_id = excluded.product_id, at = excluded.at', channelId, PL.aliasKey(row), it.product_id, now());
    syncListedStatus(db, it.id);
    const s = db.get('SELECT unmatched FROM platform_syncs WHERE channel_id = ?', channelId);
    if (s) { const list = JSON.parse(s.unmatched || '[]'); const i = list.findIndex(u => u.name === row.name && u.size === row.size && (u.id || '') === (row.id || '')); if (i >= 0) { list.splice(i, 1); db.run('UPDATE platform_syncs SET unmatched = ?, matched = matched + 1 WHERE channel_id = ?', JSON.stringify(list), channelId); } }
    return platformSyncReport(db, channelId);
  });
}
// pieces in stock to offer when pairing by hand: same size first, then by how much the name fits
function pairCandidates(db, { name, size, sku, q } = {}) {
  const rows = db.all(`SELECT i.id, i.size, i.status, i.purchase_price, i.condition, p.name, p.sku, w.name AS warehouse FROM items i JOIN products p ON p.id = i.product_id LEFT JOIN warehouses w ON w.id = i.warehouse_id
    WHERE i.status IN ('skladem','vystaveno')`);
  const sz = PL.normSize(size); const needle = String(q || '').toLowerCase().trim();
  return rows.map(r => ({ ...r, score: (PL.normSize(r.size) === sz ? 2 : 0) + (sku && PL.normSku(sku) === PL.normSku(r.sku) ? 3 : 0) + PL.nameScore(name || q || '', r.name) }))
    .filter(r => !needle || (r.name + ' ' + r.sku).toLowerCase().includes(needle))
    .sort((a, b) => b.score - a.score || a.id - b.id).slice(0, 40);
}
const listAliases = (db, channelId) => db.all('SELECT a.*, p.name, p.sku FROM platform_aliases a JOIN products p ON p.id = a.product_id WHERE a.channel_id = ? ORDER BY a.at DESC', channelId);
const removeAlias = (db, channelId, key) => { db.run('DELETE FROM platform_aliases WHERE channel_id = ? AND key = ?', channelId, key); return true; };
// the table of what is left to list: one click marks a piece of that size as listed there (or takes all marks off)
function toggleGroupListing(db, { product_id, size, channel_id, on, warehouse = 'main' }) {
  return db.tx(() => {
    const wh = warehouse === 'main' ? db.get("SELECT id FROM warehouses WHERE kind = 'main' LIMIT 1") : null;
    const items = db.all(`SELECT i.id, EXISTS(SELECT 1 FROM item_listings l WHERE l.item_id = i.id AND l.channel_id = ?) AS listed FROM items i WHERE i.product_id = ? AND i.size = ? AND i.status IN ('skladem','vystaveno') ${wh ? 'AND i.warehouse_id = ?' : ''} ORDER BY i.id`,
      channel_id, product_id, size, ...(wh ? [wh.id] : []));
    if (on) { const it = items.find(x => !x.listed); if (it) { db.run('INSERT OR IGNORE INTO item_listings (item_id, channel_id, at) VALUES (?,?,?)', it.id, channel_id, now()); syncListedStatus(db, it.id); } }
    else for (const it of items.filter(x => x.listed)) { db.run('DELETE FROM item_listings WHERE item_id = ? AND channel_id = ?', it.id, channel_id); syncListedStatus(db, it.id); }
    return true;
  });
}
function unmarkGone(db, channelId, itemIds) {
  return db.tx(() => {
    for (const id of ids(itemIds || [])) { db.run('DELETE FROM item_listings WHERE item_id = ? AND channel_id = ?', id, channelId); syncListedStatus(db, id); }
    return platformSyncReport(db, channelId);
  });
}
// ---- what is still to be listed: pieces in the main warehouse, per product and size, which platforms lack them ----
function missingListings(db, { warehouse = 'main', channel } = {}) {
  const plats = listingChannels(db); const wh = warehouse === 'main' ? db.get("SELECT id FROM warehouses WHERE kind = 'main' LIMIT 1") : null;
  const items = db.all(`SELECT i.id, i.size, i.product_id, p.name, p.sku, p.brand FROM items i JOIN products p ON p.id = i.product_id
    WHERE i.status IN ('skladem','vystaveno') ${wh ? 'AND i.warehouse_id = ?' : ''} ORDER BY p.name COLLATE NOCASE, i.size`, ...(wh ? [wh.id] : []));
  const marks = new Map(); for (const l of db.all('SELECT item_id, channel_id FROM item_listings')) { if (!marks.has(l.item_id)) marks.set(l.item_id, new Set()); marks.get(l.item_id).add(l.channel_id); }
  const blocked = new Set(db.all("SELECT channel_id, sku FROM platform_skus").map(r => r.channel_id + '|' + PL.normSku(r.sku)));
  const groups = new Map();
  for (const it of items) {
    const k = it.product_id + '|' + it.size; if (!groups.has(k)) groups.set(k, { product_id: it.product_id, name: it.name, sku: it.sku, brand: it.brand, size: it.size, count: 0, item_ids: [], per: {} });
    const g = groups.get(k); g.count++; g.item_ids.push(it.id);
    for (const c of plats) { const on = marks.get(it.id) && marks.get(it.id).has(c.id); g.per[c.id] = (g.per[c.id] || 0) + (on ? 1 : 0); }
  }
  const rows = [];
  for (const g of groups.values()) {
    // a size counts as listed on a platform when at least one of its pieces is there (platforms list one piece at a time per size)
    g.missing = plats.filter(c => !g.per[c.id]).map(c => c.id);
    g.blocked = g.missing.filter(id => blocked.has(id + '|' + PL.normSku(g.sku)));
    if (!g.missing.length) continue; if (channel && !g.missing.includes(Number(channel))) continue;
    rows.push(g);
  }
  return { platforms: plats.map(c => ({ id: c.id, name: c.name, missing: rows.filter(r => r.missing.includes(c.id)).length })), rows, total: groups.size };
}
// ---- SKUs a platform's catalog lacks ----
const skuReal = (s) => !!s && !/^bez sku/i.test(s) && PL.normSku(s).length >= 5;
function listPlatformSkus(db) {
  const plats = listingChannels(db);
  const rows = db.all('SELECT s.*, (SELECT COUNT(*) FROM items i JOIN products p ON p.id = i.product_id WHERE p.sku = s.sku AND i.status IN (\'skladem\',\'vystaveno\')) AS in_stock FROM platform_skus s ORDER BY s.status = \'requested\', s.found_at DESC');
  const checks = new Map(db.all('SELECT channel_id, COUNT(*) AS n, MAX(at) AS at FROM sku_checks GROUP BY channel_id').map(r => [r.channel_id, r]));
  return plats.map(c => ({ id: c.id, name: c.name, checked: checks.get(c.id) || null, skus: rows.filter(r => r.channel_id === c.id) }));
}
// which SKUs to try on a platform: in stock, a real SKU, not marked as listed there; the ones not tried for a week first
function skusToCheck(db, channelId, { all = false } = {}) {
  const rows = db.all(`SELECT p.sku, MIN(p.name) AS name, MAX(EXISTS(SELECT 1 FROM item_listings l WHERE l.item_id = i.id AND l.channel_id = ?)) AS listed
    FROM items i JOIN products p ON p.id = i.product_id WHERE i.status IN ('skladem','vystaveno') GROUP BY p.sku`, channelId).filter(r => skuReal(r.sku) && !r.listed);
  const seen = new Map(db.all('SELECT sku, at FROM sku_checks WHERE channel_id = ?', channelId).map(r => [r.sku, r.at]));
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
  return rows.filter(r => all || !seen.has(r.sku) || seen.get(r.sku) < weekAgo).map(r => ({ sku: r.sku, name: r.name }));
}
// result of trying one SKU in the platform's form: found → off the list; not found (or unsure) → on the list
function recordSkuCheck(db, channelId, { sku, name, found, unsure }) {
  const t = now();
  db.run('INSERT INTO sku_checks (channel_id, sku, found, at) VALUES (?,?,?,?) ON CONFLICT(channel_id, sku) DO UPDATE SET found = excluded.found, at = excluded.at', channelId, sku, found ? 1 : 0, t);
  const had = db.get('SELECT * FROM platform_skus WHERE channel_id = ? AND sku = ?', channelId, sku);
  if (found) { if (had && had.source === 'auto') db.run('DELETE FROM platform_skus WHERE id = ?', had.id); return 'found'; }
  if (had) { db.run('UPDATE platform_skus SET checked_at = ?, status = CASE WHEN status = \'requested\' THEN status ELSE ? END WHERE id = ?', t, unsure ? 'unsure' : 'missing', had.id); return 'missing'; }
  db.run('INSERT INTO platform_skus (channel_id, sku, name, status, source, found_at, checked_at) VALUES (?,?,?,?,?,?,?)', channelId, sku, name || null, unsure ? 'unsure' : 'missing', 'auto', t, t);
  return 'missing';
}
function addPlatformSku(db, channelId, { sku, name, note }) {
  sku = String(sku || '').trim().toUpperCase(); if (!sku) fail('Zadej SKU.');
  if (!name) { const p = db.get('SELECT name FROM products WHERE UPPER(sku) = ?', sku); name = p ? p.name : null; }
  db.run(`INSERT INTO platform_skus (channel_id, sku, name, status, source, note, found_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(channel_id, sku) DO UPDATE SET note = COALESCE(excluded.note, note)`,
    channelId, sku, name || null, 'missing', 'manual', note || null, now());
  return true;
}
function setPlatformSku(db, id, { status, note } = {}) {
  const r = db.get('SELECT * FROM platform_skus WHERE id = ?', id); if (!r) fail('Záznam neexistuje.');
  if (status === 'done') { db.run('DELETE FROM platform_skus WHERE id = ?', id); db.run('DELETE FROM sku_checks WHERE channel_id = ? AND sku = ?', r.channel_id, r.sku); return true; }
  if (status) db.run('UPDATE platform_skus SET status = ?, requested_at = ? WHERE id = ?', status, status === 'requested' ? now() : null, id);
  if (note !== undefined) db.run('UPDATE platform_skus SET note = ? WHERE id = ?', note || null, id);
  return true;
}
function markSkusRequested(db, channelId) { db.run("UPDATE platform_skus SET status = 'requested', requested_at = ? WHERE channel_id = ? AND status != 'requested'", now(), channelId); return true; }
const skuBadge = (db) => db.get("SELECT COUNT(*) AS n FROM platform_skus WHERE status != 'requested'").n;
const listingTaskBadge = (db) => db.get("SELECT COUNT(*) AS n FROM listing_tasks WHERE status = 'open'").n;

// goods arriving: each checked piece is moved to the main warehouse right away
function receiveItem(db, id, toWh) {
  const it = db.get('SELECT * FROM items WHERE id = ?', id); if (!it) fail('Kus neexistuje.');
  const to = toWh ? db.get('SELECT * FROM warehouses WHERE id = ?', toWh) : mainWarehouse(db); if (!to) fail('Chybí hlavní sklad.');
  if (it.warehouse_id === to.id) return { moved: 0, from: it.warehouse_id };
  moveItems(db, [id], to.id, { note: 'Příjem: zboží zkontrolováno' });
  return { moved: 1, from: it.warehouse_id, to: to.id };
}
function moveItems(db, list, toWh, { date, note } = {}) {
  const L = ids(list); if (!L.length) fail('Vyber kusy k přesunu.');
  const to = db.get('SELECT * FROM warehouses WHERE id = ?', toWh); if (!to) fail('Vyber cílový sklad.'); if (to.archived) fail(`Sklad ${to.name} je archivovaný.`);
  const d = day(date, 'Datum') || C.isoDay();
  return db.tx(() => {
    let moved = 0;
    for (const id of L) {
      const it = db.get('SELECT * FROM items WHERE id = ?', id); if (!it || it.warehouse_id === to.id) continue;
      if (!['skladem', 'vystaveno', 'vraceno'].includes(it.status)) fail(`Kus #${id} už je prodaný, nejde ho přesunout.`);
      db.run('INSERT INTO transfers (item_id, from_wh, to_wh, date, note, created_at) VALUES (?,?,?,?,?,?)', id, it.warehouse_id, to.id, d, txt(note), now());
      db.run('UPDATE items SET warehouse_id = ?, updated_at = ? WHERE id = ?', to.id, now(), id);
      log(db, 'presun', `Kus #${id} přesunut do skladu ${to.name}`, 'item:' + id); moved++;
    }
    return moved;
  });
}
function deleteItems(db, list) {
  const L = ids(list);
  return db.tx(() => {
    for (const id of L) {
      if (db.get('SELECT id FROM sales WHERE item_id = ? LIMIT 1', id)) fail(`Kus #${id} má záznam o prodeji, proto ho nejde smazat. Smaž nejdřív prodej.`);
      db.run('DELETE FROM items WHERE id = ?', id);
    }
    log(db, 'sklad', `Smazáno ${L.length} ks`); return L.length;
  });
}

// ---------- purchases ----------
function listPurchases(db, f = {}) {
  const where = [], p = [];
  if (f.from) { where.push('pu.date >= ?'); p.push(f.from); } if (f.to) { where.push('pu.date <= ?'); p.push(f.to); }
  if (f.warehouse_id) { where.push('pu.warehouse_id = ?'); p.push(f.warehouse_id); }
  if (txt(f.q)) { where.push('(pu.supplier LIKE ? OR pu.note LIKE ? OR EXISTS (SELECT 1 FROM items i JOIN products pr ON pr.id = i.product_id WHERE i.purchase_id = pu.id AND (pr.name LIKE ? OR pr.sku LIKE ?)))'); const q = `%${txt(f.q)}%`; p.push(q, q, q, q); }
  const rows = db.all(`SELECT pu.*, w.name AS warehouse_name, (SELECT COUNT(*) FROM items WHERE purchase_id = pu.id) AS items
    FROM purchases pu JOIN warehouses w ON w.id = pu.warehouse_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY pu.date DESC, pu.id DESC`, ...p);
  return { rows, total: rows.reduce((a, r) => a + r.total, 0), items: rows.reduce((a, r) => a + r.items, 0) };
}
// { date, supplier, warehouse_id, note, attachment, attachment_name, lines: [{ sku, name, brand, category, size, qty, unit_price, condition }] }
function savePurchase(db, a) {
  const date = day(a.date, 'Datum nákupu', true);
  const wh = db.get('SELECT * FROM warehouses WHERE id = ?', a.warehouse_id); if (!wh) fail('Vyber cílový sklad.');
  const lines = (a.lines || []).filter(l => txt(l.sku) || txt(l.size));
  if (!lines.length) fail('Přidej do nákupu aspoň jednu položku.');
  return db.tx(() => {
    const id = db.run('INSERT INTO purchases (date, supplier, warehouse_id, total, attachment, attachment_name, note, created_at) VALUES (?,?,?,?,?,?,?,?)', date, txt(a.supplier), wh.id, 0, txt(a.attachment), txt(a.attachment_name), txt(a.note), now()).id;
    let total = 0, count = 0;
    lines.forEach((l, i) => {
      const price = money(l.unit_price, `cena za kus (řádek ${i + 1})`, { required: true }); const qty = Number(l.qty || 1);
      const made = addItems(db, { sku: l.sku, name: l.name, brand: l.brand, category: l.category, warehouse_id: wh.id, condition: l.condition || 'nove', bought_at: date, supplier: a.supplier, lines: [{ size: l.size, qty, purchase_price: price }] }, { purchaseId: id, quiet: true });
      total += price * made.length; count += made.length;
    });
    db.run('UPDATE purchases SET total = ? WHERE id = ?', total, id); setTracking(db, 'purchases', id, a);
    log(db, 'nakup', `Nákup ${a.supplier ? 'od ' + txt(a.supplier) + ' ' : ''}${C.fmtDate(date)}: ${count} ks za ${C.fmtMoney(total)} do skladu ${wh.name}`, 'purchase:' + id);
    return getPurchase(db, id);
  });
}
function getPurchase(db, id) {
  const pu = db.get('SELECT pu.*, w.name AS warehouse_name FROM purchases pu JOIN warehouses w ON w.id = pu.warehouse_id WHERE pu.id = ?', id); if (!pu) fail('Nákup neexistuje.');
  pu.items = db.all(`${ITEM_SELECT} WHERE i.purchase_id = ? ORDER BY p.name, i.size`, id);
  return pu;
}
function updatePurchase(db, id, patch) {
  const pu = db.get('SELECT * FROM purchases WHERE id = ?', id); if (!pu) fail('Nákup neexistuje.');
  db.run('UPDATE purchases SET date = ?, supplier = ?, note = ?, attachment = ?, attachment_name = ? WHERE id = ?', day(patch.date ?? pu.date, 'Datum', true), 'supplier' in patch ? txt(patch.supplier) : pu.supplier, 'note' in patch ? txt(patch.note) : pu.note,
    'attachment' in patch ? txt(patch.attachment) : pu.attachment, 'attachment_name' in patch ? txt(patch.attachment_name) : pu.attachment_name, id);
  setTracking(db, 'purchases', id, patch);
  return getPurchase(db, id);
}
function deletePurchase(db, id) {
  return db.tx(() => {
    const pu = db.get('SELECT * FROM purchases WHERE id = ?', id); if (!pu) fail('Nákup neexistuje.');
    const its = db.all('SELECT * FROM items WHERE purchase_id = ?', id);
    if (its.some(i => !['skladem', 'vystaveno'].includes(i.status) || db.get('SELECT id FROM sales WHERE item_id = ?', i.id))) fail('Některé kusy z nákupu už jsou prodané, proto nákup nejde smazat.');
    db.run('DELETE FROM items WHERE purchase_id = ?', id); db.run('DELETE FROM purchases WHERE id = ?', id);
    log(db, 'nakup', `Smazán nákup z ${C.fmtDate(pu.date)} (${its.length} ks)`); return { attachment: pu.attachment };
  });
}

// ---------- channels ----------
function listChannels(db, { all = false } = {}) { return db.all(`SELECT * FROM channels ${all ? '' : 'WHERE active = 1'} ORDER BY pos, name COLLATE NOCASE`); }
function saveChannel(db, c) {
  const name = txt(c.name); if (!name) fail('Vyplň název kanálu.');
  if (db.get('SELECT id FROM channels WHERE name = ? AND id != ?', name, Number(c.id) || 0)) fail(`Kanál ${name} už existuje.`);
  if (c.id) { const old = db.get('SELECT * FROM channels WHERE id = ?', c.id); db.run('UPDATE channels SET name = ?, active = ?, url = COALESCE(?, url), listing = ? WHERE id = ?', name, c.active === false || c.active === 0 ? 0 : 1, txt(c.url), 'listing' in c ? (c.listing ? 1 : 0) : (old ? old.listing : 1), c.id); return db.get('SELECT * FROM channels WHERE id = ?', c.id); }
  const pos = (db.get("SELECT MAX(pos) AS m FROM channels WHERE kind = 'other'")?.m ?? 99) + 1;
  return db.get('SELECT * FROM channels WHERE id = ?', db.run("INSERT INTO channels (name, kind, pos) VALUES (?, 'other', ?)", name, pos).id);
}

// a buyer typed by hand instead of a preset channel: reuse a channel of that name or make a new one ('Jiné kanály')
function typedChannel(db, a) {
  if (!a || (a.channel_id !== 'new' && !txt(a.channel_new))) return a;
  const name = txt(a.channel_new); if (!name) fail('Napiš název odběratele.');
  const ex = db.get('SELECT id, active FROM channels WHERE name = ? COLLATE NOCASE', name);
  if (ex) { if (!ex.active) db.run('UPDATE channels SET active = 1 WHERE id = ?', ex.id); return { ...a, channel_id: ex.id }; }
  return { ...a, channel_id: saveChannel(db, { name }).id };
}
// ---------- sales ----------
const SALE_SELECT = `SELECT s.*, c.name AS channel_name, w.name AS warehouse_name, w.owner AS owner,
  r.id AS return_id, r.status AS return_status, r.refund AS r_refund, r.cost_shipping AS r_cost_shipping, r.cost_fees AS r_cost_fees, r.cost_other AS r_cost_other, r.goods_state AS r_goods_state, r.applied AS r_applied,
  (SELECT file FROM product_images WHERE product_id = s.product_id ORDER BY pos, id LIMIT 1) AS image,
  (SELECT COUNT(*) FROM sale_photos WHERE sale_id = s.id) AS photo_count
  FROM sales s LEFT JOIN channels c ON c.id = s.channel_id LEFT JOIN warehouses w ON w.id = s.warehouse_id
  LEFT JOIN returns r ON r.id = (SELECT id FROM returns WHERE sale_id = s.id AND status != 'zamitnuto' ORDER BY id DESC LIMIT 1)`;
const retOf = (s) => s.return_id ? { status: s.return_status, refund: s.r_refund, cost_shipping: s.r_cost_shipping, cost_fees: s.r_cost_fees, cost_other: s.r_cost_other, goods_state: s.r_goods_state, applied: s.r_applied } : null;
const withFinance = (s) => ({ ...s, fin: C.finance(s, retOf(s)) });

function saleMoney(a) {
  const currency = C.CURRENCIES.includes(a.currency) ? a.currency : 'CZK';
  let fx = currency === 'CZK' ? 1 : Number(String(a.fx_rate ?? '').replace(',', '.'));
  if (currency !== 'CZK' && !(fx > 0)) fail(`Vyplň kurz ${currency} na Kč (tlačítko Načíst kurz ČNB ho doplní).`);
  return { currency, fx_rate: fx, price: money(a.price, 'Prodejní cena', { required: true }), fees: money(a.fees, 'Poplatky') || 0, shipping: money(a.shipping, 'Doprava') || 0 };
}
function sellItem(db, a) {
  return db.tx(() => {
    a = typedChannel(db, a);
    const it = db.get(`${ITEM_SELECT} WHERE i.id = ?`, a.item_id); if (!it) fail('Kus neexistuje.');
    if (!['skladem', 'vystaveno'].includes(it.status)) fail(`Kus už má status ${C.STATUSES[it.status]}, nejde ho prodat znovu.`);
    const wh = db.get('SELECT * FROM warehouses WHERE id = ?', it.warehouse_id);
    const m = saleMoney(a); const date = day(a.date, 'Datum prodeje') || C.isoDay();
    const ship = C.SHIP[a.ship_status] ? a.ship_status : 'ceka';
    const ch = a.channel_id ? db.get('SELECT * FROM channels WHERE id = ?', a.channel_id) : null; if (!ch) fail('Vyber platformu nebo prodejní kanál.');
    const id = db.run(`INSERT INTO sales (item_id, source, product_id, name, sku, brand, size, condition, channel_id, currency, fx_rate, price, fees, shipping, purchase_price,
      warehouse_id, wh_kind, settle, commission_pct, fees_by, date, order_no, ship_status, note, received, created_at) VALUES (?, 'app', ${qmarks(24)})`,
      it.id, it.product_id, it.name, it.sku, it.brand, it.size, it.condition, ch.id, m.currency, m.fx_rate, m.price, m.fees, m.shipping, it.purchase_price,
      wh.id, wh.kind, wh.settle, wh.commission_pct, wh.fees_by, date, txt(a.order_no), ship, txt(a.note), a.received === true || a.received === 1 ? 1 : 0, now()).id;
    db.run('UPDATE items SET status = ?, updated_at = ? WHERE id = ?', C.SHIP_TO_STATUS[ship], now(), it.id);
    const plan = planAfterSale(db, it, ch.id, id);
    setTracking(db, 'sales', id, a); setPaidTo(db, id, a);
    const sale = getSale(db, id); sale.plan = plan;
    log(db, 'prodej', `Prodáno: ${it.name} (${it.sku}) vel. ${it.size} na ${ch.name} za ${C.fmtMoney(m.price, m.currency)}`, 'item:' + it.id);
    if (wh.kind === 'external') {
      const s = getSettings(db);
      if (s.notifyExternalSale) notice(`Prodáno ze skladu ${wh.name}`, `${it.name} vel. ${it.size}: vyzvedni zboží nebo ho nech odeslat a vyplať vlastníkovi ${C.fmtMoney(sale.fin.payout)}.`, { page: 'sales', sale: id });
    }
    return sale;
  });
}
// a sale of goods that are not in the app (Instagram, in person…)
function addManualSale(db, a) {
  const m = saleMoney(a); const date = day(a.date, 'Datum prodeje', true);
  const name = txt(a.name); if (!name) fail('Vyplň název produktu.');
  a = typedChannel(db, a);
  const ch = a.channel_id ? db.get('SELECT * FROM channels WHERE id = ?', a.channel_id) : null; if (!ch) fail('Vyber platformu nebo prodejní kanál.');
  const p = productBySku(db, a.sku);
  const id = db.run(`INSERT INTO sales (source, product_id, name, sku, brand, size, condition, channel_id, currency, fx_rate, price, fees, shipping, purchase_price, wh_kind, date, order_no, ship_status, note, received, created_at)
    VALUES ('manual', ${qmarks(20)})`, p?.id, name, cleanSku(a.sku), txt(a.brand), txt(a.size), a.condition ? C.normCondition(a.condition) : null, ch.id, m.currency, m.fx_rate, m.price, m.fees, m.shipping,
    money(a.purchase_price, 'Nákupní cena'), 'own', date, txt(a.order_no), C.SHIP[a.ship_status] ? a.ship_status : 'doruceno', txt(a.note), a.received === false || a.received === 0 ? 0 : 1, now()).id;
  setTracking(db, 'sales', id, a); setPaidTo(db, id, a);
  log(db, 'prodej', `Prodej mimo sklad: ${name} na ${ch.name} za ${C.fmtMoney(m.price, m.currency)}`, 'sale:' + id);
  return getSale(db, id);
}
function getSale(db, id) {
  const s = db.get(`${SALE_SELECT} WHERE s.id = ?`, id); if (!s) fail('Prodej neexistuje.');
  const out = withFinance(s);
  out.returns = db.all('SELECT * FROM returns WHERE sale_id = ? ORDER BY id DESC', id);
  out.photos = db.all('SELECT * FROM sale_photos WHERE sale_id = ? ORDER BY id', id);
  return out;
}
function updateSale(db, id, patch) {
  return db.tx(() => {
    patch = typedChannel(db, patch);
    const s = db.get('SELECT * FROM sales WHERE id = ?', id); if (!s) fail('Prodej neexistuje.');
    const m = saleMoney({ currency: patch.currency ?? s.currency, fx_rate: patch.fx_rate ?? s.fx_rate, price: patch.price ?? s.price, fees: patch.fees ?? s.fees, shipping: patch.shipping ?? s.shipping });
    const ship = C.SHIP[patch.ship_status] ? patch.ship_status : s.ship_status;
    const ch = patch.channel_id ? Number(patch.channel_id) : s.channel_id;
    const purchase = s.source === 'app' ? s.purchase_price : ('purchase_price' in patch ? money(patch.purchase_price, 'Nákupní cena') : s.purchase_price);
    const g = (k) => k in patch ? txt(patch[k]) : s[k];
    const received = 'received' in patch ? (patch.received === true || patch.received === 1 ? 1 : patch.received === false || patch.received === 0 ? 0 : null) : s.received;
    if ('packed' in patch) db.run('UPDATE sales SET packed = ? WHERE id = ?', patch.packed === true || patch.packed === 1 || patch.packed === 'on' ? 1 : 0, id);
    db.run(`UPDATE sales SET channel_id=?, currency=?, fx_rate=?, price=?, fees=?, shipping=?, purchase_price=?, date=?, order_no=?, ship_status=?, note=?, received=?,
      name=?, sku=?, brand=?, size=? WHERE id=?`, ch, m.currency, m.fx_rate, m.price, m.fees, m.shipping, purchase, day(patch.date ?? s.date, 'Datum prodeje', true), g('order_no'), ship, g('note'), received,
      s.source === 'app' ? s.name : (g('name') || s.name), s.source === 'app' ? s.sku : g('sku'), s.source === 'app' ? s.brand : g('brand'), s.source === 'app' ? s.size : g('size'), id);
    if (s.item_id && ship !== s.ship_status) {
      const it = db.get('SELECT status FROM items WHERE id = ?', s.item_id);
      if (it && ['prodano', 'odeslano', 'dokonceno'].includes(it.status)) db.run('UPDATE items SET status = ?, updated_at = ? WHERE id = ?', C.SHIP_TO_STATUS[ship], now(), s.item_id);
    }
    setTracking(db, 'sales', id, patch); setPaidTo(db, id, patch);
    log(db, 'prodej', `Upraven prodej #${id} (${s.name})`, s.item_id ? 'item:' + s.item_id : 'sale:' + id);
    return getSale(db, id);
  });
}
function setSaleShipped(db, id, shipped) {
  const s = db.get('SELECT * FROM sales WHERE id = ?', id); if (!s) fail('Prodej neexistuje.');
  const ship = shipped ? (s.ship_status === 'doruceno' ? 'doruceno' : 'odeslano') : 'ceka';
  return updateSale(db, id, { ship_status: ship });
}
// ticks a sale as packed (or not); packing is only a note for the person, it changes nothing else
function setSalePacked(db, id, packed) {
  const s = db.get('SELECT id FROM sales WHERE id = ?', id); if (!s) fail('Prodej neexistuje.');
  db.run('UPDATE sales SET packed = ? WHERE id = ?', packed ? 1 : 0, id); return { id, packed: packed ? 1 : 0 };
}
// deletes a sale completely, with its returns and photos. The piece goes back to Skladem (sold by mistake),
// or with removeItem it disappears too. A piece already brought back by a processed return stays as it is.
// Returns the photo files to delete from disk.
function deleteSale(db, id, { removeItem = false } = {}) {
  return db.tx(() => {
    const s = db.get('SELECT * FROM sales WHERE id = ?', id); if (!s) fail('Prodej neexistuje.');
    const rets = db.all('SELECT * FROM returns WHERE sale_id = ?', id); const applied = rets.some(r => r.applied);
    const files = [...db.all('SELECT file FROM sale_photos WHERE sale_id = ?', id), ...db.all(`SELECT file FROM return_photos WHERE return_id IN (${rets.map(() => '?').join(',') || 'NULL'})`, ...rets.map(r => r.id))].map(r => r.file);
    for (const r of rets) { db.run('DELETE FROM return_photos WHERE return_id = ?', r.id); db.run('DELETE FROM returns WHERE id = ?', r.id); }
    db.run('DELETE FROM sale_photos WHERE sale_id = ?', id);
    db.run('DELETE FROM sales WHERE id = ?', id);
    let itemNote = '';
    if (s.item_id && db.get('SELECT id FROM items WHERE id = ?', s.item_id)) {
      const other = db.get('SELECT id FROM sales WHERE item_id = ? LIMIT 1', s.item_id);
      if (removeItem && !other) { db.run('DELETE FROM items WHERE id = ?', s.item_id); itemNote = ', kus smazán'; }
      else if (!applied && !other) { db.run("UPDATE items SET status = 'skladem', updated_at = ? WHERE id = ? AND status IN ('prodano','odeslano','dokonceno','vraceno')", now(), s.item_id); itemNote = ', kus je zpět Skladem'; }
    }
    log(db, 'prodej', `Smazán prodej: ${s.name} (${C.fmtDate(s.date)})${rets.length ? ' i s vratkou' : ''}${itemNote}`, s.item_id && !itemNote.includes('smazán') ? 'item:' + s.item_id : null);
    return { files };
  });
}
function deleteSales(db, list, opts = {}) { const L = ids(list); if (!L.length) fail('Vyber prodeje.'); return db.tx(() => { const files = []; for (const id of L) files.push(...deleteSale(db, id, opts).files); return { count: L.length, files }; }); }
function addSalePhoto(db, saleId, file) { db.run('INSERT INTO sale_photos (sale_id, file, created_at) VALUES (?,?,?)', saleId, file, now()); return getSale(db, saleId); }
function removeSalePhoto(db, photoId) { const ph = db.get('SELECT * FROM sale_photos WHERE id = ?', photoId); if (!ph) return null; db.run('DELETE FROM sale_photos WHERE id = ?', photoId); return { file: ph.file, sale: getSale(db, ph.sale_id) }; }
function setReceived(db, list, received = true) {
  const L = ids(list); let n = 0;
  db.tx(() => { for (const id of L) n += db.run('UPDATE sales SET received = ? WHERE id = ?', received ? 1 : 0, id).changes; });
  log(db, 'prodej', `${received ? 'Přijaté' : 'Nepřijaté'} platby u ${n} prodejů`); return n;
}
function setPayoutPaid(db, list, paid = true) {
  const L = ids(list); let n = 0;
  db.tx(() => { for (const id of L) n += db.run("UPDATE sales SET payout_paid = ?, payout_paid_at = ? WHERE id = ? AND wh_kind = 'external'", paid ? 1 : 0, paid ? now() : null, id).changes; });
  log(db, 'prodej', `${paid ? 'Vyplaceno' : 'Zrušeno vyplacení'} vlastníkům u ${n} prodejů`); return n;
}
function saleWhere(f) {
  const where = [], p = [];
  if (f.from) { where.push('s.date >= ?'); p.push(f.from); } if (f.to) { where.push('s.date <= ?'); p.push(f.to); }
  if (f.warehouse_id) { where.push('s.warehouse_id = ?'); p.push(f.warehouse_id); }
  if (f.channel_id) { where.push('s.channel_id = ?'); p.push(f.channel_id); }
  if (f.brand) { where.push('s.brand = ?'); p.push(f.brand); }
  if (f.source) { where.push('s.source = ?'); p.push(f.source); }
  if (f.returned) where.push('r.id IS NOT NULL');
  if (f.unpaid) where.push("s.wh_kind = 'external' AND s.payout_paid = 0");
  if (f.unreceived) where.push('s.received = 0');
  if (f.paid_to === '__none') where.push("(s.paid_to IS NULL OR s.paid_to = '')"); else if (txt(f.paid_to)) { where.push('s.paid_to = ? COLLATE NOCASE'); p.push(txt(f.paid_to)); }
  if (txt(f.q)) { where.push('(s.name LIKE ? OR s.sku LIKE ? OR s.order_no LIKE ?)'); const q = `%${txt(f.q)}%`; p.push(q, q, q); }
  return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', p };
}
function listSales(db, f = {}) {
  const w = saleWhere(f);
  let rows = db.all(`${SALE_SELECT} ${w.sql} ORDER BY s.date DESC, s.id DESC`, ...w.p).map(withFinance);
  if (f.unpaid) rows = rows.filter(r => r.fin.payout > 0);
  return { rows, totals: saleTotals(rows) };
}
function saleTotals(rows) {
  const t = { count: rows.length, revenue: 0, profit: 0, profitCount: 0, noPurchase: 0, fees: 0, payoutDue: 0, returned: 0, revenueWithProfit: 0, receivedDue: 0, receivedDueCount: 0, roiProfit: 0, roiCost: 0 };
  for (const r of rows) {
    if (r.received === 0 && !r.fin.returned) { t.receivedDue += r.fin.revenue; t.receivedDueCount++; }
    t.revenue += r.fin.revenue; t.fees += r.fin.fees + r.fin.shipping; if (r.fin.returned) t.returned++;
    if (r.fin.profit != null) { t.profit += r.fin.profit; t.profitCount++; t.revenueWithProfit += r.fin.revenue; } else t.noPurchase++;
    // ROI: profit on the money put into the goods (own pieces with a purchase price; commission sales have no own money in them)
    if (r.fin.profit != null && r.fin.commission == null && r.fin.purchase > 0) { t.roiProfit += r.fin.profit; if (!r.fin.goodsBack) t.roiCost += r.fin.purchase; }
    if (r.wh_kind === 'external' && !r.payout_paid) t.payoutDue += r.fin.payout;
  }
  t.margin = t.revenueWithProfit > 0 ? t.profit / t.revenueWithProfit * 100 : null;
  t.roi = t.roiCost > 0 ? t.roiProfit / t.roiCost * 100 : null;
  return t;
}
// sales that a new return can be attached to
function findSalesForReturn(db, q) {
  const s = txt(q); if (!s) return [];
  const like = `%${s}%`;
  return db.all(`${SALE_SELECT} WHERE (s.order_no LIKE ? OR s.name LIKE ? OR s.sku LIKE ?) ORDER BY s.date DESC LIMIT 30`, like, like, like).map(withFinance);
}

// ---------- returns ----------
const RET_SELECT = `SELECT r.*, s.name, s.sku, s.brand, s.size, s.date AS sale_date, s.order_no, s.currency, s.fx_rate, s.price, s.fees, s.shipping, s.purchase_price,
  s.wh_kind, s.settle, s.commission_pct, s.fees_by, s.item_id, s.channel_id, s.product_id, s.warehouse_id AS sale_warehouse_id, c.name AS channel_name, w.name AS warehouse_name,
  (SELECT file FROM product_images WHERE product_id = s.product_id ORDER BY pos, id LIMIT 1) AS image
  FROM returns r JOIN sales s ON s.id = r.sale_id LEFT JOIN channels c ON c.id = s.channel_id LEFT JOIN warehouses w ON w.id = r.warehouse_id`;
const withImpact = (r) => { const s = { price: r.price, fees: r.fees, shipping: r.shipping, fx_rate: r.fx_rate, purchase_price: r.purchase_price, wh_kind: r.wh_kind, settle: r.settle, commission_pct: r.commission_pct, fees_by: r.fees_by };
  const imp = C.returnImpact(s, r); return { ...r, impact: imp.impact, impactExact: imp.exact, fin: C.finance(s, r) }; };
function returnMoney(a, old = {}) {
  const g = (k, label) => k in a ? (money(a[k], label) || 0) : (old[k] || 0);
  return { refund: g('refund', 'Vrácená částka'), cost_shipping: g('cost_shipping', 'Doprava zpět'), cost_fees: g('cost_fees', 'Nevrácené poplatky'), cost_other: g('cost_other', 'Jiné náklady') };
}
function createReturn(db, a) {
  return db.tx(() => {
    const s = db.get('SELECT * FROM sales WHERE id = ?', a.sale_id); if (!s) fail('Vyber prodej, ke kterému vratka patří.');
    if (db.get(`SELECT id FROM returns WHERE sale_id = ? AND status != 'zamitnuto'`, s.id)) fail('K tomuto prodeji už vratka existuje.');
    const reason = C.REASONS[a.reason] ? a.reason : null; if (!reason) fail('Vyber důvod vratky.');
    const status = C.RETURN_STATUSES[a.status] && a.status !== 'zamitnuto' ? a.status : 'nahlaseno';
    const m = returnMoney(a); const reported = day(a.reported_at, 'Datum nahlášení') || C.isoDay();
    const wh = Number(a.warehouse_id) || s.warehouse_id || mainWarehouse(db)?.id;
    const id = db.run(`INSERT INTO returns (sale_id, reported_at, received_at, reason, reason_note, status, status_at, refund, cost_shipping, cost_fees, cost_other, warehouse_id, note, created_at)
      VALUES (${qmarks(14)})`, s.id, reported, day(a.received_at, 'Datum přijetí'), reason, txt(a.reason_note), status, now(), m.refund, m.cost_shipping, m.cost_fees, m.cost_other, wh, txt(a.note), now()).id;
    if (s.item_id) db.run("UPDATE items SET status = 'vraceno', updated_at = ? WHERE id = ? AND status IN ('prodano','odeslano','dokonceno')", now(), s.item_id);
    setTracking(db, 'returns', id, a);
    log(db, 'vratka', `Nová vratka: ${s.name}${s.size ? ' vel. ' + s.size : ''} (${C.REASONS[reason]})`, s.item_id ? 'item:' + s.item_id : 'sale:' + s.id);
    if (a.goods_state && (status === 'zkontrolovano' || status === 'vyreseno')) updateReturn(db, id, { goods_state: a.goods_state, new_condition: a.new_condition, status });
    return getReturn(db, id);
  });
}
function getReturn(db, id) {
  const r = db.get(`${RET_SELECT} WHERE r.id = ?`, id); if (!r) fail('Vratka neexistuje.');
  const out = withImpact(r); out.photos = db.all('SELECT * FROM return_photos WHERE return_id = ? ORDER BY id', id);
  out.item = r.item_id ? db.get(`${ITEM_SELECT} WHERE i.id = ?`, r.item_id) : null;
  out.canStock = returnCanStock(r, out.item);
  return out;
}
// moves the goods back once the return is checked: ok → in stock, damaged → in stock as used/damaged box, unsellable → written off
function applyGoods(db, r) {
  const s = db.get('SELECT * FROM sales WHERE id = ?', r.sale_id);
  if (s.item_id) {
    const it = db.get('SELECT * FROM items WHERE id = ?', s.item_id);
    if (it) {
      db.run('UPDATE returns SET prev_condition = ?, prev_warehouse_id = ?, prev_status = ? WHERE id = ?', it.condition, it.warehouse_id, it.status, r.id);
      if (r.goods_state === 'unsellable') db.run("UPDATE items SET status = 'odepsano', updated_at = ? WHERE id = ?", now(), it.id);
      else {
        const to = r.warehouse_id || it.warehouse_id;
        if (to !== it.warehouse_id) db.run('INSERT INTO transfers (item_id, from_wh, to_wh, date, note, created_at) VALUES (?,?,?,?,?,?)', it.id, it.warehouse_id, to, C.isoDay(), 'Vratka', now());
        const cond = r.goods_state === 'damaged' ? C.normCondition([...C.condFlags(it.condition), 'bgrade']) : it.condition;
        db.run("UPDATE items SET status = 'skladem', warehouse_id = ?, condition = ?, updated_at = ? WHERE id = ?", to, cond, now(), it.id);
      }
    }
  }
  db.run('UPDATE returns SET applied = 1 WHERE id = ?', r.id);
  const what = r.goods_state === 'unsellable' ? 'odepsán jako neprodejný' : 'je zpět Skladem';
  log(db, 'vratka', `Vratka #${r.id} zkontrolována: ${C.GOODS[r.goods_state]}${s.item_id ? `, kus ${what}` : ''}`, s.item_id ? 'item:' + s.item_id : 'sale:' + s.id);
}
// can the returned goods still be put into a warehouse? (not rejected; no piece yet — e.g. imported — or the piece not processed yet)
const returnCanStock = (r, it) => r.status !== 'zamitnuto' && (!it ? !(r.applied && r.goods_state === 'unsellable') : !r.applied && !['skladem', 'vystaveno'].includes(it.status));
// putting a return into a warehouse in one step: checked as OK (or damaged → B-grade), the piece back in stock;
// a return without a piece in the app (imported from the sales sheet) gets a new piece made from the sale
function returnToStock(db, id, { warehouse_id, goods_state = 'ok', purchase_price, condition } = {}) {
  return db.tx(() => {
    const r = db.get('SELECT * FROM returns WHERE id = ?', id); if (!r) fail('Vratka neexistuje.');
    const s = db.get('SELECT * FROM sales WHERE id = ?', r.sale_id);
    const it = s.item_id ? db.get('SELECT * FROM items WHERE id = ?', s.item_id) : null;
    if (!returnCanStock(r, it)) fail(r.status === 'zamitnuto' ? 'Zamítnutou vratku nejde přesunout do skladu.' : 'Zboží z téhle vratky už je zpracované (ve skladu nebo odepsané).');
    if (!['ok', 'damaged'].includes(goods_state)) fail('Vyber, jestli je zboží v pořádku, nebo poškozené.');
    const wh = db.get('SELECT * FROM warehouses WHERE id = ?', Number(warehouse_id) || mainWarehouse(db)?.id); if (!wh) fail('Vyber sklad.');
    if (wh.archived) fail(`Sklad ${wh.name} je archivovaný.`);
    const nextStatus = C.RETURN_FLOW.indexOf(r.status) < C.RETURN_FLOW.indexOf('zkontrolovano') ? 'zkontrolovano' : r.status;
    if (it) {
      updateReturn(db, id, { goods_state, warehouse_id: wh.id, status: nextStatus, received_at: r.received_at || C.isoDay() });
      return { item_id: it.id, created: false };
    }
    // no piece: make one from the sale (same product, size, purchase price and condition)
    const p = s.product_id ? db.get('SELECT * FROM products WHERE id = ?', s.product_id) : null;
    const price = purchase_price !== undefined && purchase_price !== '' && purchase_price != null ? purchase_price : (s.purchase_price != null ? String(s.purchase_price / 100) : '');
    if (price === '') fail('U prodeje chybí nákupní cena, vyplň ji.');
    let cond = condition || s.condition || 'nove'; if (goods_state === 'damaged') cond = C.normCondition([...C.condFlags(cond), 'bgrade']);
    const [itemId] = addItems(db, { sku: p ? p.sku : s.sku, name: p ? p.name : s.name, brand: p ? p.brand : s.brand, warehouse_id: wh.id, condition: cond, note: `Z vratky #${r.id}${s.order_no ? ' (objednávka ' + s.order_no + ')' : ''}`, lines: [{ size: s.size, qty: 1, purchase_price: price }] }, { quiet: true });
    db.run('UPDATE sales SET item_id = ? WHERE id = ?', itemId, s.id);
    db.run(`UPDATE returns SET goods_state = ?, warehouse_id = ?, applied = 1, status = ?, status_at = ?, received_at = COALESCE(received_at, ?) WHERE id = ?`, goods_state, wh.id, nextStatus, now(), C.isoDay(), id);
    log(db, 'vratka', `Vratka #${r.id} (${s.name}${s.size ? ' vel. ' + s.size : ''}) přesunuta do skladu ${wh.name}${goods_state === 'damaged' ? ' jako B-grade' : ''}`, 'item:' + itemId);
    return { item_id: itemId, created: true };
  });
}
function returnsToStock(db, list, opts = {}) { const L = ids(list); if (!L.length) fail('Vyber vratky.'); return db.tx(() => { let n = 0; for (const id of L) { returnToStock(db, id, opts); n++; } return n; }); }
// returns whose goods can still go to a warehouse (for the bulk dialog)
function stockableReturns(db) {
  return db.all(`${RET_SELECT} ORDER BY r.reported_at DESC, r.id DESC`).filter(r => returnCanStock(r, r.item_id ? db.get('SELECT status FROM items WHERE id = ?', r.item_id) : null))
    .map(r => ({ id: r.id, name: r.name, sku: r.sku, size: r.size, status: r.status, reported_at: r.reported_at, order_no: r.order_no, channel_name: r.channel_name, purchase_price: r.purchase_price, has_item: !!r.item_id }));
}
// a processed return going back a step (or rejected, or another goods state): the piece leaves the warehouse again
function unapplyGoods(db, r) {
  const s = db.get('SELECT * FROM sales WHERE id = ?', r.sale_id);
  const it = s && s.item_id ? db.get('SELECT * FROM items WHERE id = ?', s.item_id) : null;
  if (it) {
    if (!['skladem', 'vystaveno', 'odepsano', 'vraceno'].includes(it.status)) fail(`Kus z vratky je mezitím ${C.STATUSES[it.status] || it.status}, vratku už nejde vrátit zpět. Nejdřív uprav ten prodej.`);
    db.run('DELETE FROM item_listings WHERE item_id = ?', it.id);
    if (r.prev_warehouse_id && r.prev_warehouse_id !== it.warehouse_id) db.run('INSERT INTO transfers (item_id, from_wh, to_wh, date, note, created_at) VALUES (?,?,?,?,?,?)', it.id, it.warehouse_id, r.prev_warehouse_id, C.isoDay(), 'Vratka vrácena o krok zpět', now());
    db.run("UPDATE items SET status = 'vraceno', condition = COALESCE(?, condition), warehouse_id = COALESCE(?, warehouse_id), updated_at = ? WHERE id = ?", r.prev_condition, r.prev_warehouse_id, now(), it.id);
  }
  db.run('UPDATE returns SET applied = 0, prev_condition = NULL, prev_warehouse_id = NULL, prev_status = NULL WHERE id = ?', r.id);
  log(db, 'vratka', `Vratka #${r.id}: zpracování zboží vráceno zpět${it ? ', kus už není Skladem (čeká na vratku)' : ''}`, it ? 'item:' + it.id : 'sale:' + r.sale_id);
}
function updateReturn(db, id, patch) {
  return db.tx(() => {
    const r = db.get('SELECT * FROM returns WHERE id = ?', id); if (!r) fail('Vratka neexistuje.');
    const n = { ...r, ...returnMoney(patch, r) };
    for (const k of ['reported_at', 'received_at']) if (k in patch) n[k] = day(patch[k], k === 'reported_at' ? 'Datum nahlášení' : 'Datum přijetí', k === 'reported_at');
    for (const k of ['reason_note', 'note']) if (k in patch) n[k] = txt(patch[k]);
    if ('reason' in patch) { if (!C.REASONS[patch.reason]) fail('Vyber důvod vratky.'); n.reason = patch.reason; }
    // going back before "checked", rejecting, or changing the goods state undoes the processing first
    const back = 'status' in patch && patch.status !== r.status && (patch.status === 'zamitnuto' || C.RETURN_FLOW.indexOf(patch.status) < C.RETURN_FLOW.indexOf('zkontrolovano'));
    const regoods = 'goods_state' in patch && (patch.goods_state || null) !== r.goods_state;
    if (r.applied && (back || regoods)) { unapplyGoods(db, r); r.applied = 0; n.applied = 0; }
    if ('warehouse_id' in patch && !r.applied) n.warehouse_id = Number(patch.warehouse_id) || r.warehouse_id;
    if (regoods) n.goods_state = C.GOODS[patch.goods_state] ? patch.goods_state : null;
    if ('new_condition' in patch && !r.applied) n.new_condition = patch.new_condition || null;
    if ('status' in patch && patch.status !== r.status) {
      if (!C.RETURN_STATUSES[patch.status]) fail('Neznámý stav vratky.');
      if ((patch.status === 'zkontrolovano' || patch.status === 'vyreseno') && !n.goods_state) fail('Nejdřív vyber, v jakém stavu zboží dorazilo.');
      if (patch.status === 'prijato' && !n.received_at) n.received_at = C.isoDay();
      n.status = patch.status; n.status_at = now();
    }
    db.run(`UPDATE returns SET reported_at=?, received_at=?, reason=?, reason_note=?, status=?, status_at=?, goods_state=?, new_condition=?, refund=?, cost_shipping=?, cost_fees=?, cost_other=?, warehouse_id=?, note=? WHERE id=?`,
      n.reported_at, n.received_at, n.reason, n.reason_note, n.status, n.status_at, n.goods_state, n.new_condition, n.refund, n.cost_shipping, n.cost_fees, n.cost_other, n.warehouse_id, n.note, id);
    setTracking(db, 'returns', id, patch);
    const s = db.get('SELECT * FROM sales WHERE id = ?', r.sale_id);
    if (n.status !== r.status) {
      log(db, 'vratka', `Vratka #${id} (${s.name}): ${C.RETURN_STATUSES[n.status]}`, s.item_id ? 'item:' + s.item_id : 'sale:' + s.id);
      if (n.status === 'zamitnuto' && s.item_id) db.run("UPDATE items SET status = ?, updated_at = ? WHERE id = ? AND status = 'vraceno'", C.SHIP_TO_STATUS[s.ship_status] || 'dokonceno', now(), s.item_id);
      if (r.status === 'zamitnuto' && n.status !== 'zamitnuto') {
        if (db.get("SELECT id FROM returns WHERE sale_id = ? AND id != ? AND status != 'zamitnuto'", s.id, id)) fail('K prodeji už je jiná otevřená vratka.');
        if (s.item_id) db.run("UPDATE items SET status = 'vraceno', updated_at = ? WHERE id = ? AND status IN ('prodano','odeslano','dokonceno')", now(), s.item_id);
      }
    }
    if (!r.applied && n.goods_state && (n.status === 'zkontrolovano' || n.status === 'vyreseno')) applyGoods(db, { ...n, id });
    return getReturn(db, id);
  });
}
function deleteReturn(db, id) {
  return db.tx(() => {
    const r = db.get('SELECT * FROM returns WHERE id = ?', id); if (!r) fail('Vratka neexistuje.');
    if (r.applied) fail('Zboží z vratky už je zpracované, vratku proto nejde smazat.');
    const s = db.get('SELECT * FROM sales WHERE id = ?', r.sale_id);
    const photos = db.all('SELECT file FROM return_photos WHERE return_id = ?', id);
    db.run('DELETE FROM returns WHERE id = ?', id);
    if (s.item_id && r.status !== 'zamitnuto') db.run("UPDATE items SET status = ?, updated_at = ? WHERE id = ? AND status = 'vraceno'", C.SHIP_TO_STATUS[s.ship_status] || 'dokonceno', now(), s.item_id);
    log(db, 'vratka', `Smazána vratka #${id} (${s.name})`); return { photos };
  });
}
function addReturnPhoto(db, returnId, file) { db.run('INSERT INTO return_photos (return_id, file) VALUES (?,?)', returnId, file); return getReturn(db, returnId); }
function removeReturnPhoto(db, photoId) { const ph = db.get('SELECT * FROM return_photos WHERE id = ?', photoId); if (!ph) return null; db.run('DELETE FROM return_photos WHERE id = ?', photoId); return { file: ph.file, ret: getReturn(db, ph.return_id) }; }
function listReturns(db, f = {}) {
  const where = [], p = [];
  if (f.status === 'otevrene') where.push(`r.status IN (${C.OPEN_RETURN.map(x => `'${x}'`).join(',')})`);
  else if (f.status) { where.push('r.status = ?'); p.push(f.status); }
  if (f.reason) { where.push('r.reason = ?'); p.push(f.reason); }
  if (f.channel_id) { where.push('s.channel_id = ?'); p.push(f.channel_id); }
  if (f.brand) { where.push('s.brand = ?'); p.push(f.brand); }
  if (f.from) { where.push('r.reported_at >= ?'); p.push(f.from); } if (f.to) { where.push('r.reported_at <= ?'); p.push(f.to); }
  if (txt(f.q)) { where.push('(s.name LIKE ? OR s.sku LIKE ? OR s.order_no LIKE ?)'); const q = `%${txt(f.q)}%`; p.push(q, q, q); }
  const stuckDays = Number(getSettings(db).returnStuckDays) || 7; const today = C.isoDay();
  const rows = db.all(`${RET_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.reported_at DESC, r.id DESC`, ...p).map(withImpact)
    .map(r => ({ ...r, stuck: C.OPEN_RETURN.includes(r.status) && C.daysBetween(r.status_at, today) >= stuckDays, canStock: returnCanStock(r, r.item_id ? db.get('SELECT status FROM items WHERE id = ?', r.item_id) : null) }));
  return { rows, stuckDays };
}
// return figures for a period (by the sale date, so the rate is "returns per sales made in that period")
function returnStats(db, { from, to } = {}) {
  const w = saleWhere({ from, to });
  const sales = db.all(`${SALE_SELECT} ${w.sql}`, ...w.p);
  const rets = db.all(`${RET_SELECT} WHERE r.status != 'zamitnuto' ${from ? 'AND s.date >= ?' : ''} ${to ? 'AND s.date <= ?' : ''}`, ...[from, to].filter(Boolean)).map(withImpact);
  const group = (key, label) => {
    const m = new Map();
    for (const s of sales) { const k = key(s); if (!m.has(k)) m.set(k, { key: k, label: label(s), sales: 0, returns: 0 }); m.get(k).sales++; }
    for (const r of rets) { const k = key(r); if (!m.has(k)) m.set(k, { key: k, label: label(r), sales: 0, returns: 0 }); m.get(k).returns++; }
    return [...m.values()].map(x => ({ ...x, rate: x.sales ? x.returns / x.sales * 100 : null })).sort((a, b) => b.returns - a.returns || b.sales - a.sales);
  };
  const reasons = Object.keys(C.REASONS).map(k => ({ key: k, label: C.REASONS[k], count: rets.filter(r => r.reason === k).length })).filter(x => x.count).sort((a, b) => b.count - a.count);
  const months = {};
  for (const r of rets) { const k = String(r.sale_date).slice(0, 7); months[k] = (months[k] || 0) + 1; }
  const all = db.all(`SELECT status FROM returns`);
  return {
    sales: sales.length, returns: rets.length, rate: sales.length ? rets.length / sales.length * 100 : null,
    costs: rets.reduce((a, r) => a + r.fin.returnCosts, 0), refunds: rets.reduce((a, r) => a + r.fin.refund, 0),
    impact: rets.reduce((a, r) => a + r.impact, 0),
    writeOffs: rets.filter(r => r.applied && r.goods_state === 'unsellable').reduce((a, r) => a + (r.purchase_price || 0), 0),
    open: all.filter(r => C.OPEN_RETURN.includes(r.status)).length,
    reasons, byChannel: group(r => r.channel_id || 0, r => r.channel_name || 'Bez kanálu'), byBrand: group(r => r.brand || '', r => r.brand || 'Bez značky'),
    byProduct: group(r => r.sku || r.name, r => r.name + (r.sku ? ` (${r.sku})` : '')).filter(x => x.returns).slice(0, 15), months,
  };
}
function stuckReturns(db) { return listReturns(db, { status: 'otevrene' }).rows.filter(r => r.stuck); }

// ---------- overview ----------
function dashboard(db, { from, to } = {}) {
  const today = C.isoDay(); const y = today.slice(0, 4);
  from = from || db.get('SELECT MIN(date) AS m FROM sales')?.m || `${y}-01-01`; to = to || today;
  const whs = listWarehouses(db);
  const stock = db.get("SELECT COUNT(*) AS n, COALESCE(SUM(purchase_price),0) AS v, SUM(status = 'vystaveno') AS listed FROM items WHERE status IN ('skladem','vystaveno')");
  const sales = listSales(db, { from, to }).rows;
  const t = saleTotals(sales);
  const monthStart = today.slice(0, 8) + '01'; const month = saleTotals(sales.filter(s => s.date >= monthStart));
  const byWh = new Map(), byCh = new Map(), top = new Map(), byMonth = {};
  for (const s of sales) {
    const wk = s.warehouse_id || 0; if (!byWh.has(wk)) byWh.set(wk, { label: s.warehouse_name || 'Mimo sklad', revenue: 0, profit: 0, count: 0 });
    const a = byWh.get(wk); a.revenue += s.fin.revenue; a.profit += s.fin.profit || 0; a.count++;
    const ck = s.channel_id || 0; if (!byCh.has(ck)) byCh.set(ck, { label: s.channel_name || 'Bez kanálu', revenue: 0, profit: 0, count: 0 });
    const b = byCh.get(ck); b.revenue += s.fin.revenue; b.profit += s.fin.profit || 0; b.count++;
    const pk = s.sku || s.name; if (!top.has(pk)) top.set(pk, { name: s.name, sku: s.sku, image: s.image, count: 0, revenue: 0, profit: 0 });
    const c = top.get(pk); if (!s.fin.returned || !s.fin.goodsBack) c.count++; c.revenue += s.fin.revenue; c.profit += s.fin.profit || 0;
    const mk = s.date.slice(0, 7); (byMonth[mk] = byMonth[mk] || { revenue: 0, profit: 0, count: 0 }); byMonth[mk].revenue += s.fin.revenue; byMonth[mk].profit += s.fin.profit || 0; byMonth[mk].count++;
  }
  const rs = returnStats(db, { from, to });
  return {
    from, to, warehouses: whs, stock: { count: stock.n, value: stock.v, listed: stock.listed || 0 },
    totals: t, month, byWarehouse: [...byWh.values()].sort((a, b) => b.revenue - a.revenue), byChannel: [...byCh.values()].sort((a, b) => b.revenue - a.revenue),
    top: [...top.values()].sort((a, b) => b.count - a.count || b.revenue - a.revenue).slice(0, 8), byMonth,
    returns: { open: rs.open, rate: rs.rate, count: rs.returns, impact: rs.impact }, unpaid: t.payoutDue,
    expenses: { total: expensesTotal(db, from, to), month: expensesTotal(db, monthStart, to) },
  };
}

// ---------- statistics ----------
const daysBetween = (a, b) => Math.round((Date.parse(b.slice(0, 10) + 'T12:00:00Z') - Date.parse(a.slice(0, 10) + 'T12:00:00Z')) / 86400000);
function sumUp(rows) {
  const t = saleTotals(rows); const sold = rows.filter(r => !(r.fin.returned && r.fin.goodsBack)).length;
  const days = rows.map(r => r.days).filter(d => d != null && d >= 0).sort((a, b) => a - b);
  return { count: rows.length, sold, revenue: t.revenue, profit: t.profit, margin: t.margin, roi: t.roi, roiProfit: t.roiProfit, roiCost: t.roiCost, fees: t.fees, returned: t.returned, noPurchase: t.noPurchase,
    returnRate: rows.length ? t.returned / rows.length * 100 : 0, avgPrice: rows.length ? Math.round(t.revenue / rows.length) : 0,
    avgProfit: t.profitCount ? Math.round(t.profit / t.profitCount) : null,
    avgDays: days.length ? Math.round(days.reduce((a, b) => a + b, 0) / days.length) : null, medianDays: days.length ? days[Math.floor(days.length / 2)] : null, daysSamples: days.length };
}
function groupSales(rows, keyOf, labelOf) {
  const m = new Map();
  for (const r of rows) { const k = keyOf(r); if (!m.has(k)) m.set(k, { key: k, label: labelOf(r, k), rows: [] }); m.get(k).rows.push(r); }
  return [...m.values()].map(g => ({ key: g.key, label: g.label, ...sumUp(g.rows) })).sort((a, b) => b.revenue - a.revenue || b.count - a.count);
}
// granularity: days up to ~2 months, weeks up to ~6 months, otherwise months
function seriesOf(rows, from, to) {
  const span = daysBetween(from, to); const unit = span <= 62 ? 'day' : span <= 190 ? 'week' : 'month';
  const keyOf = (d) => { if (unit === 'day') return d; if (unit === 'month') return d.slice(0, 7); const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
  const keys = []; const cur = new Date(from + 'T12:00:00Z'); const end = new Date(to + 'T12:00:00Z');
  while (cur <= end) { const k = keyOf(cur.toISOString().slice(0, 10)); if (keys[keys.length - 1] !== k) keys.push(k); cur.setUTCDate(cur.getUTCDate() + 1); }
  const b = Object.fromEntries(keys.map(k => [k, { key: k, revenue: 0, profit: 0, count: 0 }]));
  for (const r of rows) { const x = b[keyOf(r.date)]; if (x) { x.revenue += r.fin.revenue; x.profit += r.fin.profit || 0; x.count++; } }
  return { unit, points: keys.map(k => b[k]) };
}
function stats(db, { from, to } = {}) {
  const today = C.isoDay();
  from = from || db.get('SELECT MIN(date) AS m FROM sales').m || today.slice(0, 4) + '-01-01'; to = to || today; if (to > today) to = today;
  // when each sold piece was bought: the piece's purchase date, else its purchase document
  const bought = new Map(db.all('SELECT i.id, COALESCE(i.bought_at, pu.date) AS d FROM items i LEFT JOIN purchases pu ON pu.id = i.purchase_id').map(r => [r.id, r.d]));
  const prep = (rows) => rows.map(r => { const b = r.item_id ? bought.get(r.item_id) : null; return { ...r, days: b ? daysBetween(b, r.date) : null }; });
  const rows = prep(listSales(db, { from, to }).rows);
  // the same number of days just before, for comparison
  const len = daysBetween(from, to) + 1; const pTo = C.isoDay(new Date(Date.parse(from + 'T12:00:00Z') - 86400000)); const pFrom = C.isoDay(new Date(Date.parse(pTo + 'T12:00:00Z') - (len - 1) * 86400000));
  const prevRows = prep(listSales(db, { from: pFrom, to: pTo }).rows);
  const totals = sumUp(rows), prev = sumUp(prevRows);
  totals.expenses = expensesTotal(db, from, to); totals.net = totals.profit - totals.expenses;
  prev.expenses = expensesTotal(db, pFrom, pTo); prev.net = prev.profit - prev.expenses;
  // ROI after expenses: what the goods and the running costs (boxes, tape, toner…) earned together
  const roiNet = (x) => x.roiCost + x.expenses > 0 ? (x.roiProfit - x.expenses) / (x.roiCost + x.expenses) * 100 : null;
  totals.roiNet = roiNet(totals); prev.roiNet = roiNet(prev);
  const by = {
    channel: groupSales(rows, r => r.channel_id || 0, r => r.channel_name || 'Bez platformy'),
    brand: groupSales(rows, r => (r.brand || '').toLowerCase() || '-', r => r.brand || 'Bez značky'),
    product: groupSales(rows, r => (r.sku || r.name || '').toUpperCase(), r => r.name + (r.sku ? ` · ${r.sku}` : '')).slice(0, 100),
    size: groupSales(rows, r => String(r.size || '–'), r => String(r.size || '–')).sort((a, b) => C.sizeKey(a.label) - C.sizeKey(b.label)),
    condition: groupSales(rows, r => C.normCondition(r.condition || 'nove'), r => C.condLabel(r.condition || 'nove')),
    warehouse: groupSales(rows, r => r.warehouse_id || 0, r => r.warehouse_name || 'Mimo sklad'),
    paidTo: groupSales(rows, r => (r.paid_to || '').toLowerCase(), r => r.paid_to || 'Nezadáno'),
  };
  // stock: how long pieces have been lying there (purchase date, else when they were added)
  const stock = db.all(`SELECT i.id, i.size, i.purchase_price, i.condition, COALESCE(i.bought_at, pu.date, substr(i.created_at, 1, 10)) AS since, i.bought_at IS NOT NULL OR pu.date IS NOT NULL AS exact,
      p.name, p.brand, p.sku, (SELECT file FROM product_images WHERE product_id = p.id ORDER BY pos, id LIMIT 1) AS image
    FROM items i JOIN products p ON p.id = i.product_id LEFT JOIN purchases pu ON pu.id = i.purchase_id WHERE i.status IN ('skladem','vystaveno')`)
    .map(r => ({ ...r, age: daysBetween(r.since, today) }));
  const buckets = [['do 30 dní', 0, 30], ['31–90 dní', 31, 90], ['91–180 dní', 91, 180], ['přes 180 dní', 181, Infinity]].map(([label, a, b]) => {
    const x = stock.filter(r => r.age >= a && r.age <= b); return { label, count: x.length, value: x.reduce((s, r) => s + r.purchase_price, 0) }; });
  const bb = new Map(); for (const r of stock) { const k = (r.brand || 'Bez značky').toLowerCase(); if (!bb.has(k)) bb.set(k, { label: r.brand || 'Bez značky', count: 0, value: 0 }); const x = bb.get(k); x.count++; x.value += r.purchase_price; }
  const sz = new Map(); for (const r of stock) { const k = String(r.size); sz.set(k, (sz.get(k) || 0) + 1); }
  return {
    from, to, prevFrom: pFrom, prevTo: pTo, totals, prev, series: seriesOf(rows, from, to), by,
    stock: { count: stock.length, value: stock.reduce((s, r) => s + r.purchase_price, 0), exact: stock.filter(r => r.exact).length, buckets,
      byBrand: [...bb.values()].sort((a, b) => b.value - a.value), bySize: C.sortSizes([...sz.keys()]).map(k => ({ label: k, count: sz.get(k) })),
      oldest: stock.sort((a, b) => b.age - a.age).slice(0, 15) },
  };
}

// ---------- running costs ----------
const EXPENSE_CATEGORIES = ['Krabice', 'Lepicí pásky', 'Papír a výplň', 'Toner a tisk', 'Štítky a etikety', 'Doprava a poštovné', 'Poplatky a předplatné', 'Jiné'];
const withCzk = (e) => ({ ...e, czk: C.toCzk(e.amount, e.fx_rate) });
function expenseCategories(db) {
  const used = db.all('SELECT DISTINCT category AS c FROM expenses ORDER BY c COLLATE NOCASE').map(r => r.c);
  return [...new Set([...EXPENSE_CATEGORIES, ...used])];
}
function listExpenses(db, f = {}) {
  const where = [], p = [];
  if (f.from) { where.push('date >= ?'); p.push(f.from); } if (f.to) { where.push('date <= ?'); p.push(f.to); }
  if (f.category) { where.push('category = ?'); p.push(f.category); }
  if (txt(f.q)) { where.push('(description LIKE ? OR supplier LIKE ? OR note LIKE ?)'); const q = `%${txt(f.q)}%`; p.push(q, q, q); }
  const rows = db.all(`SELECT * FROM expenses ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY date DESC, id DESC`, ...p).map(withCzk);
  const byCat = new Map(); const byMonth = {};
  for (const e of rows) { byCat.set(e.category, (byCat.get(e.category) || 0) + e.czk); const m = e.date.slice(0, 7); byMonth[m] = (byMonth[m] || 0) + e.czk; }
  return { rows, total: rows.reduce((a, e) => a + e.czk, 0), byCategory: [...byCat].map(([label, total]) => ({ label, total })).sort((a, b) => b.total - a.total), byMonth };
}
function saveExpense(db, e) {
  const date = day(e.date, 'Datum', true); const category = txt(e.category); if (!category) fail('Vyber nebo napiš kategorii.');
  const currency = C.CURRENCIES.includes(e.currency) ? e.currency : 'CZK';
  const fx = currency === 'CZK' ? 1 : Number(String(e.fx_rate ?? '').replace(',', '.'));
  if (currency !== 'CZK' && !(fx > 0)) fail(`Vyplň kurz ${currency} na Kč (tlačítko ČNB ho doplní).`);
  const amount = money(e.amount, 'Částka', { required: true }); if (amount === 0) fail('Částka nemůže být nula.');
  const vals = [date, category, txt(e.description), txt(e.supplier), currency, fx, amount, txt(e.attachment), txt(e.attachment_name), txt(e.note)];
  if (e.id) {
    const old = db.get('SELECT * FROM expenses WHERE id = ?', e.id); if (!old) fail('Náklad neexistuje.');
    db.run('UPDATE expenses SET date=?, category=?, description=?, supplier=?, currency=?, fx_rate=?, amount=?, attachment=?, attachment_name=?, note=? WHERE id=?', ...vals, e.id);
    log(db, 'naklad', `Upraven náklad: ${category}${e.description ? ' – ' + txt(e.description) : ''} ${C.fmtMoney(amount, currency)}`); return withCzk(db.get('SELECT * FROM expenses WHERE id = ?', e.id));
  }
  const id = db.run(`INSERT INTO expenses (date, category, description, supplier, currency, fx_rate, amount, attachment, attachment_name, note, created_at) VALUES (${qmarks(11)})`, ...vals, now()).id;
  log(db, 'naklad', `Nový náklad: ${category}${e.description ? ' – ' + txt(e.description) : ''} ${C.fmtMoney(amount, currency)}`);
  return withCzk(db.get('SELECT * FROM expenses WHERE id = ?', id));
}
function deleteExpense(db, id) {
  const e = db.get('SELECT * FROM expenses WHERE id = ?', id); if (!e) fail('Náklad neexistuje.');
  db.run('DELETE FROM expenses WHERE id = ?', id); log(db, 'naklad', `Smazán náklad: ${e.category} ${C.fmtMoney(e.amount, e.currency)} (${C.fmtDate(e.date)})`);
  return { attachment: e.attachment };
}
const expensesTotal = (db, from, to) => db.all('SELECT amount, fx_rate FROM expenses WHERE date >= ? AND date <= ?', from || '0000', to || '9999').reduce((a, e) => a + C.toCzk(e.amount, e.fx_rate), 0);

// ---------- activity log ----------
const LOG_KINDS = { katalog: 'Katalog', kalendar: 'Kalendář', naklad: 'Náklad', sklad: 'Sklad', presun: 'Přesun', nakup: 'Nákup', prodej: 'Prodej', vratka: 'Vratka', produkt: 'Produkt', zaloha: 'Záloha', chyba: 'Chyba', aplikace: 'Aplikace' };
function listActivity(db, { kind, q, limit = 300 } = {}) {
  const where = [], p = [];
  if (kind) { where.push('kind = ?'); p.push(kind); }
  if (txt(q)) { where.push('text LIKE ?'); p.push(`%${txt(q)}%`); }
  return db.all(`SELECT * FROM activity ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY at DESC, id DESC LIMIT ?`, ...p, Math.min(2000, Number(limit) || 300));
}
function addLog(db, kind, text, ref) { log(db, LOG_KINDS[kind] ? kind : 'aplikace', String(text).slice(0, 1000), ref); return true; }

// ---------- import history ----------
function listImportBatches(db) {
  return db.all(`SELECT b.*, w.name AS warehouse_name,
    (SELECT COUNT(*) FROM items WHERE batch_id = b.id) AS items_now, (SELECT COUNT(*) FROM sales WHERE batch_id = b.id) AS sales_now
    FROM import_batches b LEFT JOIN warehouses w ON w.id = b.warehouse_id ORDER BY b.id DESC LIMIT 100`);
}
// takes a whole import back; not when pieces from it were sold or returned in the meantime
function undoImport(db, id) {
  return db.tx(() => {
    const b = db.get('SELECT * FROM import_batches WHERE id = ?', id); if (!b) fail('Import neexistuje.'); if (b.undone_at) fail('Tenhle import už je vrácený.');
    if (b.kind === 'inventory') {
      const busy = db.get(`SELECT COUNT(*) AS n FROM items i WHERE i.batch_id = ? AND (i.status NOT IN ('skladem','vystaveno') OR EXISTS (SELECT 1 FROM sales s WHERE s.item_id = i.id))`, id).n;
      if (busy) fail(`${busy} ks z tohoto importu už je prodaných nebo vrácených, proto import nejde vrátit celý. Smaž zbylé kusy ručně ve Skladu.`);
      const n = db.run('DELETE FROM items WHERE batch_id = ?', id).changes;
      log(db, 'sklad', `Vrácen import zboží #${id}: smazáno ${n} ks`);
    } else {
      const n = db.run('DELETE FROM sales WHERE batch_id = ?', id).changes;
      log(db, 'prodej', `Vrácen import prodejů #${id}: smazáno ${n} prodejů`);
    }
    db.run('UPDATE import_batches SET undone_at = ? WHERE id = ?', now(), id); return true;
  });
}

// ---------- exchange rates (ČNB) ----------
function cachedRate(db, currency, date) { return db.get('SELECT rate FROM fx_rates WHERE currency = ? AND date = ?', currency, date)?.rate ?? null; }
function saveRates(db, date, rates) { db.tx(() => { for (const [c, r] of Object.entries(rates)) db.run('INSERT OR REPLACE INTO fx_rates (currency, date, rate) VALUES (?,?,?)', c, date, r); }); }

module.exports = {
  UserError, drainNotices, _seed, getSettings, setSettings,
  listWarehouses, saveWarehouse, archiveWarehouse, deleteWarehouse, warehouseTransfers,
  productsMissingImages, imageStats, markImageMiss,
  findProducts, productBySku, getProduct, saveProduct, addProductImage, isShoeProduct, setProductImageFile, mainImages, removeProductImage, moveProductImageFirst,
  listItems, getItem, filterOptions, addItems, updateItem, setItemsStatus, moveItems, deleteItems,
  listReminders, saveReminder, copyReminderMonths, setReminderDone, deleteReminder, dueReminders, markRemindersNotified, reminderBadge,
  missingListings, listPlatformSkus, skusToCheck, recordSkuCheck, addPlatformSku, setPlatformSku, markSkusRequested, skuBadge,
  orderSaleCandidates, linkOrderToSale, autoLinkOrders, ignoreOrder,
  returnToStock, returnsToStock, stockableReturns,
  storePlatformOrders, recordPlatformOrder, markListedVia, itemForListing,
  pairListing, pairCandidates, listAliases, removeAlias, toggleGroupListing,
  applyPlatformSync, platformSyncReport, platformSyncReports, unmarkGone, stockForMatching,
  planAfterSale, listListingTasks, setListingTask, listingTaskBadge, listingChannels, setItemListings, bulkListings, setItemsFields, receiveItem, setSalesPaidTo, payees,
  listPurchases, savePurchase, getPurchase, updatePurchase, deletePurchase,
  listChannels, saveChannel,
  sellItem, addManualSale, getSale, updateSale, setSaleShipped, setSalePacked, deleteSale, deleteSales, addSalePhoto, removeSalePhoto, setPayoutPaid, setReceived, listSales, findSalesForReturn, guessBrand, cleanSku, ensureProduct,
  createReturn, getReturn, updateReturn, deleteReturn, addReturnPhoto, removeReturnPhoto, listReturns, returnStats, stuckReturns,
  expenseCategories, listExpenses, saveExpense, deleteExpense, EXPENSE_CATEGORIES,
  stats, dashboard, listActivity, addLog, LOG_KINDS, cachedRate, saveRates, listImportBatches, undoImport,
};
Object.assign(module.exports, require('./personal'));
