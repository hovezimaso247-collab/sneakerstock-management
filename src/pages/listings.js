// Inzeráty: what to take down or put up again on the platforms after sales, and the seller accounts signed in inside the app.
(function () {
'use strict';
const { C, api, $, $$, esc, ic, num, kc0, toast, call, sys, confirmBox } = window.U;

const KIND = { delist: ['Stáhnout', 'bad'], relist: ['Znovu vystavit', 'ok'] };
const when = (iso) => { if (!iso) return ''; const d = new Date(iso); return `${d.getDate()}. ${d.getMonth() + 1}. ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

async function render(m, st, extra, alive) {
  const [open, done, plats] = await Promise.all([call('listListingTasks', { status: 'open' }), st.history ? call('listListingTasks', { status: 'closed' }) : Promise.resolve(null), sys('platformStatus').catch(() => [])]);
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
    <div class="top"><div><h1>Inzeráty</h1><p>Co po prodeji stáhnout nebo znovu vystavit. Až bude platforma napojená, udělá to aplikace sama.</p></div></div>
    <div class="panel"><h2>Úkoly po prodejích <small>${num(open.length)}</small></h2>
      ${open.length ? `<div class="list tasks">${open.map(task).join('')}</div>` : '<p class="muted">Nic nečeká. Po každém prodeji kusu, který máš zalistovaný, se tu objeví, co udělat na ostatních platformách.</p>'}
      <p class="small muted" style="margin-top:12px">Pravidlo: když prodáš kus a skladem máš <b>stejný</b> (stejná velikost, nákupní cena a stav), inzeráty na ostatních platformách zůstanou a kus se znovu vystaví tam, kde se prodal. Když to byl poslední, stáhne se odevšad.</p>
      <div class="row" style="margin-top:8px"><button class="btn sm ghost" id="hist">${st.history ? 'Skrýt vyřízené' : 'Ukázat vyřízené'}</button></div>
      ${done ? `<div class="list" style="margin-top:8px">${done.map(t => `<div class="li"><span class="pill ${t.status === 'done' ? 'ok' : ''}">${t.status === 'done' ? (t.kind === 'relist' ? 'Vystaveno' : 'Staženo') : t.status === 'failed' ? 'Nepovedlo se' : 'Přeskočeno'}</span>
        <span class="sp">${esc(t.name)} <span class="muted small">vel. ${esc(t.size)} · ${esc(t.channel_name)}</span></span><span class="small muted">${when(t.done_at)}</span><button class="btn sm ghost" data-reopen="${t.id}">Vrátit</button></div>`).join('') || '<p class="muted small">Zatím nic.</p>'}</div>` : ''}
    </div>
    <div class="panel"><h2>Platformy</h2>
      <p class="small muted" style="margin-top:-6px">Platforma se otevře v okně aplikace. Přihlásíš se jako obvykle a aplikace si zapamatuje přihlášení (heslo neukládá, to zná jen platforma).</p>
      <div class="list">${plats.map(p => `<div class="li"><span class="sp"><b>${esc(p.name)}</b> <span class="muted small">${esc(p.url)}</span></span>
        <span class="pill ${p.session ? 'ok' : ''}">${p.session ? 'Přihlášení uloženo' : 'Nepřihlášeno'}</span><span class="pill">Napojení: připravuje se</span>
        <button class="btn sm" data-open="${p.id}">${ic('globe')}${p.session ? 'Otevřít' : 'Přihlásit'}</button>${p.session ? `<button class="btn sm ghost" data-logout="${p.id}">Odhlásit</button>` : ''}</div>`).join('') || '<p class="muted">Žádná platforma není zapnutá (Nastavení → Prodejní kanály → Listuji zde).</p>'}</div>
    </div>
    <div class="panel"><h2>Pomoz mi platformy napojit</h2>
      <ol class="howto">
        <li>U platformy klikni na <b>Přihlásit</b> a přihlas se.</li>
        <li>Otevři v ní stránku <b>s tvými aktivními inzeráty</b> a nahoře v menu okna klikni na <b>💾 Uložit stavbu stránky</b>.</li>
        <li>Totéž udělej na stránce <b>prodejů / objednávek</b> a na stránce s <b>formulářem pro nový inzerát</b> (vyplň jen název nebo SKU, nic neodesílej).</li>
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
  $('#hist', m).onclick = () => { st.history = !st.history; rerender(); };
  $('#folder', m).onclick = () => sys('openPlatformFolder');
}

window.Pages.listings = { render };
})();
