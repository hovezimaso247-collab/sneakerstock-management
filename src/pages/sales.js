// Prodeje: list with profit and margin, selling a piece, sales outside the stock, owner payouts.
(function () {
'use strict';
const { sys, paidToField, trackingFields, trackLink, kc0, signKc0, C, api, $, $$, esc, kc, num, pct, ic, toast, call, modal, confirmBox, formData, onSave, refs, loadRefs, opts, whOptions, chOptions, mapOpts, listOpts, datalists, prodCell, retPill, moneyIn, periodControl, wirePeriod, rangeOf, onType, signKc } = window.U;

// ---------- money form shared by "sell" and "sale detail" ----------
const moneyFields = (s = {}) => `
  <label class="f">Platforma / kanál <b>*</b><select name="channel_id" data-chpick>${chOptions(s.channel_id, 'Vyber…')}<option value="new">✏️ Jiný odběratel…</option></select></label>
  <label class="f" data-chnew hidden>Odběratel <b>*</b><input type="text" name="channel_new" placeholder="např. Vinted, kamarád Petr, Instagram…" maxlength="80"></label>
  <label class="f">Datum prodeje<input type="date" name="date" value="${esc(s.date || C.isoDay())}"></label>
  <label class="f">Číslo objednávky<input type="text" name="order_no" value="${esc(s.order_no || '')}"></label>
  <label class="f">Měna<select name="currency">${opts(C.CURRENCIES.map(c => [c, c]), s.currency || 'CZK')}</select></label>
  <label class="f" data-fx>Kurz (Kč za 1 <span data-cur>${esc(s.currency || 'EUR')}</span>)<div class="row" style="flex-wrap:nowrap"><input type="text" name="fx_rate" value="${s.fx_rate && s.currency !== 'CZK' ? String(s.fx_rate).replace('.', ',') : ''}"><button class="btn sm" data-cnb type="button">ČNB</button></div></label>
  <label class="f">Stav odeslání<select name="ship_status">${mapOpts(C.SHIP, s.ship_status || 'ceka')}</select></label>
  <label class="f">Prodejní cena <b>*</b><input type="text" name="price" inputmode="decimal" value="${esc(moneyIn(s.price))}"></label>
  <label class="f">Poplatky platformy<input type="text" name="fees" inputmode="decimal" value="${esc(moneyIn(s.fees || null))}"></label>
  <label class="f">Doprava (kterou platíš)<input type="text" name="shipping" inputmode="decimal" value="${esc(moneyIn(s.shipping || null))}"></label>`;
// fx box visibility, ČNB button, live profit preview
function wireMoney(root, base, preview) {
  const cur = $('[name=currency]', root), fxBox = $('[data-fx]', root), fx = $('[name=fx_rate]', root), date = $('[name=date]', root);
  const loadRate = async (manual) => {
    if (cur.value === 'CZK') return;
    try { const r = await api.sys('fxRate', cur.value, date.value || C.isoDay()); fx.value = String(r.rate).replace('.', ','); if (manual) toast(`Kurz ČNB ${C.fmtDate(r.date)}: ${String(r.rate).replace('.', ',')} Kč`); upd(); }
    catch (e) { if (manual) toast(e, true); }
  };
  const vis = () => { fxBox.style.display = cur.value === 'CZK' ? 'none' : ''; $('[data-cur]', root).textContent = cur.value; };
  cur.onchange = () => { vis(); fx.value = ''; loadRate(false); upd(); };
  date.addEventListener('change', () => { if (cur.value !== 'CZK') loadRate(false); });
  $('[data-cnb]', root).onclick = () => loadRate(true);
  const upd = () => {
    if (!preview) return; const d = formData(root);
    const h = (v) => { const x = C.parseMoney(v); return x == null || isNaN(x) ? 0 : x; };
    const s = { ...base(d), price: h(d.price), fees: h(d.fees), shipping: h(d.shipping), fx_rate: d.currency === 'CZK' ? 1 : Number(String(d.fx_rate).replace(',', '.')) || 0 };
    const f = C.finance(s, null);
    preview.innerHTML = `<div><span>Tržba v Kč</span><b>${kc(f.price)}</b></div><div><span>Poplatky + doprava</span><b>${kc(f.fees + f.shipping)}</b></div>
      ${f.commission != null ? `<div><span>Tvoje provize</span><b>${kc(f.commission)}</b></div>` : `<div><span>Nákupní cena</span><b>${kc(f.purchase)}</b></div>`}
      ${s.wh_kind === 'external' ? `<div><span>Vyplatit vlastníkovi</span><b>${kc(f.payout)}</b></div>` : ''}
      <div><span>Čistý zisk</span><b>${signKc(f.profit)}</b></div><div><span>Marže</span><b>${pct(f.margin)}</b></div>`;
  };
  $$('input,select', root).forEach(el => el.addEventListener('input', upd)); vis(); upd();
}

// ---------- sell a piece ----------
async function sellDialog(itemId, done) {
  const it = await call('getItem', itemId);
  const wh = refs.allWarehouses.find(w => w.id === it.warehouse_id) || {};
  modal(`<h2>Prodat</h2><div class="row" style="margin-bottom:14px">${prodCell(it, `<span style="font-family:inherit">vel. <b style="display:inline;color:var(--text)">${esc(it.size)}</b> · ${esc(C.condLabel(it.condition))} · ${esc(it.warehouse_name)}</span>`)}</div>
    <div class="form three">${moneyFields({})}<label class="f wide">Poznámka<input type="text" name="note"></label>
      ${paidToField({})}${trackingFields({})}<label class="check wide"><input type="checkbox" name="received"> Peníze už jsou přijaté</label></div>
    <div class="preview" data-preview></div>
    ${wh.kind === 'external' ? `<p class="small muted">Externí sklad ${esc(wh.name)}${wh.owner ? ` (${esc(wh.owner)})` : ''}: ${wh.settle === 'commission' ? `provize ${String(wh.commission_pct).replace('.', ',')} %, poplatky nese ${wh.fees_by === 'owner' ? 'vlastník' : 'tvoje strana'}` : 'vlastníkovi se vyplácí nákupní cena kusu'}. Po prodeji ti aplikace připomene vyzvednutí a vyplacení.</p>` : ''}
    <div class="foot"><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>Uložit prodej</button></div>`,
  (root, close) => {
    wireMoney(root, () => ({ purchase_price: it.purchase_price, wh_kind: wh.kind, settle: wh.settle, commission_pct: wh.commission_pct, fees_by: wh.fees_by }), $('[data-preview]', root));
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { const sold = await call('sellItem', { item_id: itemId, ...formData(root) }); const pl = sold.plan || {}; const nTasks = (pl.delist || []).length + (pl.relist || []).length;
      toast(nTasks ? `Prodej uložen. Na Inzerátech ${nTasks === 1 ? 'čeká 1 úkol' : nTasks < 5 ? `čekají ${nTasks} úkoly` : `čeká ${nTasks} úkolů`} (${pl.relist && pl.relist.length ? 'znovu vystavit' : 'stáhnout z ostatních platforem'}).` : 'Prodej uložen'); window.App.updateBadge(); close(); await loadRefs(); done && done(); });
  });
}

// ---------- sale outside the stock ----------
function manualDialog(done) {
  modal(`<h2>Prodej mimo sklad</h2><p class="muted" style="margin-top:-6px">Pro zboží, které v aplikaci nemáš (např. prodej z ruky). Sklad se nemění, prodej se jen započítá do tržeb a zisku.</p>${datalists()}
    <div class="form three">
      <label class="f">Název <b>*</b><input type="text" name="name" autofocus></label><label class="f">SKU<input type="text" name="sku"></label><label class="f">Značka<input type="text" name="brand" list="dl-brands"></label>
      <label class="f">Velikost<input type="text" name="size" list="dl-sizes"></label><label class="f">Stav zboží<span>${window.U.condPicker('nove')}</span></label>
      <label class="f">Nákupní cena (Kč)<input type="text" name="purchase_price" placeholder="když nevíš, nech prázdné"></label>
      ${moneyFields({ ship_status: 'doruceno' })}<label class="f wide">Poznámka<input type="text" name="note"></label>
      ${paidToField({})}${trackingFields({})}<label class="check wide"><input type="checkbox" name="received" checked> Peníze už jsou přijaté</label></div>
    <div class="preview" data-preview></div>
    <div class="foot"><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>Uložit prodej</button></div>`,
  (root, close) => {
    wireMoney(root, (d) => { const p = C.parseMoney(d.purchase_price); return { purchase_price: p == null || isNaN(p) ? null : p, wh_kind: 'own' }; }, $('[data-preview]', root));
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { await call('addManualSale', formData(root)); toast('Prodej uložen'); close(); await loadRefs(); done && done(); });
  });
}

// ---------- sale detail ----------
async function saleDialog(id, done) {
  const s = await call('getSale', id); const f = s.fin; const app = s.source === 'app';
  const ret = s.returns.find(r => r.status !== 'zamitnuto');
  modal(`<h2>Prodej #${s.id} ${f.returned ? '<span class="pill warn">Vráceno</span>' : ''} ${s.wh_kind === 'external' ? (s.payout_paid ? '<span class="pill ok">Vyplaceno vlastníkovi</span>' : f.payout > 0 ? '<span class="pill bad">Nevyplaceno vlastníkovi</span>' : '') : ''}</h2>
    <div class="row" style="margin-bottom:14px">${prodCell(s, `<span style="font-family:inherit">${s.size ? `vel. <b style="display:inline;color:var(--text)">${esc(s.size)}</b> · ` : ''}${esc(C.SOURCES[s.source])}${s.warehouse_name ? ' · ' + esc(s.warehouse_name) : ''}</span>`)}</div>
    ${datalists()}
    <div class="form three">
      ${app ? '' : `<label class="f">Název<input type="text" name="name" value="${esc(s.name || '')}"></label><label class="f">SKU<input type="text" name="sku" value="${esc(s.sku || '')}"></label><label class="f">Velikost<input type="text" name="size" list="dl-sizes" value="${esc(s.size || '')}"></label>
        <label class="f">Značka<input type="text" name="brand" list="dl-brands" value="${esc(s.brand || '')}"></label><label class="f">Nákupní cena (Kč)<input type="text" name="purchase_price" value="${esc(moneyIn(s.purchase_price))}"></label><span></span>`}
      ${moneyFields(s)}<label class="f wide">Poznámka<input type="text" name="note" value="${esc(s.note || '')}"></label>
      ${paidToField(s)}${trackingFields(s)}<label class="check wide"><input type="checkbox" name="packed" ${s.packed ? 'checked' : ''}> Zabaleno</label><label class="check wide"><input type="checkbox" name="received" ${s.received ? 'checked' : ''}> Peníze od platformy / kupce jsou přijaté</label></div>
    <div class="preview" data-preview></div>
    <h3 class="sec">Fotky <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">např. zabalený balík, štítek, stav páru před odesláním</span></h3>
    <div class="photos" data-sphotos></div>
    ${f.returned ? `<div class="preview"><div><span>Vratka</span><b>${retPill(ret.status)}</b></div><div><span>Vráceno zákazníkovi</span><b>${kc(f.refund)}</b></div><div><span>Náklady vratky</span><b>${kc(f.returnCosts)}</b></div><div><span>Zisk po vratce</span><b>${signKc(f.profit)}</b></div></div>` : ''}
    <div class="foot"><button class="btn danger ghost" data-del>${ic('trash')}Smazat prodej</button>
      ${s.wh_kind === 'external' && f.payout > 0 ? `<button class="btn ghost" data-paid>${s.payout_paid ? 'Zrušit vyplacení' : `${ic('check')}Vyplaceno vlastníkovi`}</button>` : ''}
      ${ret ? `<button class="btn ghost" data-ret="${ret.id}">${ic('ret')}Otevřít vratku</button>` : `<button class="btn ghost" data-newret>${ic('ret')}Vytvořit vratku</button>`}
      <span class="sp"></span><button class="btn" data-close>Zavřít</button><button class="btn primary" data-save>Uložit</button></div>`,
  (root, close) => {
    wireMoney(root, (d) => { const p = app ? s.purchase_price : C.parseMoney(d.purchase_price); return { purchase_price: p == null || isNaN(p) ? null : p, wh_kind: s.wh_kind, settle: s.settle, commission_pct: s.commission_pct, fees_by: s.fees_by }; }, $('[data-preview]', root));
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { await call('updateSale', id, formData(root)); toast('Uloženo'); close(); await loadRefs(); done && done(); });
    let cur = s;
    const photos = () => { const box = $('[data-sphotos]', root);
      box.innerHTML = `${cur.photos.map(ph => `<div class="photo" data-view="${api.imgUrl(ph.file)}" style="background-image:url('${api.imgUrl(ph.file)}')"><button data-rmsp="${ph.id}" title="Odebrat">×</button></div>`).join('')}<div class="photo add" data-addsp>${ic('plus')}<br>Přidat fotky</div>`;
      $('[data-addsp]', box).onclick = async () => { const x = await sys('addSalePhotos', id).catch(() => null); if (x) { cur = x; photos(); } };
      $$('[data-rmsp]', box).forEach(b => b.onclick = async () => { const x = await sys('removeSalePhoto', +b.dataset.rmsp).catch(() => null); if (x) { cur = x; photos(); } }); };
    photos();
    $('[data-del]', root).onclick = () => deleteDialog([s], () => { close(); done && done(); });
    const paid = $('[data-paid]', root); if (paid) paid.onclick = async () => { await call('setPayoutPaid', [id], !s.payout_paid); close(); toast(s.payout_paid ? 'Vyplacení zrušeno' : 'Označeno jako vyplacené'); done && done(); };
    const nr = $('[data-newret]', root); if (nr) nr.onclick = () => { close(); window.Dialogs.newReturn(id, done); };
    const or = $('[data-ret]', root); if (or) or.onclick = () => { close(); window.Dialogs.ret(+or.dataset.ret, done); };
  }, { wide: true });
}

// ---------- deleting sales completely ----------
function deleteDialog(rows, done) {
  const n = rows.length; const withItem = rows.filter(r => r.item_id).length; const withRet = rows.filter(r => r.return_id || (r.returns && r.returns.length)).length;
  modal(`<h2>Smazat ${n === 1 ? 'prodej' : `${n} prodejů`}?</h2>
    <p>${n === 1 ? 'Prodej' : 'Prodeje'} úplně zmizí ze všech přehledů a statistik, i s fotkami${withRet ? ` a ${withRet === 1 && n === 1 ? 'vratkou' : 'vratkami'}` : ''}. Tohle už nejde vrátit.</p>
    ${withItem ? `<div class="form"><label class="check wide"><input type="radio" name="item" value="back" checked> Kus vrátit do skladu se statusem Skladem <span class="muted small">(prodej byl zadaný omylem)</span></label>
      <label class="check wide"><input type="radio" name="item" value="remove"> Smazat i kus ze skladu <span class="muted small">(pár už fyzicky nemám)</span></label></div>
      ${withRet ? '<p class="small muted">Kus, který se už vratkou vrátil do skladu, zůstane ve skladu tak, jak je.</p>' : ''}` : ''}
    <div class="foot"><span class="sp"></span><button class="btn" data-close>Zrušit</button><button class="btn danger" data-yes>${ic('trash')}Smazat</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    $('[data-yes]', root).onclick = async () => {
      const r = $('[name=item]:checked', root);
      try { const c = await sys('deleteSales', rows.map(x => x.id), { removeItem: !!r && r.value === 'remove' }); toast(c === 1 ? 'Prodej smazán' : `Smazáno ${c} prodejů`); close(); await loadRefs(); done(); } catch (_) {}
    };
  });
}

// ---------- bulk: where the money went ----------
function paidToDialog(list, done) {
  modal(`<h2>Kam šly peníze · ${list.length} prodejů</h2><p class="muted">Napiš Banka nebo jméno osoby. Prázdné pole údaj smaže.</p>
    <div class="form">${paidToField({ paid_to: 'Banka' })}<label class="check wide"><input type="checkbox" name="received" checked> Zároveň označit jako zaplacené</label></div>
    <div class="foot"><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>Uložit</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { const d = formData(root); const n = await call('setSalesPaidTo', list, d.paid_to, { received: d.received }); toast(`Uloženo u ${n} prodejů`); close(); done(); });
  });
}

// ---------- page ----------
async function render(m, st, extra, alive) {
  st.period = st.period || 'year';
  if (extra && extra.sale) setTimeout(() => saleDialog(extra.sale, () => window.App.refresh()), 0);
  if (extra && extra.unpaid) { st.unpaid = true; st.period = 'all'; }
  const r = rangeOf(st);
  const f = { ...r, warehouse_id: st.wh || undefined, channel_id: st.ch || undefined, brand: st.brand || undefined, source: st.source || undefined, returned: !!st.returned, unpaid: !!st.unpaid, unreceived: !!st.unreceived, paid_to: st.paidTo || undefined, q: st.q || undefined };
  st.sel = st.sel || new Set();
  const [L, U2] = await Promise.all([api.call('listSales', f), api.call('listSales', { unpaid: true })]); if (!alive()) return;
  const t = L.totals;
  const vis = new Set(L.rows.map(x => x.id)); for (const id of [...st.sel]) if (!vis.has(id)) st.sel.delete(id);
  const owe = new Map(); for (const s of U2.rows) { const k = s.warehouse_name || '?'; owe.set(k, (owe.get(k) || 0) + s.fin.payout); }
  m.innerHTML = `
    <div class="top"><div><h1>Prodeje</h1><p>${num(t.count)} prodejů${t.returned ? ` · ${num(t.returned)} vrácených` : ''}</p></div><span class="sp"></span>
      <button class="btn" id="manual">${ic('plus')}Prodej mimo sklad</button><button class="btn primary" id="tostock">${ic('box')}Prodat ze skladu</button></div>
    <div class="kpis">
      <div class="kpi"><span>Tržby</span><b>${kc0(t.revenue)}</b><em>po odečtení vrácených částek</em></div>
      <div class="kpi lead"><span>Čistý zisk</span><b>${kc0(t.profit)}</b><em>${t.noPurchase ? `${num(t.noPurchase)} prodejů bez nákupní ceny se nepočítá` : 'po poplatcích, dopravě a vratkách'}</em></div>
      <div class="kpi"><span>Poplatky a doprava</span><b>${kc0(t.fees)}</b></div>
      <div class="kpi"><span>Čeká na peníze</span><b>${kc0(t.receivedDue)}</b><em>${t.receivedDueCount ? `${num(t.receivedDueCount)} prodejů ještě nezaplaceno` : 'vše přijato'}</em></div>
      <div class="kpi"><span>K vyplacení vlastníkům</span><b>${kc0(U2.totals.payoutDue)}</b><em>${owe.size ? [...owe].map(([k, v]) => `${esc(k)}: ${kc(v)}`).join(' · ') : 'vše vyplaceno'}</em></div>
    </div>
    <div class="toolbar">${periodControl(st, 'sales')}
      <select id="f-wh">${whOptions(st.wh, 'Všechny sklady', { all: true })}</select><select id="f-ch">${chOptions(st.ch, 'Všechny kanály')}</select>
      <select id="f-brand">${listOpts(refs.options.brands, st.brand, 'Všechny značky')}</select><select id="f-src">${mapOpts(C.SOURCES, st.source, 'Každý zdroj')}</select>
      <select id="f-pt">${opts([['__none', 'Kam šly peníze: nezadáno'], ...(refs.options.payees || []).map(v => [v, 'Peníze: ' + v])], st.paidTo, 'Kam šly peníze: vše')}</select>
      <label class="check"><input type="checkbox" id="f-ret" ${st.returned ? 'checked' : ''}> Jen vrácené</label><label class="check"><input type="checkbox" id="f-unpaid" ${st.unpaid ? 'checked' : ''}> Jen nevyplacené vlastníkům</label><label class="check"><input type="checkbox" id="f-unrec" ${st.unreceived ? 'checked' : ''}> Jen nepřijaté peníze</label>
      <input type="search" id="f-q" placeholder="Název, SKU, objednávka…" value="${esc(st.q || '')}">
      ${st.unpaid && L.rows.length ? `<button class="btn sm" id="payall">${ic('check')}Označit zobrazené jako vyplacené</button>` : ''}</div>
    ${st.sel.size ? `<div class="selbar">Vybráno ${st.sel.size} prodejů · ${kc(L.rows.filter(x => st.sel.has(x.id)).reduce((a, x) => a + x.fin.revenue, 0))}<span class="sp"></span><button class="btn sm" data-sbulk="paidto">Kam šly peníze…</button><button class="btn sm" data-sbulk="delete">${ic('trash')}Smazat</button><button class="btn sm" data-sbulk="clear">Zrušit výběr</button></div>` : ''}
    ${L.rows.length ? `<div class="tablewrap"><table class="t"><thead><tr><th class="cb"><input type="checkbox" id="sall" ${st.sel.size && st.sel.size === L.rows.length ? 'checked' : ''}></th><th>Datum</th><th>Produkt</th><th>Vel.</th><th>Kanál</th><th>Sklad</th><th class="n">Cena</th><th class="n">Nákup</th><th class="n">Zisk</th><th>Zabaleno</th><th>Odesláno</th><th></th></tr></thead><tbody>
      ${L.rows.map(s => `<tr class="click ${st.sel.has(s.id) ? 'sel' : ''}" data-id="${s.id}"><td class="cb"><input type="checkbox" data-scb="${s.id}" ${st.sel.has(s.id) ? 'checked' : ''}></td><td class="small">${C.fmtDate(s.date)}${s.order_no ? `<br><span class="muted">${esc(s.order_no)}</span>` : ''}${s.photo_count ? `<br><span class="muted" title="Fotky u prodeje">${ic('img').replace('<svg', '<svg width="12" height="12"')} ${s.photo_count}</span>` : ''}${s.tracking_no ? `<br>${trackLink(s.tracking_no, s.carrier)}` : ''}</td><td>${prodCell(s)}</td><td><b>${esc(s.size || '')}</b></td>
        <td>${esc(s.channel_name || '–')}</td><td class="small">${esc(s.warehouse_name || C.SOURCES[s.source])}</td>
        <td class="n">${kc(s.fin.revenue)}${s.currency !== 'CZK' ? `<br><span class="muted small">${kc(s.price, s.currency)}</span>` : ''}</td>
        <td class="n">${s.fin.commission != null ? `<span class="muted small">provize</span><br>${kc(s.fin.commission)}` : kc(s.fin.purchase)}</td><td class="n"><b>${signKc(s.fin.profit)}</b></td>
        <td class="cb" title="${s.packed ? 'Zabaleno' : 'Ještě nezabaleno'}"><input type="checkbox" data-pack="${s.id}" ${s.packed ? 'checked' : ''}></td>
        <td class="cb" title="${s.ship_status === 'ceka' ? 'Čeká na odeslání' : C.SHIP[s.ship_status]}"><input type="checkbox" data-ship="${s.id}" ${s.ship_status !== 'ceka' ? 'checked' : ''}></td>
        <td>${s.fin.returned ? '<span class="pill warn">Vráceno</span> ' : ''}${s.wh_kind === 'external' && s.fin.payout > 0 ? (s.payout_paid ? '<span class="pill ok">Vyplaceno</span>' : '<span class="pill bad">Nevyplaceno</span>') : ''}${!s.fin.returned && s.received === 0 ? ' <span class="pill bad">Nezaplaceno</span>' : ''}${!s.fin.returned && s.received === 1 ? ' <span class="pill ok">Zaplaceno</span>' : ''}${s.paid_to ? `<br><span class="small muted">→ ${esc(s.paid_to)}</span>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : `<div class="panel empty"><h3>Žádné prodeje</h3><p>Prodej se uloží tlačítkem Prodat u kusu ve Skladu. V tomhle období a s těmito filtry nic není.</p></div>`}`;
  const rerender = () => window.App.refresh();
  wirePeriod(m, st, 'sales', rerender);
  const bind = (id, key) => { $(id, m).onchange = (e) => { st[key] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; rerender(); }; };
  bind('#f-wh', 'wh'); bind('#f-ch', 'ch'); bind('#f-brand', 'brand'); bind('#f-src', 'source'); bind('#f-ret', 'returned'); bind('#f-unpaid', 'unpaid'); bind('#f-unrec', 'unreceived'); bind('#f-pt', 'paidTo');
  onType($('#f-q', m), (v) => { st.q = v; rerender().then(() => { const q = $('#f-q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }); });
  $('#manual', m).onclick = () => manualDialog(rerender);
  $('#tostock', m).onclick = () => window.App.go('stock');
  const pa = $('#payall', m); if (pa) pa.onclick = async () => { const list = L.rows.filter(s => !s.payout_paid).map(s => s.id); if (await confirmBox('Označit jako vyplacené?', `${list.length} prodejů za ${kc(L.rows.reduce((a, s) => a + s.fin.payout, 0))}.`, { ok: 'Vyplaceno' })) { await call('setPayoutPaid', list, true); rerender(); } };
  $$('[data-pack]', m).forEach(cb => { cb.onclick = (e) => e.stopPropagation(); cb.onchange = async () => { try { await call('setSalePacked', +cb.dataset.pack, cb.checked); toast(cb.checked ? 'Označeno jako zabalené' : 'Označeno jako nezabalené'); } catch (_) { cb.checked = !cb.checked; } }; });
  $$('[data-ship]', m).forEach(cb => { cb.onclick = (e) => e.stopPropagation(); cb.onchange = async () => { try { await call('setSaleShipped', +cb.dataset.ship, cb.checked); toast(cb.checked ? 'Označeno jako odeslané' : 'Čeká na odeslání'); } catch (_) { cb.checked = !cb.checked; } }; });
  $$('tr[data-id]', m).forEach(tr => tr.onclick = (e) => { if (e.target.closest('input,a')) return; saleDialog(+tr.dataset.id, rerender); });
  const sall = $('#sall', m); if (sall) sall.onchange = () => { if (sall.checked) L.rows.forEach(x => st.sel.add(x.id)); else st.sel.clear(); rerender(); };
  $$('[data-scb]', m).forEach(cb => { cb.onclick = (e) => e.stopPropagation(); cb.onchange = () => { const id = +cb.dataset.scb; cb.checked ? st.sel.add(id) : st.sel.delete(id); rerender(); }; });
  $$('[data-sbulk]', m).forEach(b => b.onclick = () => { if (b.dataset.sbulk === 'clear') { st.sel.clear(); return rerender(); } if (b.dataset.sbulk === 'delete') return deleteDialog(L.rows.filter(x => st.sel.has(x.id)), () => { st.sel.clear(); rerender(); }); paidToDialog([...st.sel], async () => { st.sel.clear(); await loadRefs(); rerender(); }); });
}

window.Pages.sales = { render };
Object.assign(window.Dialogs, { sell: sellDialog, sale: saleDialog, manualSale: manualDialog });
})();

// typing a buyer by hand: choosing ✏️ shows the text field, and the new name appears in the list next time
document.addEventListener('change', (e) => {
  const sel = e.target.closest && e.target.closest('select[data-chpick]'); if (!sel) return;
  const box = sel.closest('.modal') && sel.closest('.modal').querySelector('[data-chnew]'); if (!box) return;
  box.hidden = sel.value !== 'new'; const inp = box.querySelector('input'); if (sel.value === 'new') inp.focus(); else inp.value = '';
});
