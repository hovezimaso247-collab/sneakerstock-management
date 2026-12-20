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
const BLOCK_JS = `(document.title + ' ' + (document.body ? document.body.innerText.slice(0, 600) : '')).match(/access to this page has been denied|press & hold|verify you are human|are you a robot|captcha/i) || document.querySelector('#px-captcha, iframe[src*="captcha"]')`;
// pictures worth trying in order: the page's main picture (not a 360° frame), the first 360° frame, the picture named after the address
function imageUrls(page, href) {
  const list = []; const main = imageUrl(page);
  if (main && !/\/360\//.test(main)) list.push(main);
  for (const f of (page && page.frames) || []) list.push(f.replace(/&amp;/g, '&'));
  if (page && /\/360\//.test(page.img || '')) list.push(page.img);
  const named = imageFromHref(href); if (named) list.push(named);
  return [...new Set(list)];
}
// the main picture's place on the page, for a screenshot when nothing can be downloaded (360° viewer)
const RECT_JS = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 200 && r.height > 120 ? r : null; };
  let best = null, area = 0;
  for (const el of document.querySelectorAll('main img, main canvas, main [class*="360" i], main [data-testid*="image" i]')) {
    if (el.tagName === 'IMG' && !(el.complete && el.naturalWidth > 0)) continue;
    const r = vis(el); if (!r || r.top > 1400) continue; const a = r.width * r.height; if (a > area) { area = a; best = el; }
  }
  if (!best) return { ready: false };
  best.scrollIntoView({ block: 'center' }); const r = best.getBoundingClientRect();
  return { ready: true, x: Math.max(0, Math.round(r.left)), y: Math.max(0, Math.round(r.top)), width: Math.round(r.width), height: Math.round(r.height) };
})()`;

// ---- GOAT as a backup: the product address ends with the SKU (".../wmns-air-max-plus-...-fd9871-400") ----
const goatSearchUrl = (q) => `https://www.goat.com/search?query=${encodeURIComponent(q)}`;
function goatCandidates(tiles, product) {
  const seen = new Set(); const list = [];
  for (const [i, t] of (tiles || []).entries()) { if (!t || !t.href || seen.has(t.href)) continue; seen.add(t.href); list.push({ ...t, sim: similarity(product.name, t.name), pos: i }); }
  if (hasRealSku(product.sku)) { const k = norm(product.sku); const hit = list.filter(t => norm(t.href).endsWith(k) || norm(t.href).includes(k)); return (hit.length ? hit : list.slice(0, 1)).slice(0, 2); }
  return list.filter(t => t.sim >= 0.75).sort((a, b) => b.sim - a.sim).slice(0, 2);
}
function goatVerify(page, product, href) {
  if (!page) return false;
  if (hasRealSku(product.sku)) { const k = norm(product.sku); return norm(href).includes(k) || norm(page.title).includes(k) || norm(page.sku).includes(k); }
  return similarity(product.name, String(page.title).replace(/^buy\s+/i, '').replace(/\s+-\s+.*$/, '')) >= 0.8;
}
const goatImage = (page, tile) => [page && page.og, page && page.img, tile && tile.img].find(u => /^https:\/\/image\.goat\.com\//.test(u || '')) || null;
const GOAT_SEARCH_JS = `(() => {
  const blocked = !!(${BLOCK_JS});
  const tiles = []; const seen = new Set();
  for (const a of document.querySelectorAll('main a[href]')) {
    const href = a.href.split('?')[0]; if (!/^https:\\/\\/www\\.goat\\.com\\/(sneakers|apparel|bags|accessories)\\/[a-z0-9-]+$/i.test(href) || seen.has(href)) continue;
    const img = a.querySelector('img'); const name = (img && img.alt) || a.textContent.trim().split('\\n')[0];
    if (!name) continue; seen.add(href); tiles.push({ name: name.trim(), href, img: img ? (img.getAttribute('src') || '') : '' });
  }
  const text = document.body ? document.body.innerText : '';
  const none = /\\b0 items\\b|no results|couldn.t find/i.test(text);
  return { ready: blocked || tiles.length > 0 || none, blocked, tiles: tiles.slice(0, 12), none };
})()`;
const GOAT_PRODUCT_JS = `(() => {
  const blocked = !!(${BLOCK_JS});
  const og = (document.querySelector('meta[property="og:image"]') || {}).content || '';
  const img = [...document.querySelectorAll('main img')].map(i => i.getAttribute('src') || '').find(s => /image\\.goat\\.com\\//.test(s)) || '';
  let sku = ''; for (const el of document.querySelectorAll('main *')) { if (el.children.length === 0 && el.textContent.trim() === 'SKU') { const n = el.nextElementSibling; sku = n ? n.textContent.trim() : ''; break; } }
  return { ready: blocked || !!og || !!img, blocked, title: document.title || '', og, img, sku };
})()`;

// backup: StockX names the picture after the product address, ".../nike-air-max-plus-x-w" → "Nike-Air-Max-Plus-X-W-Product.jpg"
function imageFromHref(href) {
  const m = String(href || '').match(/stockx\.com\/([a-z0-9-]+)\/?$/i); if (!m) return null;
  const name = m[1].split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('-');
  return `https://images.stockx.com/images/${name}-Product.jpg${SIZE_Q}`;
}

// scripts run inside the hidden StockX window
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
  const frames = [...new Set((document.documentElement.innerHTML.match(/https:\\/\\/images\\.stockx\\.com\\/360\\/[^"'\\s)\\\\<>]+?img01\\.(?:jpg|png|webp)/gi) || []))].slice(0, 3);
  const is360 = /\\/360\\//.test(img) || frames.length > 0 || !!document.querySelector('[class*="360" i], [data-testid*="360" i]');
  let style = '';
  for (const el of document.querySelectorAll('main *')) { if (el.children.length === 0 && /^style$/i.test(el.textContent.trim())) { const n = el.nextElementSibling || (el.parentElement && el.parentElement.nextElementSibling); style = n ? n.textContent.trim() : el.parentElement.textContent.replace(/^\\s*style/i, '').trim(); break; } }
  return { ready: blocked || !!og || !!img, blocked, title: document.title || '', og, img, style, frames, is360 };
})()`;

module.exports = { norm, similarity, hasRealSku, searchUrl, candidates, verify, imageUrl, imageUrls, imageFromHref, RECT_JS, SEARCH_JS, PRODUCT_JS,
  goatSearchUrl, goatCandidates, goatVerify, goatImage, GOAT_SEARCH_JS, GOAT_PRODUCT_JS };
