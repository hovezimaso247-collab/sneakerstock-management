// Inzeráty: what to take down or put up again on the platforms after sales, and the seller accounts signed in inside the app.
(function () {
'use strict';
const { C, api, $, $$, esc, ic, num, kc0, toast, call, sys, confirmBox, modal } = window.U;

const KIND = { delist: ['Stáhnout', 'bad'], relist: ['Znovu vystavit', 'ok'] };
const when = (iso) => { if (!iso) return ''; const d = new Date(iso); return `${d.getDate()}. ${d.getMonth() + 1}. ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

const TABS = [['tasks', 'Úkoly po prodejích'], ['missing', 'Chybí zalistovat'], ['plats', 'Platformy']];
async function render(m, st, extra, alive) {
  st.tab = st.tab || (extra && extra.tab) || 'tasks';
  if (st.tab === 'missing') return renderMissing(m, st, alive);
  const [open, done, plats, reports] = await Promise.all([call('listListingTasks', { status: 'open' }), st.history ? call('listListingTasks', { status: 'closed' }) : Promise.resolve(null), sys('platformStatus').catch(() => []), call('platformSyncReports')]);
  const rep = new Map(reports.filter(Boolean).map(r => [r.channel_id, r]));
  st.openRep = st.openRep || {};
  const READER = { ready: ['ok', 'Čtení inzerátů napojeno'], pending: ['', 'Čtení: čekám na podklady'], none: ['', 'Tuhle platformu zatím neznám'] };
  const report = (p) => { const r = rep.get(p.id); if (!r) return '';
    if (r.error) return `<div class="sync bad small">Poslední načtení ${when(r.at)} se nepovedlo: ${esc(r.error)}</div>`;
    const shown = st.openRep[p.id];
    return `<div class="sync small"><span class="muted">Načteno ${when(r.at)}:</span> na platformě <b>${num(r.total)}</b> ks · spárováno <b>${num(r.matched)}</b>${r.added ? ` (nově označeno ${num(r.added)})` : ''}
      ${r.unmatched.length ? ` · <a href="#" data-rep="${p.id}">nespárováno ${num(r.unmatched.length)}</a>` : ''}
      ${r.gone.length ? ` · <a href="#" data-rep="${p.id}" class="warn">už tam není ${num(r.gone.length)}</a>` : ''}
      ${shown ? `<div class="syncd">
        ${r.gone.length ? `<p><b>Označené tady, ale na platformě už nejsou</b> (prodáno tam, nebo stažené). Zkontroluj prodeje a pak je odznač.</p>
          <div class="list">${r.gone.map(g => `<div class="li"><span class="sp">${esc(g.name)} <span class="muted">vel. ${esc(g.size)}${g.sku ? ' · ' + esc(g.sku) : ''}</span></span><button class="btn sm ghost" data-unmark="${p.id}:${g.id}">Odznačit</button></div>`).join('')}</div>
          <div class="row" style="margin:6px 0 10px"><button class="btn sm" data-unmarkall="${p.id}">Odznačit všech ${num(r.gone.length)}</button></div>` : ''}
        ${r.unmatched.length ? `<p><b>Na platformě, ale nenašel jsem je skladem</b></p>
          <div class="list">${r.unmatched.map(u => `<div class="li"><span class="sp">${esc(u.name)} <span class="muted">vel. ${esc(u.size)}${u.sku ? ' · ' + esc(u.sku) : ''}${u.price ? ' · ' + esc(u.price) : ''}</span></span><span class="muted">${esc(u.reason)}</span></div>`).join('')}</div>` : ''}
      </div>` : ''}</div>`; };
  if (!alive()) return;
  const task = (t) => `<div class="li task ${t.stale ? 'stale' : ''}">
      <span class="pill ${KIND[t.kind][1]}">${KIND[t.kind][0]}</span>
      <span class="sp"><b>${esc(t.name)}</b> <span class="muted small">vel. ${esc(t.size)}${t.sku ? ' · ' + esc(t.sku) : ''}</span><br>
        <span class="small">${t.kind === 'relist' ? `na <b>${esc(t.channel_name)}</b>: stejný kus je skladem${t.purchase_price != null ? ` (nákup ${kc0(t.purchase_price)})` : ''}, inzeráty na ostatních platformách zůstaly` : `z <b>${esc(t.channel_name)}</b>: poslední kus${t.sold_on ? `, prodán na ${esc(t.sold_on)}` : ''}`}${t.sale_date ? ` · ${C.fmtDate(t.sale_date)}` : ''}</span>
        ${t.stale ? '<br><span class="small muted">Tenhle kus už mezitím není skladem, úkol můžeš přeskočit.</span>' : ''}</span>
      <button class="btn sm" data-open="${t.channel_id}" title="Otevřít ${esc(t.channel_name)} v aplikaci">${ic('globe')}Otevřít</button>
      <button class="btn sm primary" data-done="${t.id}">${ic('check')}Hotovo</button>
      <button class="btn sm ghost" data-skip="${t.id}">Přeskočit</button></div>`;
  m.innerHTML = `
    ${head(st, open.length)}
    ${st.tab === 'tasks' ? `<div class="panel"><h2>Úkoly po prodejích <small>${num(open.length)}</small></h2>
      ${open.length ? `<div class="list tasks">${open.map(task).join('')}</div>` : '<p class="muted">Nic nečeká. Po každém prodeji kusu, který máš zalistovaný, se tu objeví, co udělat na ostatních platformách.</p>'}
      <p class="small muted" style="margin-top:12px">Pravidlo: když prodáš kus a skladem máš <b>stejný</b> (stejná velikost, nákupní cena a stav), inzeráty na ostatních platformách zůstanou a kus se znovu vystaví tam, kde se prodal. Když to byl poslední, stáhne se odevšad.</p>
      <div class="row" style="margin-top:8px"><button class="btn sm ghost" id="hist">${st.history ? 'Skrýt vyřízené' : 'Ukázat vyřízené'}</button></div>
      ${done ? `<div class="list" style="margin-top:8px">${done.map(t => `<div class="li"><span class="pill ${t.status === 'done' ? 'ok' : ''}">${t.status === 'done' ? (t.kind === 'relist' ? 'Vystaveno' : 'Staženo') : t.status === 'failed' ? 'Nepovedlo se' : 'Přeskočeno'}</span>
        <span class="sp">${esc(t.name)} <span class="muted small">vel. ${esc(t.size)} · ${esc(t.channel_name)}</span></span><span class="small muted">${when(t.done_at)}</span><button class="btn sm ghost" data-reopen="${t.id}">Vrátit</button></div>`).join('') || '<p class="muted small">Zatím nic.</p>'}</div>` : ''}
    </div>` : ''}
    ${st.tab === 'plats' ? `
    <div class="panel"><h2>Platformy ${plats.some(p => p.reader === 'ready' && p.session) ? '<button class="btn sm" id="syncall" style="float:right">' + ic('sync') + 'Načíst inzeráty ze všech</button>' : ''}</h2>
      <p class="small muted" style="margin-top:-6px">Platforma se otevře v okně aplikace. Přihlásíš se jako obvykle a aplikace si zapamatuje přihlášení (heslo neukládá, to zná jen platforma).</p>
      <p class="small muted">„Načíst inzeráty“ projde v pozadí tvoje aktivní inzeráty na platformě a u kusů skladem je označí jako zalistované (podle SKU, jinak podle názvu, a velikosti). Nic na platformě nemění.</p>
      <div class="list">${plats.map(p => `<div class="li plat"><span class="sp"><b>${esc(p.name)}</b> <span class="muted small">${esc(p.url)}</span></span>
        <span class="pill ${p.session ? 'ok' : ''}">${p.session ? 'Přihlášení uloženo' : 'Nepřihlášeno'}</span><span class="pill ${READER[p.reader][0]}">${READER[p.reader][1]}</span>${p.api ? `<span class="pill ok" title="Klíč uložen ${when(p.api.at)}">API ${esc(p.api.hint || '')}</span>` : ''}
        ${p.reader === 'ready' && p.session ? `<button class="btn sm primary" data-sync="${p.id}" ${p.syncing || st.busy?.[p.id] ? 'disabled' : ''}>${p.syncing || st.busy?.[p.id] ? 'Načítám…' : ic('sync') + 'Načíst inzeráty'}</button>` : ''}
        <button class="btn sm" data-open="${p.id}">${ic('globe')}${p.session ? 'Otevřít' : 'Přihlásit'}</button>${p.session ? `<button class="btn sm ghost" data-logout="${p.id}">Odhlásit</button>` : ''}<button class="btn sm ghost" data-api="${p.id}">API</button>
        ${report(p)}</div>`).join('') || '<p class="muted">Žádná platforma není zapnutá (Nastavení → Prodejní kanály → Listuji zde).</p>'}</div>
    </div>
    <div class="panel"><h2>Pomoz mi platformy napojit</h2>
      <ol class="howto">
        <li>U platformy klikni na <b>Přihlásit</b> a přihlas se.</li>
        <li>Otevři stránku <b>prodejů / objednávek</b> a nahoře v menu okna klikni na <b>💾 Uložit stavbu stránky</b>.</li>
        <li>Totéž na stránce s <b>formulářem pro nový inzerát</b> (vyplň jen název nebo SKU, nic neodesílej) a v okně, které se objeví po kliknutí na <b>smazat / stáhnout</b> inzerát (nepotvrzuj ho).</li>
        <li>Soubory najdeš v Dokumentech ve složce <b>Milda platformy</b>. Pošli mi je, podle nich napíšu čtení a vystavování pro danou platformu.</li>
      </ol>
      <p class="small muted" style="margin-top:8px">Soubor obsahuje stavbu stránky a krátké texty z ní, ne hesla ani hodnoty polí. E-maily a telefony se zamaskují, jména kupujících ale můžou zůstat, tak si ho před posláním klidně projdi v Poznámkovém bloku.</p>
      <div class="row" style="margin-top:8px"><button class="btn sm" id="folder">Otevřít složku Milda platformy</button></div>
    </div>` : ''}`;
  bindTabs(m, st);
  const rerender = () => window.App.refresh();
  const after = async () => { window.App.updateBadge(); rerender(); };
  $$('[data-open]', m).forEach(b => b.onclick = () => sys('platformOpen', +b.dataset.open));
  $$('[data-done]', m).forEach(b => b.onclick = async () => { await call('setListingTask', +b.dataset.done, 'done'); toast('Označeno jako hotové'); after(); });
  $$('[data-skip]', m).forEach(b => b.onclick = async () => { await call('setListingTask', +b.dataset.skip, 'skipped'); after(); });
  $$('[data-reopen]', m).forEach(b => b.onclick = async () => { await call('setListingTask', +b.dataset.reopen, 'open'); after(); });
  $$('[data-logout]', m).forEach(b => b.onclick = async () => { if (await confirmBox('Odhlásit z platformy?', 'Aplikace zapomene přihlášení k téhle platformě. Příště se přihlásíš znovu.', { ok: 'Odhlásit' })) { await sys('platformLogout', +b.dataset.logout); rerender(); } });
  st.busy = st.busy || {};
  const runSync = async (id) => {
    st.busy[id] = true; rerender();
    try { const r = await sys('platformSync', id); toast(`${r.channel_name}: spárováno ${r.matched} ks${r.added ? `, nově označeno ${r.added}` : ''}${r.gone.length ? `, ${r.gone.length} už tam není` : ''}`); if (r.unmatched.length || r.gone.length) st.openRep[id] = true; }
    catch (e) { toast(e.message || String(e), true); }
    finally { delete st.busy[id]; window.App.updateBadge(); rerender(); }
  };
  $$('[data-sync]', m).forEach(b => b.onclick = () => runSync(+b.dataset.sync));
  const all = $('#syncall', m); if (all) all.onclick = async () => { for (const p of plats.filter(p => p.reader === 'ready' && p.session)) await runSync(p.id); };
  $$('[data-rep]', m).forEach(a => a.onclick = (e) => { e.preventDefault(); const id = +a.dataset.rep; st.openRep[id] = !st.openRep[id]; rerender(); });
  $$('[data-unmark]', m).forEach(b => b.onclick = async () => { const [c, i] = b.dataset.unmark.split(':').map(Number); await call('unmarkGone', c, [i]); rerender(); });
  $$('[data-unmarkall]', m).forEach(b => b.onclick = async () => { const c = +b.dataset.unmarkall; const r = rep.get(c); if (await confirmBox('Odznačit kusy?', `U ${r.gone.length} ks se zruší označení „zalistováno na ${r.channel_name}“. Kusy zůstanou skladem.`, { ok: 'Odznačit' })) { await call('unmarkGone', c, r.gone.map(g => g.id)); rerender(); } });
  const hist = $('#hist', m); if (hist) hist.onclick = () => { st.history = !st.history; rerender(); };
  const fold = $('#folder', m); if (fold) fold.onclick = () => sys('openPlatformFolder');
  $$('[data-api]', m).forEach(b => b.onclick = () => apiDialog(plats.find(p => p.id === +b.dataset.api), rerender));
}

function head(st, nTasks) {
  return `<div class="top"><div><h1>Inzeráty</h1><p>Co je kde vystavené, co ještě chybí zalistovat a co po prodeji stáhnout nebo znovu vystavit.</p></div></div>
    <div class="tabs2">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${st.tab === k ? 'on' : ''}">${l}${k === 'tasks' && nTasks ? ` (${nTasks})` : ''}</button>`).join('')}</div>`;
}
function bindTabs(m, st) { $$('[data-tab]', m).forEach(b => b.onclick = () => { st.tab = b.dataset.tab; window.App.refresh(); }); }

// what from the main warehouse is not listed yet, per product and size, platform by platform
async function renderMissing(m, st, alive) {
  const d = await call('missingListings', { warehouse: st.wh || 'main', channel: st.plat || null }); if (!alive()) return;
  const q = (st.q || '').toLowerCase();
  const rows = d.rows.filter(r => !q || (r.name + ' ' + r.sku).toLowerCase().includes(q));
  const cell = (r, c) => r.per[c.id] ? `<span class="pill ok" title="Zalistováno">✓</span>` : r.blocked.includes(c.id) ? `<span class="pill" title="SKU na platformě chybí (záložka SKU)">bez SKU</span>` : `<span class="pill bad" title="Chybí">✕</span>`;
  m.innerHTML = `${head(st, 0)}
    <div class="panel"><h2>Chybí zalistovat <small>${num(rows.length)} z ${num(d.total)} velikostí</small></h2>
      <p class="small muted" style="margin-top:-6px">Kusy skladem ${st.wh === 'all' ? 've všech skladech' : 'v hlavním skladu'}, které nejsou zalistované aspoň na jedné platformě. Velikost se počítá jako zalistovaná, když je na platformě aspoň jeden její kus. Označení se doplní samo po „Načíst inzeráty“ v záložce Platformy.</p>
      <div class="row" style="margin:10px 0;flex-wrap:wrap;gap:8px">
        <div class="tabs2" style="margin:0"><button data-plat="" class="${!st.plat ? 'on' : ''}">Všechny platformy</button>${d.platforms.map(p => `<button data-plat="${p.id}" class="${+st.plat === p.id ? 'on' : ''}">${esc(p.name)} (${num(p.missing)})</button>`).join('')}</div>
        <select id="wh" style="width:auto"><option value="main" ${st.wh !== 'all' ? 'selected' : ''}>Hlavní sklad</option><option value="all" ${st.wh === 'all' ? 'selected' : ''}>Všechny sklady</option></select>
        <input type="search" id="q" placeholder="Hledat název nebo SKU" value="${esc(st.q || '')}" style="width:220px">
      </div>
      ${rows.length ? `<div class="tablewrap" style="max-height:62vh"><table class="t miss"><thead><tr><th>Produkt</th><th>Vel.</th><th class="r">Ks</th>${d.platforms.map(p => `<th class="c" title="${esc(p.name)}">${esc(p.name.split(/[ (]/)[0])}</th>`).join('')}</tr></thead><tbody>
        ${rows.map(r => `<tr><td><b>${esc(r.name)}</b><br><span class="muted small">${esc(r.sku || '')}</span></td><td>${esc(r.size)}</td><td class="r">${num(r.count)}</td>${d.platforms.map(p => `<td class="c">${cell(r, p)}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Všechno je zalistované všude, kde listuješ.</p>'}
    </div>`;
  bindTabs(m, st);
  $$('[data-plat]', m).forEach(b => b.onclick = () => { st.plat = b.dataset.plat ? +b.dataset.plat : null; window.App.refresh(); });
  $('#wh', m).onchange = (e) => { st.wh = e.target.value; window.App.refresh(); };
  const qi = $('#q', m); qi.oninput = () => { st.q = qi.value; clearTimeout(st.qt); st.qt = setTimeout(() => { window.App.refresh(); setTimeout(() => { const n = $('#q', m); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 30); }, 250); };
}

// a platform's API key: typed once, kept encrypted by Windows, never shown again
function apiDialog(p, done) {
  modal(`<h2>API · ${esc(p.name)}</h2>
    <p class="small muted">Když platforma dává API klíč (např. v menu „API Access“ nebo v nastavení prodejce), vlož ho sem. Aplikace ho uloží zašifrovaně ve Windows, nikde jinde, a už ho nikdy neukáže. Klíč nikomu neposílej, ani mně do chatu.</p>
    ${p.api ? `<p>Uložený klíč končí na <b>${esc(p.api.hint || '')}</b>${p.api.base ? `, adresa ${esc(p.api.base)}` : ''}.</p>` : ''}
    <label>API klíč<input type="password" name="key" autocomplete="off" placeholder="${p.api ? 'Nový klíč (přepíše uložený)' : 'Vlož klíč'}"></label>
    <label>Adresa API <span class="muted small">(nepovinné, pokud ji platforma uvádí)</span><input type="text" name="base" value="${esc(p.api?.base || '')}" placeholder="https://…"></label>
    <p class="small muted">Jak platforma API používá, se liší. Pošli mi odkaz na její dokumentaci API (nebo stavbu stránky „API Access“) a napojím čtení inzerátů a prodejů přes klíč.</p>
    <div class="foot">${p.api ? '<button class="btn danger" data-del style="margin-right:auto">Odebrat klíč</button>' : ''}<button class="btn" data-no>Zavřít</button><button class="btn primary" data-save>Uložit</button></div>`, (root, close) => {
    $('[data-no]', root).onclick = close;
    const del = $('[data-del]', root); if (del) del.onclick = async () => { await sys('platformApiRemove', p.id); toast('Klíč odebrán'); close(); done(); };
    $('[data-save]', root).onclick = async () => {
      const key = $('[name=key]', root).value.trim(), base = $('[name=base]', root).value.trim();
      if (!key && !p.api) return toast('Vlož API klíč.', true);
      try { await sys('platformApiSave', p.id, { key: key || null, base }); toast('API klíč uložen'); close(); done(); } catch (e) { toast(e.message || String(e), true); }
    };
  });
}

window.Pages.listings = { render };
})();
