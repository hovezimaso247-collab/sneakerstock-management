// NordicSneakers Seller API v3 (https://cdn.nordicsneakers.dk/seller/api), key in "Authorization: Bearer <key>".
// Reading listings and orders, creating and deleting listings, catalogue search and SKU requests.
// The key comes from the Windows store in the main process and never reaches the window.
'use strict';

const BASE = 'https://cdn.nordicsneakers.dk/seller/api';
const VAT = 'Margin scheme';
const CURRENCIES = ['EUR', 'DKK', 'SEK'];
// Nordic writes sizes with a decimal comma ("38,5"), thirds as "42 2/3"
const toNordicSize = (s) => String(s ?? '').trim().replace(/^EU\s*/i, '').replace(/\./g, ',').replace(/⅓/g, ' 1/3').replace(/⅔/g, ' 2/3').replace(/\s+/g, ' ');

function client(key, { fetchFn = fetch, base = BASE, wait = (ms) => new Promise(r => setTimeout(r, ms)) } = {}) {
  if (!key) throw new Error('Chybí API klíč NordicSneakers.');
  async function call(method, path, body) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetchFn(base.replace(/\/$/, '') + path, { method, headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
      if (r.status === 429) { await wait(3000 * (attempt + 1)); continue; } // rate limit: wait and try again
      const text = await r.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
      if (r.status === 401 || r.status === 403) throw new Error('NordicSneakers odmítl API klíč. Zkontroluj ho v okně API (případně si vytvoř nový).');
      if (!r.ok) throw new Error(`NordicSneakers: ${(data && data.error) || `chyba ${r.status}`}`);
      return data;
    }
    throw new Error('NordicSneakers: příliš mnoho požadavků, zkus to za chvíli.');
  }
  const me = () => call('GET', '/me');
  // every active listing, standard and consigned
  async function listings() {
    const out = [];
    for (const consigned of [false, true]) {
      for (let page = 1; page < 200; page++) {
        const d = await call('GET', `/listings?page=${page}&limit=100&is_consigned=${consigned}`);
        const rows = (d && d.listings) || []; out.push(...rows);
        if (!rows.length || out.filter(x => !!x.is_consigned === consigned).length >= (d.total || 0)) break;
      }
    }
    return out;
  }
  // orders; group: unshipped | shipped | delivered (standard sales only)
  async function orders({ group, consigned = false, pages = 3 } = {}) {
    const out = [];
    for (let page = 1; page <= pages; page++) {
      const d = await call('GET', `/orders?page=${page}&limit=100&is_consigned=${consigned}${group && !consigned ? `&group=${group}` : ''}`);
      const rows = (d && d.orders) || []; out.push(...rows);
      if (rows.length < 100) break;
      await wait(3100); // 20 requests a minute
    }
    return out;
  }
  const search = (query, limit = 10) => call('POST', '/products', { query, limit });
  const lowestAsks = (pairs) => call('POST', '/lowest-asks', { pairs: pairs.map(p => ({ sku: p.sku, size: toNordicSize(p.size), vat_type: VAT })), exclude_own_listings: true });
  // new listings: [{ sku, size, payout, currency, note }] — terms must have been accepted by the person
  async function create(rows, { termsAccepted }) {
    if (!termsAccepted) throw new Error('Nejdřív potvrď podmínky prodeje NordicSneakers.');
    const d = await call('POST', '/listings', rows.map(r => ({ sku: r.sku, size: toNordicSize(r.size), vat_type: VAT, payout_amount: Number(r.payout), currency: r.currency, terms_accepted: true, ...(r.note ? { note: r.note } : {}) })));
    return (d && d.listings) || [];
  }
  const remove = (ids) => call('DELETE', '/listings', { listing_ids: ids });
  const requestProduct = (sku, message) => call('POST', '/product-requests', { sku, ...(message ? { message: String(message).slice(0, 500) } : {}) });
  return { call, me, listings, orders, search, lowestAsks, create, remove, requestProduct };
}

// a listing as the app reads platform rows
const rowOf = (l) => ({ id: l.id, sku: l.sku, name: l.name, size: l.size, price: l.payout_amount ? `${l.payout_amount.amount} ${l.payout_amount.currency}` : '', currency: l.payout_amount ? l.payout_amount.currency : '', consigned: !!l.is_consigned });
// does the catalogue know this SKU? (a product unit can have several SKUs)
const norm = (s) => String(s ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const knowsSku = (units, sku) => (units || []).some(u => (u.skus || []).some(s => norm(s) === norm(sku)));

module.exports = { BASE, VAT, CURRENCIES, client, rowOf, knowsSku, toNordicSize };
