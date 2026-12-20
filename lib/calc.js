// Shared pure logic for the main process and the window: money, sizes, labels and the
// profit of a sale. Money is always kept in haléře (whole numbers), so nothing is rounded twice.
'use strict';

// Condition of goods = any combination of these marks, stored as "bez_vika+bgrade"; none of them = "nove" (new with box)
const COND_FLAGS = { bez_vika: 'Krabice bez víka', bgrade: 'B-grade', oranzova: 'Oranžová krabice', refurb: 'Refurbished' };
const CONDITIONS = { nove: 'Nové s krabicí', ...COND_FLAGS };
const OLD_COND = { nove_bez: [], pouzite: ['bgrade'], poskozena: ['bez_vika'] };
function condFlags(v) {
  const parts = Array.isArray(v) ? v : String(v ?? '').split(/[+,\s]+/);
  const out = new Set(); for (const p of parts) { if (COND_FLAGS[p]) out.add(p); else if (OLD_COND[p]) OLD_COND[p].forEach(x => out.add(x)); }
  return Object.keys(COND_FLAGS).filter(k => out.has(k));
}
const normCondition = (v) => { const f = condFlags(v); return f.length ? f.join('+') : 'nove'; };
const condLabel = (v) => { const f = condFlags(v); return f.length ? f.map(k => COND_FLAGS[k]).join(' · ') : CONDITIONS.nove; };
const STATUSES = { skladem: 'Skladem', vystaveno: 'Vystaveno', prodano: 'Prodáno', odeslano: 'Odesláno', dokonceno: 'Dokončeno', vraceno: 'Vráceno', odepsano: 'Odepsáno' };
const IN_STOCK = ['skladem', 'vystaveno'];
const SHIP = { ceka: 'Čeká na odeslání', odeslano: 'Odesláno', doruceno: 'Doručeno' };
const SHIP_TO_STATUS = { ceka: 'prodano', odeslano: 'odeslano', doruceno: 'dokonceno' };
const WH_KINDS = { main: 'Hlavní', own: 'Vlastní další', external: 'Externí' };
const RETURN_STATUSES = { nahlaseno: 'Vratka nahlášena', schvaleno: 'Přijata prodejcem', stitek: 'Štítek odeslán', na_ceste: 'Produkt na cestě', prijato: 'Zboží doručeno', zkontrolovano: 'Zkontrolováno', vyreseno: 'Vyřešeno', zamitnuto: 'Zamítnuto' };
const RETURN_FLOW = ['nahlaseno', 'schvaleno', 'stitek', 'na_ceste', 'prijato', 'zkontrolovano', 'vyreseno'];
const OPEN_RETURN = ['nahlaseno', 'schvaleno', 'stitek', 'na_ceste', 'prijato', 'zkontrolovano'];

// parcel tracking: carrier → address of its tracking page; unknown carrier → a site that tracks any number
const CARRIERS = { auto: 'Poznat automaticky', zasilkovna: 'Zásilkovna / Packeta', ppl: 'PPL', dpd: 'DPD', gls: 'GLS', cpost: 'Česká pošta / Balíkovna', ups: 'UPS', dhl: 'DHL', fedex: 'FedEx', postnord: 'PostNord', inpost: 'InPost', other: 'Jiný' };
const TRACK = {
  zasilkovna: 'https://tracking.packeta.com/cs/?id=%s', ppl: 'https://www.ppl.cz/vyhledat-zasilku?shipmentId=%s', dpd: 'https://tracking.dpd.de/status/cs_CZ/parcel/%s',
  gls: 'https://gls-group.com/CZ/cs/sledovani-zasilek?match=%s', cpost: 'https://www.postaonline.cz/trackandtrace/-/zasilka/cislo?parcelNumbers=%s', ups: 'https://www.ups.com/track?loc=cs_CZ&tracknum=%s',
  dhl: 'https://www.dhl.com/cz-cs/home/tracking/tracking-express.html?submit=1&tracking-id=%s', fedex: 'https://www.fedex.com/fedextrack/?trknbr=%s', postnord: 'https://tracking.postnord.com/cz/?id=%s',
  inpost: 'https://inpost.cz/sledovani-zasilek?number=%s', other: 'https://parcelsapp.com/cs/tracking/%s',
};
function detectCarrier(no) {
  const s = String(no || '').replace(/\s+/g, '').toUpperCase();
  if (/^1Z[0-9A-Z]{16}$/.test(s)) return 'ups';
  if (/^Z\d{9,10}$/.test(s)) return 'zasilkovna';
  if (/^[A-Z]{2}\d{9}CZ$/.test(s) || /^DR\d{7,}/.test(s)) return 'cpost';
  if (/^\d{14}$/.test(s) || /^0\d{13}$/.test(s)) return 'dpd';
  if (/^\d{11}$/.test(s)) return 'gls';
  if (/^(\d{12}|\d{15})$/.test(s)) return 'fedex';
  if (/^JJD\d+|^JVGL\d+|^\d{10}$/.test(s)) return 'dhl';
  return 'other';
}
function trackingUrl(no, carrier) {
  const s = String(no || '').replace(/\s+/g, ''); if (!s) return null;
  const c = !carrier || carrier === 'auto' ? detectCarrier(s) : carrier;
  return (TRACK[c] || TRACK.other).replace('%s', encodeURIComponent(s));
}
const REASONS = { velikost: 'Nesedí velikost', poskozeno: 'Poškozeno při přepravě', popis: 'Neodpovídá popisu', legit: 'Neprošlo legit checkem', rozmyslel: 'Zákazník si to rozmyslel', jine: 'Jiné' };
const GOODS = { ok: 'V pořádku k dalšímu prodeji', damaged: 'Poškozené (přidá se B-grade)', unsellable: 'Neprodejné' };
const SOURCES = { app: 'Aplikace', manual: 'Ručně mimo sklad', import: 'Import' };
const CURRENCIES = ['CZK', 'EUR', 'USD', 'GBP', 'PLN', 'CHF', 'HUF', 'DKK', 'SEK'];
const CLOTHES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];

// "2 500 Kč", "1 234,50", "1,234.50", "-120" → haléře (null when empty, NaN when not a number)
function parseMoney(v) {
  if (v == null) return null; if (typeof v === 'number') return Math.round(v * 100);
  let s = String(v).replace(/[\s\u00a0]/g, '').replace(/kč|czk|eur|€|usd|\$|,-$/gi, '');
  if (s === '' || s === '-') return null;
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc >= 0 && ld >= 0) { if (lc > ld) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, ''); }
  else if (lc >= 0) { const dec = s.length - lc - 1; s = (s.split(',').length > 2 || dec === 3) ? s.replace(/,/g, '') : s.replace(',', '.'); }
  else if (ld >= 0 && s.split('.').length > 2) s = s.replace(/\./g, '');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return Math.round(Number(s) * 100);
}
const nfCache = {};
function fmtMoney(h, cur = 'CZK', opts = {}) {
  if (h == null || isNaN(h)) return '–';
  const dec = opts.dec != null ? opts.dec : (h % 100 !== 0 ? 2 : 0);
  const key = cur + dec;
  if (!nfCache[key]) nfCache[key] = new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: cur, minimumFractionDigits: dec, maximumFractionDigits: dec });
  return nfCache[key].format(h / 100);
}
// money for an input box: 2500 → "25", 123450 → "1234,50"
const moneyInput = (h) => h == null ? '' : (h % 100 ? (h / 100).toFixed(2).replace('.', ',') : String(h / 100));

// sizes: EU numbers incl. halves and thirds ("41 1/3", "45.5", "42,5"), clothing XS–XXL, anything else last
function sizeKey(s) {
  const t = String(s ?? '').trim().toUpperCase().replace(',', '.');
  const ci = CLOTHES.indexOf(t); if (ci >= 0) return 1000 + ci;
  let m = t.match(/^(?:EU\s*)?(\d+(?:\.\d+)?)(?:\s+(\d)\/(\d))?$/);
  if (m) return Number(m[1]) + (m[2] ? Number(m[2]) / Number(m[3]) : 0);
  m = t.match(/(\d+(?:\.\d+)?)/); return m ? 2000 + Number(m[1]) : 3000;
}
const sortSizes = (list) => [...list].sort((a, b) => sizeKey(a) - sizeKey(b) || String(a).localeCompare(String(b), 'cs'));
const isClothing = (s) => CLOTHES.includes(String(s ?? '').trim().toUpperCase());
const SIZE_SUGGEST = (() => { const out = []; for (let n = 35; n <= 49; n++) { out.push(String(n), `${n} 1/3`, `${n}.5`, `${n} 2/3`); } return out.concat(CLOTHES); })();

const toCzk = (v, rate) => Math.round((v || 0) * (rate || 1));

// Money of one sale in CZK. s = sale row (price/fees/shipping in the sale's currency, purchase_price in CZK,
// warehouse settlement copied onto the sale when it was made). r = its return (ignored when rejected).
function finance(s, r) {
  if (r && r.status === 'zamitnuto') r = null;
  const rate = s.fx_rate || 1;
  const price = toCzk(s.price, rate), fees = toCzk(s.fees, rate), shipping = toCzk(s.shipping, rate);
  const refund = r ? toCzk(r.refund, rate) : 0;
  const returnCosts = r ? (r.cost_shipping || 0) + (r.cost_fees || 0) + (r.cost_other || 0) : 0; // always in Kč
  const goodsBack = !!(r && r.applied && (r.goods_state === 'ok' || r.goods_state === 'damaged'));
  const writeOff = !!(r && r.applied && r.goods_state === 'unsellable');
  const revenue = price - refund;
  const purchase = s.purchase_price == null ? null : s.purchase_price;
  let profit, payout = 0, commission = null;
  if (s.wh_kind === 'external' && s.settle === 'commission') {
    commission = Math.round(revenue * (s.commission_pct || 0) / 100);
    const ownerPays = s.fees_by === 'owner';
    payout = Math.max(0, revenue - commission - (ownerPays ? fees + shipping : 0));
    profit = commission - (ownerPays ? 0 : fees + shipping) - returnCosts;
  } else {
    const cost = goodsBack ? 0 : purchase;
    if (s.wh_kind === 'external') payout = goodsBack ? 0 : (purchase || 0);
    profit = cost == null ? null : revenue - fees - shipping - returnCosts - cost;
  }
  const margin = profit != null && revenue > 0 ? profit / revenue * 100 : null;
  return { price, fees, shipping, refund, returnCosts, revenue, purchase, commission, payout, profit, margin, goodsBack, writeOff, returned: !!r };
}
// what a return changes on the sale's profit (negative = loss)
function returnImpact(s, r) {
  const a = finance(s, null), b = finance(s, r);
  if (a.profit == null || b.profit == null) return { impact: -(b.refund + b.returnCosts), exact: false };
  return { impact: b.profit - a.profit, exact: true };
}

const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d = new Date()) => { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const fmtDate = (s) => { if (!s) return '–'; const [y, m, d] = String(s).slice(0, 10).split('-'); return `${+d}. ${+m}. ${y}`; };
const fmtDateTime = (s) => { if (!s) return '–'; const d = new Date(s); return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const daysBetween = (a, b) => Math.floor((Date.parse(String(b).slice(0, 10)) - Date.parse(String(a).slice(0, 10))) / 86400000);

module.exports = { CARRIERS, detectCarrier, trackingUrl, CONDITIONS, COND_FLAGS, condFlags, normCondition, condLabel, STATUSES, IN_STOCK, SHIP, SHIP_TO_STATUS, WH_KINDS, RETURN_STATUSES, RETURN_FLOW, OPEN_RETURN, REASONS, GOODS, SOURCES, CURRENCIES, CLOTHES, SIZE_SUGGEST,
  parseMoney, fmtMoney, moneyInput, sizeKey, sortSizes, isClothing, toCzk, finance, returnImpact, isoDay, fmtDate, fmtDateTime, daysBetween };
