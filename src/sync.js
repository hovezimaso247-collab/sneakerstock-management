// Synchronisation with the other computer: the settings panel and a strip at the top when something needs a decision.
(function () {
'use strict';
const { $, esc, toast, C } = window.U;
const sys = (n, ...a) => window.api.sys(n, ...a);
let last = null;
const when = (iso) => iso ? C.fmtDateTime(iso) : '–';

function stateLine(y) {
  if (!y.enabled) return '<span class="muted">Vypnuto</span>';
  switch (y.state) {
    case 'ok': return `<span class="up">✓ Synchronizováno</span>${y.dirty ? ' <span class="muted">· změny se za chvíli odešlou</span>' : ''}`;
    case 'waiting': return '<span class="muted">Čekám, až cloud dokopíruje data z druhého počítače…</span>';
    case 'first': return `<span class="warn">Ve složce už jsou data z ${esc(y.other || 'druhého počítače')}. Vyber nahoře, co s nimi.</span>`;
    case 'conflict': return '<span class="down">Data se změnila na obou počítačích. Vyber nahoře, která verze platí.</span>';
    case 'newer-app': return `<span class="warn">Na ${esc(y.other || 'druhém počítači')} je novější verze aplikace (${esc(y.otherVersion || '')}). Aktualizuj i tady.</span>`;
    case 'error': return `<span class="down">${esc(y.error || 'Chyba synchronizace')}</span>`;
    default: return '<span class="muted">Připraveno</span>';
  }
}
function panel(y) {
  const others = (y.others || []);
  return `<div class="panel"><h2>Synchronizace s druhým počítačem</h2>
    <p class="muted">Data (sklad, prodeje, fotky, poznámky…) se automaticky přenášejí mezi tímto počítačem a notebookem přes sdílenou složku, třeba ve <b>OneDrive</b>, Google Drive nebo Dropboxu. Stačí, aby oba počítače měly tu složku synchronizovanou.</p>
    ${y.folder ? `<div class="kv"><div><span>Složka</span><b class="small">${esc(y.folder)}</b></div><div><span>Stav</span><b>${stateLine(y)}</b></div><div><span>Naposledy</span><b>${when(y.lastAt)}${y.lastWhat ? ` <span class="muted small">· ${esc(y.lastWhat)}</span>` : ''}</b></div></div>` : ''}
    <div class="row" style="margin-top:12px">${y.folder
      ? `<button class="btn primary" id="sy-now">Synchronizovat teď</button><button class="btn" id="sy-pick">Změnit složku…</button><button class="btn ghost" id="sy-open">Otevřít složku</button><span class="sp"></span><label class="check"><input type="checkbox" id="sy-on" ${y.enabled ? 'checked' : ''}> Zapnuto</label>`
      : `<button class="btn primary" id="sy-pick">Vybrat složku a zapnout…</button>`}</div>
    ${(y.log || []).length ? `<h3 style="margin-top:16px">Co se dělo</h3><div class="sync-log">${y.log.slice(0, 12).map(l => `<div><span class="muted">${when(l.at)}</span> ${esc(l.text)}</div>`).join('')}</div>` : ''}
    <label class="f" style="max-width:320px;margin-top:14px">Název tohoto počítače<input type="text" id="sy-name" value="${esc(y.name || '')}" maxlength="40"></label>
    ${y.enabled && y.folder ? (!others.length ? `<p class="warn small" style="margin-top:12px">Druhý počítač se do této složky zatím neozval. Na notebooku musí běžet aplikace, OneDrive (nebo jiný cloud) musí synchronizovat a v aplikaci musí být vybraná stejná složka: <b>${esc(y.folder)}</b></p>`
      : others.every(o => Date.now() - Date.parse(o.at || 0) > 6 * 3600e3) ? `<p class="warn small" style="margin-top:12px">Druhý počítač se do složky neozval od ${when(others.map(o => o.at).sort().pop())}. Zkontroluj na něm, že běží aplikace a že cloud synchronizuje (ikona mráčku vpravo dole bez chyby).</p>` : '') : ''}
    ${others.length ? `<h3 style="margin-top:16px">Další počítače</h3><div class="list">${others.map(o => `<div class="li"><span class="sp">${esc(o.name)}</span><span class="small ${o.online ? 'up' : 'muted'}">${o.online ? '● aplikace je otevřená' : 'naposledy ' + when(o.at)}</span><span class="muted small">verze ${esc(o.version || '?')}</span></div>`).join('')}</div>` : ''}
  </div>
  <div class="panel" style="margin-top:14px"><h2>Jak to nastavit</h2><ol class="small" style="line-height:1.7;padding-left:18px">
    <li>Na <b>hlavním počítači</b> klikni na „Vybrat složku a zapnout…“ a vyber složku ve OneDrive (třeba <i>OneDrive\\Dokumenty</i>). Data se tam nahrají.</li>
    <li>Na <b>notebooku</b> nainstaluj aplikaci, přihlas se do stejného OneDrive a počkej, až se složka stáhne.</li>
    <li>Na notebooku vyber tu samou složku a zvol <b>„Použít data z hlavního počítače“</b>.</li>
    <li>Hotovo. Od té doby se změny přenášejí samy, zhruba do minuty (podle rychlosti cloudu).</li></ol>
    <p class="muted small">Nepřenášejí se API klíče, hesla ani přihlášení k platformám. Ty se ukládají zašifrovaně jen v počítači, kde jsi je zadal, takže je na notebooku zadej znovu. Nejlíp je mít aplikaci otevřenou vždycky jen na jednom počítači. Kdyby se data změnila na obou zároveň, aplikace se zeptá, která verze platí, a druhou uloží jako zálohu.</p></div>`;
}
function wire(m) {
  const on = (id, fn) => { const e = $(id, m); if (e) e.onclick = fn; };
  const run = async (p) => { try { last = await p; draw(); chip(); window.App.refresh(); } catch (e) { toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true); } };
  on('#sy-pick', () => run(sys('syncSetup', { pick: true })));
  on('#sy-now', () => run(sys('syncNow')).then(() => toast('Synchronizace proběhla')));
  on('#sy-open', () => sys('syncOpen'));
  const cb = $('#sy-on', m); if (cb) cb.onchange = () => run(sys('syncSetup', { enabled: cb.checked }));
  const nm = $('#sy-name', m); if (nm) nm.onchange = () => run(sys('syncSetup', { name: nm.value }));
}
// strip at the top of the window when a decision is needed
function draw() {
  let el = document.getElementById('sync-bar');
  const y = last; const need = y && y.enabled && (y.state === 'first' || y.state === 'conflict' || y.state === 'newer-app');
  if (!need) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'sync-bar'; document.body.appendChild(el); }
  const other = y.other ? 'počítače ' + esc(y.other) : 'druhého počítače', otherOn = y.other ? 'počítači ' + esc(y.other) : 'druhém počítači';
  el.className = 'sync-bar ' + (y.state === 'conflict' ? 'bad' : 'warn');
  el.innerHTML = y.state === 'newer-app' ? `<b>Synchronizace čeká:</b> na ${otherOn} je novější verze aplikace. Aktualizuj aplikaci i tady (Nastavení → O aplikaci).`
    : y.state === 'first' ? `<b>Ve složce pro synchronizaci už jsou data z ${other}</b> (${when(y.otherAt)}). <span class="sp"></span><button class="btn sm primary" data-r="theirs">Použít data z ${other}</button><button class="btn sm" data-r="mine">Přepsat je daty z tohoto počítače</button>`
    : `<b>Data se změnila na tomto počítači i na ${otherOn}.</b> Která verze platí? Ta druhá se uloží jako záloha. <span class="sp"></span><button class="btn sm primary" data-r="theirs">Verze z ${other}</button><button class="btn sm" data-r="mine">Verze z tohoto počítače</button>`;
  el.querySelectorAll('[data-r]').forEach(b => b.onclick = async () => {
    const which = b.dataset.r;
    const ok = await window.U.confirmBox('Sjednotit data', which === 'mine' ? `Data na ${otherOn} se nahradí daty z tohoto počítače. Jejich současná verze se uloží jako záloha. Pokračovat?` : `Data na tomto počítači se nahradí daty z ${other}. Současná verze se uloží jako záloha (Nastavení → Zálohy). Pokračovat?`, { ok: 'Pokračovat' });
    if (!ok) return;
    try { last = await sys('syncResolve', which); toast('Hotovo, data jsou sjednocená'); draw(); window.App.refresh(); } catch (e) { toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true); }
  });
}
// small status under the logo: is everything across, or does something wait
function chip() {
  const el = document.getElementById('sync-chip'); if (!el) return; const y = last;
  if (!y || !y.enabled) { el.hidden = true; return; } el.hidden = false;
  const t = y.lastAt ? new Date(y.lastAt).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) : '';
  const [cls, txt] = y.state === 'error' ? ['bad', 'Synchronizace: chyba'] : y.state === 'conflict' || y.state === 'first' ? ['bad', 'Synchronizace čeká na tebe'] : y.state === 'newer-app' ? ['warn', 'Aktualizuj aplikaci'] : y.state === 'waiting' ? ['warn', 'Čekám na cloud…'] : y.dirty ? ['warn', 'Odesílám změny…'] : ['ok', `Synchronizováno${t ? ' ' + t : ''}`];
  el.className = 'sync-chip ' + cls; el.textContent = '⟳ ' + txt; el.title = y.error || 'Nastavení → Synchronizace';
  el.onclick = () => { window.App.go('settings'); setTimeout(() => { const b = document.querySelector('[data-tab=sync]'); if (b) b.click(); }, 50); };
}
window.api.on('sync:status', (y) => { last = y; draw(); chip(); if (y.pulled) toast(`Načtena novější data z druhého počítače`); });
sys('syncInfo').then(y => { last = y; draw(); chip(); }).catch(() => {});
window.SyncUI = { panel, wire };
})();
