// SKU: per platform, the SKUs its catalog does not have, so they cannot be listed there (ask the shop to add them).
(function () {
'use strict';
const { $, $$, esc, ic, num, toast, call, sys, confirmBox, modal } = window.U;

const STATUS = { missing: ['bad', 'Chybí na platformě'], unsure: ['', 'Nejisté, ověř'], requested: ['ok', 'Požádáno'] };
const day = (iso) => { if (!iso) return ''; const d = new Date(iso); return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`; };
const when = (iso) => { if (!iso) return ''; const d = new Date(iso); return `${d.getDate()}. ${d.getMonth() + 1}. ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

let bound = false;
async function render(m, st, extra, alive) {
  if (!bound) { bound = true; window.api.on('sku:progress', (p) => { const el = document.querySelector(`[data-prog="${p.id}"]`); if (el) el.textContent = `Kontroluji ${p.done}/${p.total} · chybí ${p.missing}`; }); }
  const [list, plats] = await Promise.all([call('listPlatformSkus'), sys('platformStatus').catch(() => [])]);
  if (!alive()) return;
  const pl = new Map(plats.map(p => [p.id, p]));
  st.open = st.open || {};
  const block = (c) => {
    const p = pl.get(c.id) || {}; const running = p.checking || (st.busy && st.busy[c.id]);
    const waiting = c.skus.filter(s => s.status !== 'requested').length;
    return `<div class="panel skup">
      <h2>${esc(c.name)} <small>${num(c.skus.length)}</small>${waiting ? ` <span class="pill bad">${num(waiting)} k nahlášení</span>` : ''}</h2>
      <p class="small muted" style="margin-top:-6px">${c.checked ? `Zkontrolováno ${num(c.checked.n)} SKU, naposledy ${when(c.checked.at)}.` : 'Zatím nezkontrolováno.'}
        ${p.viaApi ? 'Kontrola jde přes API (vyhledání v katalogu).' : p.sellUrl ? `Stránka pro nový inzerát: <span class="mono">${esc(p.sellUrl)}</span>${p.sellClicks ? ` · otevírá se tlačítkem (naučeno ${p.sellClicks} ${p.sellClicks === 1 ? 'kliknutí' : 'kliknutí'})` : ''}` : '<b>Ještě nevím, kde se na platformě zakládá nový inzerát</b> (návod níže).'}</p>
      <div class="row" style="flex-wrap:wrap;gap:8px;margin:8px 0">
        ${running ? `<span class="pill" data-prog="${c.id}">${p.checking ? `Kontroluji ${p.checking.done}/${p.checking.total} · chybí ${p.checking.missing}` : 'Spouštím…'}</span><button class="btn sm" data-stop="${c.id}">Zastavit</button>`
          : `<button class="btn sm primary" data-check="${c.id}" ${p.viaApi || (p.sellUrl && p.session) ? '' : 'disabled'}>${ic('sync')}Zkontrolovat SKU${p.viaApi ? ' (API)' : ''}</button><button class="btn sm ghost" data-checkall="${c.id}" ${p.viaApi || (p.sellUrl && p.session) ? '' : 'disabled'}>Znovu všechna</button>`}
        <button class="btn sm ghost" data-add="${c.id}">${ic('plus')}Přidat SKU ručně</button>
        ${c.skus.length ? `<button class="btn sm ghost" data-copy="${c.id}">Kopírovat seznam</button>` : ''}
        ${waiting ? `<button class="btn sm ghost" data-reqall="${c.id}">Označit vše jako požádáno</button>` : ''}
        <button class="btn sm ghost" data-url="${c.id}">Adresa nového inzerátu</button>
        ${!p.session && !p.viaApi ? '<span class="small muted">Nejdřív se přihlas v Inzeráty → Platformy.</span>' : ''}
      </div>
      ${c.skus.length ? `<div class="list">${c.skus.map(s => `<div class="li">
          <span class="pill ${STATUS[s.status][0]}">${STATUS[s.status][1]}${s.status === 'requested' && s.requested_at ? ' ' + day(s.requested_at) : ''}</span>
          <span class="sp"><b class="mono">${esc(s.sku)}</b> ${esc(s.name || '')} <span class="muted small">${s.in_stock ? `· skladem ${num(s.in_stock)} ks` : '· už není skladem'}${s.source === 'manual' ? ' · přidáno ručně' : ''} · zjištěno ${day(s.found_at)}${s.note ? ' · ' + esc(s.note) : ''}</span></span>
          ${s.status !== 'requested' && p.viaApi ? `<button class="btn sm primary" data-apireq="${s.id}" title="Pošle žádost o přidání SKU přes API">Požádat přes API</button>` : ''}
          ${s.status !== 'requested' ? `<button class="btn sm" data-req="${s.id}">Požádáno</button>` : `<button class="btn sm ghost" data-unreq="${s.id}">Zpět</button>`}
          <button class="btn sm ghost" data-done="${s.id}" title="Platforma SKU přidala, jde zalistovat">${ic('check')}Už jde</button></div>`).join('')}</div>`
        : '<p class="muted small">Žádné chybějící SKU.</p>'}
    </div>`;
  };
  m.innerHTML = `<div class="top"><div><h1>SKU</h1><p>SKU, která platformy nemají v katalogu, takže je tam nejde zalistovat. Seznam pošli obchodu s žádostí o přidání.</p></div></div>
    ${list.length ? list.map(block).join('') : '<div class="panel"><p class="muted">Žádná platforma není zapnutá (Nastavení → Prodejní kanály → Listuji zde).</p></div>'}
    <div class="panel"><h2>Jak kontrola funguje</h2>
      <ol class="howto">
        <li>Jednou u každé platformy: v <b>Inzeráty → Platformy</b> ji otevři, přejdi na stránku, kde se <b>zakládá nový inzerát</b> (tam, kde se hledá produkt), a v menu okna klikni na <b>📌 Tady se zakládá nový inzerát</b>. U PureKickz a The Beast už adresu znám.<br>
          <b>Když se nový inzerát otevírá tlačítkem</b> v okénku na stránce (NordicSneakers vpravo dole, Sellect zelený obdélník vlevo nahoře): na té stránce dej v menu okna <b>🎯 Nový inzerát se otevírá tlačítkem → 1. Začít</b>, klikni na to tlačítko, a až se objeví pole pro hledání produktu, dej <b>🎯 → 2. Hotovo</b>. Aplikace si kliknutí zapamatuje a při kontrole ho zopakuje.</li>
        <li>Klikni na <b>Zkontrolovat SKU</b>. Aplikace v okně platformy postupně napíše do vyhledávání každé SKU, které máš skladem a na téhle platformě ještě není zalistované, a podívá se, jestli ho platforma najde. Nic neodesílá.</li>
        <li>Co platforma nenajde, se zapíše sem. „Nejisté“ znamená, že stránka nijak nezareagovala, tak to ověř ručně.</li>
        <li>Pošli obchodu seznam (<b>Kopírovat seznam</b>) a označ <b>Požádáno</b>. Až SKU přidají, klikni na <b>Už jde</b>, nebo spusť kontrolu znovu a samo zmizí.</li>
      </ol>
      <p class="small muted">Jedno SKU trvá zhruba 5–10 sekund. Normální kontrola zkouší jen SKU, která za poslední týden nezkoušela.</p>
    </div>`;
  const rerender = () => window.App.refresh();
  const after = () => { window.App.updateBadge(); rerender(); };
  st.busy = st.busy || {};
  const run = async (id, all) => {
    st.busy[id] = true; rerender();
    try { const r = await sys('skuCheck', id, { all }); toast(r.total ? `Zkontrolováno ${r.done} SKU, na platformě chybí ${r.missing}${r.stopped ? ' (zastaveno)' : ''}` : 'Není co kontrolovat, všechna SKU jsou čerstvě zkontrolovaná.'); }
    catch (e) { toast(e.message || String(e), true); }
    finally { delete st.busy[id]; after(); }
  };
  $$('[data-check]', m).forEach(b => b.onclick = () => run(+b.dataset.check, false));
  $$('[data-checkall]', m).forEach(b => b.onclick = () => run(+b.dataset.checkall, true));
  $$('[data-stop]', m).forEach(b => b.onclick = async () => { await sys('skuCheckStop', +b.dataset.stop); toast('Zastavuji po aktuálním SKU'); });
  $$('[data-apireq]', m).forEach(b => b.onclick = async () => { b.disabled = true; try { await sys('apiRequestSku', +b.dataset.apireq); toast('Žádost o přidání odeslána'); } catch (e) { toast(e.message || String(e), true); } after(); });
  $$('[data-req]', m).forEach(b => b.onclick = async () => { await call('setPlatformSku', +b.dataset.req, { status: 'requested' }); after(); });
  $$('[data-unreq]', m).forEach(b => b.onclick = async () => { await call('setPlatformSku', +b.dataset.unreq, { status: 'missing' }); after(); });
  $$('[data-done]', m).forEach(b => b.onclick = async () => { await call('setPlatformSku', +b.dataset.done, { status: 'done' }); toast('Odebráno ze seznamu'); after(); });
  $$('[data-reqall]', m).forEach(b => b.onclick = async () => { await call('markSkusRequested', +b.dataset.reqall); after(); });
  $$('[data-copy]', m).forEach(b => b.onclick = async () => {
    const c = list.find(x => x.id === +b.dataset.copy); const text = c.skus.filter(s => s.status !== 'requested').concat(c.skus.filter(s => s.status === 'requested')).map(s => `${s.sku}${s.name ? ' – ' + s.name : ''}`).join('\n');
    try { await navigator.clipboard.writeText(text); } catch (_) { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
    toast(`Zkopírováno ${c.skus.length} SKU`);
  });
  $$('[data-add]', m).forEach(b => b.onclick = () => {
    const c = list.find(x => x.id === +b.dataset.add);
    modal(`<h2>Přidat SKU · ${esc(c.name)}</h2><label>SKU<input name="sku" placeholder="např. DD1391-100"></label><label>Poznámka <span class="muted small">(nepovinné)</span><input name="note"></label>
      <div class="foot"><button class="btn" data-no>Zrušit</button><button class="btn primary" data-save>Přidat</button></div>`, (root, close) => {
      $('[data-no]', root).onclick = close;
      $('[data-save]', root).onclick = async () => { try { await call('addPlatformSku', c.id, { sku: $('[name=sku]', root).value, note: $('[name=note]', root).value }); close(); after(); } catch (e) { toast(e.message, true); } };
    });
  });
  $$('[data-url]', m).forEach(b => b.onclick = () => {
    const p = pl.get(+b.dataset.url) || {};
    modal(`<h2>Stránka pro nový inzerát · ${esc(p.name || '')}</h2>
      <p class="small muted">Nejjednodušší je otevřít platformu, přejít na stránku pro nový inzerát a v menu okna kliknout na 📌. Když se formulář otevírá tlačítkem v okénku, použij v menu okna 🎯 (1. Začít, klikni na tlačítko, 2. Hotovo). Ruční uložení adresy tady naučené tlačítko zapomene.</p>
      <label>Adresa<input name="url" value="${esc(p.sellUrl || '')}" placeholder="https://…"></label>
      <div class="foot"><button class="btn" data-open style="margin-right:auto">${ic('globe')}Otevřít platformu</button><button class="btn" data-no>Zavřít</button><button class="btn primary" data-save>Uložit</button></div>`, (root, close) => {
      $('[data-no]', root).onclick = close;
      $('[data-open]', root).onclick = () => sys('platformOpen', p.id, p.sellUrl || undefined);
      $('[data-save]', root).onclick = async () => { try { await sys('platformSellUrl', p.id, $('[name=url]', root).value.trim()); close(); rerender(); } catch (e) { toast(e.message, true); } };
    });
  });
}

window.Pages.skus = { render };
})();
