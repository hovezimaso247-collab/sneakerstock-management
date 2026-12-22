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
    <div id="ires" class="sresults"></div>
    <div class="form three">
      <label class="f wide">Název <b>*</b><input type="text" name="name" value="${esc(a.name || '')}"></label>
      <label class="f">Typ<select name="kind">${opts(Object.entries(KIND), a.kind)}</select></label>
      <label class="f">Symbol (Yahoo)<input type="text" name="symbol" value="${esc(a.symbol || '')}" placeholder="VWCE.DE"></label>
      <label class="f">Měna<input type="text" name="currency" value="${esc(a.currency || 'EUR')}" maxlength="3"></label>
      <label class="f">Ruční cena <span class="muted small">(jen když se cena nenačítá)</span><input type="text" name="manual_price" inputmode="decimal" value="${a.manual_price != null ? String(a.manual_price).replace('.', ',') : ''}"></label>
      <label class="f wide">Poznámka<input type="text" name="note" value="${esc(a.note || '')}" placeholder="např. broker, peněženka"></label>
    </div>
    <div class="foot">${isNew ? '' : `<button class="btn danger ghost" data-del>${ic('trash')}Smazat i s nákupy</button>`}<span class="sp"></span><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>${isNew ? 'Přidat' : 'Uložit'}</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    const search = async () => { const v = $('#isrch', root).value.trim(); if (!v) return; $('#ires', root).innerHTML = '<p class="muted small" style="padding:8px 4px">Hledám…</p>';
      try { const r = await sys('invSearch', v); $('#ires', root).innerHTML = r.length ? r.map((x, i) => `<div class="sres" data-i="${i}" role="button" tabindex="0">
            <span class="sym">${esc(x.symbol)}</span><span class="nm">${esc(x.name)}</span><span class="pill ${x.kind === 'crypto' ? 'warn' : ''}">${esc(x.type === 'CRYPTOCURRENCY' ? 'Krypto' : x.type)}</span><span class="ex">${esc(x.exchange)}</span></div>`).join('') : '<p class="muted small" style="padding:8px 4px">Nic nenalezeno.</p>';
        $$('[data-i]', root).forEach(b => b.onclick = async () => { const x = r[+b.dataset.i]; $$('.sres', root).forEach(e => e.classList.toggle('on', e === b)); $('[name=symbol]', root).value = x.symbol; $('[name=name]', root).value = $('[name=name]', root).value || x.name; $('[name=kind]', root).value = x.kind;
          try { const l = await sys('invLookup', x.symbol); if (l.currency) $('[name=currency]', root).value = l.currency; toast(`${x.symbol}: ${q(l.price, 4)} ${l.currency || ''}`); } catch (_) {} }); }
      catch (e) { $('#ires', root).innerHTML = `<p class="small down">${esc(e.message || String(e))} Symbol můžeš napsat ručně.</p>`; } };
    $('#igo', root).onclick = search; $('#isrch', root).onkeydown = (e) => { if (e.key === 'Enter') search(); };
    onSave($('[data-save]', root), async () => { await call('saveAsset', { ...(isNew ? {} : { id: a.id }), ...formData(root) }); toast('Uloženo'); close(); done(); });
    const d = $('[data-del]', root); if (d) d.onclick = async () => { if (await confirmBox('Smazat investici?', `${esc(a.name)} i všechny její nákupy a prodeje.`, { ok: 'Smazat', danger: true })) { await call('deleteAsset', a.id); close(); done(); } };
  });
}
function txDialog(assets, t, done) {
  const isNew = !t || t.__new; t = t || { date: C.isoDay(), type: 'buy', asset_id: assets[0] && assets[0].id };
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

// one investment like in the broker's app: price over a range, my entry price, my position and trades
const RANGES = ['1D', '1T', '1M', '3M', '1R', 'MAX'];
const RLAB = { '1D': 'poslední den', '1T': 'poslední týden', '1M': 'poslední měsíc', '3M': 'poslední 3 měsíce', '1R': 'poslední rok', 'MAX': 'celou dobu' };
const money = (v, cur, d = 2) => v == null ? '–' : v.toLocaleString('cs-CZ', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' ' + (cur === 'EUR' ? '€' : cur === 'USD' ? '$' : cur === 'CZK' ? 'Kč' : cur || '');
async function detailDialog(id, assets, done) {
  let D = await call('assetDetail', id); let range = '3M';
  modal(`<div data-body></div>`, (root, close) => {
    const draw = async () => {
      const a = D.asset, cur = a.currency;
      const t212 = a.t212_at ? { qty: a.t212_qty, avg: a.t212_avg, value: a.t212_value, cost: a.t212_cost, wallet: a.t212_wallet } : null;
      const qty = t212 ? t212.qty : a.qty, avg = t212 ? t212.avg : a.avg, price = a.price;
      const value = price != null ? qty * price : null, ret = avg != null && price != null ? (price - avg) * qty : null, retPct = avg ? (price - avg) / avg * 100 : null;
      $('[data-body]', root).innerHTML = `
        <div class="row" style="gap:12px;align-items:center"><span class="pill ${a.kind === 'crypto' ? 'warn' : ''}">${KIND[a.kind]}</span><div class="sp"><div class="muted small">${esc(a.symbol || a.t212_ticker || '')}${a.t212_ticker ? ' · Trading 212' : ''}</div><h2 style="margin:0">${esc(a.name)}</h2></div>
          <button class="btn sm" data-edit>Upravit</button><button class="btn sm primary" data-tx>${ic('plus')}Nákup / prodej</button></div>
        <div style="margin:10px 0 2px"><b style="font-size:34px">${money(price, cur)}</b>${a.t212_at ? ' <span class="muted small">cena z Trading 212</span>' : a.manual_price != null ? ' <span class="muted small">ruční cena</span>' : ''}</div>
        <div data-chg class="small" style="min-height:18px"></div>
        <div id="pc" style="margin-top:8px"></div>
        <div class="tabs2" style="margin:8px 0 14px">${RANGES.map(r => `<button data-r="${r}" class="${r === range ? 'on' : ''}">${r}</button>`).join('')}</div>
        <div class="cols" style="grid-template-columns:1fr 1fr;margin-top:0">
          <div class="panel"><h2>Tvoje pozice</h2><div class="list">
            <div class="li"><span class="sp muted">Hodnota</span><b>${money(value, cur)}</b>${a.fx && value != null && cur !== 'CZK' ? `<span class="muted small" style="margin-left:8px">${czk(value * a.fx)}</span>` : ''}</div>
            <div class="li"><span class="sp muted">Návratnost</span><b class="${cls(ret)}">${ret == null ? '–' : (ret > 0 ? '+' : '') + money(ret, cur)} (${pct(retPct)})</b></div>
            <div class="li"><span class="sp muted">Množství</span><b>${q(qty)}</b></div>
            <div class="li"><span class="sp muted">Průměrná cena</span><b>${money(avg, cur)}</b></div>
            ${t212 && t212.value != null ? `<div class="li"><span class="sp muted">V Trading 212 (${esc(t212.wallet || '')})</span><b>${money(t212.value, t212.wallet)}</b><span class="small ${cls(t212.value - t212.cost)}" style="margin-left:8px">${money(t212.value - t212.cost, t212.wallet)}</span></div>` : ''}
            ${a.realized ? `<div class="li"><span class="sp muted">Realizovaný zisk/ztráta</span><b class="${cls(a.realized)}">${sczk(a.realized)}</b></div>` : ''}
          </div>${t212 && Math.abs(t212.qty - a.qty) > 1e-8 ? `<p class="small muted">Podle zapsaných nákupů máš ${q(a.qty)}, Trading 212 ukazuje ${q(t212.qty)}. Pozice se bere z Trading 212.</p>` : ''}</div>
          <div class="panel"><h2>Historie</h2>${D.txs.length ? `<div class="list">${D.txs.map(t => `<div class="li click" data-t="${t.id}"><span class="pill ${t.type === 'sell' ? 'warn' : 'ok'}">${t.type === 'sell' ? 'Prodáno' : 'Koupeno'}</span><span class="sp">${C.fmtDate(t.date)}<br><span class="muted small">${q(t.qty)} × ${money(t.price, cur, t.price < 10 ? 4 : 2)}</span></span><b>${t.type === 'sell' ? '+' : '−'}${money(t.qty * t.price + (t.type === 'sell' ? -t.fees : t.fees), cur)}</b></div>`).join('')}</div>` : '<p class="muted small">Zatím žádné nákupy.</p>'}</div>
        </div>
        <div class="foot"><span class="sp"></span><button class="btn" data-close>Zavřít</button></div>`;
      $('[data-close]', root).onclick = () => { close(); done(); };
      $('[data-edit]', root).onclick = () => { close(); assetDialog(assets.find(x => x.id === id), done); };
      $('[data-tx]', root).onclick = () => { close(); txDialog(assets, { date: C.isoDay(), type: 'buy', asset_id: id, __new: true }, done); };
      $$('[data-t]', root).forEach(x => x.onclick = () => { close(); txDialog(assets, D.txs.find(t => t.id === +x.dataset.t), done); });
      $$('[data-r]', root).forEach(b => b.onclick = () => { range = b.dataset.r; $$('[data-r]', root).forEach(x => x.classList.toggle('on', x === b)); chart(); });
      const chart = async () => {
        const host = $('#pc', root); host.innerHTML = '<div class="muted" style="padding:60px 0;text-align:center">Načítám…</div>';
        let c; try { c = await sys('invChart', id, range); } catch (e) { host.innerHTML = `<p class="down small">${esc(e.message || String(e))}</p>`; return; }
        const pts = c.points.map(p => { const d = new Date(p.t); return { t: p.t, value: p.value, label: range === '1D' || range === '1T' ? d.toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('cs-CZ'), axis: range === '1D' ? d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric', ...(range === 'MAX' || range === '1R' ? { year: '2-digit' } : {}) }) }; });
        if (pts.length > 1) { const first = pts[0].value, last = price != null ? price : pts[pts.length - 1].value, ch = last - first;
          $('[data-chg]', root).innerHTML = `<span class="${cls(ch)}">${ch >= 0 ? '↗' : '↘'} ${money(Math.abs(ch), cur)} (${(Math.abs(ch) / first * 100).toFixed(2).replace('.', ',')} %) ${RLAB[range]}</span>${c.live ? '' : ' <span class="muted">· uložená historie</span>'}`; }
        window.Charts.price(host, pts, { height: 300, fmt: (v) => v.toLocaleString('cs-CZ', { maximumFractionDigits: v < 10 ? 4 : 2, minimumFractionDigits: 2 }),
          refs: [avg != null && qty > 0 ? { value: avg, color: '#6b6690', dash: true, text: (avg).toLocaleString('cs-CZ', { maximumFractionDigits: 2, minimumFractionDigits: 2 }) } : null, price != null ? { value: price, color: 'var(--blue)' } : null].filter(Boolean),
          marks: D.txs.map(t => ({ t: Date.parse(t.date + 'T12:00:00Z'), kind: t.type, value: t.price, tip: `${t.type === 'sell' ? 'Prodej' : 'Nákup'} ${C.fmtDate(t.date)}<br>${q(t.qty)} × ${money(t.price, cur)}` })) });
      };
      chart();
    };
    draw();
  }, { wide: true });
}
function t212Dialog(done) {
  modal(`<div data-b><p class="muted">Načítám…</p></div>`, async (root, close) => {
    const S = await sys('t212Status');
    $('[data-b]', root).innerHTML = `<h2>Trading 212</h2>
      <p class="small">Aplikace načte tvoje otevřené pozice z Trading 212: množství, průměrnou nákupní cenu a aktuální cenu tak, jak je ukazuje Trading 212. Investice, které tu ještě nemáš, se založí samy.</p>
      <p class="small">Načte se: stav účtu (hodnota, hotovost, zisk), všechny tvoje obchody jako nákupy a prodeje (každý jen jednou), dividendy a otevřené pozice s průměrnou a aktuální cenou.</p>
      <p class="small muted">API klíč vytvoříš v aplikaci Trading 212: Nastavení → API (Beta) → Vygenerovat klíč. Povol jen čtení: účet, portfolio a historie (objednávky, dividendy). Obchodování nepovoluj, aplikace nic nenakupuje ani neprodává. Klíč i secret se uloží zašifrovaně ve Windows. Nikomu je neposílej. Trading 212 dává API jen pro účty Invest a Stocks ISA, krypto se přes něj nenačte (u krypta zůstávají ceny z Yahoo Finance nebo ruční cena).</p>
      ${S.connected ? `<p><span class="pill ok">Propojeno ${esc(S.hint)}</span>${S.lastSync ? ` <span class="muted small">naposledy ${C.fmtDateTime(S.lastSync)}</span>` : ''}</p>` : ''}
      <div class="form"><label class="f">API klíč<input type="password" name="key" autocomplete="off" placeholder="${S.connected ? 'nový klíč (přepíše uložený)' : ''}"></label><label class="f">API secret<input type="password" name="secret" autocomplete="off"></label></div>
      <div class="foot">${S.connected ? '<button class="btn danger ghost" data-rm>Odpojit</button>' : ''}<span class="sp"></span><button class="btn" data-close>Zavřít</button>${S.connected ? `<button class="btn ghost" data-full title="Projde celou historii obchodů znovu">Celá historie znovu</button><button class="btn" data-sync>${ic('sync')}Načíst</button>` : ''}<button class="btn primary" data-save>Uložit a načíst</button></div>`;
    $('[data-close]', root).onclick = close;
    const rm = $('[data-rm]', root); if (rm) rm.onclick = async () => { await sys('t212Save', { remove: true }); toast('Odpojeno'); close(); done(); };
    const sync = async (full) => { $$('.foot .btn', root).forEach(b => { b.disabled = true; }); toast('Načítám z Trading 212… první načtení historie může trvat i pár minut.');
      try { const r = await sys('t212Sync', { full: !!full }); toast(`Trading 212: ${r.count} pozic, ${r.trades} nových obchodů${r.dividends ? `, ${r.dividends} dividend` : ''}${r.created ? `, nově založeno ${r.created} investic` : ''}`); close(); done(); }
      catch (e) { toast(e.message || String(e), true); $$('.foot .btn', root).forEach(b => { b.disabled = false; }); } };
    const sb = $('[data-sync]', root); if (sb) sb.onclick = () => sync(false);
    const fb = $('[data-full]', root); if (fb) fb.onclick = () => sync(true);
    $('[data-save]', root).onclick = async () => { const d = formData(root); if (!d.key && S.connected) return sync(false); try { await sys('t212Save', d); await sync(false); } catch (e) { toast(e.message || String(e), true); } };
  });
}
// goals: monthly contributions and long-term targets
function goalDialog(g, assets, done) {
  const isNew = !g; g = g || { kind: 'monthly', scope: 'all', currency: 'CZK', measure: 'value' };
  modal(`<h2>${isNew ? 'Nový cíl investic' : 'Upravit cíl'}</h2>
    <div class="tabs2" style="margin:0 0 12px"><button data-k="monthly" class="${g.kind === 'monthly' ? 'on' : ''}">Měsíční vklad</button><button data-k="long" class="${g.kind === 'long' ? 'on' : ''}">Dlouhodobý cíl</button></div>
    <input type="hidden" name="kind" value="${g.kind}">
    <div class="form three">
      <label class="f wide">Název <span class="muted small">(nepovinné)</span><input type="text" name="name" value="${esc(g.name || '')}" placeholder="např. Pravidelná investice, Milion do 40"></label>
      <label class="f">Čeho se týká<select name="scope">${opts([['all', 'Celé portfolio'], ['etf', 'ETF'], ['crypto', 'Krypto'], ['asset', 'Jedna investice']], g.scope)}</select></label>
      <label class="f" data-asset>Investice<select name="asset_id">${assets.map(a => `<option value="${a.id}" ${a.id === g.asset_id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <label class="f"><span data-amt>${g.kind === 'long' ? 'Cílová částka' : 'Částka každý měsíc'}</span><input type="text" name="amount" inputmode="decimal" value="${g.amount ? String(g.amount / 100).replace('.', ',') : ''}"></label>
      <label class="f">Měna<select name="currency">${opts([['CZK', 'Kč'], ['EUR', '€']], g.currency)}</select></label>
      <label class="f" data-long>Měřit<select name="measure">${opts([['value', 'Hodnotu investic'], ['invested', 'Vložené peníze']], g.measure)}</select></label>
      <label class="f" data-long>Do kdy<input type="date" name="deadline" value="${esc(g.deadline || '')}"></label>
      <label class="f" data-month>Plním od<input type="date" name="start" value="${esc(g.start || C.isoDay().slice(0, 8) + '01')}"></label>
    </div>
    <div class="foot">${isNew ? '' : `<button class="btn danger ghost" data-del>${ic('trash')}Smazat</button>`}<span class="sp"></span><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>${isNew ? 'Přidat' : 'Uložit'}</button></div>`, (root, close) => {
    const upd = () => { const k = $('[name=kind]', root).value; $$('[data-long]', root).forEach(x => { x.style.display = k === 'long' ? '' : 'none'; }); $$('[data-month]', root).forEach(x => { x.style.display = k === 'monthly' ? '' : 'none'; });
      $('[data-amt]', root).textContent = k === 'long' ? 'Cílová částka' : 'Částka každý měsíc'; $('[data-asset]', root).style.display = $('[name=scope]', root).value === 'asset' ? '' : 'none'; };
    $$('[data-k]', root).forEach(b => b.onclick = () => { $('[name=kind]', root).value = b.dataset.k; $$('[data-k]', root).forEach(x => x.classList.toggle('on', x === b)); upd(); });
    $('[name=scope]', root).onchange = upd; upd();
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { await call('saveInvGoal', { ...(isNew ? {} : { id: g.id }), ...formData(root) }); toast('Uloženo'); close(); done(); });
    const d = $('[data-del]', root); if (d) d.onclick = async () => { if (await confirmBox('Smazat cíl?', '', { ok: 'Smazat', danger: true })) { await call('deleteInvGoal', g.id); close(); done(); } };
  });
}
const MN = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];
function goalsPanel(G) {
  // amounts are in Kč; a € goal shows them in € at the same rate
  const gm = (g, v) => v == null ? '–' : g.currency === 'EUR' && g.targetCzk ? money(v / (g.targetCzk / (g.amount / 100)), 'EUR', 0) : czk(v);
  return `<div class="panel"><h2>Cíle investic <span class="sp"></span><button class="btn sm" id="newgoal">${ic('plus')}Cíl</button></h2>
    ${G.length ? `<div class="igoals">${G.map(g => g.kind === 'monthly' ? `<div class="igoal ${g.done >= (g.targetCzk || Infinity) - 0.5 ? 'met' : ''}" data-goal="${g.id}">
        <div class="row"><span class="pill">Měsíčně</span><b class="sp">${esc(g.label)}</b>${g.streak ? `<span class="small up">🔥 ${g.streak} ${g.streak === 1 ? 'měsíc' : g.streak < 5 ? 'měsíce' : 'měsíců'} v řadě</span>` : ''}</div>
        <div class="gbar"><i style="width:${g.pct}%"></i></div>
        <div class="row small" style="justify-content:space-between"><span>tento měsíc <b>${gm(g, g.done)}</b> z ${gm(g, g.targetCzk)}</span><span class="${g.left ? 'down' : 'up'}">${g.left ? `chybí ${gm(g, g.left)} · ${g.daysLeft} dní do konce měsíce` : 'splněno ✓'}</span></div>
        <div class="mdots">${g.months.map(x => `<span class="${x.met ? 'ok' : x.month === new Date().toISOString().slice(0, 7) ? 'now' : 'no'}" title="${MN[+x.month.slice(5) - 1]} ${x.month.slice(0, 4)}: ${gm(g, x.amount)}">${MN[+x.month.slice(5) - 1]}</span>`).join('')}</div></div>`
      : `<div class="igoal ${g.left === 0 ? 'met' : ''}" data-goal="${g.id}">
        <div class="row"><span class="pill warn">Dlouhodobě</span><b class="sp">${esc(g.label)}</b>${g.late ? '<span class="pill bad">po termínu</span>' : ''}</div>
        <div class="gbar"><i style="width:${g.pct}%"></i></div>
        <div class="row small" style="justify-content:space-between"><span>${g.measure === 'invested' ? 'vloženo' : 'hodnota'} <b>${gm(g, g.current)}</b> z ${gm(g, g.targetCzk)} (${g.pct.toFixed(0)} %)</span><span>${g.deadline ? 'do ' + C.fmtDate(g.deadline) : 'bez termínu'}</span></div>
        <div class="small muted" style="margin-top:6px">${g.left ? `chybí ${gm(g, g.left)}${g.perMonth ? ` · potřeba zhruba <b>${gm(g, g.perMonth)}</b> měsíčně` : ''}` : 'Cíl je splněný 🎉'}</div></div>`).join('')}</div>`
    : '<p class="muted small">Nastav si, kolik chceš investovat každý měsíc (celkem, do ETF, do krypta nebo do jedné investice) a dlouhodobé cíle (třeba hodnota portfolia do určitého data). Aplikace hlídá, jestli je plníš.</p>'}</div>`;
}
async function render(m, st, extra, alive) {
  st.view = st.view || 'all';
  const [D, TS, DV, G] = await Promise.all([api.call('investments'), sys('t212Status').catch(() => ({})), api.call('dividends'), api.call('invGoals')]); if (!alive()) return;
  const TSum = TS.summary; const wm = (v) => v == null ? '–' : v.toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + (TSum && TSum.currency === 'EUR' ? '€' : TSum ? TSum.currency : '');
  const assets = D.rows; const T = D.total;
  const hist = D.history; const key = st.view === 'all' ? ['value', 'invested'] : [st.view, st.view + 'In'];
  m.innerHTML = `
    <div class="top"><div><h1>Investice</h1><p>ETF a krypto: kolik jsi vložil, kolik to má hodnotu a jak se to vyvíjí. Ceny a historie z Yahoo Finance, vše v Kč.</p></div><span class="sp"></span>
      <button class="btn" id="t212">Trading 212</button><button class="btn" id="refresh">${ic('sync')}Aktualizovat ceny</button><button class="btn" id="newasset">${ic('plus')}Investice</button><button class="btn primary" id="newtx" ${assets.length ? '' : 'disabled'}>${ic('plus')}Nákup / prodej</button></div>
    <div class="kpis">
      <div class="kpi lead"><span>Hodnota portfolia</span><b>${czk(T.value)}</b><em>vloženo ${czk(T.cost)}</em></div>
      <div class="kpi"><span>Zisk / ztráta</span><b class="${cls(T.gain)}">${sczk(T.gain)}</b><em class="${cls(T.gainPct)}">${pct(T.gainPct)}${T.realized ? ` · z prodejů ${sczk(T.realized)}` : ''}</em></div>
      <div class="kpi"><span>ETF</span><b>${czk(D.etf.value)}</b><em class="${cls(D.etf.gain)}">${sczk(D.etf.gain)} (${pct(D.etf.gainPct)})</em></div>
      <div class="kpi"><span>Krypto</span><b>${czk(D.crypto.value)}</b><em class="${cls(D.crypto.gain)}">${sczk(D.crypto.gain)} (${pct(D.crypto.gainPct)})</em></div>
    </div>
    ${assets.length ? goalsPanel(G) : ''}
    ${TSum ? `<div class="panel"><h2>Účet Trading 212 <small>${TS.lastSync ? 'načteno ' + C.fmtDateTime(TS.lastSync) : ''}</small></h2><div class="kpis" style="margin:0">
      <div class="kpi"><span>Celková hodnota</span><b>${wm(TSum.total)}</b><em>hotovost ${wm(TSum.cash)}</em></div>
      <div class="kpi"><span>Investice</span><b>${wm(TSum.value)}</b><em>vloženo ${wm(TSum.cost)}</em></div>
      <div class="kpi"><span>Nerealizovaný zisk</span><b class="${cls(TSum.unrealized)}">${wm(TSum.unrealized)}</b><em>${TSum.cost ? pct(TSum.unrealized / TSum.cost * 100) : ''}</em></div>
      <div class="kpi"><span>Realizovaný zisk</span><b class="${cls(TSum.realized)}">${wm(TSum.realized)}</b><em>dividendy letos ${DV.year && DV.year.s ? wm(DV.year.s) : '–'}</em></div></div></div>` : ''}
    ${D.missingFx.length ? `<p class="small down">Chybí kurz ${D.missingFx.join(', ')} na Kč. Klikni na Aktualizovat ceny.</p>` : ''}
    ${assets.length ? `
    <div class="panel"><h2>Hodnota a vloženo v čase <span class="sp"></span><span class="tabs2" style="margin:0">${[['all', 'Vše'], ['etf', 'ETF'], ['crypto', 'Krypto']].map(([k, l]) => `<button data-view="${k}" class="${st.view === k ? 'on' : ''}">${l}</button>`).join('')}</span></h2>
      <div class="legend"><i class="lg a"></i>hodnota <i class="lg" style="background:var(--muted)"></i>vloženo</div><div id="ch-hist"></div></div>
    <div class="cols" style="grid-template-columns:minmax(0,3fr) minmax(260px,1fr)">
      <div class="tablewrap"><table class="t"><thead><tr><th>Investice</th><th class="n">Množství</th><th class="n">Prům. nákup</th><th class="n">Cena</th><th class="n">Hodnota</th><th class="n">Vloženo</th><th class="n">Zisk</th></tr></thead><tbody>
        ${assets.map(a => `<tr class="click" data-asset="${a.id}"><td><span class="pill">${KIND[a.kind]}</span> <b>${esc(a.name)}</b><br><span class="muted small">${esc(a.symbol || a.t212_ticker || 'bez symbolu')}${a.t212_at ? ' · Trading 212' : ''}${a.manual_price != null ? ' · ruční cena' : a.price_at ? ' · cena ' + C.fmtDateTime(a.price_at) : ''}</span></td>
          <td class="n">${q(a.qty)}</td><td class="n">${a.avg != null ? q(a.avg, 4) + ' ' + esc(a.currency) : '–'}</td><td class="n">${a.price != null ? q(a.price, 4) + ' ' + esc(a.currency) : '<span class="muted">chybí</span>'}</td>
          <td class="n"><b>${czk(a.value)}</b></td><td class="n">${czk(a.costCzk)}</td><td class="n ${cls(a.gain)}">${sczk(a.gain)}<br><span class="small">${pct(a.gainPct)}</span></td></tr>`).join('')}
      </tbody></table></div>
      <div class="panel"><h2>Rozložení</h2><div class="list">${assets.filter(a => a.value > 0).sort((x, y) => y.value - x.value).map(a => `<div class="li" style="display:block"><div class="row" style="justify-content:space-between"><span>${esc(a.name)}</span><b>${T.value ? Math.round(a.value / T.value * 100) : 0} %</b></div><div class="bar-h"><i style="width:${T.value ? a.value / T.value * 100 : 0}%;${a.kind === 'crypto' ? 'background:var(--orange)' : ''}"></i></div></div>`).join('') || '<p class="muted small">Zatím bez hodnoty.</p>'}</div></div>
    </div>
    ${DV.rows.length ? `<div class="panel"><h2>Dividendy <small>${num(DV.rows.length)}</small></h2><div class="tablewrap" style="max-height:260px"><table class="t"><thead><tr><th>Vyplaceno</th><th>Investice</th><th>Typ</th><th class="n">Částka</th></tr></thead><tbody>
      ${DV.rows.map(d => `<tr><td>${C.fmtDate(d.paid_on)}</td><td>${esc(d.name || d.ticker || '')}</td><td class="small">${esc(d.type || '')}</td><td class="n">${d.amount.toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${esc(d.currency || '')}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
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
  $$('[data-asset]', m).forEach(tr => tr.onclick = () => detailDialog(+tr.dataset.asset, assets, rerender));
  $('#t212', m).onclick = () => t212Dialog(rerender);
  const ng = $('#newgoal', m); if (ng) ng.onclick = () => goalDialog(null, assets, rerender);
  $$('[data-goal]', m).forEach(x => x.onclick = () => goalDialog(G.find(g => g.id === +x.dataset.goal), assets, rerender));
  $$('[data-tx]', m).forEach(tr => tr.onclick = () => txDialog(assets, D.txs.find(t => t.id === +tr.dataset.tx), rerender));
  // prices once a day by themselves
  if (assets.some(a => a.symbol) && !st.autoDone) { st.autoDone = true; const last = assets.map(a => a.price_at).filter(Boolean).sort().pop(); if (!last || Date.now() - Date.parse(last) > 12 * 3600e3) sys('invRefresh').then(rerender).catch(() => {}); }
}
window.Pages.invest = { render };
})();
