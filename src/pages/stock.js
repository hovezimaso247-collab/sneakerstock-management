// Sklad: every physical piece, filters, bulk actions, adding goods, piece and product detail.
(function () {
'use strict';
const { C, api, $, $$, esc, kc, num, ic, toast, call, modal, confirmBox, formData, onSave, refs, loadRefs, mainWh, opts, whOptions, mapOpts, listOpts, datalists, statusPill, whPill, thumb, prodCell, moneyIn, onType } = window.U;

const STATUS_FILTER = [['aktivni', 'Skladem + vystavené'], ['skladem', 'Skladem'], ['vystaveno', 'Vystaveno'], ['prodane', 'Prodané'], ['vraceno', 'Vrácené (na cestě)'], ['odepsano', 'Odepsané'], ['vse', 'Vše']];
const SORTS = [['new', 'Nejnovější'], ['name', 'Název A–Z'], ['size', 'Velikost'], ['price', 'Nákupní cena'], ['bought', 'Datum nákupu']];

async function render(m, st, extra, alive) {
  st.sel = st.sel || new Set(); st.status = st.status || 'aktivni'; st.sort = st.sort || 'new';
  if (extra && extra.warehouse_id) { st.wh = String(extra.warehouse_id); st.status = 'aktivni'; }
  if (extra && extra.product_id) { st.q = extra.sku || ''; }
  const f = { warehouse_id: st.wh || undefined, status: st.status, condition: st.condition || undefined, size: st.size || undefined, brand: st.brand || undefined, q: st.q || undefined, sort: st.sort };
  const L = await api.call('listItems', f); if (!alive()) return;
  const visible = new Set(L.rows.map(r => r.id)); for (const id of [...st.sel]) if (!visible.has(id)) st.sel.delete(id);
  const selRows = L.rows.filter(r => st.sel.has(r.id));
  m.innerHTML = `
    <div class="top"><div><h1>Sklad</h1><p>${num(L.count)} ks · nákupní hodnota ${kc(L.value)}</p></div><span class="sp"></span>
      <button class="btn primary" id="add">${ic('plus')}Přidat zboží</button></div>
    <div class="toolbar">
      <select id="f-wh">${whOptions(st.wh, 'Všechny sklady')}</select>
      <select id="f-status">${opts(STATUS_FILTER, st.status)}</select>
      <select id="f-cond">${mapOpts(C.CONDITIONS, st.condition, 'Každý stav zboží')}</select>
      <select id="f-brand">${listOpts(refs.options.brands, st.brand, 'Všechny značky')}</select>
      <select id="f-size">${listOpts(refs.options.sizes, st.size, 'Všechny velikosti')}</select>
      <input type="search" id="f-q" placeholder="Hledat název, SKU, poznámku…" value="${esc(st.q || '')}">
      <span class="sp" style="flex:1"></span>
      <select id="f-sort">${opts(SORTS, st.sort)}</select>
    </div>
    ${selRows.length ? `<div class="selbar">Vybráno ${selRows.length} ks · ${kc(selRows.reduce((a, r) => a + r.purchase_price, 0))}<span class="sp"></span>
      ${selRows.length === 1 && C.IN_STOCK.includes(selRows[0].status) ? `<button class="btn sm" data-bulk="sell">${ic('coin')}Prodat</button>` : ''}
      <button class="btn sm" data-bulk="move">${ic('move')}Přesunout</button><button class="btn sm" data-bulk="status">Změnit status</button>
      <button class="btn sm" data-bulk="delete">${ic('trash')}Smazat</button><button class="btn sm" data-bulk="clear">Zrušit výběr</button></div>` : ''}
    ${L.rows.length ? `<div class="tablewrap"><table class="t"><thead><tr><th class="cb"><input type="checkbox" id="all" ${selRows.length && selRows.length === L.rows.length ? 'checked' : ''}></th>
      <th>Produkt</th><th>Velikost</th><th>Stav zboží</th><th>Sklad</th><th>Status</th><th class="n">Nákupní cena</th><th>Nákup</th><th>Umístění</th><th></th></tr></thead><tbody>
      ${L.rows.map(r => `<tr class="click ${st.sel.has(r.id) ? 'sel' : ''}" data-id="${r.id}"><td class="cb"><input type="checkbox" data-cb="${r.id}" ${st.sel.has(r.id) ? 'checked' : ''}></td>
        <td>${prodCell(r)}</td><td><b>${esc(r.size)}</b></td><td>${esc(C.CONDITIONS[r.condition])}</td><td>${esc(r.warehouse_name)}</td><td>${statusPill(r.status)}</td>
        <td class="n">${kc(r.purchase_price)}</td><td class="small">${C.fmtDate(r.bought_at)}${r.supplier ? `<br><span class="muted">${esc(r.supplier)}</span>` : ''}</td><td class="small muted">${esc(r.location || '')}</td>
        <td>${C.IN_STOCK.includes(r.status) ? `<button class="btn sm" data-sell="${r.id}">Prodat</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : `<div class="panel empty"><h3>${st.q || st.brand || st.size || st.condition || st.wh ? 'Nic neodpovídá filtrům' : 'Sklad je zatím prázdný'}</h3><p>${st.q || st.brand || st.size || st.condition || st.wh ? 'Zkus filtry upravit.' : 'Přidej první zboží tlačítkem nahoře, nebo zaeviduj celý nákup v Nákupech.'}</p></div>`}`;

  const rerender = () => window.App.refresh();
  const bind = (id, key) => { $(id, m).onchange = (e) => { st[key] = e.target.value; rerender(); }; };
  bind('#f-wh', 'wh'); bind('#f-status', 'status'); bind('#f-cond', 'condition'); bind('#f-brand', 'brand'); bind('#f-size', 'size'); bind('#f-sort', 'sort');
  onType($('#f-q', m), (v) => { st.q = v; rerender().then(() => { const q = $('#f-q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }); });
  $('#add', m).onclick = () => addDialog(rerender);
  const all = $('#all', m); if (all) all.onchange = () => { if (all.checked) L.rows.forEach(r => st.sel.add(r.id)); else st.sel.clear(); rerender(); };
  $$('[data-cb]', m).forEach(cb => { cb.onclick = (e) => e.stopPropagation(); cb.onchange = () => { const id = +cb.dataset.cb; cb.checked ? st.sel.add(id) : st.sel.delete(id); rerender(); }; });
  $$('tr[data-id]', m).forEach(tr => tr.onclick = (e) => { if (e.target.closest('button,input')) return; itemDialog(+tr.dataset.id, rerender); });
  $$('[data-sell]', m).forEach(b => b.onclick = (e) => { e.stopPropagation(); window.Dialogs.sell(+b.dataset.sell, rerender); });
  $$('[data-bulk]', m).forEach(b => b.onclick = async () => {
    const list = [...st.sel]; const k = b.dataset.bulk;
    if (k === 'clear') { st.sel.clear(); return rerender(); }
    if (k === 'sell') return window.Dialogs.sell(list[0], () => { st.sel.clear(); rerender(); });
    if (k === 'move') return moveDialog(list, () => { st.sel.clear(); rerender(); });
    if (k === 'status') return statusDialog(list, () => { st.sel.clear(); rerender(); });
    if (k === 'delete' && await confirmBox('Smazat kusy?', `Opravdu smazat ${list.length} ks ze skladu? Použij to jen u chybně zadaných kusů. Prodané kusy smazat nejde.`, { ok: 'Smazat', danger: true })) {
      await call('deleteItems', list); st.sel.clear(); toast('Smazáno'); await loadRefs(); rerender();
    }
  });
}

// ---------- add goods ----------
function lineRow(l = {}) {
  return `<div class="ln" style="grid-template-columns:1.2fr .6fr 1fr 28px"><input type="text" data-l="size" list="dl-sizes" placeholder="např. 42 nebo 41 1/3" value="${esc(l.size || '')}">
    <input type="number" data-l="qty" min="1" max="500" value="${esc(l.qty || 1)}"><input type="text" data-l="purchase_price" inputmode="decimal" placeholder="Kč" value="${esc(l.purchase_price || '')}"><button class="x" data-x title="Odebrat">×</button></div>`;
}
function wireLines(root) {
  const box = $('.lines', root);
  const wire = () => { $$('[data-x]', box).forEach(b => b.onclick = () => { if ($$('.ln:not(.head)', box).length > 1) b.closest('.ln').remove(); }); };
  $('[data-addline]', root).onclick = () => { const last = $$('.ln:not(.head)', box).pop(); const price = last ? $('[data-l=purchase_price]', last).value : ''; box.insertAdjacentHTML('beforeend', lineRow({ purchase_price: price })); wire(); $$('.ln:not(.head) [data-l=size]', box).pop().focus(); };
  wire();
}
const readLines = (root) => $$('.lines .ln:not(.head)', root).map(r => ({ size: $('[data-l=size]', r).value.trim(), qty: Number($('[data-l=qty]', r).value || 1), purchase_price: $('[data-l=purchase_price]', r).value.trim() }));
// SKU box: fills name/brand/category of a known product
function wireSku(root) {
  const sku = $('[name=sku]', root), info = $('[data-pinfo]', root); let t;
  const lookup = async () => {
    const p = await api.call('productBySku', sku.value).catch(() => null);
    if (p) { for (const k of ['name', 'brand', 'category']) { const el = $(`[name=${k}]`, root); if (el && !el.dataset.touched) el.value = p[k] || ''; } info.innerHTML = `<span class="pill ok">Známý produkt</span>`; }
    else info.innerHTML = sku.value.trim() ? '<span class="pill">Nový produkt</span>' : '';
  };
  sku.oninput = () => { clearTimeout(t); t = setTimeout(lookup, 250); };
  sku.onchange = lookup;
  $$('[name=name],[name=brand],[name=category]', root).forEach(el => el.addEventListener('input', () => { el.dataset.touched = '1'; }));
  api.call('findProducts', '', 400).then(list => { $('#dl-products', root).innerHTML = list.map(p => `<option value="${esc(p.sku)}">${esc(p.name)}</option>`).join(''); }).catch(() => {});
}
function addDialog(done, preset = {}) {
  modal(`<h2>Přidat zboží</h2>${datalists()}<datalist id="dl-products"></datalist>
    <div class="form">
      <label class="f">SKU / style code <b>*</b><input type="text" name="sku" list="dl-products" placeholder="např. DD1391-100" value="${esc(preset.sku || '')}" autofocus></label>
      <label class="f">Název <b>*</b><input type="text" name="name" value="${esc(preset.name || '')}"></label>
      <div data-pinfo class="wide" style="margin-top:-6px"></div>
      <label class="f">Značka<input type="text" name="brand" list="dl-brands" value="${esc(preset.brand || '')}"></label>
      <label class="f">Kategorie<input type="text" name="category" list="dl-cats" value="${esc(preset.category || '')}"></label>
      <label class="f">Sklad <b>*</b><select name="warehouse_id">${whOptions(preset.warehouse_id || mainWh()?.id)}</select></label>
      <label class="f">Stav zboží <b>*</b><select name="condition">${mapOpts(C.CONDITIONS, 'nove')}</select></label>
      <label class="f">Datum nákupu<input type="date" name="bought_at" value="${C.isoDay()}"></label>
      <label class="f">Dodavatel<input type="text" name="supplier" list="dl-suppliers"></label>
      <label class="f">Umístění ve skladu<input type="text" name="location" placeholder="např. regál B3"></label>
      <label class="f">Poznámka<input type="text" name="note"></label>
    </div>
    <h3 class="sec">Velikosti a ceny</h3>
    <div class="lines" data-skip><div class="ln head" style="grid-template-columns:1.2fr .6fr 1fr 28px"><span>Velikost *</span><span>Počet kusů</span><span>Nákupní cena za kus *</span><span></span></div>${lineRow()}</div>
    <button class="btn sm ghost" data-addline style="margin-top:8px">${ic('plus')}Další velikost</button>
    <div class="foot"><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>Přidat do skladu</button></div>`,
  (root, close) => {
    wireSku(root); wireLines(root); if (preset.sku) $('[name=sku]', root).onchange();
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => {
      const ids = await call('addItems', { ...formData(root), lines: readLines(root) });
      toast(`Přidáno ${ids.length} ks`); close(); await loadRefs(); done && done();
    });
  });
}

// ---------- bulk ----------
function moveDialog(list, done) {
  modal(`<h2>Přesunout ${list.length} ks</h2><div class="form">
    <label class="f wide">Do skladu<select name="to">${whOptions('')}</select></label>
    <label class="f">Datum<input type="date" name="date" value="${C.isoDay()}"></label><label class="f">Poznámka<input type="text" name="note"></label></div>
    <div class="foot"><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>Přesunout</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { const d = formData(root); const n = await call('moveItems', list, d.to, { date: d.date, note: d.note }); toast(`Přesunuto ${n} ks`); close(); await loadRefs(); done(); });
  });
}
function statusDialog(list, done) {
  modal(`<h2>Změnit status ${list.length} ks</h2><p class="muted">Ručně jde přepínat mezi Skladem a Vystaveno (např. když kus vystavíš na web mimo aplikaci). Prodej a vratka mění status samy.</p>
    <div class="form"><label class="f wide">Nový status<select name="status">${opts([['skladem', 'Skladem'], ['vystaveno', 'Vystaveno']], 'vystaveno')}</select></label></div>
    <div class="foot"><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>Uložit</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { const n = await call('setItemsStatus', list, formData(root).status); toast(`Změněno u ${n} ks`); close(); done(); });
  });
}

// ---------- piece detail ----------
async function itemDialog(id, done) {
  const it = await call('getItem', id);
  const editable = C.IN_STOCK.includes(it.status);
  const hist = [
    ...it.transfers.map(t => ({ at: t.date, text: `Přesun ${esc(t.from_name || '?')} → <b>${esc(t.to_name || '?')}</b>${t.note ? ` <span class="muted">(${esc(t.note)})</span>` : ''}` })),
    ...it.sales.map(s => ({ at: s.date, text: `Prodej na <b>${esc(s.channel_name || '?')}</b> za ${kc(s.price, s.currency)}${s.order_no ? ` · obj. ${esc(s.order_no)}` : ''}`, sale: s.id })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  modal(`<h2>${thumb(it.image)}<span>${esc(it.name)} <span class="muted" style="font-weight:600;font-size:16px">vel. ${esc(it.size)}</span></span>${statusPill(it.status)}</h2>
    <p class="muted" style="margin-top:-8px">SKU ${esc(it.sku)}${it.brand ? ' · ' + esc(it.brand) : ''} · kus #${it.id} · ve skladu <b>${esc(it.warehouse_name)}</b></p>
    ${datalists()}
    <div class="form three">
      <label class="f">Velikost<input type="text" name="size" list="dl-sizes" value="${esc(it.size)}"></label>
      <label class="f">Stav zboží<select name="condition">${mapOpts(C.CONDITIONS, it.condition)}</select></label>
      <label class="f">Nákupní cena (Kč)<input type="text" name="purchase_price" value="${esc(moneyIn(it.purchase_price))}"></label>
      <label class="f">Status<select name="status" ${editable ? '' : 'disabled'}>${editable ? opts([['skladem', 'Skladem'], ['vystaveno', 'Vystaveno']], it.status) : `<option>${esc(C.STATUSES[it.status])}</option>`}</select></label>
      <label class="f">Datum nákupu<input type="date" name="bought_at" value="${esc(it.bought_at || '')}"></label>
      <label class="f">Dodavatel<input type="text" name="supplier" list="dl-suppliers" value="${esc(it.supplier || '')}"></label>
      <label class="f">Umístění ve skladu<input type="text" name="location" value="${esc(it.location || '')}"></label>
      <label class="f wide" style="grid-column:span 2">Poznámka<input type="text" name="note" value="${esc(it.note || '')}"></label>
    </div>
    ${it.wh_kind === 'external' ? '<p class="small muted">Kus je v externím skladu: nákupní cena = částka, kterou vlastníkovi vyplatíš (u provize se při prodeji počítá z ceny).</p>' : ''}
    <h3 class="sec">Historie</h3>
    ${hist.length ? `<div class="list">${hist.map(h => `<div class="li"><span class="muted small" style="width:90px">${C.fmtDate(h.at)}</span><span class="sp">${h.text}</span>${h.sale ? `<button class="btn sm" data-sale="${h.sale}">Otevřít prodej</button>` : ''}</div>`).join('')}</div>` : '<p class="muted small">Zatím žádné přesuny ani prodeje.</p>'}
    <div class="foot"><button class="btn danger ghost" data-del ${it.sales.length ? 'disabled title="Kus má prodej"' : ''}>${ic('trash')}Smazat</button><button class="btn ghost" data-prod>${ic('edit')}Produkt a fotky</button>
      ${editable ? `<button class="btn ghost" data-move>${ic('move')}Přesunout</button>` : ''}<span class="sp"></span>
      ${editable ? '<button class="btn" data-sell>Prodat</button>' : ''}<button class="btn" data-close>Zavřít</button><button class="btn primary" data-save>Uložit</button></div>`,
  (root, close) => {
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { const d = formData(root); if (!editable) delete d.status; await call('updateItem', id, d); toast('Uloženo'); close(); await loadRefs(); done(); });
    const sell = $('[data-sell]', root); if (sell) sell.onclick = () => { close(); window.Dialogs.sell(id, done); };
    const mv = $('[data-move]', root); if (mv) mv.onclick = () => { close(); moveDialog([id], done); };
    $('[data-prod]', root).onclick = () => { close(); productDialog(it.product_id, done); };
    $$('[data-sale]', root).forEach(b => b.onclick = () => { close(); window.Dialogs.sale(+b.dataset.sale, done); });
    $('[data-del]', root).onclick = async () => { if (await confirmBox('Smazat kus?', 'Kus zmizí ze skladu. Použij to jen u chybně zadaného kusu.', { ok: 'Smazat', danger: true })) { await call('deleteItems', [id]); close(); toast('Smazáno'); await loadRefs(); done(); } };
  }, { wide: true });
}

// ---------- product (name, SKU, photos) ----------
async function productDialog(pid, done) {
  let p = await call('getProduct', pid);
  const photosHtml = () => `${p.images.map((im, i) => `<div class="photo" style="background-image:url('${api.imgUrl(im.file)}')">${i ? `<button class="first" data-first="${im.id}" title="Dát jako hlavní">hlavní</button>` : ''}<button data-rm="${im.id}" title="Odebrat">×</button></div>`).join('')}<div class="photo add" data-addimg>${ic('plus')}<br>Přidat fotky</div>`;
  modal(`<h2>Produkt</h2>${datalists()}<div class="form">
      <label class="f">SKU / style code<input type="text" name="sku" value="${esc(p.sku)}"></label><label class="f">Název<input type="text" name="name" value="${esc(p.name)}"></label>
      <label class="f">Značka<input type="text" name="brand" list="dl-brands" value="${esc(p.brand || '')}"></label><label class="f">Kategorie<input type="text" name="category" list="dl-cats" value="${esc(p.category || '')}"></label>
      <label class="check wide"><input type="checkbox" name="hide_catalog" ${p.hide_catalog ? 'checked' : ''}> Skrýt z katalogu pro zákazníky</label></div>
    <h3 class="sec">Fotky <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">první je hlavní, zmenší se automaticky</span></h3><div class="photos" data-photos data-skip>${photosHtml()}</div>
    <p class="small muted">Skladem ${num(p.counts.in_stock || 0)} ks z ${num(p.counts.total || 0)} evidovaných.</p>
    <div class="foot"><button class="btn ghost" data-items>Zobrazit kusy</button><span class="sp"></span><button class="btn" data-close>Zavřít</button><button class="btn primary" data-save>Uložit</button></div>`,
  (root, close) => {
    const wire = () => {
      const box = $('[data-photos]', root); box.innerHTML = photosHtml();
      $('[data-addimg]', box).onclick = async () => { const r = await window.U.sys('addProductImages', pid).catch(() => null); if (r) { p = r; wire(); } };
      $$('[data-rm]', box).forEach(b => b.onclick = async () => { const r = await window.U.sys('removeProductImage', +b.dataset.rm).catch(() => null); if (r) { p = r; wire(); } });
      $$('[data-first]', box).forEach(b => b.onclick = async () => { p = await call('moveProductImageFirst', +b.dataset.first); wire(); });
    };
    wire();
    $('[data-close]', root).onclick = () => { close(); done && done(); };
    $('[data-items]', root).onclick = () => { close(); window.App.go('stock', { product_id: pid, sku: p.sku }); };
    onSave($('[data-save]', root), async () => { await call('saveProduct', { id: pid, ...formData(root) }); toast('Uloženo'); close(); await loadRefs(); done && done(); });
  });
}

window.Pages.stock = { render };
Object.assign(window.Dialogs, { addItems: addDialog, item: itemDialog, product: productDialog, move: moveDialog, lineRow, wireLines, readLines, wireSku });
})();
