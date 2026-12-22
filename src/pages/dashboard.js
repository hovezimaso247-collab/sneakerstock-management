// Přehled: value of the stock, revenue and profit, returns, best sellers, by warehouse and platform.
(function () {
'use strict';
const { kc0, signKc0, C, api, $, $$, esc, kc, num, pct, ic, refs, periodControl, wirePeriod, rangeOf, signKc, thumb } = window.U;

async function render(m, st, extra, alive) {
  st.period = st.period || 'year';
  const [D, R] = await Promise.all([api.call('dashboard', rangeOf(st)), api.call('listReminders', { to: C.isoDay(), open: true })]); if (!alive()) return;
  const t = D.totals; const empty = !D.stock.count && !t.count;
  const salesByWh = new Map(D.byWarehouse.map(w => [w.label, w]));
  m.innerHTML = `
    <div class="top"><div><h1>Přehled</h1><p>${C.fmtDate(D.from)} – ${C.fmtDate(D.to)}</p></div><span class="sp"></span>${periodControl(st, 'dash')}</div>
    ${empty ? `<div class="banner"><div><b>Vítej v Milda Stock Manageru.</b><div class="small">Začni přidáním zboží do skladu nebo zaevidováním nákupu. Sklady (vlastní i externí) založíš v Skladech.</div></div><span class="sp"></span><button class="btn primary sm" data-go="stock">Přidat zboží</button></div>` : ''}
    ${R.length ? `<div class="panel" style="margin-bottom:14px"><h2>Připomínky na dnes${R.some(r => r.date < C.isoDay()) ? ' a nevyřízené' : ''} <span class="sp"></span><button class="btn sm ghost" data-go="calendar">Kalendář</button></h2>${R.slice(0, 6).map(r => `<div class="rem c-${r.color}"><input type="checkbox" data-rdone="${r.id}"><div class="sp"><b>${r.time ? `<span class="tm">${esc(r.time)}</span>` : ''}${esc(r.title)}</b>${r.date < C.isoDay() ? `<span class="small muted">${C.fmtDate(r.date)}</span>` : ''}</div></div>`).join('')}${R.length > 6 ? `<p class="small muted">a dalších ${R.length - 6}</p>` : ''}</div>` : ''}
    <div class="kpis">
      <div class="kpi lead"><span>Hodnota skladu</span><b>${kc0(D.stock.value)}</b><em>${num(D.stock.count)} ks skladem · ${num(D.stock.listed)} vystaveno</em></div>
      <div class="kpi"><span>Tržby za období</span><b>${kc0(t.revenue)}</b><em>${num(t.count)} prodejů</em></div>
      <div class="kpi"><span>Čistý zisk za období</span><b>${signKc0(t.profit)}</b><em>marže ${pct(t.margin)}${t.noPurchase ? ` · ${t.noPurchase} bez nákupní ceny` : ''}</em></div>
      <div class="kpi"><span>ROI za období</span><b>${pct(t.roi)}</b><em>${t.roiCost ? `na ${kc0(t.roiCost)} vložených do zboží` : 'chybí nákupní ceny'}${t.roiCost + D.expenses.total > 0 && D.expenses.total ? ` · po nákladech ${pct((t.roiProfit - D.expenses.total) / (t.roiCost + D.expenses.total) * 100)}` : ''}</em></div>
      <div class="kpi"><span>Zisk po nákladech</span><b>${signKc0(t.profit - D.expenses.total)}</b><em>náklady ${kc(D.expenses.total)} · <a href="#" data-go="expenses" style="color:var(--accent)">zobrazit</a></em></div>
      <div class="kpi"><span>Tento měsíc</span><b>${kc0(D.month.revenue)}</b><em>zisk ${kc(D.month.profit)}${D.month.roi != null ? `, ROI ${pct(D.month.roi)}` : ''}${D.expenses.month ? `, po nákladech ${kc(D.month.profit - D.expenses.month)}` : ''} · ${num(D.month.count)} prodejů</em></div>
      <div class="kpi"><span>Vratky</span><b>${num(D.returns.open)} otevřených</b><em>míra vratek ${pct(D.returns.rate)} (${num(D.returns.count)})</em></div>
      ${D.unpaid ? `<div class="kpi"><span>K vyplacení vlastníkům</span><b>${kc0(D.unpaid)}</b><em><a href="#" data-unpaid style="color:var(--accent)">zobrazit prodeje</a></em></div>` : ''}
    </div>
    <div class="panel"><h2>Tržby a zisk po měsících <small>sloupec = tržby, v bublině i zisk</small></h2><div id="ch-months"></div></div>
    <div class="cols">
      <div class="panel"><h2>Sklady</h2><div class="tablewrap" style="background:none;border:0"><table class="t"><thead><tr><th>Sklad</th><th class="n">Skladem</th><th class="n">Hodnota</th><th class="n">Tržby</th><th class="n">Zisk</th></tr></thead><tbody>
        ${D.warehouses.map(w => { const s = salesByWh.get(w.name) || {}; return `<tr><td>${esc(w.name)}</td><td class="n">${num(w.in_stock)}</td><td class="n">${kc(w.value)}</td><td class="n">${kc(s.revenue || 0)}</td><td class="n">${signKc(s.profit || 0)}</td></tr>`; }).join('')}
        ${D.byWarehouse.filter(w => !D.warehouses.some(x => x.name === w.label)).map(w => `<tr><td class="muted">${esc(w.label)}</td><td class="n">–</td><td class="n">–</td><td class="n">${kc(w.revenue)}</td><td class="n">${signKc(w.profit)}</td></tr>`).join('')}
      </tbody></table></div></div>
      <div class="panel"><h2>Platformy a kanály</h2>${D.byChannel.length ? `<div class="list">${D.byChannel.map(c => `<div class="li" style="display:block"><div class="row" style="justify-content:space-between"><span>${esc(c.label)} <span class="muted small">${num(c.count)} ks</span></span><span><b>${kc(c.revenue)}</b> <span class="muted small">zisk ${kc(c.profit)}</span></span></div><div class="bar-h"><i style="width:${D.byChannel[0].revenue ? Math.max(2, c.revenue / D.byChannel[0].revenue * 100) : 0}%"></i></div></div>`).join('')}</div>` : '<p class="muted small">V období zatím žádné prodeje.</p>'}</div>
    </div>
    <div class="panel" style="margin-top:14px"><h2>Nejprodávanější produkty</h2>${D.top.length ? `<div class="list">${D.top.map((p, i) => `<div class="li"><b style="width:22px;color:var(--muted)">${i + 1}.</b>${thumb(p.image)}<span class="sp"><b>${esc(p.name)}</b> <span class="muted small">${esc(p.sku || '')}</span></span><span class="muted small">${num(p.count)} ks</span><b style="width:120px;text-align:right">${kc(p.revenue)}</b><span style="width:120px;text-align:right">${signKc(p.profit)}</span></div>`).join('')}</div>` : '<p class="muted small">V období zatím žádné prodeje.</p>'}</div>`;
  const keys = Object.keys(D.byMonth).sort();
  const host = $('#ch-months', m);
  if (keys.length) {
    const DL = window.Dialogs; const months = DL.monthsSeries(D.from.slice(0, 7) < keys[0] && st.period !== 'all' ? D.from.slice(0, 7) : keys[0], D.to.slice(0, 7)).slice(-36);
    window.Charts.bars(host, months.map(k => { const x = D.byMonth[k] || { revenue: 0, profit: 0, count: 0 }; return { label: DL.monthLabel(k), value: x.revenue / 100, tip: `${DL.monthLabel(k)}<br>tržby <b>${kc(x.revenue)}</b><br>zisk <b>${kc(x.profit)}</b><br>${num(x.count)} prodejů` }; }), { height: 220, fmtY: (v) => window.Charts.short(v) + ' Kč' });
  } else host.innerHTML = '<p class="muted small">Graf se ukáže po prvních prodejích.</p>';
  wirePeriod(m, st, 'dash', () => window.App.refresh());
  $$('[data-go]', m).forEach(b => b.onclick = () => window.App.go(b.dataset.go));
  $$('[data-rdone]', m).forEach(cb => cb.onchange = async () => { await api.call('setReminderDone', +cb.dataset.rdone, true); window.App.updateBadge(); window.App.refresh(); });
  const u = $('[data-unpaid]', m); if (u) u.onclick = (e) => { e.preventDefault(); window.App.go('sales', { unpaid: true }); };
}

window.Pages.dashboard = { render };
})();
