// Vratky: list with filters, return detail with its steps, goods check, photos and return statistics.
(function () {
'use strict';
const { trackingFields, trackLink, kc0, signKc0, C, api, $, $$, esc, kc, num, pct, ic, toast, call, sys, modal, confirmBox, formData, onSave, refs, loadRefs, opts, whOptions, chOptions, mapOpts, listOpts, prodCell, retPill, moneyIn, periodControl, wirePeriod, rangeOf, onType, signKc } = window.U;

const moneyRow = (r = {}, cur = 'CZK') => `
  <label class="f">Vráceno zákazníkovi (${cur})<input type="text" name="refund" inputmode="decimal" value="${esc(moneyIn(r.refund || null))}"></label>
  <label class="f">Doprava zpět (Kč)<input type="text" name="cost_shipping" inputmode="decimal" value="${esc(moneyIn(r.cost_shipping || null))}"></label>
  <label class="f">Nevrácené poplatky platformy (Kč)<input type="text" name="cost_fees" inputmode="decimal" value="${esc(moneyIn(r.cost_fees || null))}"></label>
  <label class="f">Jiné náklady (Kč)<input type="text" name="cost_other" inputmode="decimal" value="${esc(moneyIn(r.cost_other || null))}"></label>`;
const saleLine = (s) => `${C.fmtDate(s.sale_date || s.date)} · ${esc(s.channel_name || '–')}${s.order_no ? ` · obj. ${esc(s.order_no)}` : ''} · ${kc(s.price, s.currency)}`;

// live preview of what the return does to the sale's profit
function wireImpact(root, sale, box) {
  const upd = () => {
    const d = formData(root); const h = (v) => { const x = C.parseMoney(v); return x == null || isNaN(x) ? 0 : x; };
    const r = { status: 'vyreseno', refund: h(d.refund), cost_shipping: h(d.cost_shipping), cost_fees: h(d.cost_fees), cost_other: h(d.cost_other), goods_state: d.goods_state || sale.goods_state, applied: d.goods_state || sale.applied ? 1 : 0 };
    const a = C.finance(sale, null), b = C.finance(sale, r);
    box.innerHTML = `<div><span>Zisk prodeje předtím</span><b>${signKc(a.profit)}</b></div><div><span>Zisk po vratce</span><b>${signKc(b.profit)}</b></div>
      <div><span>Finanční dopad vratky</span><b>${a.profit != null && b.profit != null ? signKc(b.profit - a.profit) : signKc(-(b.refund + b.returnCosts))}</b></div>
      ${r.goods_state === 'unsellable' ? `<div><span>Odepsaná nákupní cena</span><b class="down">${kc(sale.purchase_price)}</b></div>` : ''}`;
  };
  $$('input,select', root).forEach(el => el.addEventListener('input', upd)); upd();
}

// ---------- new return ----------
async function newReturnDialog(saleId, done) {
  let sale = saleId ? await call('getSale', saleId) : null;
  const body = () => sale ? `
    <div class="row" style="margin-bottom:12px">${prodCell(sale, `<span style="font-family:inherit">${sale.size ? `vel. ${esc(sale.size)} · ` : ''}${saleLine(sale)}</span>`)}<span class="sp" style="flex:1"></span>${saleId ? '' : '<button class="btn sm" data-change>Jiný prodej</button>'}</div>
    <div class="form three">
      <label class="f">Datum nahlášení<input type="date" name="reported_at" value="${C.isoDay()}"></label>
      <label class="f">Důvod <b>*</b><select name="reason">${mapOpts(C.REASONS, '', 'Vyber…')}</select></label>
      <label class="f">Stav vratky<select name="status">${mapOpts(Object.fromEntries(Object.entries(C.RETURN_STATUSES).filter(([k]) => ['nahlaseno', 'schvaleno', 'stitek', 'na_ceste', 'prijato'].includes(k))), 'nahlaseno')}</select></label>
      <label class="f wide">Poznámka k důvodu<input type="text" name="reason_note"></label>
      ${moneyRow({ refund: sale.price }, sale.currency)}
      ${trackingFields({})}
      <label class="f">Kam se zboží vrátí<select name="warehouse_id">${whOptions(sale.warehouse_id && refs.warehouses.some(w => w.id === sale.warehouse_id) ? sale.warehouse_id : window.U.mainWh()?.id)}</select></label>
      <label class="f wide">Poznámka<input type="text" name="note"></label></div>
    <div class="preview" data-impact></div>` : `
    <p class="muted">Najdi prodej podle čísla objednávky, názvu nebo SKU.</p>
    <input type="search" data-find placeholder="Číslo objednávky, název, SKU…" autofocus><div class="list" data-results style="margin-top:10px"></div>`;
  modal(`<h2>Nová vratka</h2><div data-body>${body()}</div><div class="foot"><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save ${sale ? '' : 'disabled'}>Založit vratku</button></div>`, (root, close) => {
    const wire = () => {
      $('[data-body]', root).innerHTML = body(); $('[data-save]', root).disabled = !sale;
      if (sale) {
        const ch = $('[data-change]', root); if (ch) ch.onclick = () => { sale = null; wire(); };
        wireImpact($('[data-body]', root), sale, $('[data-impact]', root));
      } else {
        const inp = $('[data-find]', root), res = $('[data-results]', root); inp.focus();
        onType(inp, async (q) => {
          const list = await api.call('findSalesForReturn', q).catch(() => []);
          res.innerHTML = list.length ? list.map(s => `<div class="li" style="cursor:pointer" data-pick="${s.id}">${prodCell(s)}<span class="sp small muted">${s.size ? `vel. ${esc(s.size)} · ` : ''}${saleLine(s)}</span>${s.return_id ? '<span class="pill warn">má vratku</span>' : ''}</div>`).join('') : (q.trim() ? '<p class="muted small">Nic nenalezeno.</p>' : '');
          $$('[data-pick]', res).forEach(el => el.onclick = async () => { sale = await call('getSale', +el.dataset.pick); wire(); });
        });
      }
    };
    wire();
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { const r = await call('createReturn', { sale_id: sale.id, ...formData(root) }); toast('Vratka založena'); close(); await loadRefs(); done && done(); retDialog(r.id, done); });
  }, { wide: true });
}

// ---------- return detail ----------
// putting returned goods into a warehouse: state (OK / damaged) and the warehouse; imported returns get a new piece
function stockDialog(list, done, rows) {
  const one = list.length === 1;
  const missingPrice = rows ? rows.filter(r => !r.has_item && r.purchase_price == null).length : 0;
  modal(`<h2>${one ? 'Přesunout vratku do skladu' : `Přesunout ${list.length} vratek do skladu`}</h2>
    <p class="muted">Vratka se označí jako zkontrolovaná a kus bude ve skladu se statusem Skladem. Kde kus v aplikaci není (vratky z importu), vytvoří se nový podle prodeje: stejný produkt, velikost, nákupní cena a stav.</p>
    <div class="form"><label class="f">Do skladu<select name="warehouse_id">${whOptions(window.U.mainWh()?.id)}</select></label>
      <label class="f">Stav zboží<select name="goods_state"><option value="ok">${esc(C.GOODS.ok)}</option><option value="damaged">${esc(C.GOODS.damaged)}</option></select></label>
      ${one || missingPrice ? `<label class="f">Nákupní cena (Kč) <span class="muted small">jen když u prodeje chybí</span><input type="text" name="purchase_price" inputmode="decimal" placeholder="z prodeje"></label>` : ''}</div>
    <div class="foot"><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>Přesunout</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => {
      const d = formData(root); const o = { warehouse_id: d.warehouse_id, goods_state: d.goods_state, ...(d.purchase_price ? { purchase_price: d.purchase_price } : {}) };
      const n = await call('returnsToStock', list, o); toast(n === 1 ? 'Kus je ve skladu' : `Ve skladu je ${n} kusů`); close(); done();
    });
  });
}
async function bulkStockDialog(done) {
  const rows = await call('stockableReturns');
  if (!rows.length) return toast('Žádná vratka nečeká na přesun do skladu.');
  modal(`<h2>Přesunout vratky do skladu</h2><p class="muted">Vratky, jejichž zboží ještě není ve skladu. Vyber, které přesunout.</p>
    <label class="chk"><input type="checkbox" id="all" checked> Vybrat vše (${rows.length})</label>
    <div class="list" style="max-height:46vh;overflow:auto;margin:6px 0">${rows.map(r => `<label class="li pairrow"><input type="checkbox" name="r" value="${r.id}" checked><span class="sp"><b>${esc(r.name)}</b> <span class="muted small">vel. ${esc(r.size || '')} · ${esc(r.sku || '')} · ${C.fmtDate(r.reported_at)}${r.order_no ? ' · ' + esc(r.order_no) : ''}${r.channel_name ? ' · ' + esc(r.channel_name) : ''}${r.has_item ? '' : ' · nový kus'}${!r.has_item && r.purchase_price == null ? ' · <b class="down">chybí nákupní cena</b>' : ''}</span></span>${window.U.retPill(r.status)}</label>`).join('')}</div>
    <div class="foot"><button class="btn" data-close>Zrušit</button><button class="btn primary" data-next>Pokračovat</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    $('#all', root).onchange = (e) => $$('[name=r]', root).forEach(c => { c.checked = e.target.checked; });
    $('[data-next]', root).onclick = () => { const sel = $$('[name=r]', root).filter(c => c.checked).map(c => +c.value); if (!sel.length) return toast('Vyber aspoň jednu vratku.', true); close(); stockDialog(sel, done, rows.filter(r => sel.includes(r.id))); };
  });
}
async function retDialog(id, done) {
  let r = await call('getReturn', id);
  const html = () => {
    const flowIdx = C.RETURN_FLOW.indexOf(r.status);
    const sale = { price: r.price, fees: r.fees, shipping: r.shipping, fx_rate: r.fx_rate, purchase_price: r.purchase_price, wh_kind: r.wh_kind, settle: r.settle, commission_pct: r.commission_pct, fees_by: r.fees_by, applied: r.applied, goods_state: r.goods_state };
    return { sale, html: `<h2>Vratka #${r.id} ${retPill(r.status)}</h2>
    <div class="row" style="margin-bottom:12px">${prodCell(r, `<span style="font-family:inherit">${r.size ? `vel. ${esc(r.size)} · ` : ''}${saleLine(r)}</span>`)}<span class="sp" style="flex:1"></span><button class="btn sm" data-sale>Otevřít prodej</button></div>
    <div class="steps">${C.RETURN_FLOW.map((s, i) => `<button data-step="${s}" class="${r.status === s ? 'cur' : flowIdx > i ? 'done' : ''}">${flowIdx > i ? '✓ ' : ''}${esc(C.RETURN_STATUSES[s])}</button>`).join('')}<button data-step="zamitnuto" class="rej ${r.status === 'zamitnuto' ? 'cur' : ''}">Zamítnuto</button></div>
    <div class="form three">
      <label class="f">Datum nahlášení<input type="date" name="reported_at" value="${esc(r.reported_at || '')}"></label>
      <label class="f">Datum přijetí zboží<input type="date" name="received_at" value="${esc(r.received_at || '')}"></label>
      <label class="f">Důvod<select name="reason">${mapOpts(C.REASONS, r.reason)}</select></label>
      <label class="f wide">Poznámka k důvodu<input type="text" name="reason_note" value="${esc(r.reason_note || '')}"></label>
      ${trackingFields(r)}
      ${moneyRow(r, r.currency)}
    </div>
    <h3 class="sec">Kontrola zboží</h3>
    ${r.applied ? `<p><span class="pill ${r.goods_state === 'unsellable' ? 'bad' : 'ok'}">${esc(C.GOODS[r.goods_state])}</span> ${r.item_id ? (r.goods_state === 'unsellable' ? 'Kus je odepsaný.' : `Kus je zpět ve skladu ${esc(r.warehouse_name || '')} se statusem Skladem${r.goods_state === 'damaged' ? ` jako ${esc(C.condLabel(r.item?.condition))}` : ''}.`) : ''}</p>`
      : `<div class="form three"><label class="f">Stav zboží po kontrole<select name="goods_state">${mapOpts(C.GOODS, r.goods_state, 'Zatím nezkontrolováno')}</select></label>
        <label class="f">Vrátit do skladu<select name="warehouse_id">${whOptions(r.warehouse_id)}</select></label></div>
        <p class="small muted">${r.item_id ? 'Po výběru stavu a kliknutí na <b>Zkontrolováno</b> se kus sám vrátí do skladu (nebo odepíše, když je neprodejný).' : 'Prodej nebyl ze skladu aplikace, takže se sklad nemění, jen se přepočítá zisk.'}</p>`}
    <div class="preview" data-impact></div>
    <h3 class="sec">Fotky</h3><div class="photos" data-photos>${r.photos.map(ph => `<div class="photo" data-view="${api.imgUrl(ph.file)}" style="background-image:url('${api.imgUrl(ph.file)}')"><button data-rmph="${ph.id}">×</button></div>`).join('')}<div class="photo add" data-addph>${ic('plus')}<br>Přidat fotky</div></div>
    <label class="f" style="margin-top:12px">Poznámka<textarea name="note">${esc(r.note || '')}</textarea></label>
    <div class="foot"><button class="btn danger ghost" data-del ${r.applied ? 'disabled' : ''}>${ic('trash')}Smazat vratku</button>
      ${r.applied && r.goods_state !== 'unsellable' && r.item_id && r.item && r.item.status === 'skladem' ? `<button class="btn ghost" data-sell>${ic('coin')}Prodat znovu</button>` : ''}
      ${r.canStock ? `<button class="btn" data-tostock>${ic('wh')}Přesunout do skladu</button>` : ''}<span class="sp"></span>
      <button class="btn" data-close>Zavřít</button><button class="btn primary" data-save>Uložit</button></div>` };
  };
  modal('<div data-wrap></div>', (root, close) => {
    const wrap = $('[data-wrap]', root);
    const wire = () => {
      const h = html(); wrap.innerHTML = h.html;
      wireImpact(wrap, h.sale, $('[data-impact]', wrap));
      
      $('[data-close]', wrap).onclick = () => { close(); done && done(); };
      $('[data-sale]', wrap).onclick = () => { close(); window.Dialogs.sale(r.sale_id, done); };
      const sell = $('[data-sell]', wrap); if (sell) sell.onclick = () => { close(); window.Dialogs.sell(r.item_id, done); };
      const ts = $('[data-tostock]', wrap); if (ts) ts.onclick = () => { close(); stockDialog([r.id], done, [{ id: r.id, has_item: !!r.item_id, purchase_price: r.purchase_price }]); };
      onSave($('[data-save]', wrap), async () => { r = await call('updateReturn', id, formData(wrap)); toast('Uloženo'); close(); await loadRefs(); done && done(); });
      $$('[data-step]', wrap).forEach(b => b.onclick = async () => {
        const target = b.dataset.step; if (target === r.status) return;
        if ((target === 'zkontrolovano' || target === 'vyreseno') && !r.applied) {
          const g = formData(wrap).goods_state; if (!g) { toast('Nejdřív vyber stav zboží po kontrole.', true); $('[name=goods_state]', wrap).focus(); return; }
          if (r.item_id && !await confirmBox('Zpracovat zboží?', g === 'unsellable' ? 'Kus se odepíše jako neprodejný a jeho nákupní cena se započítá jako ztráta. Vrátíš-li vratku o krok zpět, odpis se zruší.' : `Kus se vrátí do skladu ${esc(window.U.whName(formData(wrap).warehouse_id))} se statusem Skladem. Vrátíš-li vratku o krok zpět, kus ze skladu zase zmizí.`, { ok: 'Ano, zpracovat' })) return;
        }
        const goesBack = r.applied && (target === 'zamitnuto' || C.RETURN_FLOW.indexOf(target) < C.RETURN_FLOW.indexOf('zkontrolovano'));
        if (goesBack && r.item_id && !await confirmBox('Vrátit vratku zpět?', `Vratka bude ve stavu „${esc(C.RETURN_STATUSES[target])}“. Kus ${r.goods_state === 'unsellable' ? 'už nebude odepsaný' : 'zmizí ze skladu'} a bude čekat na vratku, jeho inzeráty se odznačí. Až zboží dorazí, zkontroluješ ho znovu.`, { ok: 'Vrátit zpět' })) return;
        if (target === 'zamitnuto' && !goesBack && !await confirmBox('Zamítnout vratku?', 'Prodej zůstane, jak byl, a vratka se nebude počítat do statistik.', { ok: 'Zamítnout' })) return;
        try { r = await call('updateReturn', id, { ...formData(wrap), status: target }); await loadRefs(); wire(); toast(C.RETURN_STATUSES[target]); } catch (_) {}
      });
      $('[data-addph]', wrap).onclick = async () => { const x = await sys('addReturnPhotos', id).catch(() => null); if (x) { r = x; wire(); } };
      $$('[data-rmph]', wrap).forEach(b => b.onclick = async () => { const x = await sys('removeReturnPhoto', +b.dataset.rmph).catch(() => null); if (x) { r = x; wire(); } });
      $('[data-del]', wrap).onclick = async () => { if (await confirmBox('Smazat vratku?', 'Vratka zmizí a prodej se bude počítat jako nevrácený.', { ok: 'Smazat', danger: true })) { await sys('deleteReturn', id); close(); toast('Smazáno'); await loadRefs(); done && done(); } };
    };
    wire();
  }, { wide: true });
}

// ---------- page ----------
async function render(m, st, extra, alive) {
  st.period = st.period || 'year'; st.status = st.status ?? 'otevrene';
  if (extra && extra.ret) setTimeout(() => retDialog(extra.ret, () => window.App.refresh()), 0);
  const r = rangeOf(st);
  const [L, S] = await Promise.all([
    api.call('listReturns', { status: st.status || undefined, reason: st.reason || undefined, channel_id: st.ch || undefined, brand: st.brand || undefined, q: st.q || undefined, ...(st.status === 'otevrene' ? {} : r) }),
    api.call('returnStats', r)]);
  if (!alive()) return;
  const stuck = L.rows.filter(x => x.stuck).length;
  const maxReason = Math.max(1, ...S.reasons.map(x => x.count));
  m.innerHTML = `
    <div class="top"><div><h1>Vratky</h1><p>${num(S.open)} otevřených${stuck ? ` · <span class="down">${stuck} čeká déle než ${L.stuckDays} dní</span>` : ''}</p></div><span class="sp"></span><button class="btn" id="tostock">${ic('wh')}Přesunout vratky do skladu</button><button class="btn primary" id="new">${ic('plus')}Nová vratka</button></div>
    <div class="kpis">
      <div class="kpi"><span>Otevřené vratky</span><b>${num(S.open)}</b></div>
      <div class="kpi lead"><span>Míra vratek</span><b>${pct(S.rate)}</b><em>${num(S.returns)} z ${num(S.sales)} prodejů v období</em></div>
      <div class="kpi"><span>Vráceno zákazníkům</span><b>${kc0(S.refunds)}</b></div>
      <div class="kpi"><span>Náklady vratek</span><b>${kc0(S.costs)}</b><em>doprava, poplatky, jiné</em></div>
      <div class="kpi"><span>Dopad na zisk</span><b>${signKc0(S.impact)}</b><em>${S.writeOffs ? `z toho odepsáno ${kc(S.writeOffs)}` : 'včetně odpisů'}</em></div>
    </div>
    <div class="toolbar">${periodControl(st, 'ret')}
      <select id="f-status">${opts([['otevrene', 'Otevřené'], ...Object.entries(C.RETURN_STATUSES)], st.status, 'Všechny stavy')}</select>
      <select id="f-reason">${mapOpts(C.REASONS, st.reason, 'Všechny důvody')}</select><select id="f-ch">${chOptions(st.ch, 'Všechny kanály')}</select>
      <select id="f-brand">${listOpts(refs.options.brands, st.brand, 'Všechny značky')}</select>
      <input type="search" id="f-q" placeholder="Název, SKU, objednávka…" value="${esc(st.q || '')}"></div>
    ${st.status === 'otevrene' ? '<p class="small muted" style="margin:-4px 0 10px">Otevřené vratky se ukazují všechny bez ohledu na období. Statistiky nahoře a dole jsou za vybrané období podle data prodeje.</p>' : ''}
    ${L.rows.length ? `<div class="tablewrap"><table class="t"><thead><tr><th>Nahlášeno</th><th>Produkt</th><th>Vel.</th><th>Kanál</th><th>Důvod</th><th>Stav</th><th>Zboží</th><th class="n">Vráceno</th><th class="n">Dopad</th></tr></thead><tbody>
      ${L.rows.map(x => `<tr class="click" data-id="${x.id}"><td class="small">${C.fmtDate(x.reported_at)}${x.order_no ? `<br><span class="muted">${esc(x.order_no)}</span>` : ''}</td><td>${prodCell(x)}</td><td><b>${esc(x.size || '')}</b></td><td>${esc(x.channel_name || '–')}</td>
        <td class="small">${esc(C.REASONS[x.reason])}</td><td>${window.U.retPill(x.status)}${x.tracking_no ? `<br>${trackLink(x.tracking_no, x.carrier)}` : ''}${x.stuck ? ` <span class="pill bad" title="Stav se nezměnil ${C.daysBetween(x.status_at, C.isoDay())} dní">${C.daysBetween(x.status_at, C.isoDay())} dní</span>` : ''}</td>
        <td class="small">${x.goods_state ? esc(C.GOODS[x.goods_state].split(' (')[0]) : '<span class="muted">–</span>'}${x.canStock ? `<br><button class="btn sm ghost" data-stock="${x.id}" title="${x.item_id ? 'Zkontrolovat a vrátit kus do skladu' : 'Kus v aplikaci není (např. z importu), vytvoří se nový'}">${ic('wh')}Do skladu</button>` : ''}</td><td class="n">${kc(x.refund, x.currency)}</td><td class="n">${signKc(x.impact)}</td></tr>`).join('')}
      </tbody></table></div>` : `<div class="panel empty"><h3>${st.status === 'otevrene' ? 'Žádné otevřené vratky' : 'Žádné vratky'}</h3><p>Vratku založíš tlačítkem nahoře nebo v detailu prodeje.</p></div>`}
    <div class="cols three">
      <div class="panel"><h2>Nejčastější důvody</h2>${S.reasons.length ? `<div class="list">${S.reasons.map(x => `<div class="li" style="display:block"><div class="row" style="justify-content:space-between"><span>${esc(x.label)}</span><b>${x.count}</b></div><div class="bar-h"><i style="width:${x.count / maxReason * 100}%"></i></div></div>`).join('')}</div>` : '<p class="muted small">Zatím žádné vratky.</p>'}</div>
      <div class="panel"><h2>Míra vratek po kanálech</h2>${rateList(S.byChannel)}</div>
      <div class="panel"><h2>Míra vratek po značkách</h2>${rateList(S.byBrand)}</div>
    </div>
    <div class="cols">
      <div class="panel"><h2>Vratky po měsících <small>podle data prodeje</small></h2><div id="ch-months"></div></div>
      <div class="panel"><h2>Nejvíc vracené produkty</h2>${S.byProduct.length ? `<div class="list">${S.byProduct.map(x => `<div class="li"><span class="sp">${esc(x.label)}</span><span class="muted small">${x.returns} z ${x.sales}</span><b>${pct(x.rate, 0)}</b></div>`).join('')}</div>` : '<p class="muted small">Zatím žádné vratky.</p>'}</div>
    </div>`;
  const months = Object.keys(S.months).sort();
  if (months.length) window.Charts.bars($('#ch-months', m), monthsSeries(r.from ? r.from.slice(0, 7) : months[0], r.to ? r.to.slice(0, 7) : months[months.length - 1]).slice(-36).map(k => ({ label: monthLabel(k), value: S.months[k] || 0, tip: `${monthLabel(k)}: <b>${S.months[k] || 0}</b> vratek` })), { height: 180, fmtY: (v) => Number.isInteger(v) ? String(v) : '' });
  else $('#ch-months', m).innerHTML = '<p class="muted small">Zatím žádné vratky.</p>';
  const rerender = () => window.App.refresh();
  wirePeriod(m, st, 'ret', rerender);
  const bind = (id, key) => { $(id, m).onchange = (e) => { st[key] = e.target.value; rerender(); }; };
  bind('#f-status', 'status'); bind('#f-reason', 'reason'); bind('#f-ch', 'ch'); bind('#f-brand', 'brand');
  onType($('#f-q', m), (v) => { st.q = v; rerender().then(() => { const q = $('#f-q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }); });
  $('#new', m).onclick = () => newReturnDialog(null, rerender);
  $('#tostock', m).onclick = () => bulkStockDialog(rerender);
  $$('[data-stock]', m).forEach(b => b.onclick = (e) => { e.stopPropagation(); stockDialog([+b.dataset.stock], rerender); });
  $$('tr[data-id]', m).forEach(tr => tr.onclick = (e) => e.target.closest('a') ? null : retDialog(+tr.dataset.id, rerender));
}
const rateList = (rows) => rows.filter(x => x.sales || x.returns).length ? `<div class="list">${rows.filter(x => x.sales || x.returns).slice(0, 10).map(x => `<div class="li"><span class="sp">${esc(x.label)}</span><span class="muted small">${x.returns} z ${x.sales}</span><b>${pct(x.rate, 1)}</b></div>`).join('')}</div>` : '<p class="muted small">Zatím žádné prodeje.</p>';
const MN = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];
const monthLabel = (k) => `${MN[+k.slice(5, 7) - 1]} ${k.slice(2, 4)}`;
function monthsSeries(a, b) { const out = []; let [y, mo] = a.split('-').map(Number); const [y2, m2] = b.split('-').map(Number); while (y < y2 || (y === y2 && mo <= m2)) { out.push(`${y}-${String(mo).padStart(2, '0')}`); mo++; if (mo > 12) { mo = 1; y++; } } return out; }

window.Pages.returns = { render };
Object.assign(window.Dialogs, { newReturn: newReturnDialog, ret: retDialog, monthsSeries, monthLabel });
})();
