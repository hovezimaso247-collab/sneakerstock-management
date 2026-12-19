// Sklady: main, own and external warehouses, their numbers, settlement with owners and transfer history.
(function () {
'use strict';
const { C, api, $, $$, esc, kc, num, pct, ic, toast, call, modal, confirmBox, formData, onSave, refs, loadRefs, opts, whPill } = window.U;

async function render(m, st, extra, alive) {
  const list = await api.call('listWarehouses', { archived: !!st.archived }); if (!alive()) return;
  const act = list.filter(w => !w.archived);
  m.innerHTML = `
    <div class="top"><div><h1>Sklady</h1><p>${num(act.length)} aktivních · ${num(act.reduce((a, w) => a + w.in_stock, 0))} ks skladem · hodnota ${kc(act.reduce((a, w) => a + w.value, 0))}</p></div><span class="sp"></span>
      <label class="check"><input type="checkbox" id="arch" ${st.archived ? 'checked' : ''}> Zobrazit archivované</label><button class="btn primary" id="new">${ic('plus')}Nový sklad</button></div>
    <div class="wcards">${list.map(w => `<div class="wcard ${w.archived ? 'archived' : ''}" data-id="${w.id}">
      <h3>${esc(w.name)} ${whPill(w)} ${w.archived ? '<span class="pill">Archiv</span>' : ''}</h3>
      <div class="muted small">${w.kind === 'external' ? `${w.owner ? 'Vlastník: ' + esc(w.owner) + ' · ' : ''}${w.settle === 'commission' ? `provize ${String(w.commission_pct ?? 0).replace('.', ',')} %` : 'pevná částka za kus'}` : esc([w.address, w.contact].filter(Boolean).join(' · ') || ' ')}</div>
      <div class="nums"><div><b>${num(w.in_stock)}</b><span>ks skladem</span></div><div><b>${num(w.listed)}</b><span>vystaveno</span></div><div><b>${kc(w.value)}</b><span>hodnota</span></div></div>
      <div class="row small muted" style="margin-top:10px">${w.in_catalog ? '✓ v katalogu' : '✗ mimo katalog'} · ${w.crosslist ? '✓ cross-listing' : '✗ bez cross-listingu'}</div></div>`).join('')}</div>`;
  const rerender = () => window.App.refresh();
  $('#arch', m).onchange = (e) => { st.archived = e.target.checked; rerender(); };
  $('#new', m).onclick = () => whDialog(null, rerender);
  $$('[data-id]', m).forEach(c => c.onclick = () => whDialog(list.find(w => w.id === +c.dataset.id), rerender));
}

async function whDialog(w, done) {
  const isNew = !w; w = w || { kind: 'own', in_catalog: 1, crosslist: 1, settle: 'commission', fees_by: 'me' };
  const transfers = isNew ? [] : await call('warehouseTransfers', w.id, 100);
  modal(`<h2>${isNew ? 'Nový sklad' : esc(w.name)}</h2>
    <div class="form">
      <label class="f">Název <b>*</b><input type="text" name="name" value="${esc(w.name || '')}" placeholder="např. Sklad Brno"></label>
      <label class="f">Typ<select name="kind">${opts([['main', 'Hlavní (předvyplní se u nového zboží)'], ['own', 'Vlastní další'], ['external', 'Externí (zboží jiné osoby nebo firmy)']], w.kind)}</select></label>
      <div class="wide form" data-ext style="${w.kind === 'external' ? '' : 'display:none'};margin:0">
        <label class="f">Vlastník zboží<input type="text" name="owner" value="${esc(w.owner || '')}"></label>
        <label class="f">Vyúčtování s vlastníkem<select name="settle">${opts([['commission', 'Provize v % z prodejní ceny'], ['fixed', 'Pevná částka za kus (zadává se jako nákupní cena)']], w.settle || 'commission')}</select></label>
        <label class="f" data-pct>Moje provize (%)<input type="text" name="commission_pct" value="${w.commission_pct != null ? String(w.commission_pct).replace('.', ',') : ''}"></label>
        <label class="f" data-pct>Poplatky a dopravu nese<select name="fees_by">${opts([['me', 'Já (odečtou se z mé provize)'], ['owner', 'Vlastník (odečtou se z jeho částky)']], w.fees_by || 'me')}</select></label>
      </div>
      <label class="f">Adresa<input type="text" name="address" value="${esc(w.address || '')}"></label><label class="f">Kontaktní osoba<input type="text" name="contact" value="${esc(w.contact || '')}"></label>
      <label class="f">Telefon<input type="text" name="phone" value="${esc(w.phone || '')}"></label><label class="f">E-mail<input type="email" name="email" value="${esc(w.email || '')}"></label>
      <label class="check"><input type="checkbox" name="in_catalog" ${w.in_catalog ? 'checked' : ''}> Zobrazovat v katalogu pro zákazníky</label>
      <label class="check"><input type="checkbox" name="crosslist" ${w.crosslist ? 'checked' : ''}> Povolit cross-listing na platformy</label>
      <label class="f wide">Poznámka<input type="text" name="note" value="${esc(w.note || '')}"></label>
    </div>
    ${isNew ? '' : `<h3 class="sec">Historie přesunů</h3>${transfers.length ? `<div class="list">${transfers.map(t => `<div class="li"><span class="muted small" style="width:86px">${C.fmtDate(t.date)}</span><span class="sp">${esc(t.name)} <span class="muted">vel. ${esc(t.size)}</span></span><span class="small">${esc(t.from_name || '?')} → <b>${esc(t.to_name || '?')}</b></span></div>`).join('')}</div>` : '<p class="muted small">Zatím žádné přesuny.</p>'}`}
    <div class="foot">${isNew ? '' : `${w.archived ? '<button class="btn ghost" data-unarch>Obnovit z archivu</button>' : `<button class="btn ghost" data-arch ${w.kind === 'main' ? 'disabled' : ''}>Archivovat</button>`}<button class="btn danger ghost" data-del ${w.kind === 'main' ? 'disabled' : ''}>${ic('trash')}Smazat</button><button class="btn ghost" data-items>Zobrazit zboží</button>`}
      <span class="sp"></span><button class="btn" data-close>Zavřít</button><button class="btn primary" data-save>${isNew ? 'Založit sklad' : 'Uložit'}</button></div>`,
  (root, close) => {
    const kind = $('[name=kind]', root), settle = $('[name=settle]', root);
    const vis = () => { $('[data-ext]', root).style.display = kind.value === 'external' ? '' : 'none'; $$('[data-pct]', root).forEach(e => e.style.display = settle.value === 'commission' ? '' : 'none'); };
    kind.onchange = vis; settle.onchange = vis; vis();
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { await call('saveWarehouse', { ...(isNew ? {} : { id: w.id }), ...formData(root) }); toast(isNew ? 'Sklad založen' : 'Uloženo'); close(); await loadRefs(); done(); });
    const act = async (fn, msg) => { await fn(); toast(msg); close(); await loadRefs(); done(); };
    const a = $('[data-arch]', root); if (a) a.onclick = async () => { if (await confirmBox('Archivovat sklad?', 'Sklad zmizí z výběrů, ale jeho historie zůstane. Kdykoli ho můžeš obnovit.', { ok: 'Archivovat' })) act(() => call('archiveWarehouse', w.id, true), 'Archivováno'); };
    const u = $('[data-unarch]', root); if (u) u.onclick = () => act(() => call('archiveWarehouse', w.id, false), 'Obnoveno');
    const d = $('[data-del]', root); if (d) d.onclick = async () => { if (await confirmBox('Smazat sklad?', 'Smazat jde jen sklad bez zboží a bez historie. Jinak ho archivuj.', { ok: 'Smazat', danger: true })) act(() => call('deleteWarehouse', w.id), 'Smazáno'); };
    const it = $('[data-items]', root); if (it) it.onclick = () => { close(); window.App.go('stock', { warehouse_id: w.id }); };
  }, { wide: !isNew });
}

window.Pages.warehouses = { render };
})();
