// Objednávky: private orders (not part of the business) to keep track of what is coming from where.
(function () {
'use strict';
const { C, api, $, $$, esc, kc, num, ic, toast, call, modal, confirmBox, formData, onSave, opts, moneyIn, onType, trackingFields, trackLink } = window.U;

const ST = { objednano: 'Objednáno', odeslano: 'Odesláno', na_ceste: 'Na cestě', vydejni: 'Čeká na výdejně', doruceno: 'Doručeno', vraceno: 'Vráceno', zruseno: 'Zrušeno' };
const PILL = { objednano: '', odeslano: 'warn', na_ceste: 'warn', vydejni: 'ok', doruceno: 'ok', vraceno: 'bad', zruseno: 'bad' };
const NEXT = { objednano: 'odeslano', odeslano: 'na_ceste', na_ceste: 'doruceno', vydejni: 'doruceno' };

function editDialog(o, done) {
  const isNew = !o; o = o || { date: C.isoDay(), currency: 'CZK', status: 'objednano' };
  modal(`<h2>${isNew ? 'Nová objednávka' : 'Upravit objednávku'}</h2>
    <p class="small muted">Soukromé objednávky, nepočítají se do skladu, prodejů ani statistik.</p>
    <div class="form three">
      <label class="f wide">Co jsem objednal <b>*</b><input type="text" name="item" value="${esc(o.item || '')}" placeholder="např. Sluchátka Sony WH-1000XM5" autofocus></label>
      <label class="f">Obchod / odkud<input type="text" name="shop" value="${esc(o.shop || '')}" placeholder="Alza, Zalando, AliExpress…"></label>
      <label class="f">Datum objednávky <b>*</b><input type="date" name="date" value="${esc(o.date)}"></label>
      <label class="f">Doručení do<input type="date" name="eta" value="${esc(o.eta || '')}"></label>
      <label class="f">Stav<select name="status">${opts(Object.entries(ST), o.status)}</select></label>
      <label class="f">Cena<input type="text" name="price" inputmode="decimal" value="${o.price != null ? esc(moneyIn(o.price)) : ''}"></label>
      <label class="f">Měna<select name="currency">${opts(C.CURRENCIES.map(c => [c, c]), o.currency)}</select></label>
      <label class="f">Číslo objednávky<input type="text" name="order_no" value="${esc(o.order_no || '')}"></label>
      ${trackingFields(o)}
      <label class="f wide">Odkaz na objednávku<input type="text" name="url" value="${esc(o.url || '')}" placeholder="https://…"></label>
      <label class="f wide">Poznámka<input type="text" name="note" value="${esc(o.note || '')}"></label>
    </div>
    <div class="foot">${isNew ? '' : `<button class="btn danger ghost" data-del>${ic('trash')}Smazat</button>`}<span class="sp"></span><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>${isNew ? 'Přidat' : 'Uložit'}</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { await call('savePrivateOrder', { ...(isNew ? {} : { id: o.id }), ...formData(root) }); toast(isNew ? 'Objednávka přidána' : 'Uloženo'); close(); done(); });
    const d = $('[data-del]', root); if (d) d.onclick = async () => { if (await confirmBox('Smazat objednávku?', esc(o.item), { ok: 'Smazat', danger: true })) { await call('deletePrivateOrder', o.id); close(); toast('Smazáno'); done(); } };
  });
}

async function render(m, st, extra, alive) {
  st.status = st.status ?? 'open';
  const L = await api.call('listPrivateOrders', { status: st.status || undefined, q: st.q || undefined }); if (!alive()) return;
  const today = C.isoDay();
  m.innerHTML = `
    <div class="top"><div><h1>Objednávky</h1><p>Soukromé objednávky mimo podnikání, ať víš, co kde máš a co kdy dorazí.</p></div><span class="sp"></span><button class="btn primary" id="new">${ic('plus')}Nová objednávka</button></div>
    <div class="kpis">
      <div class="kpi lead"><span>Nevyřízené</span><b>${num(L.open)}</b><em>objednáno, na cestě, na výdejně</em></div>
      <div class="kpi"><span>Na cestě</span><b>${num(L.onWay)}</b><em>odesláno nebo čeká na výdejně</em></div>
      <div class="kpi"><span>V nevyřízených (Kč)</span><b>${kc(L.spentOpen)}</b><em>jen objednávky v Kč</em></div>
    </div>
    <div class="toolbar"><select id="f-st">${opts([['open', 'Nevyřízené'], ...Object.entries(ST)], st.status, 'Všechny')}</select><input type="search" id="f-q" placeholder="Hledat zboží, obchod, číslo…" value="${esc(st.q || '')}"></div>
    ${L.rows.length ? `<div class="tablewrap"><table class="t"><thead><tr><th>Objednáno</th><th>Co</th><th>Obchod</th><th>Stav</th><th>Doručení</th><th>Zásilka</th><th class="n">Cena</th><th></th></tr></thead><tbody>
      ${L.rows.map(o => { const late = o.eta && o.eta < today && C.ORDER_OPEN_UI.includes(o.status); return `<tr class="click" data-id="${o.id}">
        <td class="small">${C.fmtDate(o.date)}${o.order_no ? `<br><span class="muted">${esc(o.order_no)}</span>` : ''}</td>
        <td><b>${esc(o.item)}</b>${o.note ? `<br><span class="muted small">${esc(o.note)}</span>` : ''}</td><td>${esc(o.shop || '–')}${o.url ? ` <a href="#" data-url="${o.id}" class="small">otevřít</a>` : ''}</td>
        <td><span class="pill ${PILL[o.status]}">${esc(ST[o.status])}</span></td>
        <td class="small ${late ? 'down' : ''}">${o.eta ? C.fmtDate(o.eta) + (late ? ' · zpožděno' : '') : '–'}</td>
        <td class="small">${o.tracking_no ? trackLink(o.tracking_no, o.carrier) : '–'}</td>
        <td class="n">${o.price != null ? kc(o.price, o.currency) : '–'}</td>
        <td>${NEXT[o.status] ? `<button class="btn sm ghost" data-next="${o.id}" title="Posunout na ${esc(ST[NEXT[o.status]])}">${esc(ST[NEXT[o.status]])}</button>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>`
    : `<div class="panel empty"><h3>${st.status === 'open' ? 'Nic nečeká' : 'Žádné objednávky'}</h3><p>Novou objednávku přidáš tlačítkem nahoře. Se sledovacím číslem uvidíš odkaz přímo na dopravce.</p></div>`}`;
  const rerender = () => window.App.refresh();
  $('#new', m).onclick = () => editDialog(null, rerender);
  $('#f-st', m).onchange = (e) => { st.status = e.target.value; rerender(); };
  onType($('#f-q', m), (v) => { st.q = v; rerender().then(() => { const q = $('#f-q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }); });
  $$('tr[data-id]', m).forEach(tr => tr.onclick = (e) => { if (e.target.closest('a,button')) return; editDialog(L.rows.find(x => x.id === +tr.dataset.id), rerender); });
  $$('[data-next]', m).forEach(b => b.onclick = async (e) => { e.stopPropagation(); const o = L.rows.find(x => x.id === +b.dataset.next); await call('setPrivateOrderStatus', o.id, NEXT[o.status]); toast(ST[NEXT[o.status]]); window.App.updateBadge(); rerender(); });
  $$('[data-url]', m).forEach(a => a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const o = L.rows.find(x => x.id === +a.dataset.url); api.sys('open', o.url); });
}
C.ORDER_OPEN_UI = ['objednano', 'odeslano', 'na_ceste', 'vydejni'];
window.Pages.orders = { render };
})();
