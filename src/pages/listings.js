// Inzeráty: what to take down or put up again on the platforms after sales, and the seller accounts signed in inside the app.
(function () {
'use strict';
const { C, api, $, $$, esc, ic, num, kc0, toast, call, sys, confirmBox } = window.U;

const KIND = { delist: ['Stáhnout', 'bad'], relist: ['Znovu vystavit', 'ok'] };
const when = (iso) => { if (!iso) return ''; const d = new Date(iso); return `${d.getDate()}. ${d.getMonth() + 1}. ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

async function render(m, st, extra, alive) {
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
    <div class="top"><div><h1>Inzeráty</h1><p>Co je kde vystavené a co po prodeji stáhnout nebo znovu vystavit.</p></div></div>
    <div class="panel"><h2>Úkoly po prodejích <small>${num(open.length)}</small></h2>
      ${open.length ? `<div class="list tasks">${open.map(task).join('')}</div>` : '<p class="muted">Nic nečeká. Po každém prodeji kusu, který máš zalistovaný, se tu objeví, co udělat na ostatních platformách.</p>'}
      <p class="small muted" style="margin-top:12px">Pravidlo: když prodáš kus a skladem máš <b>stejný</b> (stejná velikost, nákupní cena a stav), inzeráty na ostatních platformách zůstanou a kus se znovu vystaví tam, kde se prodal. Když to byl poslední, stáhne se odevšad.</p>
      <div class="row" style="margin-top:8px"><button class="btn sm ghost" id="hist">${st.history ? 'Skrýt vyřízené' : 'Ukázat vyřízené'}</button></div>
      ${done ? `<div class="list" style="margin-top:8px">${done.map(t => `<div class="li"><span class="pill ${t.status === 'done' ? 'ok' : ''}">${t.status === 'done' ? (t.kind === 'relist' ? 'Vystaveno' : 'Staženo') : t.status === 'failed' ? 'Nepovedlo se' : 'Přeskočeno'}</span>
        <span class="sp">${esc(t.name)} <span class="muted small">vel. ${esc(t.size)} · ${esc(t.channel_name)}</span></span><span class="small muted">${when(t.done_at)}</span><button class="btn sm ghost" data-reopen="${t.id}">Vrátit</button></div>`).join('') || '<p class="muted small">Zatím nic.</p>'}</div>` : ''}
    </div>
    <div class="panel"><h2>Platformy ${plats.some(p => p.reader === 'ready' && p.session) ? '<button class="btn sm" id="syncall" style="float:right">' + ic('sync') + 'Načíst inzeráty ze všech</button>' : ''}</h2>
      <p class="small muted" style="margin-top:-6px">Platforma se otevře v okně aplikace. Přihlásíš se jako obvykle a aplikace si zapamatuje přihlášení (heslo neukládá, to zná jen platforma).</p>
      <p class="small muted">„Načíst inzeráty“ projde v pozadí tvoje aktivní inzeráty na platformě a u kusů skladem je označí jako zalistované (podle SKU, jinak podle názvu, a velikosti). Nic na platformě nemění.</p>
      <div class="list">${plats.map(p => `<div class="li plat"><span class="sp"><b>${esc(p.name)}</b> <span class="muted small">${esc(p.url)}</span></span>
        <span class="pill ${p.session ? 'ok' : ''}">${p.session ? 'Přihlášení uloženo' : 'Nepřihlášeno'}</span><span class="pill ${READER[p.reader][0]}">${READER[p.reader][1]}</span>
        ${p.reader === 'ready' && p.session ? `<button class="btn sm primary" data-sync="${p.id}" ${p.syncing || st.busy?.[p.id] ? 'disabled' : ''}>${p.syncing || st.busy?.[p.id] ? 'Načítám…' : ic('sync') + 'Načíst inzeráty'}</button>` : ''}
        <button class="btn sm" data-open="${p.id}">${ic('globe')}${p.session ? 'Otevřít' : 'Přihlásit'}</button>${p.session ? `<button class="btn sm ghost" data-logout="${p.id}">Odhlásit</button>` : ''}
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
    </div>`;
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
  $('#hist', m).onclick = () => { st.history = !st.history; rerender(); };
  $('#folder', m).onclick = () => sys('openPlatformFolder');
}

window.Pages.listings = { render };
})();
