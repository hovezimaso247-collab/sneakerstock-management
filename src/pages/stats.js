// Statistiky: how sales went in a period compared with the period before, broken down several ways, and how old the stock is.
(function () {
'use strict';
const { C, api, $, $$, esc, kc, kc0, num, pct, ic, thumb, periodControl, wirePeriod, rangeOf } = window.U;

const MN = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];
const label = (unit, k) => unit === 'month' ? `${MN[+k.slice(5, 7) - 1]} ${k.slice(2, 4)}` : unit === 'week' ? `od ${+k.slice(8, 10)}. ${+k.slice(5, 7)}.` : `${+k.slice(8, 10)}. ${+k.slice(5, 7)}.`;
const TABS = [['channel', 'Platformy'], ['brand', 'Značky'], ['product', 'Modely'], ['size', 'Velikosti'], ['condition', 'Stav zboží'], ['warehouse', 'Sklady'], ['paidTo', 'Kam šly peníze']];
const HEAD = { channel: 'Platforma', brand: 'Značka', product: 'Model', size: 'Velikost', condition: 'Stav zboží', warehouse: 'Sklad', paidTo: 'Kam šly peníze' };
const COLS = [['count', 'Prodeje', 'n'], ['revenue', 'Tržby', 'kc'], ['profit', 'Zisk', 'kc'], ['margin', 'Marže', 'pct'], ['roi', 'ROI', 'pct'], ['avgPrice', 'Prům. cena', 'kc'], ['avgDays', 'Prům. doba prodeje', 'd'], ['returnRate', 'Vratky', 'pct']];

// change against the period before: ▲ 12 % (green when better)
function delta(cur, prev, { lowerIsBetter = false, points = false } = {}) {
  if (cur == null || prev == null) return '';
  let d, txt;
  if (points) { d = cur - prev; if (Math.abs(d) < 0.05) return '<span class="dl">beze změny</span>'; txt = `${d > 0 ? '+' : ''}${d.toFixed(1).replace('.', ',')} b.`; }
  else { if (!prev) return cur ? '<span class="dl">nově</span>' : ''; d = (cur - prev) / Math.abs(prev) * 100; if (Math.abs(d) < 0.5) return '<span class="dl">beze změny</span>'; txt = `${Math.abs(d) >= 1000 ? '>999' : Math.round(Math.abs(d))} %`; }
  const good = lowerIsBetter ? d < 0 : d > 0;
  return `<span class="dl ${good ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${txt}</span>`;
}
const cell = (v, t) => v == null ? '<span class="muted">–</span>' : t === 'kc' ? kc0(v) : t === 'pct' ? pct(v) : t === 'd' ? `${num(v)} dní` : num(v);

async function render(m, st, extra, alive) {
  st.period = st.period || 'year'; st.tab = st.tab || 'channel'; st.sort = st.sort || 'revenue';
  const S = await api.call('stats', rangeOf(st)); if (!alive()) return;
  const T = S.totals, P = S.prev;
  const rows = [...S.by[st.tab]].sort((a, b) => st.sort === 'label' ? String(a.label).localeCompare(String(b.label), 'cs', { numeric: true }) : (b[st.sort] ?? -Infinity) - (a[st.sort] ?? -Infinity));
  const maxRev = Math.max(1, ...rows.map(r => r.revenue));
  const kpi = (title, value, d, sub, lead) => `<div class="kpi ${lead ? 'lead' : ''}"><span>${title}</span><b>${value}</b><em>${d || ''}${sub ? ` <span class="muted">${sub}</span>` : ''}</em></div>`;
  m.innerHTML = `
    <div class="top"><div><h1>Statistiky</h1><p>${C.fmtDate(S.from)} – ${C.fmtDate(S.to)}. Srovnání s předchozím obdobím stejné délky (${C.fmtDate(S.prevFrom)} – ${C.fmtDate(S.prevTo)}).</p></div><span class="sp"></span>
      <div class="row">${periodControl(st, 'stats')}</div></div>
    <div class="kpis">
      ${kpi('Tržby', kc0(T.revenue), delta(T.revenue, P.revenue), '', true)}
      ${kpi('Zisk', kc0(T.profit), delta(T.profit, P.profit), T.noPurchase ? `${num(T.noPurchase)} bez nákupní ceny` : '')}
      ${kpi('Marže', pct(T.margin), delta(T.margin, P.margin, { points: true }))}
      ${kpi('ROI', pct(T.roi), delta(T.roi, P.roi, { points: true }), T.roiCost ? `zisk na ${kc0(T.roiCost)} vložených do zboží` : '')}
      ${kpi('Prodaných kusů', num(T.count), delta(T.count, P.count))}
      ${kpi('Průměrná prodejní cena', kc0(T.avgPrice), delta(T.avgPrice, P.avgPrice))}
      ${kpi('Průměrný zisk na kus', T.avgProfit == null ? '–' : kc0(T.avgProfit), delta(T.avgProfit, P.avgProfit))}
      ${kpi('Doba prodeje', T.avgDays == null ? '–' : `${num(T.avgDays)} dní`, delta(T.avgDays, P.avgDays, { lowerIsBetter: true }), T.daysSamples ? `z ${num(T.daysSamples)} ks s datem nákupu` : 'chybí data nákupu')}
      ${kpi('Vratky', pct(T.returnRate), delta(T.returnRate, P.returnRate, { lowerIsBetter: true, points: true }), `${num(T.returned)} ks`)}
      ${kpi('Náklady', kc0(T.expenses), delta(T.expenses, P.expenses, { lowerIsBetter: true }))}
      ${kpi('Zisk po nákladech', kc0(T.net), delta(T.net, P.net))}
      ${kpi('ROI po nákladech', pct(T.roiNet), delta(T.roiNet, P.roiNet, { points: true }), 'zboží i náklady dohromady')}
    </div>
    <div class="panel"><h2>Tržby a zisk <small>po ${S.series.unit === 'day' ? 'dnech' : S.series.unit === 'week' ? 'týdnech' : 'měsících'}</small><span class="sp"></span>
      <span class="legend"><i class="lg a"></i>tržby <i class="lg b"></i>zisk</span></h2><div id="ch"></div></div>
    <div class="panel"><h2>Rozpad prodejů</h2>
      <div class="tabs2">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${st.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${rows.length ? `<div class="tablewrap"><table class="t stat"><thead><tr><th data-sort="label" class="${st.sort === 'label' ? 'on' : ''}">${HEAD[st.tab]}</th>
        ${COLS.map(([k, l]) => `<th class="n ${st.sort === k ? 'on' : ''}" data-sort="${k}">${l}</th>`).join('')}</tr></thead><tbody>
        ${rows.map(r => `<tr><td><div class="sbar"><span style="width:${Math.max(1, r.revenue / maxRev * 100)}%"></span></div>${esc(r.label)}</td>${COLS.map(([k, , t]) => `<td class="n ${k === 'profit' && r.profit < 0 ? 'neg' : ''}">${cell(r[k], t)}</td>`).join('')}</tr>`).join('')}
        </tbody></table></div>${st.tab === 'product' && S.by.product.length >= 100 ? '<p class="small muted">Zobrazeno 100 modelů s nejvyššími tržbami.</p>' : ''}`
      : '<p class="muted">V tomto období nejsou žádné prodeje.</p>'}
    </div>
    <div class="panel"><h2>Sklad: jak dlouho zboží leží <small>${num(S.stock.count)} ks za ${kc0(S.stock.value)} nákupní ceny</small></h2>
      <div class="kpis" style="margin-bottom:14px">${S.stock.buckets.map((b, i) => `<div class="kpi ${i === 3 && b.count ? 'warnk' : ''}"><span>${b.label}</span><b>${num(b.count)} ks</b><em>${kc0(b.value)}</em></div>`).join('')}</div>
      ${S.stock.exact < S.stock.count ? `<p class="small muted" style="margin-top:-6px">U ${num(S.stock.count - S.stock.exact)} ks chybí datum nákupu, počítá se od přidání do aplikace. Nové nákupy už datum mají.</p>` : ''}
      <div class="grid2" style="margin:0">
        <div><h3 class="sec">Nejdéle ležící kusy</h3><div class="list oldest">${S.stock.oldest.map(r => `<div class="li">${thumb(r.image)}<span class="sp">${esc(r.name)} <span class="muted small">vel. ${esc(r.size)}${r.sku ? ' · ' + esc(r.sku) : ''}</span></span><span class="small"><b>${num(r.age)} dní</b></span><span class="small muted" style="width:90px;text-align:right">${kc0(r.purchase_price)}</span></div>`).join('') || '<p class="muted">Sklad je prázdný.</p>'}</div></div>
        <div><h3 class="sec">Hodnota skladu podle značky</h3><table class="t stat"><tbody>${S.stock.byBrand.slice(0, 15).map(b => `<tr><td><div class="sbar"><span style="width:${b.value / Math.max(1, S.stock.byBrand[0].value) * 100}%"></span></div>${esc(b.label)}</td><td class="n">${num(b.count)} ks</td><td class="n">${kc0(b.value)}</td></tr>`).join('')}</tbody></table>
          <h3 class="sec">Velikosti skladem</h3><div id="ch-sizes"></div></div>
      </div>
    </div>`;
  window.Charts.combo($('#ch', m), S.series.points.map(x => ({ label: label(S.series.unit, x.key), a: x.revenue / 100, b: x.profit / 100,
    tip: `${label(S.series.unit, x.key)}<br>tržby <b>${kc(x.revenue)}</b><br>zisk <b>${kc(x.profit)}</b><br>${num(x.count)} prodejů` })), { height: 250, fmtY: (v) => window.Charts.short(v) + ' Kč' });
  window.Charts.bars($('#ch-sizes', m), S.stock.bySize.map(x => ({ label: x.label, value: x.count, tip: `vel. ${esc(x.label)}: <b>${x.count} ks</b>` })), { height: 160, fmtY: (v) => Number.isInteger(v) ? String(v) : '' });
  const rerender = () => window.App.refresh();
  wirePeriod(m, st, 'stats', rerender);
  $$('[data-tab]', m).forEach(b => b.onclick = () => { st.tab = b.dataset.tab; rerender(); });
  $$('[data-sort]', m).forEach(th => th.onclick = () => { st.sort = th.dataset.sort; rerender(); });
}

window.Pages.stats = { render };
})();
