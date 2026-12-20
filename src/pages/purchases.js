// Nákupy: a purchase with its lines creates the pieces in the chosen warehouse; receipt as attachment.
(function () {
'use strict';
const { trackingFields, trackLink, C, api, $, $$, esc, kc, num, ic, toast, call, sys, modal, confirmBox, formData, onSave, refs, loadRefs, mainWh, opts, whOptions, mapOpts, datalists, statusPill, prodCell, periodControl, wirePeriod, rangeOf, onType } = window.U;

const GRID = 'grid-template-columns:1.1fr 1.6fr 1fr .9fr .55fr .9fr 1.1fr 28px';
const lineRow = (l = {}) => `<div class="ln" style="${GRID}">
  <input type="text" data-l="sku" list="dl-products" placeholder="SKU" value="${esc(l.sku || '')}"><input type="text" data-l="name" placeholder="Název (u nového SKU)" value="${esc(l.name || '')}">
  <input type="text" data-l="brand" list="dl-brands" placeholder="Značka" value="${esc(l.brand || '')}"><input type="text" data-l="size" list="dl-sizes" placeholder="Velikost" value="${esc(l.size || '')}">
  <input type="number" data-l="qty" min="1" value="${esc(l.qty || 1)}"><input type="text" data-l="unit_price" inputmode="decimal" placeholder="Kč/ks" value="${esc(l.unit_price || '')}">
  ${window.U.condPicker(l.condition || 'nove', 'data-l="condition"', true)}<button class="x" data-x title="Odebrat">×</button></div>`;

function newDialog(done) {
  let att = null;
  modal(`<h2>Nový nákup</h2>${datalists()}<datalist id="dl-products"></datalist>
    <div class="form three">
      <label class="f">Datum nákupu <b>*</b><input type="date" name="date" value="${C.isoDay()}"></label>
      <label class="f">Dodavatel<input type="text" name="supplier" list="dl-suppliers" placeholder="např. Footshop, raffle, soukromník"></label>
      <label class="f">Cílový sklad <b>*</b><select name="warehouse_id">${whOptions(mainWh()?.id)}</select></label>
      ${trackingFields({})}
      <label class="f wide" style="grid-column:span 2">Poznámka<input type="text" name="note"></label>
      <label class="f">Doklad<div class="row"><button class="btn sm" data-att type="button">${ic('clip')}Přiložit</button><span class="small muted" data-attname>žádný</span></div></label>
    </div>
    <h3 class="sec">Položky</h3>
    <div class="lines"><div class="ln head" style="${GRID}"><span>SKU *</span><span>Název</span><span>Značka</span><span>Velikost *</span><span>Ks</span><span>Cena/ks *</span><span>Stav</span><span></span></div>${lineRow()}</div>
    <div class="row" style="margin-top:8px"><button class="btn sm ghost" data-addline>${ic('plus')}Další položka</button><span class="sp" style="flex:1"></span><span class="muted">Celkem: <b data-total style="color:var(--text)">0 Kč</b> · <span data-count>0</span> ks</span></div>
    <div class="foot"><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>Uložit nákup a přidat kusy</button></div>`,
  (root, close) => {
    const box = $('.lines', root);
    api.call('findProducts', '', 400).then(list => { $('#dl-products', root).innerHTML = list.map(p => `<option value="${esc(p.sku)}">${esc(p.name)}</option>`).join(''); }).catch(() => {});
    const read = () => $$('.ln:not(.head)', box).map(r => Object.fromEntries($$('[data-l]', r).map(e => [e.dataset.l, e.value.trim()])));
    const total = () => { let t = 0, n = 0; for (const l of read()) { const p = C.parseMoney(l.unit_price), q = Number(l.qty || 0); if (p && !isNaN(p) && q > 0) { t += p * q; n += q; } } $('[data-total]', root).textContent = kc(t); $('[data-count]', root).textContent = n; };
    const wire = () => {
      $$('[data-x]', box).forEach(b => b.onclick = () => { if ($$('.ln:not(.head)', box).length > 1) { b.closest('.ln').remove(); total(); } });
      $$('input,select', box).forEach(e => e.oninput = total);
      // a known SKU fills its name and brand
      $$('[data-l=sku]', box).forEach(e => e.onchange = async () => { const r = e.closest('.ln'); const p = await api.call('productBySku', e.value).catch(() => null); if (p) { const n = $('[data-l=name]', r), b = $('[data-l=brand]', r); if (!n.value) n.value = p.name; if (!b.value) b.value = p.brand || ''; } });
    };
    $('[data-addline]', root).onclick = () => { const last = read().pop() || {}; box.insertAdjacentHTML('beforeend', lineRow({ sku: last.sku, name: last.name, brand: last.brand, unit_price: last.unit_price, condition: last.condition })); wire(); $$('.ln:not(.head) [data-l=size]', box).pop().focus(); };
    wire();
    $('[data-att]', root).onclick = async () => { const a = await sys('pickAttachment').catch(() => null); if (a) { att = a; $('[data-attname]', root).textContent = a.name; } };
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => {
      const pu = await call('savePurchase', { ...formData(root), lines: read(), attachment: att?.file, attachment_name: att?.name });
      toast(`Nákup uložen: ${pu.items.length} ks`); close(); await loadRefs(); done();
    });
  }, { wide: true });
}

async function detailDialog(id, done) {
  let pu = await call('getPurchase', id);
  modal(`<h2>Nákup ${C.fmtDate(pu.date)}${pu.supplier ? ' · ' + esc(pu.supplier) : ''}</h2>
    <p class="muted" style="margin-top:-8px">${num(pu.items.length)} ks za ${kc(pu.total)} · sklad ${esc(pu.warehouse_name)}</p>
    <div class="form three"><label class="f">Datum<input type="date" name="date" value="${esc(pu.date)}"></label><label class="f">Dodavatel<input type="text" name="supplier" value="${esc(pu.supplier || '')}"></label>
      <label class="f">Doklad<div class="row">${pu.attachment ? `<button class="btn sm" data-open type="button">${ic('clip')}${esc(pu.attachment_name || 'Otevřít')}</button>` : '<span class="muted small">žádný</span>'}<button class="btn sm ghost" data-att type="button">${pu.attachment ? 'Vyměnit' : 'Přiložit'}</button></div></label>
      ${trackingFields(pu)}
      <label class="f wide">Poznámka<input type="text" name="note" value="${esc(pu.note || '')}"></label></div>
    <h3 class="sec">Kusy</h3>
    <div class="tablewrap"><table class="t"><thead><tr><th>Produkt</th><th>Vel.</th><th>Stav zboží</th><th>Status</th><th>Sklad teď</th><th class="n">Cena</th></tr></thead><tbody>
      ${pu.items.map(i => `<tr class="click" data-item="${i.id}"><td>${prodCell(i)}</td><td><b>${esc(i.size)}</b></td><td class="small">${esc(C.condLabel(i.condition))}</td><td>${statusPill(i.status)}</td><td>${esc(i.warehouse_name)}</td><td class="n">${kc(i.purchase_price)}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="foot"><button class="btn danger ghost" data-del>${ic('trash')}Smazat nákup</button><span class="sp"></span><button class="btn" data-close>Zavřít</button><button class="btn primary" data-save>Uložit</button></div>`,
  (root, close) => {
    let att = null;
    $('[data-close]', root).onclick = close;
    const o = $('[data-open]', root); if (o) o.onclick = () => sys('openAttachment', pu.attachment);
    $('[data-att]', root).onclick = async () => { const a = await sys('pickAttachment').catch(() => null); if (a) { att = a; toast(`Přiloženo: ${a.name}. Ulož nákup.`); } };
    onSave($('[data-save]', root), async () => { await call('updatePurchase', id, { ...formData(root), ...(att ? { attachment: att.file, attachment_name: att.name } : {}) }); toast('Uloženo'); close(); await loadRefs(); done(); });
    $$('[data-item]', root).forEach(tr => tr.onclick = () => { close(); window.Dialogs.item(+tr.dataset.item, done); });
    $('[data-del]', root).onclick = async () => { if (await confirmBox('Smazat nákup?', `Smaže se nákup i jeho ${pu.items.length} ks ze skladu. Jde to jen, když z něj ještě nic není prodané.`, { ok: 'Smazat', danger: true })) { await sys('deletePurchase', id); close(); toast('Smazáno'); await loadRefs(); done(); } };
  }, { wide: true });
}

async function render(m, st, extra, alive) {
  st.period = st.period || 'all';
  const L = await api.call('listPurchases', { ...rangeOf(st), warehouse_id: st.wh || undefined, q: st.q || undefined }); if (!alive()) return;
  m.innerHTML = `
    <div class="top"><div><h1>Nákupy</h1><p>${num(L.rows.length)} nákupů · ${num(L.items)} ks · ${kc(L.total)}</p></div><span class="sp"></span><button class="btn primary" id="new">${ic('plus')}Nový nákup</button></div>
    <div class="toolbar">${periodControl(st, 'pu')}<select id="f-wh">${whOptions(st.wh, 'Všechny sklady', { all: true })}</select><input type="search" id="f-q" placeholder="Dodavatel, produkt, SKU…" value="${esc(st.q || '')}"></div>
    ${L.rows.length ? `<div class="tablewrap"><table class="t"><thead><tr><th>Datum</th><th>Dodavatel</th><th>Sklad</th><th class="n">Kusů</th><th class="n">Celkem</th><th>Doklad</th><th>Zásilka</th><th>Poznámka</th></tr></thead><tbody>
      ${L.rows.map(p => `<tr class="click" data-id="${p.id}"><td>${C.fmtDate(p.date)}</td><td><b>${esc(p.supplier || '–')}</b></td><td>${esc(p.warehouse_name)}</td><td class="n">${num(p.items)}</td><td class="n">${kc(p.total)}</td><td>${p.attachment ? ic('clip').replace('<svg', '<svg width="16" height="16"') : ''}</td><td>${p.tracking_no ? trackLink(p.tracking_no, p.carrier) : ''}</td><td class="small muted">${esc(p.note || '')}</td></tr>`).join('')}
    </tbody></table></div>` : `<div class="panel empty"><h3>Zatím žádné nákupy</h3><p>Nákup zaeviduje zboží rovnou do vybraného skladu, i víc produktů a velikostí najednou.</p></div>`}`;
  const rerender = () => window.App.refresh();
  wirePeriod(m, st, 'pu', rerender);
  $('#f-wh', m).onchange = (e) => { st.wh = e.target.value; rerender(); };
  onType($('#f-q', m), (v) => { st.q = v; rerender().then(() => { const q = $('#f-q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }); });
  $('#new', m).onclick = () => newDialog(rerender);
  $$('tr[data-id]', m).forEach(tr => tr.onclick = () => detailDialog(+tr.dataset.id, rerender));
}

window.Pages.purchases = { render };
})();
