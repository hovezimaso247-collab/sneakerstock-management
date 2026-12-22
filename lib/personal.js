// Private orders, investments and shipping labels: data functions (called through the same service bridge).
'use strict';
const C = require('./calc');
const INV = require('./invest');

const now = () => new Date().toISOString();
const txt = (v) => { const s = String(v ?? '').trim(); return s || null; };
const fail = (m) => { const e = new Error(m); e.user = true; throw e; };
const day = (v, label, req) => { const s = txt(v); if (!s) { if (req) fail(`Vyplň ${label}.`); return null; } if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) fail(`${label}: neplatné datum.`); return s; };
const num = (v, label, { req = false, min = null } = {}) => { const s = String(v ?? '').replace(/\s/g, '').replace(',', '.'); if (!s) { if (req) fail(`Vyplň ${label}.`); return null; } const n = Number(s); if (!isFinite(n)) fail(`${label}: zadej číslo.`); if (min != null && n < min) fail(`${label}: musí být aspoň ${min}.`); return n; };

// ---------- private orders ----------
const ORDER_STATUS = { objednano: 'Objednáno', odeslano: 'Odesláno', na_ceste: 'Na cestě', vydejni: 'Čeká na výdejně', doruceno: 'Doručeno', vraceno: 'Vráceno', zruseno: 'Zrušeno' };
const ORDER_OPEN = ['objednano', 'odeslano', 'na_ceste', 'vydejni'];
function listPrivateOrders(db, { status, q } = {}) {
  let rows = db.all('SELECT * FROM private_orders ORDER BY CASE WHEN status IN (\'objednano\',\'odeslano\',\'na_ceste\',\'vydejni\') THEN 0 ELSE 1 END, date DESC, id DESC');
  if (status === 'open') rows = rows.filter(r => ORDER_OPEN.includes(r.status)); else if (status) rows = rows.filter(r => r.status === status);
  const n = String(q || '').toLowerCase().trim(); if (n) rows = rows.filter(r => [r.item, r.shop, r.order_no, r.tracking_no, r.note].join(' ').toLowerCase().includes(n));
  const all = db.all('SELECT status, price, currency FROM private_orders');
  return { rows, open: all.filter(r => ORDER_OPEN.includes(r.status)).length, onWay: all.filter(r => ['odeslano', 'na_ceste', 'vydejni'].includes(r.status)).length,
    spentOpen: all.filter(r => ORDER_OPEN.includes(r.status) && r.currency === 'CZK').reduce((s, r) => s + (r.price || 0), 0) };
}
function savePrivateOrder(db, a) {
  const item = txt(a.item); if (!item) fail('Napiš, co jsi objednal.');
  const status = ORDER_STATUS[a.status] ? a.status : 'objednano';
  const price = a.price === '' || a.price == null ? null : Math.round(num(a.price, 'Cena', { min: 0 }) * 100);
  const currency = C.CURRENCIES.includes(a.currency) ? a.currency : 'CZK';
  const no = txt(a.tracking_no); const carrier = no ? (C.CARRIERS[a.carrier] ? a.carrier : 'auto') : null;
  const v = [day(a.date, 'Datum objednávky', true), txt(a.shop), item, price, currency, status, day(a.eta, 'Doručení do'), no ? no.replace(/\s+/g, '') : null, carrier, txt(a.url), txt(a.order_no), txt(a.note)];
  if (a.id) { db.run('UPDATE private_orders SET date=?, shop=?, item=?, price=?, currency=?, status=?, eta=?, tracking_no=?, carrier=?, url=?, order_no=?, note=?, updated_at=? WHERE id=?', ...v, now(), a.id); return a.id; }
  return db.run('INSERT INTO private_orders (date, shop, item, price, currency, status, eta, tracking_no, carrier, url, order_no, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)', ...v, now(), now()).id;
}
const setPrivateOrderStatus = (db, id, status) => { if (!ORDER_STATUS[status]) fail('Neznámý stav.'); db.run('UPDATE private_orders SET status = ?, updated_at = ? WHERE id = ?', status, now(), id); return true; };
const deletePrivateOrder = (db, id) => { db.run('DELETE FROM private_orders WHERE id = ?', id); return true; };
const privateOrderBadge = (db) => db.get("SELECT COUNT(*) AS n FROM private_orders WHERE status IN ('odeslano','na_ceste','vydejni') AND eta IS NOT NULL AND eta <= ?", C.isoDay()).n;

// ---------- investments ----------
const KINDS = { etf: 'ETF', crypto: 'Krypto' };
function saveAsset(db, a) {
  const name = txt(a.name); if (!name) fail('Napiš název (např. Vanguard FTSE All-World, Bitcoin).');
  const kind = KINDS[a.kind] ? a.kind : 'etf'; const symbol = txt(a.symbol) ? txt(a.symbol).toUpperCase() : null;
  const currency = txt(a.currency) ? txt(a.currency).toUpperCase() : 'EUR';
  const manual = a.manual_price === '' || a.manual_price == null ? null : num(a.manual_price, 'Ruční cena', { min: 0 });
  if (a.id) { db.run('UPDATE inv_assets SET kind=?, name=?, symbol=?, currency=?, manual_price=?, note=? WHERE id=?', kind, name, symbol, currency, manual, txt(a.note), a.id); return a.id; }
  return db.run('INSERT INTO inv_assets (kind, name, symbol, currency, manual_price, note, created_at) VALUES (?,?,?,?,?,?,?)', kind, name, symbol, currency, manual, txt(a.note), now()).id;
}
const deleteAsset = (db, id) => { db.run('DELETE FROM inv_assets WHERE id = ?', id); return true; };
function saveInvTx(db, a) {
  const asset = db.get('SELECT * FROM inv_assets WHERE id = ?', a.asset_id); if (!asset) fail('Vyber investici.');
  const type = a.type === 'sell' ? 'sell' : 'buy';
  const qty = num(a.qty, 'Množství', { req: true, min: 0 }); if (!(qty > 0)) fail('Množství musí být větší než 0.');
  const price = num(a.price, 'Cena za kus', { req: true, min: 0 }); const fees = num(a.fees, 'Poplatky', { min: 0 }) || 0;
  const fx = asset.currency === 'CZK' ? 1 : num(a.fx_rate, 'Kurz', { min: 0 });
  const date = day(a.date, 'Datum', true);
  if (type === 'sell') { const held = db.all('SELECT type, qty FROM inv_tx WHERE asset_id = ? AND id != ?', asset.id, a.id || 0).reduce((s, x) => s + (x.type === 'sell' ? -x.qty : x.qty), 0); if (qty > held + 1e-9) fail(`Prodáváš ${qty}, ale držíš jen ${+held.toFixed(8)}.`); }
  const v = [asset.id, date, type, qty, price, fees, fx || null, txt(a.note)];
  if (a.id) { db.run('UPDATE inv_tx SET asset_id=?, date=?, type=?, qty=?, price=?, fees=?, fx_rate=?, note=? WHERE id=?', ...v, a.id); return a.id; }
  return db.run('INSERT INTO inv_tx (asset_id, date, type, qty, price, fees, fx_rate, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)', ...v, now()).id;
}
const deleteInvTx = (db, id) => { db.run('DELETE FROM inv_tx WHERE id = ?', id); return true; };
function storePrices(db, assetId, parsed) {
  const a = db.get('SELECT t212_ticker, t212_at FROM inv_assets WHERE id = ?', assetId);
  db.tx(() => { for (const p of parsed.points) db.run('INSERT OR REPLACE INTO inv_prices (asset_id, date, close) VALUES (?,?,?)', assetId, p.date, p.close);
    // an asset linked to Trading 212 keeps the broker's current price; Yahoo only gives it the history
    if (!(a && a.t212_ticker && a.t212_at)) db.run('UPDATE inv_assets SET price = ?, price_at = ?, currency = COALESCE(?, currency) WHERE id = ?', parsed.price, now(), parsed.currency, assetId); });
}
// positions from Trading 212: [{ ticker, name, isin, currency, qty, avg, price, value, cost, wallet, createdAt }]
// links them to assets (by ticker, then by name), creates missing ones, and — for a new asset without any purchase — one opening purchase
function storeT212(db, positions, { fxFor } = {}) {
  const out = { updated: 0, created: 0, opened: 0 };
  db.tx(() => {
    for (const p of positions) {
      let a = db.get('SELECT * FROM inv_assets WHERE t212_ticker = ?', p.ticker) || db.get('SELECT * FROM inv_assets WHERE t212_ticker IS NULL AND name = ? COLLATE NOCASE', p.name);
      if (!a) { const id = db.run("INSERT INTO inv_assets (kind, name, symbol, currency, note, created_at) VALUES ('etf',?,?,?,?,?)", p.name, null, p.currency || 'EUR', 'z Trading 212', now()).id; a = db.get('SELECT * FROM inv_assets WHERE id = ?', id); out.created++; }
      db.run('UPDATE inv_assets SET t212_ticker = ?, t212_qty = ?, t212_avg = ?, t212_price = ?, t212_value = ?, t212_cost = ?, t212_wallet = ?, t212_at = ?, price = ?, price_at = ?, currency = COALESCE(?, currency) WHERE id = ?',
        p.ticker, p.qty, p.avg, p.price, p.value, p.cost, p.wallet || null, now(), p.price, now(), p.currency || null, a.id);
      if (!db.get('SELECT 1 FROM inv_tx WHERE asset_id = ?', a.id) && p.qty > 0 && p.avg > 0) {
        const date = (p.createdAt || '').slice(0, 10) || C.isoDay(); const fx = (p.currency || a.currency) === 'CZK' ? 1 : (fxFor ? fxFor(p.currency || a.currency, date) : null);
        db.run("INSERT INTO inv_tx (asset_id, date, type, qty, price, fees, fx_rate, note, created_at) VALUES (?,?,'buy',?,?,0,?,?,?)", a.id, date, p.qty, p.avg, fx, 'počáteční stav z Trading 212 (průměrná cena)', now()); out.opened++;
      }
      out.updated++;
    }
  });
  return out;
}
// one asset in detail: the position as the portfolio counts it, its trades, and what Trading 212 says
function assetDetail(db, id) {
  const P = investments(db); const a = P.rows.find(r => r.id === id); if (!a) fail('Investice neexistuje.');
  const txs = P.txs.filter(t => t.asset_id === id);
  const prices = db.all('SELECT date, close FROM inv_prices WHERE asset_id = ? ORDER BY date', id);
  return { asset: a, txs, prices, value: a.qty * (a.price || 0), returnAbs: a.avg != null && a.price != null ? (a.price - a.avg) * a.qty : null, returnPct: a.avg ? (a.price - a.avg) / a.avg * 100 : null };
}
function storeFx(db, currency, parsed) { db.tx(() => { for (const p of parsed.points) db.run('INSERT OR REPLACE INTO inv_fx (currency, date, close) VALUES (?,?,?)', currency, p.date, p.close); if (parsed.price) db.run('INSERT OR REPLACE INTO inv_fx (currency, date, close) VALUES (?,?,?)', currency, C.isoDay(), parsed.price); }); }
function investments(db) {
  const assets = db.all('SELECT * FROM inv_assets ORDER BY kind, name COLLATE NOCASE');
  const txs = db.all('SELECT t.*, a.name AS asset_name, a.kind, a.currency FROM inv_tx t JOIN inv_assets a ON a.id = t.asset_id ORDER BY t.date DESC, t.id DESC');
  const prices = {}; for (const r of db.all('SELECT * FROM inv_prices ORDER BY date')) (prices[r.asset_id] = prices[r.asset_id] || []).push({ date: r.date, close: r.close });
  const fx = {}; for (const r of db.all('SELECT * FROM inv_fx ORDER BY date')) (fx[r.currency] = fx[r.currency] || []).push({ date: r.date, close: r.close });
  // today's rate: Yahoo if loaded, otherwise the ČNB rate stored for sales
  const fxNow = {}; for (const a of assets) if (a.currency !== 'CZK' && !(fx[a.currency] || []).length) { const r = db.get('SELECT rate FROM fx_rates WHERE currency = ? ORDER BY date DESC LIMIT 1', a.currency); if (r) fxNow[a.currency] = r.rate; }
  const p = INV.portfolio({ assets, txs: [...txs].reverse(), prices, fx, fxNow, today: C.isoDay() });
  return { ...p, txs, missingFx: [...new Set(assets.filter(a => a.currency !== 'CZK' && !(fx[a.currency] || []).length && !fxNow[a.currency]).map(a => a.currency))] };
}

// ---------- shipping labels ----------
function listLabels(db, { q } = {}) {
  let rows = db.all('SELECT l.*, s.name AS sale_name, s.size AS sale_size FROM ship_labels l LEFT JOIN sales s ON s.id = l.sale_id ORDER BY l.id DESC LIMIT 500');
  const n = String(q || '').toLowerCase().trim(); if (n) rows = rows.filter(r => [r.name, r.surname, r.barcode, r.number, r.email, r.phone, r.sale_name].join(' ').toLowerCase().includes(n));
  return rows;
}
function labelInput(a) {
  const carrier = a.carrier === 'dpd' ? 'dpd' : 'zasilkovna';
  const o = { carrier, number: txt(a.number), name: txt(a.name), surname: txt(a.surname), email: txt(a.email), phone: txt(a.phone), point_id: txt(a.point_id),
    street: txt(a.street), house_number: txt(a.house_number), city: txt(a.city), zip: txt(a.zip), country: (txt(a.country) || 'CZ').toUpperCase(),
    value: num(a.value, 'Hodnota zásilky', { req: true, min: 0 }), cod: num(a.cod, 'Dobírka', { min: 0 }), currency: C.CURRENCIES.includes(a.currency) ? a.currency : 'CZK',
    weight: num(a.weight, 'Hmotnost', { req: true, min: 0 }), sale_id: a.sale_id ? Number(a.sale_id) : null };
  if (!o.name || !o.surname) fail('Vyplň jméno a příjmení příjemce.');
  if (!o.email && !o.phone) fail('Vyplň e-mail nebo telefon příjemce.');
  if (!(o.weight > 0)) fail('Vyplň hmotnost v kg.');
  const home = a.delivery === 'home';
  if (carrier === 'zasilkovna' && !home && !/^\d+$/.test(o.point_id || '')) fail('Vyplň číslo výdejního místa Zásilkovny.');
  if (home || carrier === 'dpd') { if (!o.street || !o.house_number || !o.city || !o.zip) fail('Vyplň adresu: ulici, číslo, město a PSČ.'); }
  if (carrier === 'zasilkovna' && o.currency === 'CZK' && o.cod != null && Math.round(o.cod) !== o.cod) fail('Dobírka v Kč musí být celé číslo.');
  o.home = home;
  return o;
}
function saveLabel(db, o, res) {
  const id = db.run(`INSERT INTO ship_labels (carrier, packet_id, barcode, barcode_text, number, name, surname, email, phone, point_id, street, house_number, city, zip, country, value, cod, currency, weight, sale_id, file, status, error, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, o.carrier, res.id || null, res.barcode || null, res.barcodeText || null, o.number, o.name, o.surname, o.email, o.phone, o.home ? null : o.point_id,
    o.street, o.house_number, o.city, o.zip, o.country, o.value, o.cod, o.currency, o.weight, o.sale_id, res.file || null, res.error ? 'error' : 'created', res.error || null, now()).id;
  // the sale gets the tracking number, so the buyer's parcel can be followed from Prodeje
  if (o.sale_id && res.barcode) db.run('UPDATE sales SET tracking_no = ?, carrier = ? WHERE id = ?', res.barcode, o.carrier === 'dpd' ? 'dpd' : 'zasilkovna', o.sale_id);
  db.run('INSERT INTO activity (at, kind, text, ref) VALUES (?,?,?,?)', now(), 'prodej', `Štítek ${o.carrier === 'dpd' ? 'DPD' : 'Zásilkovna'} pro ${o.name} ${o.surname}${res.barcode ? ' · ' + res.barcode : ''}`, o.sale_id ? 'sale:' + o.sale_id : null);
  return id;
}
const setLabelFile = (db, id, file) => { db.run('UPDATE ship_labels SET file = ? WHERE id = ?', file, id); return true; };
const deleteLabel = (db, id) => { const r = db.get('SELECT file FROM ship_labels WHERE id = ?', id); db.run('DELETE FROM ship_labels WHERE id = ?', id); return r ? r.file : null; };
// sales waiting to be shipped, to attach a label to
const salesToShip = (db) => db.all("SELECT s.id, s.date, s.name, s.size, s.order_no, s.price, s.currency, c.name AS channel_name FROM sales s LEFT JOIN channels c ON c.id = s.channel_id WHERE s.ship_status = 'ceka' ORDER BY s.date DESC, s.id DESC LIMIT 200");

// ---------- goals ----------
const HORIZON = { short: 'Krátkodobé', long: 'Dlouhodobé' };
const months = (from, to) => { const a = new Date(from + 'T12:00:00Z'), b = new Date(to + 'T12:00:00Z'); return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() + (b.getUTCDate() >= a.getUTCDate() ? 0 : -1); };
function listGoals(db) {
  const today = C.isoDay();
  const rows = db.all('SELECT * FROM goals ORDER BY done_at IS NOT NULL, pos, deadline IS NULL, deadline, id').map(g => {
    const left = Math.max(0, g.target - g.saved); const m = g.deadline ? Math.max(0, months(today, g.deadline)) : null;
    return { ...g, left, pct: g.target > 0 ? Math.min(100, g.saved / g.target * 100) : 0, monthsLeft: m, perMonth: m != null && left > 0 ? Math.ceil(left / Math.max(1, m) / 100) * 100 : null, late: !!(g.deadline && g.deadline < today && left > 0 && !g.done_at),
      moves: db.all('SELECT * FROM goal_moves WHERE goal_id = ? ORDER BY date DESC, id DESC LIMIT 20', g.id) };
  });
  // totals in Kč: goals in € count at the latest ČNB rate the app knows
  const rate = (cur) => cur === 'CZK' ? 1 : (db.get('SELECT rate FROM fx_rates WHERE currency = ? ORDER BY date DESC LIMIT 1', cur) || db.get('SELECT close AS rate FROM inv_fx WHERE currency = ? ORDER BY date DESC LIMIT 1', cur) || {}).rate || null;
  // one currency in the tab → totals in it; Kč and € together → in Kč at the latest rate
  const sum = (h) => { const l = rows.filter(r => r.horizon === h && !r.done_at); const curs = [...new Set(l.map(r => r.currency))]; const cur = curs.length === 1 ? curs[0] : 'CZK';
    let target = 0, saved = 0, missing = false;
    for (const r of l) { const k = r.currency === cur ? 1 : rate(r.currency); if (!k) { missing = true; continue; } target += r.target * k; saved += r.saved * k; }
    return { count: l.length, currency: cur, target: Math.round(target), saved: Math.round(saved), mixed: curs.length > 1, missingRate: missing }; };
  return { rows, short: sum('short'), long: sum('long'), done: rows.filter(r => r.done_at).length };
}
const money100 = (v, label, req) => { const n = num(v, label, { req, min: 0 }); return n == null ? null : Math.round(n * 100); };
function saveGoal(db, a) {
  const name = txt(a.name); if (!name) fail('Napiš, čeho chceš dosáhnout.');
  const target = money100(a.target, 'Cílová částka', true); if (!(target > 0)) fail('Cílová částka musí být větší než 0.');
  const saved = money100(a.saved, 'Našetřeno') || 0; const horizon = HORIZON[a.horizon] ? a.horizon : 'short';
  const currency = a.currency === 'EUR' ? 'EUR' : 'CZK';
  const v = [horizon, name, target, saved, day(a.deadline, 'Termín'), txt(a.note), txt(a.color), currency];
  if (a.id) {
    const old = db.get('SELECT saved FROM goals WHERE id = ?', a.id); if (!old) fail('Cíl neexistuje.');
    db.run('UPDATE goals SET horizon=?, name=?, target=?, saved=?, deadline=?, note=?, color=?, currency=?, updated_at=?, done_at = CASE WHEN ? >= ? THEN done_at ELSE NULL END WHERE id=?', ...v, now(), saved, target, a.id);
    if (old.saved !== saved) db.run('INSERT INTO goal_moves (goal_id, date, amount, note, created_at) VALUES (?,?,?,?,?)', a.id, C.isoDay(), saved - old.saved, 'úprava částky', now());
    return a.id;
  }
  return db.run('INSERT INTO goals (horizon, name, target, saved, deadline, note, color, currency, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)', ...v, now(), now()).id;
}
// money added to (or taken from, negative) a goal
function addToGoal(db, id, { amount, note, date } = {}) {
  const g = db.get('SELECT * FROM goals WHERE id = ?', id); if (!g) fail('Cíl neexistuje.');
  const n = num(amount, 'Částka', { req: true }); if (!n) fail('Zadej částku.'); const h = Math.round(n * 100);
  if (g.saved + h < 0) fail('Víc, než je našetřeno, ubrat nejde.');
  db.run('UPDATE goals SET saved = saved + ?, updated_at = ?, done_at = CASE WHEN saved + ? >= target THEN COALESCE(done_at, ?) ELSE NULL END WHERE id = ?', h, now(), h, now(), id);
  db.run('INSERT INTO goal_moves (goal_id, date, amount, note, created_at) VALUES (?,?,?,?,?)', id, day(date, 'Datum') || C.isoDay(), h, txt(note), now());
  return db.get('SELECT * FROM goals WHERE id = ?', id);
}
const setGoalDone = (db, id, done) => { db.run('UPDATE goals SET done_at = ?, updated_at = ? WHERE id = ?', done ? now() : null, now(), id); return true; };
const deleteGoal = (db, id) => { db.run('DELETE FROM goals WHERE id = ?', id); return true; };

module.exports = { storeT212, assetDetail, HORIZON, listGoals, saveGoal, addToGoal, setGoalDone, deleteGoal, ORDER_STATUS, ORDER_OPEN, KINDS, listPrivateOrders, savePrivateOrder, setPrivateOrderStatus, deletePrivateOrder, privateOrderBadge,
  saveAsset, deleteAsset, saveInvTx, deleteInvTx, storePrices, storeFx, investments, listLabels, labelInput, saveLabel, setLabelFile, deleteLabel, salesToShip };
