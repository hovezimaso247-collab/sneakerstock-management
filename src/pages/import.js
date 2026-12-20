// Import/export: goods and past sales from Excel, CSV or Google Sheets, with column mapping, preview and undo.
(function () {
'use strict';
const { C, api, $, $$, esc, kc, kc0, num, pct, ic, toast, sys, call, confirmBox, refs, loadRefs, mainWh, opts, whOptions, chOptions, signKc } = window.U;

const KINDS = [['inventory', 'Inventář (zboží skladem)'], ['sales', 'Historické prodeje']];
let busy = false;

async function render(m, st, extra, alive) {
  st.kind = st.kind || 'inventory'; st.map = st.map || {}; st.channelMap = st.channelMap || {}; st.dupChoice = st.dupChoice || 'skip';
  st.defCur = st.defCur || 'CZK'; st.missingDate = st.missingDate || 'previous'; st.manualRates = st.manualRates || {};
  if (!st.warehouse_id) st.warehouse_id = String(mainWh()?.id || '');
  const batches = await api.call('listImportBatches').catch(() => []); if (!alive()) return;
  const b = st.book, p = st.preview;
  m.innerHTML = `
    <div class="top"><div><h1>Import a export</h1><p>Zboží a staré prodeje z Excelu, CSV nebo Google Sheets. Před uložením uvidíš náhled a celý import jde vrátit zpět.</p></div></div>
    <div class="panel"><h2>1. Odkud</h2>
      <div class="row"><button class="btn primary" id="pick">${ic('sheet')}Vybrat soubor (.xlsx, .csv)</button><span class="muted">nebo</span>
        <input type="text" id="url" placeholder="Odkaz na Google Sheets (sdílený přes odkaz)" style="flex:1;min-width:280px" value="${esc(st.url || '')}"><button class="btn" id="load">Načíst</button></div>
      ${b ? `<h3 class="sec">Listy v „${esc(b.name)}“ <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">vyber, které se mají načíst</span></h3>
        <div class="row">${b.sheets.map(s => `<label class="check" style="padding:6px 10px;border:1px solid var(--line);border-radius:99px"><input type="checkbox" data-sheet="${esc(s.name)}" ${st.sheets.includes(s.name) ? 'checked' : ''}> ${esc(s.name)} <span class="muted small">${num(s.rows)} řádků</span></label>`).join('')}</div>` : ''}
    </div>
    ${b ? `<div class="panel" style="margin-top:14px"><h2>2. Co importuješ</h2>
      <div class="row" style="margin-bottom:12px"><div class="seg">${KINDS.map(([k, l]) => `<button data-kind="${k}" class="${st.kind === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="form three">
        ${st.kind === 'inventory' ? `<label class="f">Do skladu<select id="wh">${whOptions(st.warehouse_id)}</select></label>` : ''}
        <label class="f">Když u ceny není vidět měna, je to<select id="defcur">${opts(C.CURRENCIES.map(c => [c, c]), st.defCur)}</select></label>
        ${st.kind === 'sales' ? `<label class="f">Řádky bez data prodeje<select id="nodate">${opts([['previous', 'Převzít datum předchozího řádku'], ['skip', 'Přeskočit (ukázat jako chybu)']], st.missingDate)}</select></label>` : ''}
      </div>
      ${st.kind === 'inventory' ? '<p class="small muted">Stav zboží podle poznámky: „half“, „halfbox“, „bez víka“ = <b>Krabice bez víka</b>, „b-grade“ = <b>B-grade</b>, „orange“ = <b>Oranžová krabice</b> (může jich být víc najednou), jinak <b>Nové s krabicí</b>. Celý text poznámky se uloží ke kusu. Řádky jen s nadpisem (např. „Air Max DN“) se přeskočí. Ceny v cizí měně se přepočítají kurzem ČNB z dneška.</p>' : `
        <h3 class="sec">Nákupní ceny <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">volitelné, když je prodeje nemají</span></h3>
        <div class="row"><select id="msrc" style="width:auto">${opts([['', 'Bez nákupních cen'], ...b.sheets.map(s => ['same:' + s.name, `List „${s.name}“ v tomto souboru`]), ...(st.match && st.match.book && st.match.book.id !== b.id ? st.match.book.sheets.map(s => ['other:' + s.name, `${st.match.book.name}: list „${s.name}“`]) : [])], st.match ? (st.match.book.id === b.id ? 'same:' : 'other:') + st.match.sheet : '')}</select>
          <button class="btn sm" id="mpick">Jiný soubor…</button><input type="text" id="murl" placeholder="nebo odkaz na Google Sheets" style="width:280px"><button class="btn sm" id="mload">Načíst</button></div>
        <p class="small muted">Spáruje se podle SKU, velikosti a prodejní ceny (např. tvůj list „sales“ s nákupní a prodejní cenou). Eura se přepočítají kurzem ČNB ke dni prodeje.</p>`}
      <div class="row" style="margin-top:12px"><button class="btn primary" id="analyze" ${st.sheets.length ? '' : 'disabled'}>${ic('stats')}Zobrazit náhled</button>${busy ? '<span class="muted">Načítám…</span>' : ''}</div>
    </div>` : ''}
    ${p ? previewHtml(st, p) : ''}
    <div class="panel" style="margin-top:14px"><h2>Historie importů</h2>
      ${batches.length ? `<div class="list">${batches.map(x => `<div class="li"><span class="muted small" style="width:130px">${C.fmtDateTime(x.at)}</span><span class="sp"><b>${x.kind === 'inventory' ? 'Zboží' : 'Prodeje'}</b> · ${esc(x.source || '')} ${x.sheets ? `<span class="muted small">(${esc(JSON.parse(x.sheets).join(', '))})</span>` : ''}</span>
        <span class="small">${num(x.created)} ${x.kind === 'inventory' ? 'ks' : 'prodejů'}${x.skipped ? ` · ${num(x.skipped)} přeskočeno` : ''}</span>
        ${x.undone_at ? `<span class="pill">Vráceno ${C.fmtDate(x.undone_at)}</span>` : `<button class="btn sm ghost" data-undo="${x.id}">Vrátit zpět</button>`}</div>`).join('')}</div>` : '<p class="muted small">Zatím žádný import.</p>'}
    </div>
    <div class="panel" style="margin-top:14px"><h2>Export <small>připravujeme</small></h2><p class="muted small">Export skladu, prodejů a vratek do Excelu a Google Sheets přijde v další verzi.</p></div>`;
  wire(m, st);
}

function fieldSelect(f, map, columns, attr) {
  const cur = map[f.k];
  return `<label class="f">${esc(f.label)}${f.req ? ' <b>*</b>' : ''}<select ${attr}="${f.k}">${opts([['', '— nepoužít —'], ...columns.map(c => [c.ci, `${c.letter}${c.header ? ' · ' + c.header : ''}${c.samples.length ? ' — ' + c.samples.join(', ') : ''}`])], cur ?? '')}</select></label>`;
}
function previewHtml(st, p) {
  const t = p.totals; const inv = p.kind === 'inventory';
  const rows = st.onlyWarn ? p.rows.filter(r => r.warn.length || r.dup) : p.rows;
  const unknown = (p.channels || []).filter(c => !c.channel_id);
  return `<div class="panel" style="margin-top:14px"><h2>3. Náhled <small>${esc(p.source || '')} · ${esc(p.sheets.join(', '))}</small></h2>
    ${p.missing.length ? `<div class="banner warn"><div><b>Chybí povinné sloupce:</b> ${esc(p.missing.join(', '))}. Vyber je níže.</div></div>` : ''}
    ${p.rateError ? `<div class="banner warn"><div><b>Kurzy ČNB se nepodařilo stáhnout.</b> <span class="small">${esc(p.rateError)}</span><div class="row" style="margin-top:6px">Kurz EUR ručně: <input type="text" id="mrate" style="width:100px" value="${esc(st.manualRates.EUR || '')}"> Kč <button class="btn sm" id="mrate-go">Použít</button></div></div></div>` : ''}
    <h3 class="sec">Které sloupce jsou co</h3>
    <div class="form three">${p.fields.map(f => fieldSelect(f, p.map, p.columns, 'data-map')).join('')}</div>
    ${p.match ? `<h3 class="sec">Sloupce tabulky s nákupními cenami <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">${num(p.match.rows)} řádků</span></h3>
      <div class="form three">${window.__importFields.match.map(f => fieldSelect(f, p.match.map, p.match.columns, 'data-mmap')).join('')}</div>` : ''}
    <div class="kpis" style="margin-top:16px">
      <div class="kpi lead"><span>${inv ? 'Naimportuje se kusů' : 'Naimportuje se prodejů'}</span><b>${num(st.dupChoice === 'add' ? (inv ? p.rows.reduce((a, r) => a + r.qty, 0) : p.rows.length) : t.pieces)}</b><em>${num(p.skipped.headings)} nadpisů a ${num(p.skipped.empty)} prázdných řádků přeskočeno</em></div>
      ${inv ? `<div class="kpi"><span>Nákupní hodnota</span><b>${kc0(t.value)}</b><em>${t.foreign ? `${num(t.foreign)} cen v cizí měně přepočteno` : 'vše v Kč'}</em></div>`
        : `<div class="kpi"><span>Tržby</span><b>${kc0(t.revenue)}</b><em>${t.years.join(', ')}</em></div><div class="kpi"><span>Čistý zisk</span><b class="${t.profit < 0 ? 'down' : 'up'}">${kc0(t.profit)}</b><em>${t.noBuy ? `${num(t.noBuy)} prodejů bez nákupní ceny se nepočítá` : 'u všech je nákupní cena'}</em></div>
        ${p.match ? `<div class="kpi"><span>Nákupní ceny spárované</span><b>${num(p.match.stats.exact + p.match.stats.loose)}</b><em>${num(p.match.stats.exact)} přesně, ${num(p.match.stats.loose)} jen podle SKU a velikosti, ${num(p.match.stats.none)} nenalezeno</em></div>` : ''}`}
      <div class="kpi"><span>Chyby</span><b class="${t.errors ? 'down' : ''}">${num(t.errors)}</b><em>tyhle řádky se nenaimportují</em></div>
      <div class="kpi"><span>Možné duplicity</span><b>${num(t.dups)}</b><em>už jsou v aplikaci</em></div>
    </div>
    ${p.totals.colors && (p.totals.colors.green || p.totals.colors.red || p.totals.colors.orange) ? `<h3 class="sec">Barvy řádků</h3><label class="check"><input type="checkbox" id="colors" ${st.colors !== false ? 'checked' : ''}> Podle barvy názvu: <span class="pill ok">zelená = vyplaceno (${num(p.totals.colors.green)})</span> <span class="pill bad">červená = nezaplaceno (${num(p.totals.colors.red)})</span> <span class="pill warn">oranžová = vratka (${num(p.totals.colors.orange)})</span></label><p class="small muted">Vratka se uloží jako vyřešená s vrácením celé částky, takže prodej nebude mít zisk ani ztrátu. Nezaplacené najdeš v Prodejích přes filtr.</p>` : ''}
    ${p.channels && p.channels.length ? `<h3 class="sec">Platformy a kanály <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">${num(p.channels.length)} různých hodnot ve sloupci „kde“</span></h3>
      ${unknown.length ? `<div class="row" style="margin-bottom:8px"><span class="small">Všech ${num(unknown.length)} neznámých (lidé, menší obchody) najednou:</span><select id="bulkch" style="width:auto">${opts([['', '— vyber —'], ['new', 'Každý jako nový kanál'], ['none', 'Bez kanálu'], ...refs.allChannels.map(c => [String(c.id), c.name])], '')}</select></div>` : ''}
      <div class="tablewrap" style="max-height:340px"><table class="t"><thead><tr><th>Ve sloupci</th><th class="n">Prodejů</th><th>V aplikaci</th></tr></thead><tbody>
      ${p.channels.map(c => { const v = st.channelMap[c.key] ?? (c.channel_id ? String(c.channel_id) : 'new'); return `<tr><td>${esc(c.raw)}</td><td class="n">${num(c.count)}</td><td><select data-ch="${esc(c.key)}" style="width:auto;min-width:240px">${opts([['new', `Nový kanál: ${c.create || c.raw}`], ['none', 'Bez kanálu'], ...refs.allChannels.map(x => [String(x.id), x.name])], v)}</select></td></tr>`; }).join('')}
      </tbody></table></div>` : ''}
    ${p.errors.length ? `<h3 class="sec">Chyby (${num(p.errors.length)})</h3><div class="list">${p.errors.slice(0, 60).map(e => `<div class="li"><span class="muted small" style="width:120px">${esc(e.sheet)} · řádek ${e.row}</span><span class="sp">${esc(e.name || '')}</span><span class="down small">${esc(e.msg)}</span></div>`).join('')}${p.errors.length > 60 ? `<p class="muted small">…a dalších ${p.errors.length - 60}</p>` : ''}</div>` : ''}
    <h3 class="sec">Řádky <label class="check" style="display:inline-flex;margin-left:10px;text-transform:none;letter-spacing:0;font-weight:500"><input type="checkbox" id="onlywarn" ${st.onlyWarn ? 'checked' : ''}> jen s upozorněním nebo duplicitou (${num(p.rows.filter(r => r.warn.length || r.dup).length)})</label></h3>
    <div class="tablewrap" style="max-height:460px"><table class="t"><thead><tr><th>List · řádek</th>${inv ? '<th>Produkt</th><th>Vel.</th><th>Stav</th><th class="n">Cena</th><th class="n">V Kč</th>' : '<th>Datum</th><th>Produkt</th><th>Vel.</th><th>Kanál</th><th class="n">Cena</th><th class="n">Nákup</th><th class="n">Zisk</th><th>Peníze</th>'}<th>Poznámka</th></tr></thead><tbody>
    ${rows.slice(0, 300).map(r => `<tr${r.dup ? ' style="opacity:.55"' : ''}><td class="small muted">${esc(r.sheet)} · ${r.row}</td>
      ${inv ? `<td><div class="pname"><b>${esc(r.name)}</b><span>${esc(r.sku || 'bez SKU')}</span></div></td><td><b>${esc(r.size)}</b>${r.qty > 1 ? ` ×${r.qty}` : ''}</td><td class="small">${esc(C.condLabel(r.condition))}</td><td class="n">${kc(r.price.amount, r.price.cur)}</td><td class="n">${kc(r.priceCzk)}</td>`
        : `<td class="small">${C.fmtDate(r.date)}</td><td><div class="pname"><b>${esc(r.name)}</b><span>${esc(r.sku || '')}</span></div></td><td><b>${esc(r.size || '')}</b></td><td class="small">${esc(r.channelRaw || '–')}</td><td class="n">${kc(r.price.amount, r.price.cur)}</td><td class="n">${r.buyCzk != null ? kc(r.buyCzk) : '<span class="muted">–</span>'}</td><td class="n">${signKc(r.profit)}</td><td class="small">${r.received === 1 ? '✓' : r.received === 0 ? '<span class="down">čeká</span>' : ''}</td>`}
      <td class="small">${r.dup ? '<span class="pill">duplicita</span> ' : ''}${r.warn.map(w => `<span class="pill warn" title="${esc(w)}">${esc(w.length > 40 ? w.slice(0, 40) + '…' : w)}</span>`).join(' ')} ${esc(r.note || '')}</td></tr>`).join('')}
    </tbody></table></div>${rows.length > 300 ? `<p class="muted small">Zobrazeno prvních 300 z ${num(rows.length)} řádků.</p>` : ''}
    <div class="row" style="margin-top:16px;justify-content:flex-end">
      ${t.dups ? `<label class="f" style="width:auto">Duplicity<select id="dup" style="width:auto">${opts([['skip', 'Přeskočit'], ['add', 'Přidat i tak']], st.dupChoice)}</select></label>` : ''}
      <button class="btn primary" id="run" ${p.missing.length ? 'disabled' : ''}>${ic('check')}Importovat</button></div>
  </div>`;
}

function wire(m, st) {
  const rerender = () => window.App.refresh();
  const setBook = (b) => {
    st.book = b; st.preview = null; st.map = {}; st.match = null;
    const years = b.sheets.filter(s => /^\s*20\d{2}\s*$/.test(s.name) && s.rows > 0);
    // yearly sheets (2023, 2024…) are sales; otherwise the first sheet with data
    if (years.length) { st.sheets = years.map(s => s.name); st.kind = 'sales'; } else st.sheets = b.sheets.filter(s => s.rows > 0).slice(0, 1).map(s => s.name);
    rerender();
  };
  const work = async (fn) => { if (busy) return; busy = true; rerender(); try { await fn(); } catch (_) {} finally { busy = false; rerender(); } };
  $('#pick', m).onclick = () => work(async () => { const b = await sys('importPickFile'); if (b) setBook(b); });
  $('#load', m).onclick = () => work(async () => { st.url = $('#url', m).value; const b = await sys('importFromUrl', st.url); if (b) setBook(b); });
  $$('[data-sheet]', m).forEach(c => c.onchange = () => { const n = c.dataset.sheet; st.sheets = c.checked ? [...st.sheets, n] : st.sheets.filter(x => x !== n); st.preview = null; rerender(); });
  $$('[data-kind]', m).forEach(bn => bn.onclick = () => { st.kind = bn.dataset.kind; st.preview = null; st.map = {}; rerender(); });
  const on = (sel, ev, fn) => { const e = $(sel, m); if (e) e[ev] = fn; };
  on('#wh', 'onchange', (e) => { st.warehouse_id = e.target.value; });
  on('#defcur', 'onchange', (e) => { st.defCur = e.target.value; if (st.preview) analyze(); });
  on('#nodate', 'onchange', (e) => { st.missingDate = e.target.value; if (st.preview) analyze(); });
  on('#colors', 'onchange', (e) => { st.colors = e.target.checked; if (st.preview) analyze(); });
  on('#msrc', 'onchange', (e) => {
    const v = e.target.value; if (!v) { st.match = null; } else { const [where, ...rest] = v.split(':'); const sheet = rest.join(':'); st.match = { book: where === 'same' ? st.book : st.match.book, sheet, map: {} }; }
    if (st.preview) analyze(); else rerender();
  });
  const otherBook = (b) => { if (!b) return; const s = b.sheets.find(x => /sold|sales|prodej/i.test(x.name)) || b.sheets[0]; st.match = { book: b, sheet: s.name, map: {} }; if (st.preview) analyze(); else rerender(); };
  on('#mpick', 'onclick', () => work(async () => otherBook(await sys('importPickFile'))));
  on('#mload', 'onclick', () => work(async () => otherBook(await sys('importFromUrl', $('#murl', m).value))));
  on('#analyze', 'onclick', () => analyze());
  async function analyze() {
    await work(async () => {
      const p = await sys('importAnalyze', { book: st.book.id, kind: st.kind, sheets: st.sheets, map: st.map, defCur: st.defCur, missingDate: st.missingDate, colors: st.colors !== false, manualRates: st.manualRates,
        match: st.match ? { book: st.match.book.id, sheet: st.match.sheet, map: st.match.map } : null });
      st.preview = p;
    });
  }
  $$('[data-map]', m).forEach(s => s.onchange = () => { st.map[s.dataset.map] = s.value === '' ? -1 : Number(s.value); analyze(); });
  $$('[data-mmap]', m).forEach(s => s.onchange = () => { st.match.map[s.dataset.mmap] = s.value === '' ? -1 : Number(s.value); analyze(); });
  $$('[data-ch]', m).forEach(s => s.onchange = () => { st.channelMap[s.dataset.ch] = s.value; });
  on('#bulkch', 'onchange', (e) => { const v = e.target.value; if (!v) return; for (const c of st.preview.channels.filter(c => !c.channel_id)) st.channelMap[c.key] = v; rerender(); });
  on('#onlywarn', 'onchange', (e) => { st.onlyWarn = e.target.checked; rerender(); });
  on('#dup', 'onchange', (e) => { st.dupChoice = e.target.value; rerender(); });
  on('#mrate-go', 'onclick', () => { st.manualRates = { ...st.manualRates, EUR: $('#mrate', m).value }; analyze(); });
  on('#run', 'onclick', async () => {
    const p = st.preview; const n = st.dupChoice === 'add' ? p.rows.length : p.rows.filter(r => !r.dup).length;
    if (!await confirmBox('Importovat?', `${p.kind === 'inventory' ? `Do skladu ${esc(window.U.whName(st.warehouse_id))} se přidá` : 'Do prodejů se přidá'} ${num(n)} ${p.kind === 'inventory' ? 'řádků zboží' : 'prodejů'}${p.errors.length ? `, ${num(p.errors.length)} chybných řádků se přeskočí` : ''}. Celý import jde potom vrátit zpět v Historii importů.`, { ok: 'Importovat' })) return;
    await work(async () => {
      const r = await sys('importRun', { kind: p.kind, warehouse_id: Number(st.warehouse_id), channelMap: st.channelMap, dupChoice: st.dupChoice });
      toast(`Hotovo: ${num(r.created)} ${p.kind === 'inventory' ? 'ks' : 'prodejů'} naimportováno`); st.preview = null; st.channelMap = {}; await loadRefs();
    });
  });
  $$('[data-undo]', m).forEach(bn => bn.onclick = async () => {
    if (!await confirmBox('Vrátit import zpět?', 'Smažou se všechny kusy nebo prodeje, které tenhle import přidal.', { ok: 'Vrátit zpět', danger: true })) return;
    await call('undoImport', +bn.dataset.undo); toast('Import vrácen'); await loadRefs(); rerender();
  });
}

window.__importFields = { match: [{ k: 'sku', label: 'SKU / style code', req: true }, { k: 'size', label: 'Velikost' }, { k: 'sell', label: 'Prodejní cena (pro spárování)' }, { k: 'buy', label: 'Nákupní cena', req: true }] };
window.Pages.import = { render };
})();
