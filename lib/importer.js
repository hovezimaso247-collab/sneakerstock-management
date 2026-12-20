// Import of goods and past sales from Excel / CSV / Google Sheets.
// analyze() reads the sheets, guesses which column is what and returns a preview with errors and duplicates;
// run() saves it as one batch that can be undone. No Electron here, so it is all tested in test/run.js.
'use strict';
const C = require('./calc');
const { colName, colorName } = require('./xlsx');

const FIELDS = {
  inventory: [
    { k: 'name', label: 'Název', req: true }, { k: 'sku', label: 'SKU / style code' }, { k: 'size', label: 'Velikost' },
    { k: 'price', label: 'Nákupní cena', req: true }, { k: 'note', label: 'Poznámka / stav krabice' }, { k: 'qty', label: 'Počet kusů' },
    { k: 'brand', label: 'Značka' }, { k: 'category', label: 'Kategorie' }, { k: 'location', label: 'Umístění' }, { k: 'bought', label: 'Datum nákupu' }, { k: 'supplier', label: 'Dodavatel' },
  ],
  sales: [
    { k: 'name', label: 'Název', req: true }, { k: 'sku', label: 'SKU / style code' }, { k: 'size', label: 'Velikost' },
    { k: 'price', label: 'Prodejní cena', req: true }, { k: 'date', label: 'Datum prodeje', req: true }, { k: 'channel', label: 'Platforma / kanál (kde)' },
    { k: 'received', label: 'Peníze přijaty' }, { k: 'buy', label: 'Nákupní cena' }, { k: 'fees', label: 'Poplatky' }, { k: 'shipping', label: 'Doprava' },
    { k: 'order', label: 'Číslo objednávky' }, { k: 'note', label: 'Poznámka' },
  ],
  match: [{ k: 'sku', label: 'SKU / style code', req: true }, { k: 'size', label: 'Velikost' }, { k: 'sell', label: 'Prodejní cena (pro spárování)' }, { k: 'buy', label: 'Nákupní cena', req: true }],
};
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const HEAD = {
  name: ['nazev', 'produkt', 'product', 'name', 'model', 'sold', 'stock', 'polozka', 'zbozi'],
  sku: ['sku', 'style', 'style code', 'stylecode', 'kod', 'code'],
  size: ['velikost', 'size', 'vel', 'vel.'],
  price: { inventory: ['nakupni cena', 'nakup', 'cena', 'price', 'buy', 'nakupka'], sales: ['prodejni cena', 'cena', 'price', 'sell', 'prodej', 'castka'] },
  sell: ['prodejni cena', 'prodej', 'sell', 'cena prodej'], buy: ['nakupni cena', 'nakup', 'buy', 'nakupka'],
  date: ['datum', 'date', 'datum prodeje', 'den'], channel: ['kde', 'platforma', 'kanal', 'channel', 'where', 'prodano na', 'obchod'],
  received: ['penize', 'zaplaceno', 'vyplaceno', 'paid', 'prijato', 'platba'], order: ['objednavka', 'cislo objednavky', 'order', 'order id'],
  fees: ['poplatky', 'poplatek', 'fees', 'fee'], shipping: ['doprava', 'postovne', 'shipping'], note: ['poznamka', 'note', 'stav', 'krabice', 'box'],
  qty: ['pocet', 'ks', 'kusu', 'qty', 'quantity'], brand: ['znacka', 'brand'], category: ['kategorie', 'category'], location: ['umisteni', 'location', 'regal'],
  bought: ['datum nakupu', 'koupeno', 'nakoupeno'], supplier: ['dodavatel', 'supplier', 'od koho'],
};
const headWords = (k, kind) => { const h = HEAD[k]; return Array.isArray(h) ? h : (h && h[kind]) || []; };

// ---------- cell parsing ----------
const cellText = (c) => c == null || c.v == null ? '' : typeof c.v === 'number' ? String(c.v) : String(c.v).trim();
const curOfFmt = (f) => /€|EUR/i.test(f || '') ? 'EUR' : /\[\$\$|"\$"|USD/.test(f || '') ? 'USD' : /Kč|CZK/i.test(f || '') ? 'CZK' : /£|GBP/.test(f || '') ? 'GBP' : /zł|PLN/.test(f || '') ? 'PLN' : null;
const curOfText = (s) => /€|eur/i.test(s) ? 'EUR' : /\$|usd/i.test(s) ? 'USD' : /kč|czk|,-/i.test(s) ? 'CZK' : /£|gbp/i.test(s) ? 'GBP' : /zł|pln/i.test(s) ? 'PLN' : null;
// → { amount (haléře / cents), cur, guessed } | null (empty) | { bad: true }
function money(c, defCur) {
  if (!c || c.v == null || c.v === '') return null;
  if (typeof c.v === 'number') { const cur = curOfFmt(c.f); return { amount: Math.round(c.v * 100), cur: cur || defCur, guessed: !cur }; }
  if (typeof c.v === 'boolean') return { bad: true };
  const s = String(c.v).trim(); if (!s) return null;
  const h = C.parseMoney(s); if (h == null) return null; if (isNaN(h)) return { bad: true };
  const cur = curOfText(s); return { amount: h, cur: cur || defCur, guessed: !cur };
}
function size(c) {
  if (!c || c.v == null || c.v === '') return null;
  if (typeof c.v === 'number') {
    const w = Math.floor(c.v), r = c.v - w;
    for (const [n, d, txt] of [[0, 1, ''], [1, 3, ' 1/3'], [1, 2, '.5'], [2, 3, ' 2/3'], [1, 1, '']]) if (Math.abs(r - n / d) < 0.02) return n === d ? String(w + 1) : String(w) + txt;
    return String(Math.round(c.v * 100) / 100);
  }
  let s = String(c.v).trim().replace(/\s+/g, ' '); if (!s) return null;
  s = s.replace(/^(\d+),(\d)$/, '$1.$2').replace(/^(\d+)\s*1\/2$/, '$1.5').replace(/^(\d+)\.0$/, '$1');
  return /^(xxs|xs|s|m|l|xl|xxl|xxxl|os)$/i.test(s) ? s.toUpperCase() : s;
}
const normSize = (s) => String(s ?? '').toUpperCase().replace(',', '.').replace(/\s+/g, ' ').trim();
const normSku = (s) => String(s ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
function skuOf(c) { if (!c || c.v == null) return null; const s = typeof c.v === 'number' ? String(Math.round(c.v)) : String(c.v).trim(); return /^(neni|není|n\/a|na|-+|x|\?|bez sku)?$/i.test(s) ? null : s; }
function dateOf(c, year) {
  if (!c || c.v == null || c.v === '') return null;
  const s = String(c.v).trim(); let m;
  if (c.f === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return ok(m[1], m[2], m[3]);
  if ((m = s.match(/^(\d{1,2})\s*[./]\s*(\d{1,2})\s*[./]?\s*(\d{2,4})?\s*$/))) return ok(m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : year, m[2], m[1]);
  return null;
  function ok(y, mo, d) { if (!y) return null; const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; const t = new Date(iso + 'T00:00:00Z'); return isNaN(t) || t.getUTCDate() !== Number(d) ? null : iso; }
}
const YES = ['ano', 'yes', 'y', 'x', '✓', '✔', 'mam', 'zaplaceno', 'vyplaceno', 'prijato', 'true', '1', 'ok'];
const NO = ['ne', 'no', 'n', 'nemam', 'nezaplaceno', 'nevyplaceno', 'false', '0', 'ceka', 'neni'];
function yesNo(c) { if (!c || c.v == null || c.v === '') return null; if (typeof c.v === 'boolean') return c.v ? 1 : 0; const s = fold(c.v); return YES.includes(s) ? 1 : NO.includes(s) ? 0 : null; }
const DEFAULT_RULES = { bez_vika: ['half', 'halfbox', 'bez vika', 'bez víka', 'no lid'], bgrade: ['b-grade', 'bgrade', 'b grade'], oranzova: ['orange', 'oranz', 'oranž'], refurb: ['refurb', 'refurbished', 'repasovan'] };
// every mark whose word is in the note: "half orange - bgrade" → box without lid + B-grade + orange box
function conditionOf(note, rules = DEFAULT_RULES) { const n = fold(note); if (!n) return 'nove'; return C.normCondition(Object.keys(rules).filter(k => rules[k].some(w => n.includes(fold(w))))); }

// ---------- guessing the columns ----------
const RX_SKU = /^(?=.*\d)[A-Z0-9]{2,}(?:[-\s][A-Z0-9]{2,}){0,2}$/i;
const isSizeText = (s) => /^(\d{2}(?:[.,]5)?(?:\s+[12]\/[23])?|xxs|xs|s|m|l|xl|xxl|xxxl|os|(?:us|uk|eu)\s?\d+(?:[.,]5)?)$/i.test(String(s).trim());
function scoreColumn(cells) {
  const vals = cells.filter(c => c && c.v != null && String(c.v).trim() !== ''); const n = vals.length || 1;
  const cnt = (fn) => vals.filter(fn).length / n;
  const texts = vals.map(cellText);
  const sc = {
    fill: vals.length / Math.max(1, cells.length),
    sku: cnt(c => { const s = cellText(c); return (typeof c.v === 'number' ? c.v >= 10000 && Number.isInteger(c.v) : RX_SKU.test(s) && s.length >= 5 && s.length <= 16) || /^(neni|není|n\/a)$/i.test(s); }),
    size: cnt(c => typeof c.v === 'number' ? c.v >= 15 && c.v <= 52 : isSizeText(c.v)),
    money: cnt(c => (typeof c.v === 'number' && (curOfFmt(c.f) || c.v >= 20)) || (typeof c.v === 'string' && curOfText(c.v) && !isNaN(C.parseMoney(c.v)))),
    moneyFmt: cnt(c => (typeof c.v === 'number' && curOfFmt(c.f)) || (typeof c.v === 'string' && curOfText(c.v))),
    date: cnt(c => c.f === 'date' || /^\d{1,2}\s*[./]\s*\d{1,2}\s*[./]?(\s*\d{2,4})?$/.test(cellText(c)) || /^\d{4}-\d{2}-\d{2}/.test(cellText(c))),
    bool: cnt(c => typeof c.v === 'boolean' || YES.includes(fold(c.v)) || NO.includes(fold(c.v))),
    name: cnt(c => typeof c.v === 'string' && c.v.trim().length >= 12 && /\s/.test(c.v.trim()) && /[a-z]/i.test(c.v)),
    text: cnt(c => typeof c.v === 'string' && /[a-zá-ž]/i.test(c.v) && !curOfText(c.v)),
    note: cnt(c => /half|full|box|grade|label|krabic|vik/i.test(cellText(c))),
    distinct: new Set(texts.map(fold)).size / n,
    avgLen: texts.reduce((a, s) => a + s.length, 0) / n,
  };
  return sc;
}
function findHeader(rows, kind) {
  let best = { row: -1, score: 0, map: {} };
  for (let r = 0; r < Math.min(15, rows.length); r++) {
    const map = {}; let score = 0;
    (rows[r] || []).forEach((c, ci) => {
      const t = fold(cellText(c)); if (!t || t.length > 40) return;
      for (const f of FIELDS[kind]) if (map[f.k] == null && headWords(f.k, kind).some(w => t === w || (w.length > 3 && t.startsWith(w)))) { map[f.k] = ci; score++; break; }
    });
    if (score > best.score) best = { row: r, score, map };
  }
  return best.score >= 2 ? best : { row: -1, score: 0, map: {} };
}
function guessMapping(rows, kind) {
  const head = findHeader(rows, kind);
  const start = head.row + 1; const sample = rows.slice(start, start + 300);
  const width = Math.max(0, ...rows.slice(0, 300).map(r => r.length));
  const cols = []; for (let ci = 0; ci < width; ci++) cols.push({ ci, sc: scoreColumn(sample.map(r => r[ci])) });
  const used = new Set(Object.values(head.map)); const map = { ...head.map };
  const take = (k, fn, min) => { if (map[k] != null) return; let best = null; for (const c of cols) { if (used.has(c.ci) || c.sc.fill < 0.03) continue; const s = fn(c.sc); if (s >= min && (!best || s > best.s)) best = { ci: c.ci, s }; } if (best) { map[k] = best.ci; used.add(best.ci); } };
  take('name', s => s.name * 2 + s.avgLen / 40 - s.sku - s.money, 0.8);
  take('sku', s => s.sku - s.size, 0.5);
  take('date', s => s.date, 0.6);
  take('size', s => s.size - s.money * 0.5, 0.5);
  if (kind === 'match') { take('buy', s => s.money + s.moneyFmt, 0.6); take('sell', s => s.money + s.moneyFmt, 0.6); }
  else if (kind === 'sales') {
    const moneyCols = cols.filter(c => !used.has(c.ci) && c.sc.money >= 0.6 && c.sc.fill > 0.3);
    if (moneyCols.length >= 2 && map.price == null && map.buy == null) { map.buy = moneyCols[0].ci; map.price = moneyCols[1].ci; used.add(moneyCols[0].ci); used.add(moneyCols[1].ci); }
    take('price', s => s.money + s.moneyFmt, 0.6);
  } else take('price', s => s.money + s.moneyFmt, 0.6);
  if (kind === 'sales') { take('received', s => s.bool, 0.7); take('channel', s => s.text * (s.distinct < 0.6 ? 1 : 0.6) - s.name - s.date - s.size, 0.5); }
  if (kind === 'inventory') take('note', s => s.note + s.text * 0.3, 0.4);
  return { headerRow: head.row, map, width };
}

// ---------- channels ----------
const ALIASES = [
  ['NordicSneakers', ['nordicsneakers', 'nordic sneakers', 'nordic']], ['PIKASTORE (ConsignThem)', ['pikastore', 'pika store', 'pika', 'consignthem']], ['Hypeboost', ['hypeboost', 'hype boost']],
  ['PureKickz', ['purekickz', 'pure kickz', 'purekicks']], ['Sellect', ['sellect', 'sellect store', 'select store']], ['The Beast', ['thebeast', 'the beast']],
  ['SneakerAsk', ['sneakerask', 'sneaker ask']], ['Instagram', ['instagram', 'ig']], ['Facebook', ['facebook', 'fb', 'fb marketplace']], ['Vinted', ['vinted']],
];
const SUFFIX = /\s+(komise|vykup|consign|konsignace)$/;
function proposeChannel(raw, channels) {
  const key = fold(raw).replace(SUFFIX, '');
  for (const [name, words] of ALIASES) if (words.includes(key)) { const ch = channels.find(c => fold(c.name) === fold(name)); if (ch) return { channel_id: ch.id }; }
  const same = channels.find(c => fold(c.name) === fold(raw) || fold(c.name) === key); if (same) return { channel_id: same.id };
  const t = String(raw).trim(); return { create: t.charAt(0).toUpperCase() + t.slice(1) };
}

// ---------- reading rows ----------
// mapping: { field: columnIndex }; per sheet a header can move a column (yearly sheets that differ a little)
// a sheet with its own header uses it; one without (yearly sheets often have none) gets its own guess,
// and the columns the user picked by hand always win
function sheetMapping(sheet, kind, base) {
  const head = findHeader(sheet.rows, kind);
  if (base.first === sheet.name) return { map: { ...base.map }, headerRow: head.row };
  const own = head.row >= 0 ? { map: head.map } : guessMapping(sheet.rows, kind);
  const map = { ...base.map, ...own.map, ...(base.explicit || {}) };
  for (const k of Object.keys(base.removed || {})) delete map[k];
  if (head.row < 0) for (const k of Object.keys(base.map)) if (own.map[k] == null && !(base.explicit || {})[k] && kind === 'sales' && k === 'received') delete map[k];
  return { map, headerRow: head.row };
}
const yearOfSheet = (name) => { const m = String(name).match(/(20\d{2})/); return m ? m[1] : null; };

function readRows(wb, opts) {
  const { kind, sheets, mapping, defCur = 'CZK', year, rules, missingDate = 'previous', colors = true } = opts;
  const out = [], errors = [], skipped = { empty: 0, headings: 0 };
  for (const sname of sheets) {
    const sheet = wb.sheets.find(s => s.name === sname); if (!sheet) continue;
    const sm = sheetMapping(sheet, kind, mapping); const m = sm.map; const y = yearOfSheet(sname) || year || null;
    const cell = (row, k) => m[k] == null ? null : row[m[k]];
    let prevDate = null;
    sheet.rows.forEach((row, ri) => {
      if (ri <= sm.headerRow) return;
      const ref = { sheet: sname, row: ri + 1 };
      if (!row.some(c => c && c.v != null && String(c.v).trim() !== '')) { skipped.empty++; return; }
      const name = cellText(cell(row, 'name')); const sku = skuOf(cell(row, 'sku')); const sz = size(cell(row, 'size'));
      if (kind === 'match') {
        const buy = money(cell(row, 'buy'), defCur), sell = money(cell(row, 'sell'), defCur);
        if (!sku && !name || !buy || buy.bad) { skipped.headings++; return; }
        out.push({ ...ref, name, sku, size: sz, buy, sell: sell && !sell.bad ? sell : null }); return;
      }
      const price = money(cell(row, 'price'), defCur);
      if (!price || price.bad) {
        // a row with only a title (e.g. "Air Max DN", "SOLD") is a heading, not an error
        if (!sku && !sz) { skipped.headings++; return; }
        errors.push({ ...ref, name, msg: price && price.bad ? `Neplatná cena „${cellText(cell(row, 'price'))}“` : 'Chybí cena' }); return;
      }
      if (!name && !sku) { errors.push({ ...ref, name: '', msg: 'Chybí název i SKU' }); return; }
      const note = cellText(cell(row, 'note'));
      const warn = [];
      if (kind === 'inventory') {
        const qty = m.qty != null ? Math.max(1, Math.round(Number(cellText(cell(row, 'qty'))) || 1)) : 1;
        if (!sz) warn.push('bez velikosti, uloží se „OS“');
        const boxOnly = /^(full|half|halfbox|full box|bez v[ií]ka)$/i.test(note.trim());
        out.push({ ...ref, name, sku, size: sz || 'OS', price, qty, note: note && !boxOnly ? note : null, condition: conditionOf(note, rules), brand: cellText(cell(row, 'brand')) || null,
          category: cellText(cell(row, 'category')) || null, location: cellText(cell(row, 'location')) || null, bought: dateOf(cell(row, 'bought'), y), supplier: cellText(cell(row, 'supplier')) || null, warn });
      } else {
        let date = dateOf(cell(row, 'date'), y);
        if (!date) {
          const raw = cellText(cell(row, 'date'));
          if (missingDate === 'previous' && prevDate) { date = prevDate; warn.push(`datum „${raw || 'prázdné'}“ nahrazeno datem předchozího řádku`); }
          else { errors.push({ ...ref, name, msg: raw ? `Nepoznané datum „${raw}“${!y ? ' (chybí rok)' : ''}` : 'Chybí datum' }); return; }
        }
        prevDate = date;
        const buy = money(cell(row, 'buy'), defCur); const fees = money(cell(row, 'fees'), price.cur); const ship = money(cell(row, 'shipping'), price.cur);
        const color = colorName((cell(row, 'name') || {}).bg) || colorName((cell(row, 'sku') || {}).bg) || colorName((cell(row, 'price') || {}).bg);
        let received = yesNo(cell(row, 'received')); let returned = false;
        if (colors && color === 'red') received = 0; else if (colors && color === 'green') received = 1; else if (colors && color === 'orange') returned = true;
        out.push({ ...ref, name: name || sku, sku, size: sz, price, date, channelRaw: cellText(cell(row, 'channel')) || null, received, returned, color: color || null,
          buy: buy && !buy.bad ? buy : null, buySource: buy && !buy.bad ? 'sheet' : null, fees: fees && !fees.bad ? fees : null, shipping: ship && !ship.bad ? ship : null,
          order: cellText(cell(row, 'order')) || null, note: note || null, warn });
      }
    });
  }
  return { rows: out, errors, skipped };
}

// purchase prices from another table: same SKU + size + sale price first, then same SKU + size
function matchPurchases(sales, matchRows) {
  const pool = new Map();
  for (const r of matchRows) { const k = normSku(r.sku || r.name) + '|' + normSize(r.size); if (!pool.has(k)) pool.set(k, []); pool.get(k).push({ ...r, used: false }); }
  const stats = { exact: 0, loose: 0, none: 0 };
  const order = [...sales].sort((a, b) => a.date.localeCompare(b.date));
  for (const s of order) {
    if (s.buy) continue;
    const list = pool.get(normSku(s.sku || s.name) + '|' + normSize(s.size)) || [];
    let hit = list.find(r => !r.used && r.sell && Math.abs(r.sell.amount - s.price.amount) <= 60);
    if (hit) { stats.exact++; if (s.price.guessed && hit.sell && !hit.sell.guessed) { s.price.cur = hit.sell.cur; s.price.guessed = false; } } else { hit = list.find(r => !r.used); if (hit) { stats.loose++; s.warn.push('nákupní cena spárovaná jen podle SKU a velikosti (prodejní cena nesedí)'); } }
    if (hit) { hit.used = true; s.buy = hit.buy; s.buySource = 'match'; } else stats.none++;
  }
  return stats;
}

// ---------- preview ----------
function analyze(db, svc, wb, opts, rateOf, matchWb) {
  const kind = opts.kind;
  const first = wb.sheets.find(s => s.name === opts.sheets[0]); if (!first) throw new Error('Vyber aspoň jeden list.');
  const guessed = guessMapping(first.rows, kind);
  const explicit = {}, removed = {};
  for (const [k, v] of Object.entries(opts.map || {})) { if (v === '' || v == null || Number(v) < 0) removed[k] = true; else explicit[k] = Number(v); }
  const mapping = { map: { ...guessed.map, ...explicit }, explicit, removed, first: first.name };
  for (const k of Object.keys(removed)) delete mapping.map[k];
  const res = readRows(wb, { ...opts, mapping });
  const missing = FIELDS[kind].filter(f => f.req && mapping.map[f.k] == null).map(f => f.label);
  let match = null;
  if (kind === 'sales' && matchWb && opts.match && opts.match.sheet) {
    const ms = matchWb.sheets.find(s => s.name === opts.match.sheet);
    if (ms) {
      const mg = guessMapping(ms.rows, 'match'); const mm = { map: { ...mg.map, ...(opts.match.map || {}) } };
      const mr = readRows(matchWb, { kind: 'match', sheets: [ms.name], mapping: mm, defCur: opts.defCur });
      match = { map: mm.map, columns: columnsInfo(ms.rows, mg.headerRow), rows: mr.rows.length, stats: matchPurchases(res.rows, mr.rows) };
    }
  }
  // money in Kč
  for (const r of res.rows) {
    const d = r.date || opts.today || C.isoDay();
    if (r.price.guessed && r.price.amount) r.warn.push(`u ceny není vidět měna, beru ${r.price.cur}${r.price.cur === 'CZK' && r.price.amount < 100000 ? ' (zkontroluj, jestli to nejsou eura)' : ''}`);
    r.rate = rateOf(r.price.cur, d);
    if (r.rate == null) r.warn.push(`chybí kurz ${r.price.cur}`);
    if (kind === 'inventory') r.priceCzk = r.price.cur === 'CZK' ? r.price.amount : (r.rate ? Math.round(r.price.amount * r.rate) : null);
    else {
      r.priceCzk = r.rate ? Math.round(r.price.amount * r.rate) : null;
      if (r.buy) { const br = rateOf(r.buy.cur, d); r.buyCzk = br ? Math.round(r.buy.amount * br) : null; } else r.buyCzk = null;
      // fees and shipping are kept in the sale's currency
      const inSaleCur = (x) => !x ? 0 : x.cur === r.price.cur ? x.amount : (r.rate ? Math.round(x.amount * (rateOf(x.cur, d) || 0) / r.rate) : 0);
      r.feesAmt = inSaleCur(r.fees); r.shipAmt = inSaleCur(r.shipping);
      r.profit = r.priceCzk != null && r.buyCzk != null ? r.priceCzk - r.buyCzk - Math.round((r.feesAmt + r.shipAmt) * (r.rate || 0)) : null;
    }
  }
  // duplicates against what is already in the app (first k file rows of a key that the app has k times)
  const counts = new Map(); const key = (r) => kind === 'inventory' ? `${normSku(r.sku || r.name)}|${normSize(r.size)}|${r.condition}` : `${r.date}|${normSku(r.sku || r.name)}|${normSize(r.size)}|${r.price.amount}|${r.price.cur}`;
  if (kind === 'inventory') for (const x of db.all("SELECT p.sku, p.name, i.size, i.condition FROM items i JOIN products p ON p.id = i.product_id WHERE i.status IN ('skladem','vystaveno')")) { const k = `${normSku(x.sku || x.name)}|${normSize(x.size)}|${x.condition}`; counts.set(k, (counts.get(k) || 0) + 1); }
  else for (const x of db.all('SELECT date, sku, name, size, price, currency FROM sales')) { const k = `${x.date}|${normSku(x.sku || x.name)}|${normSize(x.size)}|${x.price}|${x.currency}`; counts.set(k, (counts.get(k) || 0) + 1); }
  for (const r of res.rows) { const k = key(r); const n = counts.get(k) || 0; if (n > 0) { r.dup = true; counts.set(k, n - 1); } }
  // channels
  let channels = null;
  if (kind === 'sales') {
    const all = svc.listChannels(db, { all: true }); const m = new Map();
    for (const r of res.rows) { const raw = r.channelRaw; if (!raw) continue; const k = fold(raw); if (!m.has(k)) m.set(k, { key: k, raw, count: 0, ...proposeChannel(raw, all) }); m.get(k).count++; }
    const other = all.find(c => fold(c.name) === 'jine');
    for (const c of m.values()) if (!c.channel_id && c.count < 3 && other) { c.channel_id = other.id; c.rare = true; }
    channels = [...m.values()].sort((a, b) => b.count - a.count);
  }
  const ok = res.rows.filter(r => !r.dup);
  const sum = (arr, f) => arr.reduce((a, r) => a + (f(r) || 0), 0);
  return {
    kind, sheets: opts.sheets, map: mapping.map, fields: FIELDS[kind], columns: columnsInfo(first.rows, guessed.headerRow), headerRow: guessed.headerRow, missing,
    rows: res.rows, errors: res.errors, skipped: res.skipped, match, channels,
    totals: {
      rows: res.rows.length, pieces: kind === 'inventory' ? sum(ok, r => r.qty) : ok.length, dups: res.rows.filter(r => r.dup).length, errors: res.errors.length, warnings: res.rows.filter(r => r.warn.length).length,
      value: kind === 'inventory' ? sum(ok, r => (r.priceCzk || 0) * r.qty) : null, revenue: kind === 'sales' ? sum(ok, r => r.priceCzk) : null,
      profit: kind === 'sales' ? sum(ok, r => r.profit) : null, noBuy: kind === 'sales' ? ok.filter(r => r.buyCzk == null).length : null,
      foreign: res.rows.filter(r => r.price.cur !== 'CZK').length,
      colors: kind === 'sales' ? { green: res.rows.filter(r => r.color === 'green').length, red: res.rows.filter(r => r.color === 'red').length, orange: res.rows.filter(r => r.color === 'orange').length } : null, returned: kind === 'sales' ? ok.filter(r => r.returned).length : 0, years: [...new Set(res.rows.map(r => (r.date || '').slice(0, 4)).filter(Boolean))].sort(),
    },
  };
}
function columnsInfo(rows, headerRow) {
  const width = Math.max(0, ...rows.slice(0, 300).map(r => r.length)); const out = [];
  const data = rows.slice(headerRow + 1).filter(r => r.some(c => c && c.v != null && String(c.v).trim() !== ''));
  for (let ci = 0; ci < width; ci++) {
    const samples = []; for (const r of data) { const t = r[ci] ? display(r[ci]) : ''; if (t && !samples.includes(t)) samples.push(t); if (samples.length >= 3) break; }
    if (!samples.length && !(headerRow >= 0 && rows[headerRow][ci] && rows[headerRow][ci].v)) continue;
    out.push({ ci, letter: colName(ci), header: headerRow >= 0 && rows[headerRow][ci] ? cellText(rows[headerRow][ci]) : '', samples });
  }
  return out;
}
function display(c) {
  if (c.v == null) return ''; if (typeof c.v === 'boolean') return c.v ? 'ano' : 'ne';
  if (typeof c.v === 'number') { const cur = curOfFmt(c.f); if (cur) return C.fmtMoney(Math.round(c.v * 100), cur); if (c.f === '# ?/?') return size(c); return String(Math.round(c.v * 1000) / 1000); }
  return String(c.v).trim().slice(0, 60);
}

// ---------- saving ----------
function run(db, svc, preview, { warehouse_id, channelMap = {}, dupChoice = 'skip', source, sheets } = {}) {
  const kind = preview.kind; const at = new Date().toISOString();
  const rows = preview.rows.filter(r => !r.dup || dupChoice === 'add');
  if (!rows.length) throw new svc.UserError('Není co importovat.');
  return db.tx(() => {
    const batch = db.run('INSERT INTO import_batches (at, kind, source, sheets, warehouse_id) VALUES (?,?,?,?,?)', at, kind, source || null, JSON.stringify(sheets || preview.sheets), warehouse_id || null).id;
    let created = 0;
    if (kind === 'inventory') {
      const wh = db.get('SELECT * FROM warehouses WHERE id = ?', warehouse_id); if (!wh) throw new svc.UserError('Vyber sklad, do kterého se zboží naimportuje.');
      for (const r of rows) {
        if (r.priceCzk == null) continue;
        const pid = svc.ensureProduct(db, { sku: r.sku, name: r.name, brand: r.brand, category: r.category || (C.isClothing(r.size) ? 'Oblečení' : r.size === 'OS' ? 'Doplňky' : 'Boty') });
        for (let k = 0; k < r.qty; k++) {
          db.run(`INSERT INTO items (product_id, warehouse_id, size, purchase_price, condition, status, bought_at, supplier, location, note, batch_id, created_at, updated_at)
            VALUES (?,?,?,?,?, 'skladem', ?,?,?,?,?,?,?)`, pid, wh.id, r.size, r.priceCzk, r.condition, r.bought, r.supplier, r.location,
            [r.note, r.price.cur !== 'CZK' ? `nákup ${C.fmtMoney(r.price.amount, r.price.cur)} × kurz ČNB ${String(r.rate).replace('.', ',')}` : null].filter(Boolean).join(' · ') || null, batch, at, at);
          created++;
        }
      }
    } else {
      // channels first: existing, new, or none
      const made = {};
      const chFor = (raw) => {
        if (!raw) return null; const k = fold(raw); const ch = (preview.channels || []).find(c => c.key === k); if (!ch) return null;
        const choice = channelMap[k] ?? (ch.channel_id ? String(ch.channel_id) : 'new');
        if (choice === 'none') return null;
        if (choice === 'new') { const name = ch.create || ch.raw; if (made[name] == null) { const ex = db.get('SELECT id FROM channels WHERE name = ? COLLATE NOCASE', name); made[name] = ex ? ex.id : db.run("INSERT INTO channels (name, kind, pos) VALUES (?, 'other', 200)", name).id; } return made[name]; }
        return Number(choice) || null;
      };
      for (const r of rows) {
        if (r.rate == null) continue;
        const p = r.sku ? svc.productBySku(db, r.sku) : null;
        const chId = chFor(r.channelRaw); const chName = chId ? (db.get('SELECT name FROM channels WHERE id = ?', chId) || {}).name : null;
        const note = [r.note, r.channelRaw && (!chName || (fold(chName) !== fold(r.channelRaw) && fold(chName) === 'jine')) ? `kde: ${r.channelRaw}` : null].filter(Boolean).join(' · ') || null;
        db.run(`INSERT INTO sales (source, product_id, name, sku, brand, size, channel_id, currency, fx_rate, price, fees, shipping, purchase_price, wh_kind, date, order_no, ship_status, note, received, batch_id, created_at)
          VALUES ('import', ?,?,?,?,?,?,?,?,?,?,?,?, 'own', ?,?, 'doruceno', ?,?,?,?)`, p?.id ?? null, r.name, r.sku, p?.brand || svc.guessBrand(r.name), r.size, chId,
          r.price.cur, r.rate, r.price.amount, r.feesAmt || 0, r.shipAmt || 0, r.buyCzk, r.date, r.order, note, r.received, batch, at);
        if (r.returned) {
          const sid = db.get('SELECT last_insert_rowid() AS id').id;
          db.run(`INSERT INTO returns (sale_id, reported_at, reason, reason_note, status, status_at, goods_state, refund, applied, note, batch_id, created_at)
            VALUES (?, ?, 'jine', 'z importu (oranžová barva v tabulce)', 'vyreseno', ?, 'ok', ?, 1, NULL, ?, ?)`, sid, r.date, at, r.price.amount, batch, at);
        }
        created++;
      }
    }
    const skipped = preview.rows.length - rows.length;
    db.run('UPDATE import_batches SET created = ?, skipped = ?, summary = ? WHERE id = ?', created, skipped, JSON.stringify(preview.totals), batch);
    db.run('INSERT INTO activity (at, kind, text, ref) VALUES (?,?,?,?)', at, kind === 'inventory' ? 'sklad' : 'prodej',
      `Import ${kind === 'inventory' ? 'zboží' : 'prodejů'}${source ? ' z ' + source : ''}: ${created} ${kind === 'inventory' ? 'ks' : 'prodejů'}${skipped ? `, ${skipped} přeskočeno` : ''}`, 'import:' + batch);
    return { batch, created, skipped };
  });
}

module.exports = { FIELDS, analyze, run, guessMapping, readRows, matchPurchases, money, size, dateOf, yesNo, conditionOf, proposeChannel, findHeader, DEFAULT_RULES, normSku, normSize };
