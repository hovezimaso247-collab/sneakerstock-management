// Log aktivit: everything the app did, newest first.
(function () {
'use strict';
const { C, api, $, esc, num, opts, onType } = window.U;
const KINDS = { naklad: 'Náklad', sklad: 'Sklad', presun: 'Přesun', nakup: 'Nákup', prodej: 'Prodej', vratka: 'Vratka', produkt: 'Produkt', zaloha: 'Záloha', aplikace: 'Aplikace', chyba: 'Chyba' };

async function render(m, st, extra, alive) {
  const rows = await api.call('listActivity', { kind: st.kind || undefined, q: st.q || undefined, limit: 500 }); if (!alive()) return;
  m.innerHTML = `
    <div class="top"><div><h1>Log aktivit</h1><p>Posledních ${num(rows.length)} záznamů</p></div></div>
    <div class="toolbar"><select id="f-kind">${opts(Object.entries(KINDS), st.kind, 'Všechny akce')}</select><input type="search" id="f-q" placeholder="Hledat…" value="${esc(st.q || '')}"></div>
    ${rows.length ? `<div class="tablewrap"><table class="t"><thead><tr><th style="width:150px">Kdy</th><th style="width:110px">Akce</th><th>Co se stalo</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td class="small muted">${C.fmtDateTime(r.at)}</td><td><span class="pill ${r.kind === 'chyba' ? 'bad' : r.kind === 'vratka' ? 'warn' : r.kind === 'prodej' ? 's-prodano' : ''}">${esc(KINDS[r.kind] || r.kind)}</span></td><td>${esc(r.text)}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="panel empty"><h3>Zatím prázdné</h3></div>'}`;
  $('#f-kind', m).onchange = (e) => { st.kind = e.target.value; window.App.refresh(); };
  onType($('#f-q', m), (v) => { st.q = v; window.App.refresh().then(() => { const q = $('#f-q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }); });
}
window.Pages.log = { render };
})();
