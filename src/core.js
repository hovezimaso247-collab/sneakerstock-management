// Shared helpers for all pages: formatting, dialogs, form reading and small UI pieces.
(function () {
'use strict';
const C = window.__mods.calc;
const api = window.api;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = new Intl.NumberFormat('cs-CZ');
const num = (n) => n == null || isNaN(n) ? '–' : nf.format(n);
const pct = (n, d = 1) => n == null || isNaN(n) ? '–' : nf.format(Math.round(n * 10 ** d) / 10 ** d) + ' %';
const kc = (h, cur) => C.fmtMoney(h, cur || 'CZK');
const kc0 = (h) => C.fmtMoney(h == null ? h : Math.round(h / 100) * 100, 'CZK', { dec: 0 });
const signKc0 = (h) => h == null ? '–' : `<span class="${h > 0 ? 'up' : h < 0 ? 'down' : ''}">${kc0(h)}</span>`;
const signKc = (h) => h == null ? '–' : `<span class="${h > 0 ? 'up' : h < 0 ? 'down' : ''}">${kc(h)}</span>`;

const ICON = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
  wh: '<path d="M3 21V9l9-6 9 6v12"/><path d="M7 21v-8h10v8M7 17h10"/>',
  note: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h5"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  pkg: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
  label: '<path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M7 9v6M10 9v6M13 9v6M16 9v6"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.4a1 1 0 0 0 1 .8h9.7a1 1 0 0 0 1-.8L21 7H6"/>',
  tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .9-3 2s1.3 1.7 3 2 3 .9 3 2-1.3 2-3 2c-1.4 0-2.6-.6-3-1.6M12 6v2M12 16v2"/>',
  ret: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  sheet: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M10 3v18"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', move: '<path d="M5 12h14M13 6l6 6-6 6"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  img: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  clip: '<path d="M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  check: '<path d="M4 12l5 5L20 6"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
};
const ic = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[n] || ''}</svg>`;

const cleanErr = (e) => String(e && e.message || e).replace(/Error invoking remote method '[^']+': (Error: )?/g, '');
function toast(msg, err = false) { const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = cleanErr(msg); document.body.appendChild(t); setTimeout(() => t.remove(), err ? 5200 : 2600); }
// calls the data logic; shows the error and returns undefined when it fails
async function call(method, ...args) { try { return await api.call(method, ...args); } catch (e) { toast(e, true); throw e; } }
async function sys(name, ...args) { try { return await api.sys(name, ...args); } catch (e) { toast(e, true); throw e; } }
const quiet = (p) => p.catch(() => undefined);

function modal(html, onMount, { wide = false, onClose = null } = {}) {
  const s = document.createElement('div'); s.className = 'scrim'; s.innerHTML = `<div class="modal${wide ? ' wide' : ''}">${html}</div>`;
  let closed = false; const close = () => { if (closed) return; closed = true; s.remove(); document.removeEventListener('keydown', key); onClose && onClose(); };
  const key = (e) => { if (e.key === 'Escape' && document.body.lastElementChild === s) close(); };
  let down = null; s.addEventListener('mousedown', e => { down = e.target; }); s.addEventListener('mouseup', e => { if (e.target === s && down === s) close(); });
  document.addEventListener('keydown', key); document.body.appendChild(s);
  const root = $('.modal', s); onMount && onMount(root, close);
  const f = $('[autofocus]', root) || $('input:not([type=checkbox]):not([readonly]),textarea,select', root); f && f.focus();
  return close;
}
function confirmBox(title, text, { ok = 'Potvrdit', danger = false } = {}) {
  return new Promise(res => modal(`<h2>${esc(title)}</h2><p>${text}</p><div class="foot"><button class="btn" data-no>Zrušit</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(ok)}</button></div>`,
    (root, close) => { $('[data-no]', root).onclick = () => { close(); res(false); }; $('[data-yes]', root).onclick = () => { close(); res(true); }; }));
}
// reads every [name] field inside root: checkboxes → true/false, the rest → trimmed text
function formData(root) {
  const o = {};
  for (const el of $$('[name]', root)) { if (el.closest('[data-skip]')) continue; o[el.name] = el.type === 'checkbox' ? el.checked : el.value.trim(); }
  return o;
}
// wires a "Uložit" button: disables it while working, keeps the dialog open on error
function onSave(btn, fn) { btn.onclick = async () => { if (btn.disabled) return; btn.disabled = true; try { await fn(); } catch (_) {} finally { btn.disabled = false; } }; }

// ---------- shared reference data (warehouses, channels, filter options) ----------
const refs = { warehouses: [], allWarehouses: [], channels: [], allChannels: [], options: { brands: [], sizes: [], categories: [], suppliers: [] }, settings: {} };
async function loadRefs() {
  const [w, wa, c, ca, o, s] = await Promise.all([api.call('listWarehouses'), api.call('listWarehouses', { archived: true }), api.call('listChannels'), api.call('listChannels', { all: true }), api.call('filterOptions'), api.call('getSettings')]);
  Object.assign(refs, { warehouses: w, allWarehouses: wa, channels: c, allChannels: ca, options: o, settings: s });
}
// platforms where pieces get listed (Nastavení → Prodejní kanály → "Listuji zde")
const listPlats = () => refs.allChannels.filter(c => c.kind === 'platform' && c.active && c.listing !== 0);
const platName = (id) => (refs.allChannels.find(c => c.id === Number(id)) || {}).name || '?';
const platShort = (id) => platName(id).replace(/\s*\(.*\)\s*/, '');
const mainWh = () => refs.warehouses.find(w => w.kind === 'main') || refs.warehouses[0];
const whName = (id) => (refs.allWarehouses.find(w => w.id === Number(id)) || {}).name || '–';
const opts = (pairs, sel, empty) => (empty != null ? `<option value="">${esc(empty)}</option>` : '') + pairs.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('');
const whOptions = (sel, empty, { all = false } = {}) => opts((all ? refs.allWarehouses : refs.warehouses).map(w => [w.id, w.name + (w.kind === 'main' ? ' (hlavní)' : w.kind === 'external' ? ' (externí)' : '') + (w.archived ? ' – archiv' : '')]), sel, empty);
const chOptions = (sel, empty) => {
  const pl = refs.channels.filter(c => c.kind === 'platform'), ot = refs.channels.filter(c => c.kind !== 'platform');
  const extra = sel && !refs.channels.some(c => c.id === Number(sel)) ? refs.allChannels.filter(c => c.id === Number(sel)) : [];
  return (empty != null ? `<option value="">${esc(empty)}</option>` : '') + `<optgroup label="Platformy">${opts(pl.map(c => [c.id, c.name]), sel)}</optgroup><optgroup label="Jiné kanály">${opts([...ot, ...extra].map(c => [c.id, c.name]), sel)}</optgroup>`;
};
const mapOpts = (obj, sel, empty) => opts(Object.entries(obj), sel, empty);
const listOpts = (arr, sel, empty) => opts(arr.map(x => [x, x]), sel, empty);
const datalists = () => `<datalist id="dl-sizes">${C.SIZE_SUGGEST.map(s => `<option value="${s}">`).join('')}</datalist>
  <datalist id="dl-brands">${refs.options.brands.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
  <datalist id="dl-cats">${[...new Set(['Boty', 'Oblečení', 'Doplňky', ...refs.options.categories])].map(s => `<option value="${esc(s)}">`).join('')}</datalist>
  <datalist id="dl-suppliers">${refs.options.suppliers.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
  <datalist id="dl-payees">${(refs.options.payees || ['Banka']).map(s => `<option value="${esc(s)}">`).join('')}</datalist>`;

// ---------- small pieces ----------
const statusPill = (s) => `<span class="pill s-${s}">${esc(C.STATUSES[s] || s)}</span>`;
const retPill = (s) => `<span class="pill r-${s}">${esc(C.RETURN_STATUSES[s] || s)}</span>`;
const whPill = (w) => w.kind === 'main' ? '<span class="pill main">Hlavní</span>' : w.kind === 'external' ? '<span class="pill warn">Externí</span>' : '<span class="pill">Vlastní</span>';
const thumb = (file) => file ? `<div class="thumb" style="background-image:url('${api.imgUrl(file)}')"></div>` : `<div class="thumb none">${ic('img')}</div>`;
const prodCell = (r, extra = '') => `<div class="prodcell">${thumb(r.image)}<div class="pname"><b>${esc(r.name)}</b><span>${esc(r.sku || '')}</span>${extra}</div></div>`;
const moneyIn = (h) => C.moneyInput(h);
// condition of goods: tick any marks; none ticked = new with box. attr = 'name="condition"' or 'data-l="condition"'
function condPicker(value, attr = 'name="condition"', compact = false) {
  const flags = C.condFlags(value);
  return `<div class="condpick${compact ? ' compact' : ''}" data-condpick><input type="hidden" ${attr} value="${esc(C.normCondition(value))}">
    ${Object.entries(C.COND_FLAGS).map(([k, l]) => `<label class="check" title="${esc(l)}"><input type="checkbox" data-condflag="${k}" ${flags.includes(k) ? 'checked' : ''}> ${esc(compact ? { bez_vika: 'bez víka', bgrade: 'B-grade', oranzova: 'oranž.' }[k] : l)}</label>`).join('')}
    ${compact ? '' : `<span class="small muted" data-condnone style="${flags.length ? 'display:none' : ''}">= Nové s krabicí</span>`}</div>`;
}
document.addEventListener('change', (e) => {
  const cb = e.target.closest && e.target.closest('[data-condflag]'); if (!cb) return;
  const box = cb.closest('[data-condpick]'); const flags = $$('[data-condflag]', box).filter(x => x.checked).map(x => x.dataset.condflag);
  const h = box.querySelector('input[type=hidden]'); h.value = C.normCondition(flags); h.dispatchEvent(new Event('input', { bubbles: true }));
  const none = box.querySelector('[data-condnone]'); if (none) none.style.display = flags.length ? 'none' : '';
});
// parcel tracking: number + carrier, "Sledovat" opens the carrier's page
const paidToField = (o = {}) => `<label class="f">Kam šly peníze<input type="text" name="paid_to" list="dl-pt" value="${esc(o.paid_to || '')}" placeholder="Banka nebo jméno osoby"><datalist id="dl-pt">${(refs.options.payees || ['Banka']).map(v => `<option value="${esc(v)}">`).join('')}</datalist></label>`;
const trackingFields = (o = {}) => `<label class="f">Sledovací číslo zásilky<div class="row" style="flex-wrap:nowrap"><input type="text" name="tracking_no" value="${esc(o.tracking_no || '')}" placeholder="např. Z1234567890"><button type="button" class="btn sm" data-track title="Otevřít sledování u dopravce">${ic('link')}Sledovat</button></div></label>
  <label class="f">Dopravce<select name="carrier">${opts(Object.entries(C.CARRIERS), o.carrier || 'auto')}</select></label>`;
const trackLink = (no, carrier) => { const u = C.trackingUrl(no, carrier); return u ? `<a href="#" class="trk" data-trackurl="${esc(u)}" title="Sledovat zásilku ${esc(no)}">${ic('link')}${esc(no)}</a>` : ''; };
// click on a photo (not on its buttons) shows it big
document.addEventListener('click', (e) => {
  const ph = e.target.closest && e.target.closest('.photo[data-view]'); if (!ph || e.target.closest('button')) return;
  modal(`<div class="lightbox"><img src="${ph.dataset.view}" alt=""></div><div class="foot"><span class="sp"></span><button class="btn" data-close>Zavřít</button></div>`, (root, close) => { $('[data-close]', root).onclick = close; $('.lightbox', root).onclick = close; }, { wide: true });
});
document.addEventListener('click', (e) => {
  const l = e.target.closest && e.target.closest('[data-trackurl]'); if (l) { e.preventDefault(); e.stopPropagation(); api.sys('open', l.dataset.trackurl); return; }
  const b = e.target.closest && e.target.closest('[data-track]'); if (!b) return;
  const root = b.closest('.modal') || document; const no = ($('[name=tracking_no]', root) || {}).value; const car = ($('[name=carrier]', root) || {}).value;
  const u = C.trackingUrl(no, car); if (u) api.sys('open', u); else toast('Nejdřív vyplň sledovací číslo.', true);
}, true);
const condOptions = (sel, empty) => opts([['nove', 'Nové s krabicí (bez vad)'], ...Object.entries(C.COND_FLAGS)], sel, empty);

// ---------- periods ----------
const PERIODS = [['month', 'Tento měsíc'], ['lastmonth', 'Minulý měsíc'], ['30d', 'Posledních 30 dní'], ['year', 'Letos'], ['lastyear', 'Loni'], ['all', 'Vše'], ['custom', 'Vlastní']];
function periodRange(key, custom = {}) {
  const t = new Date(), y = t.getFullYear(), m = t.getMonth(), d = (x) => C.isoDay(x);
  switch (key) {
    case 'month': return [d(new Date(y, m, 1)), d(t)];
    case 'lastmonth': return [d(new Date(y, m - 1, 1)), d(new Date(y, m, 0))];
    case '30d': return [d(new Date(t.getTime() - 29 * 86400000)), d(t)];
    case 'year': return [`${y}-01-01`, d(t)];
    case 'lastyear': return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    case 'custom': return [custom.from || '', custom.to || ''];
    default: return ['', ''];
  }
}
// period select + two date inputs when "Vlastní"; calls onChange(key, from, to)
function periodControl(st, prefix) {
  return `<select data-period="${prefix}" style="width:auto">${opts(PERIODS, st.period)}</select>${st.period === 'custom' ? `<input type="date" data-pfrom="${prefix}" value="${esc(st.from || '')}"><input type="date" data-pto="${prefix}" value="${esc(st.to || '')}">` : ''}`;
}
function wirePeriod(root, st, prefix, rerender) {
  const sel = $(`[data-period="${prefix}"]`, root); if (sel) sel.onchange = () => { st.period = sel.value; if (st.period === 'custom' && !st.from) { const [f, t] = periodRange('month'); st.from = f; st.to = t; } rerender(); };
  const f = $(`[data-pfrom="${prefix}"]`, root), t = $(`[data-pto="${prefix}"]`, root);
  if (f) f.onchange = () => { st.from = f.value; rerender(); }; if (t) t.onchange = () => { st.to = t.value; rerender(); };
}
const rangeOf = (st) => { const [from, to] = periodRange(st.period, st); return { from: from || undefined, to: to || undefined }; };

// debounced input for search boxes
function onType(el, fn, ms = 250) { let t; el.oninput = () => { clearTimeout(t); t = setTimeout(() => fn(el.value), ms); }; }

window.U = { C, api, $, $$, esc, num, pct, kc, kc0, signKc, signKc0, ic, toast, call, sys, quiet, modal, confirmBox, formData, onSave, refs, loadRefs, mainWh, whName,
  opts, whOptions, chOptions, mapOpts, listOpts, datalists, listPlats, platName, platShort, condPicker, condOptions, paidToField, trackingFields, trackLink, statusPill, retPill, whPill, thumb, prodCell, moneyIn, PERIODS, periodRange, periodControl, wirePeriod, rangeOf, onType };
window.Pages = {};
window.Dialogs = {};
})();
