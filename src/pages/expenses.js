// Náklady: running costs like boxes, tape, paper, toner, postage; they lower the profit on the overview.
(function () {
'use strict';
const { kc0, signKc0, C, api, $, $$, esc, kc, num, ic, toast, call, sys, modal, confirmBox, formData, onSave, opts, moneyIn, periodControl, wirePeriod, rangeOf, onType } = window.U;

async function editDialog(e, done) {
  const cats = await call('expenseCategories'); const isNew = !e; e = e || { date: C.isoDay(), currency: 'CZK', category: '' };
  let att = e.attachment ? { file: e.attachment, name: e.attachment_name } : null;
  modal(`<h2>${isNew ? 'Nový náklad' : 'Upravit náklad'}</h2>
    <datalist id="dl-expcat">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    <div class="form three">
      <label class="f">Datum <b>*</b><input type="date" name="date" value="${esc(e.date)}"></label>
      <label class="f">Kategorie <b>*</b><input type="text" name="category" list="dl-expcat" value="${esc(e.category)}" placeholder="Krabice, Lepicí pásky, Toner…" autofocus></label>
      <label class="f">Co přesně<input type="text" name="description" value="${esc(e.description || '')}" placeholder="např. 50 ks krabic 40×30×15"></label>
      <label class="f">Částka <b>*</b><input type="text" name="amount" inputmode="decimal" value="${esc(moneyIn(e.amount))}"></label>
      <label class="f">Měna<select name="currency">${opts(C.CURRENCIES.map(c => [c, c]), e.currency)}</select></label>
      <label class="f" data-fx>Kurz (Kč za 1 <span data-cur>${esc(e.currency === 'CZK' ? 'EUR' : e.currency)}</span>)<div class="row" style="flex-wrap:nowrap"><input type="text" name="fx_rate" value="${e.currency !== 'CZK' && e.fx_rate ? String(e.fx_rate).replace('.', ',') : ''}"><button class="btn sm" data-cnb type="button">ČNB</button></div></label>
      <label class="f">Kde / od koho<input type="text" name="supplier" value="${esc(e.supplier || '')}" placeholder="např. Obaly Kolik, Alza"></label>
      <label class="f">Doklad<div class="row"><button class="btn sm" data-att type="button">${ic('clip')}${att ? 'Vyměnit' : 'Přiložit'}</button><span class="small muted" data-attname>${esc(att ? att.name : 'žádný')}</span>${att && !isNew ? '<button class="btn sm ghost" data-open type="button">Otevřít</button>' : ''}</div></label>
      <label class="f">Poznámka<input type="text" name="note" value="${esc(e.note || '')}"></label>
    </div>
    <div class="preview" data-czk></div>
    <div class="foot">${isNew ? '' : `<button class="btn danger ghost" data-del>${ic('trash')}Smazat</button>`}<span class="sp"></span><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>${isNew ? 'Přidat náklad' : 'Uložit'}</button></div>`,
  (root, close) => {
    const cur = $('[name=currency]', root), fx = $('[name=fx_rate]', root), date = $('[name=date]', root), box = $('[data-czk]', root);
    const upd = () => {
      $('[data-fx]', root).style.display = cur.value === 'CZK' ? 'none' : ''; $('[data-cur]', root).textContent = cur.value;
      const a = C.parseMoney($('[name=amount]', root).value); const r = cur.value === 'CZK' ? 1 : Number(fx.value.replace(',', '.'));
      box.style.display = cur.value === 'CZK' ? 'none' : ''; box.innerHTML = `<div><span>V Kč</span><b>${a && !isNaN(a) && r ? kc(C.toCzk(a, r)) : '–'}</b></div>`;
    };
    const loadRate = async (manual) => { if (cur.value === 'CZK') return; try { const r = await api.sys('fxRate', cur.value, date.value || C.isoDay()); fx.value = String(r.rate).replace('.', ','); upd(); if (manual) toast(`Kurz ČNB ${C.fmtDate(r.date)}: ${String(r.rate).replace('.', ',')} Kč`); } catch (err) { if (manual) toast(err, true); } };
    cur.onchange = () => { fx.value = ''; upd(); loadRate(false); }; date.addEventListener('change', () => loadRate(false)); $('[data-cnb]', root).onclick = () => loadRate(true);
    $$('input,select', root).forEach(el => el.addEventListener('input', upd)); upd();
    $('[data-att]', root).onclick = async () => { const a = await sys('pickAttachment').catch(() => null); if (a) { att = a; $('[data-attname]', root).textContent = a.name; } };
    const o = $('[data-open]', root); if (o) o.onclick = () => sys('openAttachment', e.attachment);
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { await call('saveExpense', { ...(isNew ? {} : { id: e.id }), ...formData(root), attachment: att?.file, attachment_name: att?.name }); toast(isNew ? 'Náklad přidán' : 'Uloženo'); close(); done(); });
    const d = $('[data-del]', root); if (d) d.onclick = async () => { if (await confirmBox('Smazat náklad?', `${esc(e.category)} ${kc(e.amount, e.currency)} z ${C.fmtDate(e.date)}`, { ok: 'Smazat', danger: true })) { await sys('deleteExpense', e.id); close(); toast('Smazáno'); done(); } };
  });
}

async function render(m, st, extra, alive) {
  st.period = st.period || 'year';
  const [L, cats] = await Promise.all([api.call('listExpenses', { ...rangeOf(st), category: st.cat || undefined, q: st.q || undefined }), api.call('expenseCategories')]); if (!alive()) return;
  const max = Math.max(1, ...L.byCategory.map(c => c.total));
  m.innerHTML = `
    <div class="top"><div><h1>Náklady</h1><p>Krabice, pásky, papír, toner, poštovné a další provozní výdaje. Odečítají se od zisku v Přehledu.</p></div><span class="sp"></span><button class="btn primary" id="new">${ic('plus')}Přidat náklad</button></div>
    <div class="kpis">
      <div class="kpi lead"><span>Náklady za období</span><b>${kc0(L.total)}</b><em>${num(L.rows.length)} položek</em></div>
      ${L.byCategory.slice(0, 3).map(c => `<div class="kpi"><span>${esc(c.label)}</span><b>${kc0(c.total)}</b><em>${L.total ? Math.round(c.total / L.total * 100) : 0} % nákladů</em></div>`).join('')}
    </div>
    <div class="toolbar">${periodControl(st, 'exp')}<select id="f-cat">${opts(cats.map(c => [c, c]), st.cat, 'Všechny kategorie')}</select><input type="search" id="f-q" placeholder="Hledat popis, dodavatele…" value="${esc(st.q || '')}"></div>
    ${L.rows.length ? `<div class="cols" style="grid-template-columns:2fr 1fr;margin-top:0"><div class="tablewrap"><table class="t"><thead><tr><th>Datum</th><th>Kategorie</th><th>Co</th><th>Kde</th><th class="n">Částka</th><th></th></tr></thead><tbody>
      ${L.rows.map(e => `<tr class="click" data-id="${e.id}"><td>${C.fmtDate(e.date)}</td><td><span class="pill">${esc(e.category)}</span></td><td>${esc(e.description || '')}${e.note ? `<br><span class="muted small">${esc(e.note)}</span>` : ''}</td><td class="small">${esc(e.supplier || '')}</td>
        <td class="n"><b>${kc(e.czk)}</b>${e.currency !== 'CZK' ? `<br><span class="muted small">${kc(e.amount, e.currency)}</span>` : ''}</td><td>${e.attachment ? ic('clip').replace('<svg', '<svg width="16" height="16"') : ''}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="panel"><h2>Podle kategorií</h2><div class="list">${L.byCategory.map(c => `<div class="li" style="display:block"><div class="row" style="justify-content:space-between"><span>${esc(c.label)}</span><b>${kc(c.total)}</b></div><div class="bar-h"><i style="width:${c.total / max * 100}%"></i></div></div>`).join('')}</div></div></div>`
    : `<div class="panel empty"><h3>Zatím žádné náklady</h3><p>Přidej první náklad tlačítkem nahoře. Kategorie si můžeš vybrat nebo napsat vlastní.</p></div>`}`;
  const rerender = () => window.App.refresh();
  wirePeriod(m, st, 'exp', rerender);
  $('#f-cat', m).onchange = (ev) => { st.cat = ev.target.value; rerender(); };
  onType($('#f-q', m), (v) => { st.q = v; rerender().then(() => { const q = $('#f-q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }); });
  $('#new', m).onclick = () => editDialog(null, rerender);
  $$('tr[data-id]', m).forEach(tr => tr.onclick = () => editDialog(L.rows.find(x => x.id === +tr.dataset.id), rerender));
}

window.Pages.expenses = { render };
})();
