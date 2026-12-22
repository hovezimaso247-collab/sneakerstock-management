// Investice: ETF and crypto holdings from buys and sells, value over time, prices from Yahoo Finance.
(function () {
'use strict';
const { C, api, $, $$, esc, num, ic, toast, call, sys, modal, confirmBox, formData, onSave, opts, kc0 } = window.U;

const KIND = { etf: 'ETF', crypto: 'Krypto' };
const czk = (v) => v == null ? '–' : kc0(Math.round(v * 100));
const sczk = (v) => v == null ? '–' : (v > 0 ? '+' : '') + kc0(Math.round(v * 100));
const pct = (v) => v == null ? '–' : (v > 0 ? '+' : '') + v.toFixed(1).replace('.', ',') + ' %';
const q = (v, d = 8) => v == null ? '–' : (+v.toFixed(d)).toLocaleString('cs-CZ', { maximumFractionDigits: d });
const cls = (v) => v == null ? '' : v >= 0 ? 'up' : 'down';

function assetDialog(a, done) {
  const isNew = !a; a = a || { kind: 'etf', currency: 'EUR' };
  modal(`<h2>${isNew ? 'Nová investice' : 'Upravit investici'}</h2>
    <p class="small muted">Symbol je kód z Yahoo Finance, podle něj se načítají ceny a historie. Např. <b>VWCE.DE</b> (Vanguard FTSE All-World), <b>CSPX.L</b> (S&amp;P 500), <b>BTC-EUR</b>, <b>ETH-EUR</b>. Když symbol nevíš, vyhledej ho.</p>
    <div class="row" style="gap:8px;margin-bottom:8px"><input type="search" id="isrch" placeholder="Hledat (např. vanguard all world, bitcoin)" style="flex:1"><button class="btn" id="igo" type="button">Hledat</button></div>
    <div class="list" id="ires" style="max-height:28vh;overflow:auto"></div>
    <div class="form three">
      <label class="f">Typ<select name="kind">${opts(Object.entries(KIND), a.kind)}</select></label>
      <label class="f wide">Název <b>*</b><input type="text" name="name" value="${esc(a.name || '')}"></label>
      <label class="f">Symbol (Yahoo)<input type="text" name="symbol" value="${esc(a.symbol || '')}" placeholder="VWCE.DE"></label>
      <label class="f">Měna<input type="text" name="currency" value="${esc(a.currency || 'EUR')}" maxlength="3"></label>
      <label class="f">Ruční cena <span class="muted small">(jen když se cena nenačítá)</span><input type="text" name="manual_price" inputmode="decimal" value="${a.manual_price != null ? String(a.manual_price).replace('.', ',') : ''}"></label>
      <label class="f wide">Poznámka<input type="text" name="note" value="${esc(a.note || '')}" placeholder="např. broker, peněženka"></label>
    </div>
    <div class="foot">${isNew ? '' : `<button class="btn danger ghost" data-del>${ic('trash')}Smazat i s nákupy</button>`}<span class="sp"></span><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>${isNew ? 'Přidat' : 'Uložit'}</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    const search = async () => { const v = $('#isrch', root).value.trim(); if (!v) return; $('#ires', root).innerHTML = '<p class="muted small">Hledám…</p>';
      try { const r = await sys('invSearch', v); $('#ires', root).innerHTML = r.map((x, i) => `<button type="button" class="li pairrow" data-i="${i}" style="width:100%;text-align:left"><span class="sp"><b>${esc(x.symbol)}</b> ${esc(x.name)} <span class="muted small">${esc(x.type)} · ${esc(x.exchange)}</span></span></button>`).join('') || '<p class="muted small">Nic nenalezeno.</p>';
        $$('[data-i]', root).forEach(b => b.onclick = async () => { const x = r[+b.dataset.i]; $('[name=symbol]', root).value = x.symbol; $('[name=name]', root).value = $('[name=name]', root).value || x.name; $('[name=kind]', root).value = x.kind;
          try { const l = await sys('invLookup', x.symbol); if (l.currency) $('[name=currency]', root).value = l.currency; toast(`${x.symbol}: ${q(l.price, 4)} ${l.currency || ''}`); } catch (_) {} }); }
      catch (e) { $('#ires', root).innerHTML = `<p class="small down">${esc(e.message || String(e))} Symbol můžeš napsat ručně.</p>`; } };
    $('#igo', root).onclick = search; $('#isrch', root).onkeydown = (e) => { if (e.key === 'Enter') search(); };
    onSave($('[data-save]', root), async () => { await call('saveAsset', { ...(isNew ? {} : { id: a.id }), ...formData(root) }); toast('Uloženo'); close(); done(); });
    const d = $('[data-del]', root); if (d) d.onclick = async () => { if (await confirmBox('Smazat investici?', `${esc(a.name)} i všechny její nákupy a prodeje.`, { ok: 'Smazat', danger: true })) { await call('deleteAsset', a.id); close(); done(); } };
  });
}
function txDialog(assets, t, done) {
  const isNew = !t; t = t || { date: C.isoDay(), type: 'buy', asset_id: assets[0] && assets[0].id };
  modal(`<h2>${isNew ? 'Nový nákup / prodej' : 'Upravit'}</h2>
    <div class="form three">
      <label class="f">Investice<select name="asset_id">${assets.map(a => `<option value="${a.id}" ${a.id === t.asset_id ? 'selected' : ''} data-cur="${esc(a.currency)}">${esc(a.name)}</option>`).join('')}</select></label>
      <label class="f">Typ<select name="type">${opts([['buy', 'Nákup'], ['sell', 'Prodej']], t.type)}</select></label>
      <label class="f">Datum<input type="date" name="date" value="${esc(t.date)}"></label>
      <label class="f">Množství (ks / mince)<input type="text" name="qty" inputmode="decimal" value="${t.qty != null ? String(t.qty).replace('.', ',') : ''}"></label>
      <label class="f">Cena za kus (<span data-cur></span>)<input type="text" name="price" inputmode="decimal" value="${t.price != null ? String(t.price).replace('.', ',') : ''}"></label>
      <label class="f">Poplatky (<span data-cur></span>)<input type="text" name="fees" inputmode="decimal" value="${t.fees ? String(t.fees).replace('.', ',') : ''}"></label>
      <label class="f" data-fx>Kurz (Kč za 1 <span data-cur></span>)<div class="row" style="flex-wrap:nowrap"><input type="text" name="fx_rate" value="${t.fx_rate ? String(t.fx_rate).replace('.', ',') : ''}"><button class="btn sm" data-cnb type="button">ČNB</button></div></label>
      <label class="f wide">Poznámka<input type="text" name="note" value="${esc(t.note || '')}"></label>
    </div><div class="preview" data-sum></div>
    <div class="foot">${isNew ? '' : `<button class="btn danger ghost" data-del>${ic('trash')}Smazat</button>`}<span class="sp"></span><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>${isNew ? 'Přidat' : 'Uložit'}</button></div>`, (root, close) => {
    const sel = $('[name=asset_id]', root); const cur = () => sel.selectedOptions[0] ? sel.selectedOptions[0].dataset.cur : 'EUR';
    const n = (k) => Number(String($(`[name=${k}]`, root).value).replace(/\s/g, '').replace(',', '.')) || 0;
    const upd = () => { $$('[data-cur]', root).forEach(x => { x.textContent = cur(); }); $('[data-fx]', root).style.display = cur() === 'CZK' ? 'none' : '';
      const tot = n('qty') * n('price') + ($('[name=type]', root).value === 'sell' ? -n('fees') : n('fees')); const r = cur() === 'CZK' ? 1 : n('fx_rate');
      $('[data-sum]', root).innerHTML = `<div><span>Celkem</span><b>${q(tot, 2)} ${esc(cur())}</b></div>${r ? `<div><span>V Kč</span><b>${czk(tot * r)}</b></div>` : ''}`; };
    const loadRate = async (manual) => { if (cur() === 'CZK') return; try { const r = await api.sys('fxRate', cur(), $('[name=date]', root).value || C.isoDay()); $('[name=fx_rate]', root).value = String(r.rate).replace('.', ','); upd(); } catch (e) { if (manual) toast(e.message || String(e), true); } };
    sel.onchange = () => { $('[name=fx_rate]', root).value = ''; upd(); loadRate(false); }; $('[name=date]', root).addEventListener('change', () => loadRate(false)); $('[data-cnb]', root).onclick = () => loadRate(true);
    $$('input,select', root).forEach(x => x.addEventListener('input', upd)); upd(); if (isNew) loadRate(false);
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { await call('saveInvTx', { ...(isNew ? {} : { id: t.id }), ...formData(root) }); toast('Uloženo'); close(); done(); });
    const d = $('[data-del]', root); if (d) d.onclick = async () => { if (await confirmBox('Smazat?', '', { ok: 'Smazat', danger: true })) { await call('deleteInvTx', t.id); close(); done(); } };
  });
}

async function render(m, st, extra, alive) {
  st.view = st.view || 'all';
  const D = await api.call('investments'); if (!alive()) return;
  const assets = D.rows; const T = D.total;
  const hist = D.history; const key = st.view === 'all' ? ['value', 'invested'] : [st.view, st.view + 'In'];
  m.innerHTML = `
    <div class="top"><div><h1>Investice</h1><p>ETF a krypto: kolik jsi vložil, kolik to má hodnotu a jak se to vyvíjí. Ceny a historie z Yahoo Finance, vše v Kč.</p></div><span class="sp"></span>
      <button class="btn" id="refresh">${ic('sync')}Aktualizovat ceny</button><button class="btn" id="newasset">${ic('plus')}Investice</button><button class="btn primary" id="newtx" ${assets.length ? '' : 'disabled'}>${ic('plus')}Nákup / prodej</button></div>
    <div class="kpis">
      <div class="kpi lead"><span>Hodnota portfolia</span><b>${czk(T.value)}</b><em>vloženo ${czk(T.cost)}</em></div>
      <div class="kpi"><span>Zisk / ztráta</span><b class="${cls(T.gain)}">${sczk(T.gain)}</b><em class="${cls(T.gainPct)}">${pct(T.gainPct)}${T.realized ? ` · z prodejů ${sczk(T.realized)}` : ''}</em></div>
      <div class="kpi"><span>ETF</span><b>${czk(D.etf.value)}</b><em class="${cls(D.etf.gain)}">${sczk(D.etf.gain)} (${pct(D.etf.gainPct)})</em></div>
      <div class="kpi"><span>Krypto</span><b>${czk(D.crypto.value)}</b><em class="${cls(D.crypto.gain)}">${sczk(D.crypto.gain)} (${pct(D.crypto.gainPct)})</em></div>
    </div>
    ${D.missingFx.length ? `<p class="small down">Chybí kurz ${D.missingFx.join(', ')} na Kč. Klikni na Aktualizovat ceny.</p>` : ''}
    ${assets.length ? `
    <div class="panel"><h2>Hodnota a vloženo v čase <span class="sp"></span><span class="tabs2" style="margin:0">${[['all', 'Vše'], ['etf', 'ETF'], ['crypto', 'Krypto']].map(([k, l]) => `<button data-view="${k}" class="${st.view === k ? 'on' : ''}">${l}</button>`).join('')}</span></h2>
      <div class="legend"><i class="lg a"></i>hodnota <i class="lg" style="background:var(--muted)"></i>vloženo</div><div id="ch-hist"></div></div>
    <div class="cols" style="grid-template-columns:minmax(0,3fr) minmax(260px,1fr)">
      <div class="tablewrap"><table class="t"><thead><tr><th>Investice</th><th class="n">Množství</th><th class="n">Prům. nákup</th><th class="n">Cena</th><th class="n">Hodnota</th><th class="n">Vloženo</th><th class="n">Zisk</th></tr></thead><tbody>
        ${assets.map(a => `<tr class="click" data-asset="${a.id}"><td><span class="pill">${KIND[a.kind]}</span> <b>${esc(a.name)}</b><br><span class="muted small">${esc(a.symbol || 'bez symbolu')}${a.manual_price != null ? ' · ruční cena' : a.price_at ? ' · cena ' + C.fmtDateTime(a.price_at) : ''}</span></td>
          <td class="n">${q(a.qty)}</td><td class="n">${a.avg != null ? q(a.avg, 4) + ' ' + esc(a.currency) : '–'}</td><td class="n">${a.price != null ? q(a.price, 4) + ' ' + esc(a.currency) : '<span class="muted">chybí</span>'}</td>
          <td class="n"><b>${czk(a.value)}</b></td><td class="n">${czk(a.costCzk)}</td><td class="n ${cls(a.gain)}">${sczk(a.gain)}<br><span class="small">${pct(a.gainPct)}</span></td></tr>`).join('')}
      </tbody></table></div>
      <div class="panel"><h2>Rozložení</h2><div class="list">${assets.filter(a => a.value > 0).sort((x, y) => y.value - x.value).map(a => `<div class="li" style="display:block"><div class="row" style="justify-content:space-between"><span>${esc(a.name)}</span><b>${T.value ? Math.round(a.value / T.value * 100) : 0} %</b></div><div class="bar-h"><i style="width:${T.value ? a.value / T.value * 100 : 0}%;${a.kind === 'crypto' ? 'background:var(--orange)' : ''}"></i></div></div>`).join('') || '<p class="muted small">Zatím bez hodnoty.</p>'}</div></div>
    </div>
    <div class="panel"><h2>Nákupy a prodeje <small>${num(D.txs.length)}</small></h2>${D.txs.length ? `<div class="tablewrap"><table class="t"><thead><tr><th>Datum</th><th>Investice</th><th>Typ</th><th class="n">Množství</th><th class="n">Cena za kus</th><th class="n">Celkem</th><th class="n">V Kč</th></tr></thead><tbody>
      ${D.txs.map(t => { const tot = t.qty * t.price + (t.type === 'sell' ? -t.fees : t.fees); return `<tr class="click" data-tx="${t.id}"><td>${C.fmtDate(t.date)}</td><td>${esc(t.asset_name)}</td><td><span class="pill ${t.type === 'sell' ? 'warn' : 'ok'}">${t.type === 'sell' ? 'Prodej' : 'Nákup'}</span></td>
        <td class="n">${q(t.qty)}</td><td class="n">${q(t.price, 4)} ${esc(t.currency)}</td><td class="n">${q(tot, 2)} ${esc(t.currency)}</td><td class="n">${t.fx_rate ? czk(tot * t.fx_rate) : '–'}</td></tr>`; }).join('')}
    </tbody></table></div>` : '<p class="muted small">Přidej první nákup tlačítkem nahoře.</p>'}</div>`
    : `<div class="panel empty"><h3>Zatím žádné investice</h3><p>Přidej ETF nebo kryptoměnu (tlačítko Investice), pak zapiš své nákupy. Aplikace dopočítá hodnotu, zisk a vývoj v čase.</p></div>`}`;
  const rerender = () => window.App.refresh();
  if (assets.length && hist.length > 1) {
    const lab = hist.map(h => C.fmtDate(h.date));
    window.Charts.lines($('#ch-hist', m), [{ name: 'Hodnota', color: 'var(--accent)', values: hist.map(h => Math.round(h[key[0]])) }, { name: 'Vloženo', color: 'var(--muted)', values: hist.map(h => Math.round(h[key[1]])) }], lab,
      { height: 240, fmtY: (v) => window.Charts.short(v) + ' Kč', fmtTip: (v) => kc0(v * 100) });
  } else if (assets.length) $('#ch-hist', m).innerHTML = '<p class="muted small">Graf se ukáže po zapsání nákupů a načtení cen.</p>';
  $('#refresh', m).onclick = async (e) => { e.target.disabled = true; toast('Načítám ceny…'); try { const r = await sys('invRefresh'); toast(r.errors.length ? `Načteno ${r.ok}, nepovedlo se: ${r.errors.join('; ')}` : `Ceny aktualizované (${r.ok})`, !!r.errors.length); } catch (err) { toast(err.message || String(err), true); } rerender(); };
  $('#newasset', m).onclick = () => assetDialog(null, rerender);
  $('#newtx', m).onclick = () => txDialog(assets, null, rerender);
  $$('[data-view]', m).forEach(b => b.onclick = () => { st.view = b.dataset.view; rerender(); });
  $$('[data-asset]', m).forEach(tr => tr.onclick = () => assetDialog(assets.find(a => a.id === +tr.dataset.asset), rerender));
  $$('[data-tx]', m).forEach(tr => tr.onclick = () => txDialog(assets, D.txs.find(t => t.id === +tr.dataset.tx), rerender));
  // prices once a day by themselves
  if (assets.some(a => a.symbol) && !st.autoDone) { st.autoDone = true; const last = assets.map(a => a.price_at).filter(Boolean).sort().pop(); if (!last || Date.now() - Date.parse(last) > 12 * 3600e3) sys('invRefresh').then(rerender).catch(() => {}); }
}
window.Pages.invest = { render };
})();
