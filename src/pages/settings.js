// Nastavení: start and tray, reminders, backups, sales channels, version and updates.
(function () {
'use strict';
const { C, api, $, $$, esc, num, ic, toast, call, sys, modal, formData, onSave, refs, loadRefs } = window.U;
const TABS = [['general', 'Obecné'], ['backup', 'Zálohy'], ['sync', 'Synchronizace'], ['channels', 'Prodejní kanály'], ['about', 'O aplikaci']];
const sw = (name, on, title, sub) => `<label class="switch"><input type="checkbox" data-set="${name}" ${on ? 'checked' : ''}><i></i><span><b>${title}</b><small>${sub}</small></span></label>`;
const size = (b) => b > 1e6 ? (b / 1e6).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' kB';

async function render(m, st, extra, alive) {
  st.tab = st.tab || 'general';
  const s = await api.call('getSettings'); if (!alive()) return;
  let body = '';
  if (st.tab === 'general') body = `<div class="panel">
      ${sw('background', s.background, 'Běžet na pozadí', 'Po zavření okna aplikace zůstane v liště u hodin, aby chodila upozornění. Úplně se ukončí přes pravé tlačítko na ikoně → Ukončit.')}
      ${sw('openAtLogin', s.openAtLogin, 'Spustit po zapnutí počítače', 'Aplikace se po startu Windows spustí skrytá v liště.')}
      ${sw('notifyExternalSale', s.notifyExternalSale, 'Upozornit při prodeji z externího skladu', 'Připomene vyzvednutí zboží a vyplacení vlastníka.')}
      ${sw('autoBackup', s.autoBackup, 'Automatická denní záloha', 'Jednou denně uloží kopii dat do složky záloh (drží se posledních 14).')}
      <label class="f" style="max-width:360px;margin-top:10px">Upozornit na vratku, která stojí ve stejném stavu déle než (dní)<input type="number" min="1" max="90" id="stuck" value="${esc(s.returnStuckDays)}"></label>
    </div>`;
  if (st.tab === 'sync') { const y = await sys('syncInfo').catch(() => ({})); if (!alive()) return; body = window.SyncUI.panel(y); }
  if (st.tab === 'backup') {
    const list = await sys('backups').catch(() => []); if (!alive()) return;
    body = `<div class="panel"><h2>Záloha a obnova</h2><p class="muted">Všechna data jsou v jednom souboru v tvém počítači. Zálohu můžeš uložit kamkoli (třeba na flash disk nebo do OneDrive) a z ní kdykoli obnovit.</p>
      <div class="row"><button class="btn primary" id="bk">${ic('check')}Zálohovat teď…</button><button class="btn" id="rs">Obnovit ze zálohy…</button><button class="btn ghost" id="bkdir">Otevřít složku záloh</button></div></div>
      <div class="panel" style="margin-top:14px"><h2>Automatické zálohy</h2>${list.length ? `<div class="list">${list.map(b => `<div class="li"><span class="sp">${esc(b.name)}</span><span class="muted small">${C.fmtDateTime(b.at)} · ${size(b.size)}</span><button class="btn sm" data-restore="${esc(b.name)}">Obnovit</button></div>`).join('')}</div>` : '<p class="muted small">První automatická záloha se udělá do hodiny po spuštění.</p>'}</div>`;
  }
  if (st.tab === 'channels') body = `<div class="panel"><h2>Prodejní platformy <small>napojení přijde v další verzi</small></h2><p class="muted small" style="margin-top:-6px">„Listuji zde“ určuje, na kterých platformách má být každý kus skladem zalistovaný. Ve Skladu pak uvidíš, kde kus chybí.</p><div class="list">${refs.allChannels.filter(c => c.kind === 'platform').map(c => `<div class="li"><span class="sp"><b>${esc(c.name)}</b> <span class="muted small">${esc(c.url || '')}</span></span><label class="check"><input type="checkbox" data-listing="${c.id}" ${c.listing !== 0 ? 'checked' : ''}> Listuji zde</label><span class="pill">Nepřipojeno</span></div>`).join('')}</div></div>
    <div class="panel" style="margin-top:14px"><h2>Jiné prodejní kanály <span class="sp"></span><button class="btn sm" id="addch">${ic('plus')}Přidat kanál</button></h2><p class="muted small" style="margin-top:-6px">Kanály mimo aplikaci, které vybíráš u prodeje (Instagram, osobní předání…).</p>
      <div class="list">${refs.allChannels.filter(c => c.kind !== 'platform').map(c => `<div class="li"><span class="sp">${esc(c.name)}</span>${c.active ? '' : '<span class="pill">Skrytý</span>'}<button class="btn sm ghost" data-ch="${c.id}">Upravit</button></div>`).join('')}</div></div>`;
  if (st.tab === 'about') {
    const info = await sys('info').catch(() => ({})); const log = await sys('errorLog').catch(() => ''); if (!alive()) return;
    const u = info.update || {};
    const us = { dev: 'Vývojová verze (aktualizace se kontrolují jen v nainstalované aplikaci).', checking: 'Kontroluji…', latest: `Máš nejnovější verzi${u.at ? ` (ověřeno ${C.fmtDateTime(u.at)})` : ''}.`, downloading: `Stahuji verzi ${u.version || ''}… ${u.percent || 0} %`, ready: `Verze ${u.version} je stažená a nainstaluje se po restartu.`, error: `Kontrola se nepovedla: ${u.error || ''}`, idle: 'Kontrola proběhne chvíli po spuštění.' }[u.state || 'idle'];
    body = `<div class="panel"><h2>${esc(info.name || 'Milda Stock Manager')} <small>verze ${esc(info.version || '')}</small></h2>
      <p>${esc(us)}</p><div class="row"><button class="btn" id="chk">${ic('sync')}Zkontrolovat aktualizace</button>${u.state === 'ready' ? '<button class="btn primary" id="inst">Restartovat a aktualizovat</button>' : ''}</div>
      <p class="muted small" style="margin-top:14px">Data: ${esc(info.dataDir || '')} <a href="#" id="opendir" style="color:var(--accent)">otevřít složku</a></p></div>
      <div class="panel" style="margin-top:14px"><h2>Záznam chyb <span class="sp"></span><button class="btn sm ghost" id="clr">Vymazat</button></h2>${log.trim() ? `<pre class="log">${esc(log)}</pre>` : '<p class="muted small">Žádné chyby.</p>'}</div>`;
  }
  m.innerHTML = `<div class="top"><div><h1>Nastavení</h1></div></div><div class="tabs seg">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${st.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>${body}`;
  const rerender = () => window.App.refresh();
  $$('[data-tab]', m).forEach(b => b.onclick = () => { st.tab = b.dataset.tab; rerender(); });
  $$('[data-listing]', m).forEach(c => c.onchange = async () => { const ch = refs.allChannels.find(x => x.id === +c.dataset.listing); await call('saveChannel', { id: ch.id, name: ch.name, active: !!ch.active, listing: c.checked }); await loadRefs(); toast('Uloženo'); });
  $$('[data-set]', m).forEach(c => c.onchange = async () => { await sys('setSettings', { [c.dataset.set]: c.checked }); await loadRefs(); toast('Uloženo'); });
  const stuck = $('#stuck', m); if (stuck) stuck.onchange = async () => { const v = Math.max(1, Math.min(90, Number(stuck.value) || 7)); await sys('setSettings', { returnStuckDays: v }); toast('Uloženo'); };
  const on = (id, fn) => { const e = $(id, m); if (e) e.onclick = fn; };
  if (st.tab === 'sync') window.SyncUI.wire(m);
  on('#bk', async () => { const f = await sys('backupNow').catch(() => null); if (f) toast('Záloha uložena'); });
  on('#rs', async () => { if (await sys('restore').catch(() => false)) { toast('Data obnovena ze zálohy'); await loadRefs(); rerender(); } });
  on('#bkdir', () => sys('openBackupDir'));
  $$('[data-restore]', m).forEach(b => b.onclick = async () => { if (await sys('restore', b.dataset.restore).catch(() => false)) { toast('Data obnovena ze zálohy'); await loadRefs(); rerender(); } });
  on('#addch', () => chDialog(null, rerender));
  $$('[data-ch]', m).forEach(b => b.onclick = () => chDialog(refs.allChannels.find(c => c.id === +b.dataset.ch), rerender));
  on('#chk', async () => { await sys('checkUpdates'); toast('Kontroluji aktualizace…'); setTimeout(rerender, 4000); });
  on('#inst', () => sys('installUpdate'));
  on('#opendir', (e) => { e.preventDefault(); sys('openDataDir'); });
  on('#clr', async () => { await sys('clearErrorLog'); rerender(); });
}
function chDialog(c, done) {
  modal(`<h2>${c ? 'Upravit kanál' : 'Nový prodejní kanál'}</h2><div class="form"><label class="f wide">Název<input type="text" name="name" value="${esc(c?.name || '')}"></label>
    ${c ? `<label class="check wide"><input type="checkbox" name="active" ${c.active ? 'checked' : ''}> Nabízet u nových prodejů</label>` : ''}</div>
    <div class="foot"><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>Uložit</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { await call('saveChannel', { ...(c ? { id: c.id } : {}), ...formData(root) }); toast('Uloženo'); close(); await loadRefs(); done(); });
  });
}
window.Pages.settings = { render };
})();
