// Reading the seller accounts of the sales platforms: which of your pieces are listed where.
// Each platform: the address of its "my listings" page, a function that reads one page of it (it runs inside the page,
// so it must not use anything from outside itself), and how to get to the next page.
// Pure helpers at the bottom pair the platform's rows with pieces in stock.
'use strict';


const DEFS = [
  {
    key: 'hypeboost', match: /hypeboost/i, url: 'https://hypeboost.com/en/account/sales/current', paging: 'link',
    read: function () {
      const rows = [...document.querySelectorAll('#my-account .grid-row')].map(r => {
        const name = (r.querySelector('table:not(.info) td span') || {}).textContent || '';
        const info = r.querySelector('table.info') ? r.querySelector('table.info').innerText : '';
        const size = (info.match(/Size:\s*([^\n\t]+)/) || [])[1] || '';
        const price = (r.querySelector('.storeprice__value') || {}).textContent || '';
        const id = ((r.querySelector('.grid-row-footer') || {}).textContent || '').match(/ID:\s*(\d+)/);
        return { id: id ? id[1] : '', name: name.trim(), size: size.trim(), price: price.trim(), currency: 'EUR', url: (r.querySelector('a[href*="/edit"]') || {}).href || '' };
      }).filter(r => r.name);
      const empty = !!document.querySelector('#my-account') && !rows.length;
      return { ready: rows.length > 0 || empty, login: !rows.length && !!document.querySelector('input[type=password]'), rows };
    },
    next: function () { const a = document.querySelector('.pagination a[aria-label^="Next"]'); return a && !a.closest('.disabled') ? a.href : null; },
  },
  {
    key: 'nordic', match: /nordic/i, url: 'https://cdn.nordicsneakers.dk/seller/dashboard', paging: 'scroll',
    read: function () {
      const rows = [...document.querySelectorAll('#items > div[id^="card-"]')].map(c => {
        const ps = [...c.querySelectorAll('p')]; const val = (label) => { const p = ps.find(x => x.textContent.trim().startsWith(label)); return p && p.querySelector('span') ? p.querySelector('span').textContent.trim() : ''; };
        const skuEl = c.querySelector('.border-t span.font-bold') || c.querySelector('div.border-t span');
        const price = (c.querySelector('[id^="price_display_"]') || {}).textContent || '';
        return { id: c.id.replace('card-', ''), name: ((c.querySelector('h3') || {}).textContent || '').trim(), sku: skuEl ? skuEl.textContent.trim() : '', size: val('Size'), price: price.replace(/^EUR\s*/, '').trim(), currency: 'EUR' };
      }).filter(r => r.name);
      return { ready: rows.length > 0 || !!document.querySelector('#items'), login: !rows.length && !!document.querySelector('input[type=password]'), rows };
    },
  },
  {
    key: 'pikastore', match: /pikastore|consignthem/i, url: 'https://pikastore.consignthem.com/seller/items', paging: 'click',
    read: function () {
      const rows = [...document.querySelectorAll('main table tbody tr')].map(tr => {
        const cb = tr.querySelector('input[type=checkbox][aria-label^="Vybrat "]'); if (!cb) return null;
        const priceBtn = tr.querySelector('button[aria-label="Upravit cenu"]'); const priceEl = priceBtn ? priceBtn.parentElement.querySelector('span.tabular-nums') : null;
        return { id: cb.getAttribute('aria-label').replace('Vybrat ', '').trim(), name: ((tr.querySelector('.line-clamp-2') || {}).textContent || '').trim(), size: ((tr.querySelector('span.ct-value') || {}).textContent || '').trim(), price: priceEl ? priceEl.textContent.trim() : '', currency: 'CZK', url: (tr.querySelector('a[href^="/seller/items/"]') || {}).href || '' };
      }).filter(r => r && r.name);
      return { ready: rows.length > 0 || !!document.querySelector('main h1'), login: !rows.length && !!document.querySelector('input[type=password]'), rows };
    },
    next: function () { const b = document.querySelector('button[aria-label="Další stránka"]'); if (!b || b.disabled) return false; b.click(); return true; },
  },
  {
    key: 'purekickz', match: /purekickz/i, url: 'https://sell.purekickz.cz/consignor-portal', sellUrl: 'https://sell.purekickz.cz/consignor-portal/add', paging: 'click',
    read: function () {
      const rows = [...document.querySelectorAll('table tbody tr')].map(tr => {
        const tds = tr.querySelectorAll('td'); if (tds.length < 6) return null;
        const status = (tr.querySelector('span.rounded-full') || {}).textContent || '';
        return { id: '', name: ((tr.querySelector('div.font-semibold') || {}).textContent || '').trim(), sku: ((tr.querySelector('span.font-mono') || {}).textContent || '').trim(),
          size: ((tds[3] && tds[3].textContent) || '').trim(), price: ((tr.querySelector('div.font-display') || {}).textContent || '').trim(), currency: 'CZK', status: status.trim() };
      }).filter(r => r && r.name);
      return { ready: rows.length > 0 || !!document.querySelector('table thead'), login: !rows.length && !!document.querySelector('input[type=password]'), rows };
    },
    next: function () {
      const pos = [...document.querySelectorAll('span')].find(s => /^\s*\d+\s*\/\s*\d+\s*$/.test(s.textContent)); if (!pos) return false;
      const [a, b] = pos.textContent.split('/').map(x => parseInt(x, 10)); if (a >= b) return false;
      const btn = pos.nextElementSibling; if (!btn || btn.disabled) return false; btn.click(); return true;
    },
  },
  {
    key: 'sellect', match: /sellect/i, url: 'https://partner.sellect.cz/nabidky/aktualni', paging: 'click',
    read: function () {
      const rows = [...document.querySelectorAll('table tbody tr')].map(tr => {
        const del = tr.querySelector('a.item-delete'); if (!del) return null;
        const tds = [...tr.querySelectorAll('td')].filter(td => !td.classList.contains('dtr-control') && !td.classList.contains('dt-checkbox'));
        const size = (tr.querySelector('a.badge') || {}).textContent || '';
        const qty = parseInt((tds[4] || {}).textContent, 10) || 1;
        return { id: del.getAttribute('href').split('/').pop(), sku: ((tds[1] || {}).textContent || '').trim(), name: ((tds[2] || {}).textContent || '').trim(), size: size.trim(), qty,
          price: ((tds[5] || {}).textContent || '').trim(), currency: 'CZK', url: location.origin + '/nabidky/upravit/' + del.getAttribute('href').split('/').pop() };
      }).filter(r => r && r.name);
      const info = document.querySelector('#table_info');
      return { ready: rows.length > 0 || (info && /0 z celkem 0|0 záznamů/.test(info.textContent)), login: !rows.length && !!document.querySelector('input[type=password]'), rows };
    },
    next: function () { const b = document.querySelector('.dt-paging button.next'); if (!b || b.closest('.disabled') || b.disabled) return false; b.click(); return true; },
  },
  {
    key: 'thebeast', match: /beast/i, url: 'https://sell.thebeast.cz/', sellUrl: 'https://sell.thebeast.cz/offer/create', paging: 'none',
    read: function () {
      const rows = []; let name = '';
      for (const tr of document.querySelectorAll('table tbody tr')) {
        const th = tr.querySelector('th'); if (th) { name = th.textContent.trim(); continue; }
        const tds = tr.querySelectorAll('td'); if (tds.length < 3 || !name) continue;
        const qty = parseInt(tds[2].textContent, 10) || 1;
        rows.push({ id: '', name, size: tds[0].textContent.trim(), price: (tds[1].childNodes[0] ? tds[1].childNodes[0].textContent : tds[1].textContent).trim(), currency: 'CZK', qty });
      }
      return { ready: rows.length > 0 || !!document.querySelector('table thead'), login: !rows.length && !!document.querySelector('input[type=password]'), rows };
    },
  },
  // SneakerAsk groups sizes under each product; the opened row is still needed to read them (and it offers an API)
  { key: 'sneakerask', match: /sneakerask/i, url: 'https://sell.sneakerask.com/seller/listings', paging: 'none', pending: 'Potřebuju ještě stavbu stránky s rozbaleným produktem (velikosti) nebo stránku „API Access“.' },
];
// ---- checking whether a platform's catalog has a SKU: type it into the search of the new-listing page ----
// the search box: a visible text field whose label speaks of searching, a product or an SKU
const FIND_INPUT_JS = `(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 30 && r.height > 10 && st.visibility !== 'hidden' && st.display !== 'none'; };
  const list = [...document.querySelectorAll('input:not([type]), input[type=search], input[type=text]')].filter(e => vis(e) && !e.disabled && !e.readOnly);
  const label = (e) => [e.placeholder, e.getAttribute('aria-label'), e.name, e.id, e.title, (e.closest('label') || {}).textContent, e.labels && e.labels[0] ? e.labels[0].textContent : ''].join(' ').toLowerCase();
  const inBox = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { if (a.matches('[role=dialog],[aria-modal=true],.modal,dialog')) return true; const p = getComputedStyle(a).position; if (p === 'fixed') return true; } return false; };
  const score = (e) => { const t = label(e); return (inBox(e) ? 6 : 0) + (/sku|style|kód|kod/.test(t) ? 4 : 0) + (/hledat|vyhled|search|find|najít|najit/.test(t) ? 3 : 0) + (/produkt|product|název|nazev|model|zboží|boty/.test(t) ? 2 : 0) + (e.type === 'search' ? 2 : 0); };
  list.sort((a, b) => score(b) - score(a));
  const e = list[0]; if (!e) return { ok: false };
  e.scrollIntoView({ block: 'center' }); e.focus(); e.select && e.select();
  return { ok: true, label: label(e).trim().slice(0, 80), score: score(e) };
})()`;
// teaching the app a button: while on, every click the person makes in the page is written down (the click itself still happens)
const PICK_START_JS = `(() => {
  if (window.__mildaPick) return true; window.__mildaPick = [];
  const sel = (el) => {
    if (el.id && !/\\d{3,}/.test(el.id) && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id);
    const parts = []; let e = el;
    while (e && e !== document.body && parts.length < 8) {
      if (e.id && !/\\d{3,}/.test(e.id)) { parts.unshift('#' + CSS.escape(e.id)); break; }
      const tag = e.tagName.toLowerCase(); const sib = e.parentElement ? [...e.parentElement.children].filter(x => x.tagName === e.tagName) : [];
      parts.unshift(sib.length > 1 ? tag + ':nth-of-type(' + (sib.indexOf(e) + 1) + ')' : tag); e = e.parentElement;
    }
    return parts.join(' > ');
  };
  const box = document.createElement('div'); box.id = '__mildaPickBar';
  box.textContent = 'Milda: klikni na tlačítko, které otevírá nový inzerát (může jich být víc za sebou). Pak v menu okna klikni na ✅ Hotovo.';
  box.style.cssText = 'position:fixed;left:50%;top:8px;transform:translateX(-50%);z-index:2147483647;background:#ffd23a;color:#1a1405;font:600 13px sans-serif;padding:8px 14px;border-radius:10px;box-shadow:0 4px 18px rgba(0,0,0,.35);pointer-events:none';
  document.documentElement.appendChild(box);
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('button,a,[role=button],[onclick],input[type=button],input[type=submit],label,div,span') || ev.target;
    window.__mildaPick.push({ selector: sel(el), tag: el.tagName.toLowerCase(), text: (el.innerText || el.value || '').trim().slice(0, 60), aria: el.getAttribute('aria-label') || el.getAttribute('title') || '' });
  }, true);
  return true;
})()`;
const PICK_READ_JS = `(() => { const r = window.__mildaPick || []; const b = document.getElementById('__mildaPickBar'); if (b) b.remove(); return r; })()`;
// repeating a taught click: by its place in the page, otherwise by its text or label
function clickJs(step) {
  return `(() => { const s = ${JSON.stringify(step)};
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    let el = null; try { el = document.querySelector(s.selector); } catch (_) {}
    if (!el || !vis(el)) el = [...document.querySelectorAll(s.tag || '*')].filter(vis).find(e => (s.aria && (e.getAttribute('aria-label') === s.aria || e.getAttribute('title') === s.aria)) || (s.text && (e.innerText || e.value || '').trim() === s.text)) || null;
    if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`;
}
// finding one listing on the listings page and pointing at it (and at its delete button) — the person confirms the change themselves
function findRowJs(t) {
  return `(() => { const t = ${JSON.stringify(t)};
    const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const rows = [...document.querySelectorAll('tr, .grid-row, [id^="card-"], li, article')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && e.innerText.length < 1500; });
    const nm = norm(t.name), sz = norm(t.size);
    const fits = (e) => { const x = norm(e.innerText); if (t.ext_id && ((e.id || '').endsWith(t.ext_id) || x.includes(norm(t.ext_id)) || [...e.querySelectorAll('a[href],[aria-label]')].some(a => (a.getAttribute('href') || '').includes(t.ext_id) || (a.getAttribute('aria-label') || '').includes(t.ext_id)))) return 2;
      const szOk = !sz || (' ' + x + ' ').includes(' ' + sz + ' ');
      if (nm && x.includes(nm.slice(0, 40)) && szOk) return 1;
      // tables grouped by product: the name sits in a heading row above the size rows
      if (nm && szOk && e.tagName === 'TR' && !e.querySelector('th')) { let p = e.previousElementSibling; while (p && !p.querySelector('th')) p = p.previousElementSibling; if (p && norm(p.innerText).includes(nm.slice(0, 40))) return 1; }
      return 0; };
    let best = null, bestScore = 0;
    for (const e of rows) { const s = fits(e); if (s > bestScore || (s && s === bestScore && best && best.contains(e))) { best = e; bestScore = s; } }
    if (!best) return { found: false };
    document.querySelectorAll('[data-milda-mark]').forEach(e => { e.style.outline = ''; e.removeAttribute('data-milda-mark'); });
    best.setAttribute('data-milda-mark', '1'); best.style.outline = '3px solid #ffd23a'; best.style.outlineOffset = '2px'; best.scrollIntoView({ block: 'center' });
    const del = [...best.querySelectorAll('button, a')].find(b => /stáhnout|stahnout|smazat|odstranit|delete|remove|deactivate/i.test((b.innerText || '') + ' ' + (b.getAttribute('title') || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('href') || '') + ' ' + b.className));
    if (del) { del.setAttribute('data-milda-mark', '1'); del.style.outline = '3px solid #ff4d4d'; del.style.outlineOffset = '2px'; }
    return { found: true, exact: bestScore === 2, del: !!del };
  })()`;
}
const PAGE_LINES_JS = `(() => (document.body ? document.body.innerText : '').split('\\n').map(s => s.trim()).filter(Boolean).slice(0, 4000))()`;
const NO_RESULT = /nenalezen|nenašl|nenasl|žádn[éý] (výsled|produkt|zboží)|zadne vysled|no (results|products|matches)|nothing found|not found|0 výsled|0 results|neexistuje/i;
// lines that appeared after typing the SKU → found / not there / can't tell
function judgeSku(before, after, sku, name) {
  const base = new Set(before); const fresh = after.filter(l => !base.has(l));
  const target = normSku(sku);
  const hit = fresh.some(l => normSku(l).includes(target)) || after.filter(l => normSku(l).includes(target)).length > before.filter(l => normSku(l).includes(target)).length;
  if (hit) return { found: true };
  if (name && fresh.some(l => l.length < 160 && nameScore(name, l) >= 0.75)) return { found: true, byName: true };
  if (fresh.some(l => NO_RESULT.test(l))) return { found: false };
  return fresh.length ? { found: false, unsure: fresh.length < 2 } : { found: false, unsure: true };
}
const defFor = (channel) => DEFS.find(d => d.match.test(channel.name || '') || d.match.test(channel.url || '')) || null;
const script = (fn) => `(${fn.toString()})()`;

// ---------- pairing the platform's rows with pieces in stock ----------
const STOP = new Set(['nike', 'air', 'jordan', 'retro', 'wmns', 'womens', 'women', 'w', 'gs', 'the', 'x', 'and', 'adidas', 'new', 'balance', 'sneaker', 'shoes', 'unisex']);
const words = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’'"]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(w => w && !STOP.has(w));
function nameScore(a, b) {
  const A = new Set(words(a)), B = new Set(words(b)); if (!A.size || !B.size) return 0;
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n / Math.max(A.size, B.size);
}
const normSku = (s) => String(s ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
// "EU43" "45,5" "43 1/3" "O/S" → "43" "45.5" "43 1/3" "OS"
function normSize(s) {
  let t = String(s ?? '').trim().toUpperCase().replace(/^(EU|EUR)\s*/, '').replace(/,/g, '.').replace(/⅓/g, ' 1/3').replace(/⅔/g, ' 2/3').replace(/\s+/g, ' ');
  if (/^O\s*\/\s*S$|^ONE ?SIZE$/.test(t)) return 'OS';
  t = t.replace(/^(\d+)\.0$/, '$1');
  return t;
}
function parsePrice(s) { const m = String(s ?? '').replace(/\s/g, '').replace(',', '.').match(/(\d+(?:\.\d+)?)/); return m ? Math.round(parseFloat(m[1]) * 100) : null; }
// rows: what the platform shows; stock: pieces in stock { id, product_id, name, sku, size, listed } (listed = marked on this platform)
// → assignments (piece ↔ row), rows that match nothing in stock, pieces marked here that the platform no longer shows
// how a platform names a product, for remembering a pairing made by hand
const aliasKey = (r) => { const s = normSku(r.sku); return s.length >= 5 ? 'sku:' + s : 'name:' + words(r.name).join(' '); };
function matchListings(rows, stock, aliases = new Map()) {
  const products = new Map(); for (const it of stock) if (!products.has(it.product_id)) products.set(it.product_id, { id: it.product_id, name: it.name, sku: normSku(it.sku) });
  const bySku = new Map(); for (const p of products.values()) if (p.sku.length >= 5) bySku.set(p.sku, p.id);
  const productOf = (r) => {
    const al = aliases.get(aliasKey(r)); if (al && products.has(al)) return { id: al, how: 'pair' };
    const s = normSku(r.sku); if (s.length >= 5 && bySku.has(s)) return { id: bySku.get(s), how: 'sku' };
    let best = null, bestScore = 0, second = 0;
    for (const p of products.values()) { const sc = nameScore(r.name, p.name); if (sc > bestScore) { second = bestScore; bestScore = sc; best = p; } else if (sc > second) second = sc; }
    return best && bestScore >= 0.6 && bestScore - second >= 0.1 ? { id: best.id, how: 'name', score: bestScore } : null;
  };
  // every unit the platform shows (a row with qty 2 is two pieces)
  const units = []; for (const r of rows) for (let k = 0; k < Math.max(1, r.qty || 1); k++) units.push(r);
  const free = new Map(); // product|size → pieces not yet taken, the ones marked here first
  for (const it of stock) { const k = it.product_id + '|' + normSize(it.size); if (!free.has(k)) free.set(k, []); free.get(k).push(it); }
  for (const list of free.values()) list.sort((a, b) => (b.listed ? 1 : 0) - (a.listed ? 1 : 0) || a.id - b.id);
  const assigned = [], unmatched = [];
  for (const r of units) {
    const p = productOf(r); const list = p ? free.get(p.id + '|' + normSize(r.size)) : null;
    if (list && list.length) assigned.push({ item_id: list.shift().id, row: r, how: p.how }); else unmatched.push({ ...r, reason: p ? 'tahle velikost není skladem' : 'produkt jsem ve skladu nenašel' });
  }
  const taken = new Set(assigned.map(a => a.item_id));
  const gone = stock.filter(it => it.listed && !taken.has(it.id)).map(it => it.id);
  return { assigned, unmatched, gone };
}

module.exports = { findRowJs, aliasKey, PICK_START_JS, PICK_READ_JS, clickJs, FIND_INPUT_JS, PAGE_LINES_JS, judgeSku, DEFS, defFor, script, nameScore, normSize, normSku, parsePrice, matchListings };
