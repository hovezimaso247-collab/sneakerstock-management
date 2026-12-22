// Sklad: every physical piece, filters, bulk actions, adding goods, piece and product detail.
(function () {
'use strict';
const { listPlats, platName, platShort, C, api, $, $$, esc, kc, num, ic, toast, call, modal, confirmBox, formData, onSave, refs, loadRefs, mainWh, opts, whOptions, mapOpts, listOpts, datalists, condPicker, condOptions, statusPill, whPill, thumb, prodCell, moneyIn, onType } = window.U;

const STATUS_FILTER = [['aktivni', 'Skladem + vystavené'], ['skladem', 'Skladem'], ['vystaveno', 'Vystaveno'], ['prodane', 'Prodané'], ['vraceno', 'Vrácené (na cestě)'], ['odepsano', 'Odepsané'], ['vse', 'Vše']];
const SORTS = [['new', 'Nejnovější'], ['name', 'Název A–Z'], ['size', 'Velikost'], ['price', 'Nákupní cena'], ['bought', 'Datum nákupu']];

async function render(m, st, extra, alive) {
  st.sel = st.sel || new Set(); st.status = st.status || 'aktivni'; st.sort = st.sort || 'new';
  if (extra && extra.warehouse_id) { st.wh = String(extra.warehouse_id); st.status = 'aktivni'; }
  if (extra && extra.product_id) { st.q = extra.sku || ''; }
  const f = { missing: st.missing || undefined, warehouse_id: st.wh || undefined, status: st.status, condition: st.condition || undefined, size: st.size || undefined, brand: st.brand || undefined, q: st.q || undefined, sort: st.sort };
  const [L, imgs] = await Promise.all([api.call('listItems', f), api.call('imageStats').catch(() => ({ missing: 0 }))]); if (!alive()) return;
  const visible = new Set(L.rows.map(r => r.id)); for (const id of [...st.sel]) if (!visible.has(id)) st.sel.delete(id);
  const selRows = L.rows.filter(r => st.sel.has(r.id));
  m.innerHTML = `
    <div class="top"><div><h1>Sklad</h1><p>${num(L.count)} ks · nákupní hodnota ${kc(L.value)}</p></div><span class="sp"></span>
      <button class="btn" id="imgs">${ic('img')}${imgJob && imgJob.state === 'running' ? `Hledám obrázky ${imgJob.done}/${imgJob.total}` : imgs.missing ? `Dohledat obrázky (${num(imgs.missing)})` : 'Obrázky'}</button>
      <button class="btn primary" id="add">${ic('plus')}Přidat zboží</button></div>
    <div class="toolbar">
      <select id="f-wh">${whOptions(st.wh, 'Všechny sklady')}</select>
      <select id="f-status">${opts(STATUS_FILTER, st.status)}</select>
      <select id="f-cond">${condOptions(st.condition, 'Každý stav zboží')}</select>
      <select id="f-brand">${listOpts(refs.options.brands, st.brand, 'Všechny značky')}</select>
      <select id="f-size">${listOpts(refs.options.sizes, st.size, 'Všechny velikosti')}</select>
      <select id="f-miss">${opts([['any', 'Chybí na některé platformě'], ['none', 'Nikde nezalistováno'], ...listPlats().map(c => [c.id, 'Chybí na ' + c.name])], st.missing, 'Zalistování: vše')}</select>
      <input type="search" id="f-q" placeholder="Hledat název, SKU, poznámku…" value="${esc(st.q || '')}">
      <span class="sp" style="flex:1"></span>
      <select id="f-sort">${opts(SORTS, st.sort)}</select>
    </div>
    ${selRows.length ? `<div class="selbar">Vybráno ${selRows.length} ks · ${kc(selRows.reduce((a, r) => a + r.purchase_price, 0))}<span class="sp"></span>
      ${selRows.length === 1 && C.IN_STOCK.includes(selRows[0].status) ? `<button class="btn sm" data-bulk="sell">${ic('coin')}Prodat</button>` : ''}
      <button class="btn sm" data-bulk="move">${ic('move')}Sklad</button><button class="btn sm" data-bulk="cond">Stav zboží</button><button class="btn sm" data-bulk="list">Zalistování</button>
      <button class="btn sm" data-bulk="status">Status</button><button class="btn sm" data-bulk="edit">${ic('edit')}Upravit</button>
      <button class="btn sm" data-bulk="delete">${ic('trash')}Smazat</button><button class="btn sm" data-bulk="clear">Zrušit výběr</button></div>` : ''}
    ${L.rows.length ? `<div class="tablewrap"><table class="t"><thead><tr><th class="cb"><input type="checkbox" id="all" ${selRows.length && selRows.length === L.rows.length ? 'checked' : ''}></th>
      <th>Produkt</th><th>Velikost</th><th>Stav zboží</th><th>Sklad</th><th>Status</th><th>Zalistováno</th><th class="n">Nákupní cena</th><th>Nákup</th><th>Umístění</th><th></th></tr></thead><tbody>
      ${L.rows.map(r => `<tr class="click ${st.sel.has(r.id) ? 'sel' : ''}" data-id="${r.id}"><td class="cb"><input type="checkbox" data-cb="${r.id}" ${st.sel.has(r.id) ? 'checked' : ''}></td>
        <td>${prodCell(r)}</td><td><b>${esc(r.size)}</b></td><td class="small">${esc(C.condLabel(r.condition))}</td><td>${esc(r.warehouse_name)}</td><td>${statusPill(r.status)}</td><td>${platCell(r)}</td>
        <td class="n">${kc(r.purchase_price)}</td><td class="small">${C.fmtDate(r.bought_at)}${r.supplier ? `<br><span class="muted">${esc(r.supplier)}</span>` : ''}</td><td class="small muted">${esc(r.location || '')}</td>
        <td>${C.IN_STOCK.includes(r.status) ? `<button class="btn sm" data-sell="${r.id}">Prodat</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : `<div class="panel empty"><h3>${st.q || st.brand || st.size || st.condition || st.wh ? 'Nic neodpovídá filtrům' : 'Sklad je zatím prázdný'}</h3><p>${st.q || st.brand || st.size || st.condition || st.wh ? 'Zkus filtry upravit.' : 'Přidej první zboží tlačítkem nahoře, nebo zaeviduj celý nákup v Nákupech.'}</p></div>`}`;

  const rerender = () => window.App.refresh();
  const bind = (id, key) => { $(id, m).onchange = (e) => { st[key] = e.target.value; rerender(); }; };
  bind('#f-wh', 'wh'); bind('#f-status', 'status'); bind('#f-cond', 'condition'); bind('#f-brand', 'brand'); bind('#f-size', 'size'); bind('#f-sort', 'sort'); bind('#f-miss', 'missing');
  onType($('#f-q', m), (v) => { st.q = v; rerender().then(() => { const q = $('#f-q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }); });
  $('#add', m).onclick = () => addDialog(rerender);
  const ib = $('#imgs', m); if (ib) ib.onclick = () => imagesDialog(imgs, rerender);
  const all = $('#all', m); if (all) all.onchange = () => { if (all.checked) L.rows.forEach(r => st.sel.add(r.id)); else st.sel.clear(); rerender(); };
  $$('[data-cb]', m).forEach(cb => { cb.onclick = (e) => e.stopPropagation(); cb.onchange = () => { const id = +cb.dataset.cb; cb.checked ? st.sel.add(id) : st.sel.delete(id); rerender(); }; });
  $$('tr[data-id]', m).forEach(tr => tr.onclick = (e) => { if (e.target.closest('button,input')) return; itemDialog(+tr.dataset.id, rerender); });
  $$('[data-sell]', m).forEach(b => b.onclick = (e) => { e.stopPropagation(); window.Dialogs.sell(+b.dataset.sell, rerender); });
  $$('[data-plats]', m).forEach(c => c.onclick = (e) => { e.stopPropagation(); listingDialog([+c.dataset.plats], rerender, L.rows.find(r => r.id === +c.dataset.plats)); });
  $$('[data-bulk]', m).forEach(b => b.onclick = async () => {
    const list = [...st.sel]; const k = b.dataset.bulk;
    if (k === 'clear') { st.sel.clear(); return rerender(); }
    if (k === 'sell') return window.Dialogs.sell(list[0], () => { st.sel.clear(); rerender(); });
    if (k === 'move') return moveDialog(list, () => { st.sel.clear(); rerender(); });
    if (k === 'status') return statusDialog(list, () => { st.sel.clear(); rerender(); });
    if (k === 'cond') return condDialog(list, () => { st.sel.clear(); rerender(); });
    if (k === 'list') return listingDialog(list, () => { st.sel.clear(); rerender(); });
    if (k === 'edit') return editDialog(list, () => { st.sel.clear(); rerender(); });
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
      <label class="f">SKU / style code<input type="text" name="sku" list="dl-products" placeholder="např. DD1391-100" value="${esc(preset.sku || '')}" autofocus></label>
      <label class="f">Název <b>*</b><input type="text" name="name" value="${esc(preset.name || '')}"></label>
      <div data-pinfo class="wide" style="margin-top:-6px"></div>
      <label class="f">Značka<input type="text" name="brand" list="dl-brands" value="${esc(preset.brand || '')}"></label>
      <label class="f">Kategorie<input type="text" name="category" list="dl-cats" value="${esc(preset.category || '')}"></label>
      <label class="f">Sklad <b>*</b><select name="warehouse_id">${whOptions(preset.warehouse_id || mainWh()?.id)}</select></label>
      <label class="f">Stav zboží<span>${condPicker('nove')}</span></label>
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

// ---------- platforms a piece is listed on ----------
function platCell(r) {
  if (!C.IN_STOCK.includes(r.status)) return r.listed.length ? `<div class="plats">${r.listed.map(c => `<span class="chip">${esc(platShort(c))}</span>`).join('')}</div>` : '';
  if (!r.missing.length && r.listed.length) return `<div class="plats" data-plats="${r.id}" title="Zalistováno na: ${esc(r.listed.map(platName).join(', '))}"><span class="pill ok">✓ všude (${r.listed.length})</span></div>`;
  const miss = r.missing.length ? `<span class="pill ${r.listed.length ? 'warn' : 'bad'}" title="Chybí na: ${esc(r.missing.map(platName).join(', '))}">${r.listed.length ? `chybí ${r.missing.length}` : 'nikde'}</span>` : '<span class="pill ok">všude</span>';
  return `<div class="plats" data-plats="${r.id}" title="Kliknutím upravíš zalistování">${r.listed.map(c => `<span class="chip">${esc(platShort(c))}</span>`).join('')}${miss}</div>`;
}
// one piece: tick the platforms; more pieces: add / remove / leave per platform
function listingDialog(list, done, one) {
  const single = list.length === 1; const P = listPlats();
  if (!P.length) return toast('Žádná platforma není zapnutá pro listování (Nastavení → Prodejní kanály).', true);
  const has = new Set(single && one ? one.listed : []);
  modal(`<h2>Zalistování ${single ? (one ? esc(one.name) + ` <span class="muted" style="font-size:16px">vel. ${esc(one.size)}</span>` : '') : `${list.length} ks`}</h2>
    <p class="muted" style="margin-top:-6px">${single ? 'Zaškrtni platformy, kde je kus vystavený. Kde chybí, uvidíš ve Skladu u kusu i ve filtru.' : 'U každé platformy vyber, jestli ji vybraným kusům přidat, nebo odebrat.'}</p>
    <div class="platgrid">${P.map(c => single
      ? `<label class="${has.has(c.id) ? 'on' : ''}"><input type="checkbox" data-pl="${c.id}" ${has.has(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`
      : `<label>${esc(c.name)}<select data-pl="${c.id}"><option value="">Nechat</option><option value="add">Přidat</option><option value="remove">Odebrat</option></select></label>`).join('')}</div>
    ${single ? '<div class="row" style="margin-top:10px"><button class="btn sm ghost" data-allpl>Zaškrtnout vše</button><button class="btn sm ghost" data-nopl>Zrušit vše</button></div>' : '<div class="row" style="margin-top:10px"><button class="btn sm ghost" data-allpl>Přidat všude</button></div>'}
    <div class="foot"><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>Uložit</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    $$('input[data-pl]', root).forEach(cb => cb.onchange = () => cb.closest('label').classList.toggle('on', cb.checked));
    const all = $('[data-allpl]', root); if (all) all.onclick = () => { $$('[data-pl]', root).forEach(e => { if (e.type === 'checkbox') { e.checked = true; e.onchange(); } else e.value = 'add'; }); };
    const none = $('[data-nopl]', root); if (none) none.onclick = () => { $$('input[data-pl]', root).forEach(e => { e.checked = false; e.onchange(); }); };
    onSave($('[data-save]', root), async () => {
      if (single) await call('setItemListings', list[0], $$('input[data-pl]', root).filter(e => e.checked).map(e => +e.dataset.pl));
      else { const pick = (v) => $$('select[data-pl]', root).filter(e => e.value === v).map(e => +e.dataset.pl); const n = await call('bulkListings', list, { add: pick('add'), remove: pick('remove') }); toast(`Upraveno u ${n} ks`); }
      if (single) toast('Uloženo'); close(); done();
    });
  });
}
function condDialog(list, done) {
  modal(`<h2>Stav zboží u ${list.length} ks</h2><p class="muted">Vybraný stav se nastaví všem vybraným kusům (původní stav se přepíše).</p>
    <div class="form"><label class="f wide">Stav zboží<span>${condPicker('nove')}</span></label></div>
    <div class="foot"><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>Uložit</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { const n = await call('setItemsFields', list, { condition: formData(root).condition }); toast(`Změněno u ${n} ks`); close(); await loadRefs(); done(); });
  });
}
function editDialog(list, done) {
  const row = (k, label, input) => `<label class="check"><input type="checkbox" data-use="${k}"> ${label}</label><label class="f" style="margin:0">${input}</label>`;
  modal(`<h2>Upravit ${list.length} ks</h2><p class="muted">Zaškrtni, co se má změnit. Ostatní údaje zůstanou, jak jsou.</p>${datalists()}
    <div class="form" style="grid-template-columns:220px 1fr;align-items:center">
      ${row('location', 'Umístění ve skladu', '<input type="text" name="location" placeholder="např. regál B3">')}
      ${row('purchase_price', 'Nákupní cena (Kč)', '<input type="text" name="purchase_price" inputmode="decimal">')}
      ${row('bought_at', 'Datum nákupu', `<input type="date" name="bought_at" value="${C.isoDay()}"><span class="small muted" style="display:block;margin-top:4px">Prázdné pole datum nákupu smaže.</span>`)}
      ${row('supplier', 'Dodavatel', '<input type="text" name="supplier" list="dl-suppliers">')}
      ${row('note', 'Poznámka', '<input type="text" name="note">')}
    </div>
    <div class="foot"><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>Uložit</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    $$('.form input[name]', root).forEach(i => i.addEventListener('input', () => { $(`[data-use=${i.name}]`, root).checked = true; }));
    onSave($('[data-save]', root), async () => {
      const d = formData(root); const patch = {}; $$('[data-use]', root).filter(c => c.checked).forEach(c => { patch[c.dataset.use] = d[c.dataset.use]; });
      if (!Object.keys(patch).length) return toast('Zaškrtni, co se má změnit.', true);
      const n = await call('setItemsFields', list, patch); toast(`Upraveno ${n} ks`); close(); await loadRefs(); done();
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
      <label class="f" style="grid-column:span 2">Stav zboží<span>${condPicker(it.condition)}</span></label>
      <label class="f">Nákupní cena (Kč)<input type="text" name="purchase_price" value="${esc(moneyIn(it.purchase_price))}"></label>
      <label class="f">Status<select name="status" ${editable ? '' : 'disabled'}>${editable ? opts([['skladem', 'Skladem'], ['vystaveno', 'Vystaveno']], it.status) : `<option>${esc(C.STATUSES[it.status])}</option>`}</select></label>
      <label class="f">Datum nákupu<input type="date" name="bought_at" value="${esc(it.bought_at || '')}"></label>
      <label class="f">Dodavatel<input type="text" name="supplier" list="dl-suppliers" value="${esc(it.supplier || '')}"></label>
      <label class="f">Umístění ve skladu<input type="text" name="location" value="${esc(it.location || '')}"></label>
      <label class="f wide" style="grid-column:span 2">Poznámka<input type="text" name="note" value="${esc(it.note || '')}"></label>
    </div>
    ${it.wh_kind === 'external' ? '<p class="small muted">Kus je v externím skladu: nákupní cena = částka, kterou vlastníkovi vyplatíš (u provize se při prodeji počítá z ceny).</p>' : ''}
    ${editable && listPlats().length ? `<h3 class="sec">Zalistováno na</h3><div class="platgrid" data-skip>${listPlats().map(c => `<label class="${it.listed.includes(c.id) ? 'on' : ''}"><input type="checkbox" data-pl="${c.id}" ${it.listed.includes(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('')}</div>` : ''}
    <h3 class="sec">Historie</h3>
    ${hist.length ? `<div class="list">${hist.map(h => `<div class="li"><span class="muted small" style="width:90px">${C.fmtDate(h.at)}</span><span class="sp">${h.text}</span>${h.sale ? `<button class="btn sm" data-sale="${h.sale}">Otevřít prodej</button>` : ''}</div>`).join('')}</div>` : '<p class="muted small">Zatím žádné přesuny ani prodeje.</p>'}
    <div class="foot"><button class="btn danger ghost" data-del ${it.sales.length ? 'disabled title="Kus má prodej"' : ''}>${ic('trash')}Smazat</button><button class="btn ghost" data-prod>${ic('edit')}Produkt a fotky</button>
      ${editable ? `<button class="btn ghost" data-move>${ic('move')}Přesunout</button>` : ''}<span class="sp"></span>
      ${editable ? '<button class="btn" data-sell>Prodat</button>' : ''}<button class="btn" data-close>Zavřít</button><button class="btn primary" data-save>Uložit</button></div>`,
  (root, close) => {
    $('[data-close]', root).onclick = close;
    $$('input[data-pl]', root).forEach(cb => cb.onchange = () => cb.closest('label').classList.toggle('on', cb.checked));
    onSave($('[data-save]', root), async () => {
      const d = formData(root); if (!editable) delete d.status; await call('updateItem', id, d);
      const want = $$('input[data-pl]', root).filter(e => e.checked).map(e => +e.dataset.pl).sort().join(); if (editable && listPlats().length && want !== [...it.listed].sort().join()) await call('setItemListings', id, want ? want.split(',').map(Number) : []);
      toast('Uloženo'); close(); await loadRefs(); done();
    });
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
  const photosHtml = () => `${p.images.map((im, i) => `<div class="photo" data-view="${api.imgUrl(im.file)}" style="background-image:url('${api.imgUrl(im.file)}')">${i ? `<button class="first" data-first="${im.id}" title="Dát jako hlavní">hlavní</button>` : ''}<button data-rm="${im.id}" title="Odebrat">×</button><button class="flip" data-flip="${im.id}" title="Zrcadlově otočit (špička na druhou stranu)">⇄</button></div>`).join('')}<div class="photo add" data-addimg>${ic('plus')}<br>Přidat fotky</div>`;
  modal(`<h2>Produkt</h2>${datalists()}<div class="form">
      <label class="f">SKU / style code<input type="text" name="sku" value="${esc(p.sku)}"></label><label class="f">Název<input type="text" name="name" value="${esc(p.name)}"></label>
      <label class="f">Značka<input type="text" name="brand" list="dl-brands" value="${esc(p.brand || '')}"></label><label class="f">Kategorie<input type="text" name="category" list="dl-cats" value="${esc(p.category || '')}"></label>
      <label class="check wide"><input type="checkbox" name="hide_catalog" ${p.hide_catalog ? 'checked' : ''}> Skrýt z katalogu pro zákazníky</label></div>
    <h3 class="sec">Fotky <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">první je hlavní, zmenší se automaticky</span></h3><div class="photos" data-photos data-skip>${photosHtml()}</div>
    <div class="row" style="margin-top:10px" data-skip><button class="btn sm" data-stockx>${ic('sync')}Najít obrázek podle SKU</button><button class="btn sm ghost" data-manual>Ručně na StockX</button><button class="btn sm ghost" data-goat>Ručně na GOAT</button>
      <input type="text" data-imgurl placeholder="nebo vlož odkaz na obrázek (https://…)" style="flex:1;min-width:220px"><button class="btn sm" data-imgurl-go>Přidat</button></div>
    <p class="small muted">Skladem ${num(p.counts.in_stock || 0)} ks z ${num(p.counts.total || 0)} evidovaných.</p>
    <div class="foot"><button class="btn ghost" data-items>Zobrazit kusy</button><span class="sp"></span><button class="btn" data-close>Zavřít</button><button class="btn primary" data-save>Uložit</button></div>`,
  (root, close) => {
    const wire = () => {
      const box = $('[data-photos]', root); box.innerHTML = photosHtml();
      $('[data-addimg]', box).onclick = async () => { const r = await window.U.sys('addProductImages', pid).catch(() => null); if (r) { p = r; wire(); } };
      $$('[data-rm]', box).forEach(b => b.onclick = async () => { const r = await window.U.sys('removeProductImage', +b.dataset.rm).catch(() => null); if (r) { p = r; wire(); } });
      $$('[data-first]', box).forEach(b => b.onclick = async () => { p = await call('moveProductImageFirst', +b.dataset.first); wire(); });
      $$('[data-flip]', box).forEach(b => b.onclick = async () => { const r = await window.U.sys('flipProductImage', +b.dataset.flip).catch(() => null); if (r) { p = r; wire(); } });
    };
    wire();
    $('[data-close]', root).onclick = () => { close(); done && done(); };
    $('[data-items]', root).onclick = () => { close(); window.App.go('stock', { product_id: pid, sku: p.sku }); };
    $('[data-manual]', root).onclick = () => window.U.sys('open', 'https://stockx.com/search?s=' + encodeURIComponent(p.sku || p.name));
    $('[data-goat]', root).onclick = () => window.U.sys('open', 'https://www.goat.com/search?query=' + encodeURIComponent(p.sku || p.name));
    $('[data-imgurl-go]', root).onclick = async () => { const u = $('[data-imgurl]', root).value.trim(); const r = await window.U.sys('addProductImageUrl', pid, u).catch(() => null); if (r) { p = r; wire(); $('[data-imgurl]', root).value = ''; toast('Obrázek přidán'); } };
    $('[data-stockx]', root).onclick = async (ev) => {
      const b = ev.currentTarget; if (imgJob && imgJob.state === 'running') return toast('Už běží hledání obrázků, počkej na jeho konec.', true);
      b.disabled = true; b.textContent = 'Hledám na StockX a GOAT…';
      watchOne = async (job) => { if (job.state === 'running') return; watchOne = null; b.disabled = false; b.textContent = 'Najít obrázek podle SKU';
        const fresh = await api.call('getProduct', pid).catch(() => null); if (fresh) { p = fresh; wire(); }
        if (job.found) toast('Obrázek nalezen'); else if (job.state === 'blocked') toast('StockX ani GOAT teď hledání nepustily. Zkus to za chvíli nebo ručně.', true); else toast((job.missed[0] && job.missed[0].reason) || 'Na StockX ani GOAT se nenašel', true); };
      await window.U.sys('findImages', { productIds: [pid], force: true });
    };
    onSave($('[data-save]', root), async () => { await call('saveProduct', { id: pid, ...formData(root) }); toast('Uloženo'); close(); await loadRefs(); done && done(); });
  });
}

// ---------- pictures from StockX (the search itself runs in the main process) ----------
let imgJob = null, watchAll = null, watchOne = null;
api.on('images:progress', (job) => { imgJob = job; if (watchAll) watchAll(job); if (watchOne) watchOne(job); });
function imagesDialog(stats, done) {
  modal('<div data-wrap></div>', (root, close) => {
    const wrap = $('[data-wrap]', root);
    const draw = () => {
      const j = imgJob; const running = j && j.state === 'running';
      if (!j) {
        const mins = Math.max(1, Math.round(stats.missing * 7 / 60));
        wrap.innerHTML = `<h2>Dohledat obrázky</h2>
          <p>${stats.missing ? `Ke <b>${num(stats.missing)}</b> produktům skladem chybí obrázek.` : 'Všechny produkty skladem mají obrázek.'} Aplikace je dohledá na <b>StockX</b> podle SKU: najde produkt, ověří, že SKU sedí, a uloží jeho hlavní obrázek. Když má StockX jen otočný 360° obrázek, udělá z něj snímek. Když to nejde ani tak, najde produkt s fotkou na <b>GOAT</b>. Uloží jen obrázek s <b>bílým pozadím</b>. Když takový nenajde, nechá produkt bez obrázku a doplníš ho ručně.</p>
          ${stats.missing ? '' : '<!--'}<p class="small muted">Trvá to zhruba ${mins} min (pár vteřin na produkt, aby to StockX nebral jako útok). Mezitím můžeš normálně pracovat, okno klidně zavři. Produkty bez SKU se hledají podle názvu a uloží se jen při téměř shodném názvu.</p>${stats.missing ? '' : '-->'}
          ${stats.notFound ? `<label class="check"><input type="checkbox" id="retry"> Zkusit znovu i ${num(stats.notFound)} produktů, které se minule nenašly</label>` : ''}
          <div class="panel" style="margin-top:14px"><div class="row"><span class="sp" style="flex:1"><b>Špička doprava</b><br><span class="small muted">Zkontroluje hlavní obrázky bot a ty se špičkou vlevo zrcadlově otočí. Nové obrázky se otáčejí samy.</span></span><button class="btn sm" data-orient>Zkontrolovat a otočit</button></div><div data-orientres></div></div>
          <div class="panel" style="margin-top:14px" data-dark><div class="row"><span class="sp" style="flex:1"><b>Obrázky s tmavým pozadím</b><br><span class="small muted">Najde produkty, jejichž hlavní obrázek nemá bílé pozadí, a umožní ho odebrat.</span></span><button class="btn sm" data-darkscan>Zkontrolovat</button></div><div data-darklist></div></div>
          <div class="foot"><button class="btn" data-close>Zavřít</button>${stats.missing ? `<button class="btn primary" data-start>${ic('img')}Spustit hledání</button>` : ''}</div>`;
      } else {
        const pctDone = j.total ? Math.round(j.done / j.total * 100) : 100;
        wrap.innerHTML = `<h2>Obrázky ze StockX a GOAT ${running ? '<span class="pill">běží</span>' : j.state === 'blocked' ? '<span class="pill bad">zablokováno</span>' : '<span class="pill ok">hotovo</span>'}</h2>
          <div class="bar-h" style="height:10px"><i style="width:${pctDone}%"></i></div>
          <div class="kpis" style="margin-top:14px"><div class="kpi"><span>Prohledáno</span><b>${num(j.done)} / ${num(j.total)}</b></div><div class="kpi lead"><span>Nalezeno</span><b>${num(j.found)}</b></div><div class="kpi"><span>Nenalezeno</span><b>${num(j.missed.length)}</b></div></div>
          ${running ? `<p class="small muted">Teď hledám: ${esc(j.current || '…')}</p>` : ''}
          ${j.state === 'blocked' ? '<div class="banner warn"><div>StockX i GOAT začaly chtít ověření, že nejsi robot, a hledání se zastavilo. Zkus to znovu za pár desítek minut. Co se našlo, zůstává uložené.</div></div>' : ''}
          ${!running && j.missed.length ? `<h3 class="sec">Nenalezené <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">obrázek můžeš přidat ručně v detailu produktu (soubor nebo odkaz)</span></h3>
            <div class="list" style="max-height:260px;overflow:auto">${j.missed.map(x => `<div class="li"><span class="sp">${esc(x.name)} <span class="muted small">${esc(x.sku || '')}</span></span><span class="small muted">${esc(x.reason)}</span><button class="btn sm ghost" data-search="${esc(x.sku || x.name)}">StockX</button><button class="btn sm" data-prod="${x.id}">Otevřít</button></div>`).join('')}</div>` : ''}
          <div class="foot">${running ? '<button class="btn danger" data-stop>Zastavit</button>' : ''}<span class="sp"></span><button class="btn" data-close>Zavřít</button>${running ? '' : '<button class="btn primary" data-again>Nové hledání</button>'}</div>`;
      }
      const on = (sel, fn) => { const e = $(sel, wrap); if (e) e.onclick = fn; };
      on('[data-close]', () => { watchAll = null; close(); done(); });
      on('[data-start]', async () => { const retry = $('#retry', wrap); const r = await window.U.sys('findImages', { retryMisses: !!(retry && retry.checked) }); if (r && r.running) toast('Hledání už běží.'); });
      on('[data-stop]', () => window.U.sys('findImagesStop'));
      on('[data-orient]', async () => {
        const box = $('[data-orientres]', wrap); box.innerHTML = '<p class="small muted">Kontroluju obrázky…</p>';
        const r = await window.U.sys('orientImages').catch(() => null); if (!r) { box.innerHTML = ''; return; }
        box.innerHTML = `<p class="small" style="margin-top:10px">Zkontrolováno ${num(r.checked)} obrázků bot, otočeno <b>${num(r.flipped)}</b>.${r.unsure.length ? ` U ${num(r.unsure.length)} nešlo směr poznat (např. pantofle nebo fotka shora), zkontroluj je očima a případně otoč tlačítkem ⇄ v detailu produktu:` : ''}</p>
          ${r.unsure.length ? `<div class="list" style="max-height:200px;overflow:auto">${r.unsure.map(x => `<div class="li"><span class="thumb" style="background-image:url('${api.imgUrl(x.file)}')"></span><span class="sp">${esc(x.name)} <span class="muted small">${esc(x.sku || '')}</span></span><button class="btn sm" data-prod="${x.product_id}">Otevřít</button></div>`).join('')}</div>` : ''}`;
        $$('[data-prod]', box).forEach(b => b.onclick = () => { watchAll = null; close(); productDialog(+b.dataset.prod, done); });
      });
      on('[data-darkscan]', async () => {
        const box = $('[data-darklist]', wrap); box.innerHTML = '<p class="small muted">Kontroluju obrázky…</p>';
        const list = await window.U.sys('findDarkImages').catch(() => []);
        if (!list.length) { box.innerHTML = '<p class="small" style="margin-top:10px">✓ Všechny obrázky mají bílé pozadí.</p>'; return; }
        box.innerHTML = `<div class="list" style="max-height:240px;overflow:auto;margin-top:10px">${list.map(x => `<div class="li"><span class="thumb" style="background-image:url('${api.imgUrl(x.file)}')"></span><span class="sp">${esc(x.name)} <span class="muted small">${esc(x.sku || '')}</span></span><label class="check"><input type="checkbox" data-dk="${x.id}" checked> odebrat</label></div>`).join('')}</div>
          <div class="row" style="margin-top:10px"><span class="sp" style="flex:1"></span><button class="btn sm danger" data-darkrm>Odebrat označené (${list.length})</button></div>`;
        $('[data-darkrm]', box).onclick = async () => { const ids = $$('[data-dk]', box).filter(c => c.checked).map(c => +c.dataset.dk); if (!ids.length) return;
          const n = await window.U.sys('removeDarkImages', ids); toast(`Odebráno ${n} obrázků. Doplň je ručně v detailu produktu.`); box.innerHTML = ''; stats = await api.call('imageStats').catch(() => stats); };
      });
      on('[data-again]', async () => { stats = await api.call('imageStats').catch(() => stats); imgJob = null; draw(); });
      $$('[data-search]', wrap).forEach(b => b.onclick = () => window.U.sys('open', 'https://stockx.com/search?s=' + encodeURIComponent(b.dataset.search)));
      $$('[data-prod]', wrap).forEach(b => b.onclick = () => { watchAll = null; close(); productDialog(+b.dataset.prod, done); });
    };
    watchAll = () => draw(); draw();
    window.U.sys('findImagesState').then(j => { if (j) { imgJob = j; draw(); } }).catch(() => {});
  }, { wide: true });
}

window.Pages.stock = { render };
Object.assign(window.Dialogs, { addItems: addDialog, item: itemDialog, product: productDialog, move: moveDialog, lineRow, wireLines, readLines, wireSku });
})();
