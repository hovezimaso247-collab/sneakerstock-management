// Finding a product picture on StockX by SKU: the pieces that need no browser (so they are tested).
// The search page and the product page are read in a hidden window in main.js with the scripts below.
'use strict';

const norm = (s) => String(s ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const words = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\(women'?s\)|\(w\)/g, ' womens ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(w => w.length > 1);
// share of words of a found in b (0–1): "Nike Air Max Plus Blue Topaz Gold" vs "Nike Air Max Plus University Blue Topaz Gold (Women's)" → 1
function similarity(a, b) { const A = words(a), B = new Set(words(b)); if (!A.length) return 0; return A.filter(w => B.has(w)).length / A.length; }
const hasRealSku = (sku) => !!sku && !/^bez sku/i.test(sku) && norm(sku).length >= 5;
const searchUrl = (q) => `https://stockx.com/search?s=${encodeURIComponent(q)}`;
// tiles from the search page → the ones worth opening, best first (StockX puts the SKU match first)
function candidates(tiles, product) {
  const seen = new Set(); const list = [];
  for (const [i, t] of (tiles || []).entries()) { if (!t || !t.href || seen.has(t.href)) continue; seen.add(t.href); list.push({ ...t, sim: similarity(product.name, t.name), pos: i }); }
  if (hasRealSku(product.sku)) return list.sort((a, b) => (a.pos === 0 ? -1 : b.pos === 0 ? 1 : b.sim - a.sim || a.pos - b.pos)).slice(0, 3);
  return list.filter(t => t.sim >= 0.75).sort((a, b) => b.sim - a.sim).slice(0, 2);
}
// the product page is the right one when its SKU ("Style") matches; without a SKU the name has to match closely
function verify(page, product) {
  if (!page) return false;
  if (hasRealSku(product.sku)) { const s = norm(product.sku); return norm(page.style).includes(s) || norm(page.title).includes(s); }
  return similarity(product.name, page.title.replace(/\s+-\s+.*$/, '')) >= 0.8;
}
// a smaller white-background JPG of the main picture
const SIZE_Q = '?fit=fill&bg=FFFFFF&w=800&h=572&fm=jpg&auto=compress&q=85&trim=color';
function imageUrl(page) {
  const src = (page && (page.og || page.img)) || ''; if (!/^https:\/\/images\.stockx\.com\//.test(src)) return null;
  return src.split('?')[0] + SIZE_Q;
}
// backup: StockX names the picture after the product address, ".../nike-air-max-plus-x-w" → "Nike-Air-Max-Plus-X-W-Product.jpg"
function imageFromHref(href) {
  const m = String(href || '').match(/stockx\.com\/([a-z0-9-]+)\/?$/i); if (!m) return null;
  const name = m[1].split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('-');
  return `https://images.stockx.com/images/${name}-Product.jpg${SIZE_Q}`;
}

// scripts run inside the hidden StockX window
const BLOCK_JS = `(document.title + ' ' + (document.body ? document.body.innerText.slice(0, 600) : '')).match(/access to this page has been denied|press & hold|verify you are human|are you a robot|captcha/i) || document.querySelector('#px-captcha, iframe[src*="captcha"]')`;
const SEARCH_JS = `(() => {
  const blocked = !!(${BLOCK_JS});
  const tiles = []; const seen = new Set();
  for (const a of document.querySelectorAll('main a[href]')) {
    const href = a.href.split('?')[0]; if (!/^https:\\/\\/stockx\\.com\\/[a-z0-9-]+$/i.test(href) || seen.has(href)) continue;
    const img = a.querySelector('img[alt]') || (a.parentElement && a.parentElement.querySelector('img[alt]'));
    if (!img || !img.alt) continue; seen.add(href); tiles.push({ name: img.alt.trim(), href });
  }
  const text = document.body ? document.body.innerText : '';
  const none = /no results|0 results|we couldn.t find|nothing matched/i.test(text);
  return { ready: blocked || tiles.length > 0 || none, blocked, tiles: tiles.slice(0, 12), none };
})()`;
const PRODUCT_JS = `(() => {
  const blocked = !!(${BLOCK_JS});
  const og = (document.querySelector('meta[property="og:image"]') || {}).content || '';
  const img = [...document.images].map(i => i.getAttribute('src') || '').find(s => /images\\.stockx\\.com\\/(images|360)\\//.test(s)) || '';
  let style = '';
  for (const el of document.querySelectorAll('main *')) { if (el.children.length === 0 && /^style$/i.test(el.textContent.trim())) { const n = el.nextElementSibling || (el.parentElement && el.parentElement.nextElementSibling); style = n ? n.textContent.trim() : el.parentElement.textContent.replace(/^\\s*style/i, '').trim(); break; } }
  return { ready: blocked || !!og || !!img, blocked, title: document.title || '', og, img, style };
})()`;

module.exports = { norm, similarity, hasRealSku, searchUrl, candidates, verify, imageUrl, imageFromHref, SEARCH_JS, PRODUCT_JS };
