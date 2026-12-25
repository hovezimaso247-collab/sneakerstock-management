// Window entry: side menu, page switching, update notice.
(function () {
'use strict';
const { $, $$, esc, ic, api, refs, loadRefs, toast } = window.U;

const PAGES = [
  ['dashboard', 'Přehled', 'home'], ['stock', 'Sklad', 'box'], ['warehouses', 'Sklady', 'wh'], ['purchases', 'Nákupy', 'cart'], ['expenses', 'Náklady', 'receipt'], ['sales', 'Prodeje', 'coin'], ['returns', 'Vratky', 'ret'], ['labels', 'Dopravní štítky', 'label'], ['calendar', 'Kalendář', 'cal'],
  '-', ['listings', 'Inzeráty', 'tag'], ['skus', 'SKU', 'clip'], ['stats', 'Statistiky', 'stats'], ['import', 'Import/export', 'sheet'], ['catalog', 'Katalog', 'globe'], ['orders', 'Objednávky', 'pkg'], ['invest', 'Investice', 'trend'], ['goals', 'Cíle', 'flag'], ['notes', 'Zápisník', 'note'],
  '-', ['log', 'Log aktivit', 'list'], ['settings', 'Nastavení', 'gear'],
];
const SOON = {
  listings: 'Vystavování na NordicSneakers, PIKASTORE, Hypeboost, PureKickz, Sellect, The Beast a SneakerAsk najednou, hlídání prodejů každé 1–2 minuty a automatické stažení nebo znovuvystavení ostatních inzerátů.',
  stats: 'Vývoj tržeb a zisku po měsících, čtvrtletích a letech, meziroční srovnání, rozpad podle platforem, značek a velikostí, export do Excelu a PDF.',
  import: 'Import zboží, historických prodejů a vratek z Excelu, CSV a Google Sheets s náhledem chyb a duplicit, export všeho do .xlsx a Google Sheets, automatická synchronizace.',
  catalog: 'Online katalog skladu pro zákazníky na soukromém odkazu, s filtrem velikostí, značek a hledáním. Aktualizuje se sám.',
};
const state = { page: 'dashboard', pages: {}, openBadge: 0, calBadge: 0, taskBadge: 0, skuBadge: 0 };
window.App = { state, go, render, page: () => state.page, refresh: () => render(), updateBadge: () => updateBadge() };

function go(page, extra) { state.page = page; state.extra = extra || null; render(); $('#main').scrollTop = 0; }
function renderNav() {
  $('#nav').innerHTML = PAGES.map(p => p === '-' ? '<div class="nav-sep"></div>' : `<button class="nav ${state.page === p[0] ? 'on' : ''} ${p[3] ? 'soon' : ''}" data-go="${p[0]}">${ic(p[2])}${esc(p[1])}${p[3] ? '<em>brzy</em>' : ''}${p[0] === 'returns' && state.openBadge ? `<span class="badge">${state.openBadge}</span>` : ''}${p[0] === 'calendar' && state.calBadge ? `<span class="badge">${state.calBadge}</span>` : ''}${p[0] === 'listings' && state.taskBadge ? `<span class="badge">${state.taskBadge}</span>` : ''}${p[0] === 'skus' && state.skuBadge ? `<span class="badge">${state.skuBadge}</span>` : ''}</button>`).join('');
  $$('#nav [data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
}
let renderSeq = 0;
async function render() {
  const seq = ++renderSeq; const m = $('#main');
  renderNav();
  try {
    const P = window.Pages[state.page];
    const ps = state.pages[state.page] = state.pages[state.page] || {};
    const extra = state.extra; state.extra = null;
    if (!P) { const item = PAGES.find(p => p[0] === state.page); m.innerHTML = `<div class="top"><div><h1>${esc(item ? item[1] : '')}</h1><p>Připravujeme v dalších verzích.</p></div></div><div class="panel"><p>${esc(SOON[state.page] || '')}</p></div>`; return; }
    await P.render(m, ps, extra, () => seq === renderSeq);
  } catch (e) { if (seq === renderSeq) m.innerHTML = `<div class="panel"><h2>Stránku se nepodařilo načíst</h2><p class="muted">${esc(String(e && e.message || e).replace(/Error invoking remote method '[^']+': (Error: )?/, ''))}</p></div>`; }
  updateBadge();
}
async function updateBadge() {
  try { const [r, c, t, k] = await Promise.all([api.call('listReturns', { status: 'otevrene' }), api.call('reminderBadge'), api.call('listingTaskBadge'), api.call('skuBadge')]); const n = r.rows.length; if (n !== state.openBadge || c !== state.calBadge || t !== state.taskBadge || k !== state.skuBadge) { state.openBadge = n; state.calBadge = c; state.taskBadge = t; state.skuBadge = k; renderNav(); } } catch (_) {}
}

// ---------- updates ----------
function showUpdate(u) {
  let el = $('#updbar'); if (!el) { el = document.createElement('div'); el.id = 'updbar'; el.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:30;max-width:420px'; document.body.appendChild(el); }
  if (u && u.state === 'ready') {
    el.innerHTML = `<div class="banner" style="margin:0;box-shadow:0 12px 30px rgba(0,0,0,.45)"><div><b>Nová verze ${esc(u.version)} je připravená.</b><div class="small muted">Data zůstanou, jak jsou.</div></div><span class="sp"></span><button class="btn primary sm" id="upd-go">Restartovat</button></div>`;
    $('#upd-go').onclick = () => api.sys('installUpdate');
  } else el.innerHTML = '';
}

async function init() {
  try { await loadRefs(); } catch (e) { $('#main').innerHTML = `<div class="panel"><h2>Nepodařilo se načíst data</h2><p class="muted">${esc(e.message)}</p></div>`; return; }
  const info = await api.sys('info').catch(() => null);
  if (info) { $('#ver').textContent = `Verze ${info.version}`; showUpdate(info.update); }
  api.on('update', showUpdate);
  api.on('nav', (n) => n && go(n.page, n));
  api.on('data:changed', () => loadRefs().then(render));
  render();
}
init();
})();
