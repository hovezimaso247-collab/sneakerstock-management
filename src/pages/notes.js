// Zápisník: notes like Apple Notes — folders on the left, notes in the middle, the note on the right; saves by itself.
// Checklists: a line starting with ☐ (open) or ☑ (done); Enter continues the list, the ☐ button or Ctrl+L toggles the line.
(function () {
'use strict';
const { C, api, $, $$, esc, num, ic, toast, call, modal, confirmBox } = window.U;

const ago = (iso) => { const d = new Date(iso), n = new Date(); const sameDay = d.toDateString() === n.toDateString();
  const y = new Date(n); y.setDate(n.getDate() - 1);
  if (sameDay) return d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === y.toDateString()) return 'Včera';
  if (n - d < 6 * 864e5) return d.toLocaleDateString('cs-CZ', { weekday: 'long' });
  return d.toLocaleDateString('cs-CZ'); };
const groupOf = (iso) => { const d = new Date(iso), n = new Date(); const days = (new Date(n.toDateString()) - new Date(d.toDateString())) / 864e5;
  return days < 1 ? 'Dnes' : days < 2 ? 'Včera' : days < 7 ? 'Předchozích 7 dní' : days < 30 ? 'Předchozích 30 dní' : d.toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' }); };

let timer = null, pending = null;
async function flush() { if (!pending) return; const p = pending; pending = null; clearTimeout(timer); const r = await call('saveNote', p); return r; }
window.addEventListener('beforeunload', () => { if (pending) call('saveNote', pending); });

async function render(m, st, extra, alive) {
  await flush();
  st.folder = st.folder ?? '';  // '' = all, '__none' = without folder, '__trash' = recently deleted, otherwise a folder name
  const trash = st.folder === '__trash';
  const [F, list] = await Promise.all([call('noteFolders'), call('listNotes', { folder: trash ? null : st.folder || null, q: st.q || null, trash })]);
  if (!alive()) return;
  if (st.sel && !list.some(n => n.id === st.sel)) st.sel = null;
  if (!st.sel && list.length) st.sel = list[0].id;
  const note = st.sel ? await call('getNote', st.sel) : null; if (!alive()) return;
  const fname = st.folder === '' ? 'Všechny poznámky' : st.folder === '__none' ? 'Poznámky' : trash ? 'Nedávno smazané' : st.folder;
  // pinned first, then by time
  const pinned = list.filter(n => n.pinned && !trash), rest = list.filter(n => !n.pinned || trash);
  const groups = []; for (const n of rest) { const g = trash ? 'Smazané' : groupOf(n.updated_at); if (!groups.length || groups[groups.length - 1].g !== g) groups.push({ g, items: [] }); groups[groups.length - 1].items.push(n); }
  const item = (n) => `<div class="nitem ${n.id === st.sel ? 'on' : ''}" data-n="${n.id}"><div class="nt">${n.pinned && !trash ? '📌 ' : ''}${esc(n.title)}</div>
    <div class="np"><span class="nd">${ago(trash ? n.deleted_at : n.updated_at)}</span> ${n.tasks ? `<span class="pill ${n.tasks.open ? '' : 'ok'}">☑ ${n.tasks.done}/${n.tasks.open + n.tasks.done}</span> ` : ''}${esc(n.preview || 'Žádný další text')}</div>${st.folder === '' && n.folder ? `<div class="nf">📁 ${esc(n.folder)}</div>` : ''}</div>`;
  m.innerHTML = `<div class="notes">
    <aside class="nfold">
      <h3>Složky</h3>
      <div class="fl ${st.folder === '' ? 'on' : ''}" data-f="">📒 Všechny poznámky<span>${num(F.all)}</span></div>
      <div class="fl ${st.folder === '__none' ? 'on' : ''}" data-f="__none">🗒 Poznámky<span>${num(F.none)}</span></div>
      ${F.folders.map(f => `<div class="fl ${st.folder === f.name ? 'on' : ''}" data-f="${esc(f.name)}">📁 ${esc(f.name)}<span>${num(f.count)}</span></div>`).join('')}
      <div class="fl ${trash ? 'on' : ''}" data-f="__trash">🗑 Nedávno smazané<span>${num(F.trash)}</span></div>
      <button class="btn sm ghost" id="nfolder" style="margin-top:10px">${ic('plus')}Nová složka</button>
    </aside>
    <section class="nlist">
      <div class="nhead"><b>${esc(fname)}</b><span class="muted small">${num(list.length)}</span><span class="sp"></span>
        ${!trash && st.folder && st.folder !== '__none' ? `<button class="btn sm ghost" id="frename" title="Přejmenovat složku">✎</button><button class="btn sm ghost" id="fdel" title="Smazat složku">${ic('trash')}</button>` : ''}
        ${trash && list.length ? '<button class="btn sm ghost" id="empty">Vysypat</button>' : ''}
        ${!trash ? `<button class="btn sm primary" id="nnew" title="Nová poznámka (Ctrl+N)">${ic('plus')}</button>` : ''}</div>
      <input type="search" id="nq" placeholder="Hledat" value="${esc(st.q || '')}">
      <div class="nitems">${pinned.length ? `<div class="ng">Připnuté</div>${pinned.map(item).join('')}` : ''}${groups.map(g => `<div class="ng">${esc(g.g)}</div>${g.items.map(item).join('')}`).join('')}
        ${list.length ? '' : `<p class="muted small" style="padding:16px">${trash ? 'Koš je prázdný. Smazané poznámky tu zůstanou 30 dní.' : st.q ? 'Nic nenalezeno.' : 'Zatím žádné poznámky. Novou založíš tlačítkem +.'}</p>`}</div>
    </section>
    <section class="neditor">${note ? `
      <div class="ntools">
        <span class="muted small" id="nsaved">${new Date(note.updated_at).toLocaleString('cs-CZ', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span><span class="sp"></span>
        ${trash ? `<button class="btn sm" id="nrestore">Obnovit</button><button class="btn sm danger ghost" id="npurge">Smazat navždy</button>` : `
        <button class="btn sm ghost" id="ncheck" title="Seznam úkolů (Ctrl+L)">☐ Úkol</button>
        <button class="btn sm ghost" id="npin" title="${note.pinned ? 'Odepnout' : 'Připnout nahoru'}">${note.pinned ? '📌 Odepnout' : '📌 Připnout'}</button>
        <select id="nmove" title="Přesunout do složky"><option value="">Bez složky</option>${F.folders.map(f => `<option ${note.folder === f.name ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>
        <button class="btn sm ghost" id="ndel" title="Smazat">${ic('trash')}</button>`}
      </div>
      <textarea id="nbody" spellcheck="true" placeholder="Začni psát… první řádek je název poznámky." ${trash ? 'readonly' : ''}>${esc(note.body)}</textarea>`
    : `<div class="nempty">${trash ? '' : '<p>Vyber poznámku vlevo, nebo založ novou.</p>'}</div>`}</section>
  </div>`;

  const rerender = () => window.App.refresh();
  const newNote = async () => { await flush(); const r = await call('saveNote', { body: '', folder: st.folder && !st.folder.startsWith('__') ? st.folder : null }); st.sel = r.id; st.q = ''; if (st.folder === '__trash') st.folder = ''; await rerender(); const t = $('#nbody'); if (t) t.focus(); };
  $$('[data-f]', m).forEach(x => x.onclick = () => { st.folder = x.dataset.f; st.sel = null; rerender(); });
  $$('[data-n]', m).forEach(x => x.onclick = async () => { await flush(); st.sel = +x.dataset.n; rerender(); });
  const nn = $('#nnew', m); if (nn) nn.onclick = newNote;
  const q = $('#nq', m); q.oninput = () => { st.q = q.value; clearTimeout(st.qt); st.qt = setTimeout(() => rerender().then(() => { const e = $('#nq'); if (e) { e.focus(); e.setSelectionRange(e.value.length, e.value.length); } }), 200); };
  $('#nfolder', m).onclick = () => folderDialog(null, async (name) => { await call('addNoteFolder', name); st.folder = name; rerender(); });
  const fr = $('#frename', m); if (fr) fr.onclick = () => folderDialog(st.folder, async (name) => { st.folder = await call('renameNoteFolder', st.folder, name); rerender(); });
  const fd = $('#fdel', m); if (fd) fd.onclick = async () => { if (await confirmBox('Smazat složku?', `Složka „${esc(st.folder)}“ zmizí, poznámky z ní zůstanou v Poznámkách bez složky.`, { ok: 'Smazat složku' })) { await call('deleteNoteFolder', st.folder); st.folder = ''; rerender(); } };
  const em = $('#empty', m); if (em) em.onclick = async () => { if (await confirmBox('Vysypat koš?', 'Smazané poznámky zmizí navždy.', { ok: 'Vysypat', danger: true })) { await call('emptyNoteTrash'); rerender(); } };
  if (!note) { bindKeys(newNote); return; }
  const ta = $('#nbody', m);
  if (trash) { $('#nrestore', m).onclick = async () => { await call('restoreNote', note.id); toast('Obnoveno'); rerender(); }; $('#npurge', m).onclick = async () => { if (await confirmBox('Smazat navždy?', '', { ok: 'Smazat', danger: true })) { await call('purgeNote', note.id); rerender(); } }; bindKeys(newNote); return; }
  // saving: a moment after typing stops; the list on the left follows (title, preview)
  const sync = () => { pending = { id: note.id, body: ta.value }; clearTimeout(timer); $('#nsaved', m).textContent = 'Ukládám…';
    timer = setTimeout(async () => { await flush(); const s = $('#nsaved', m); if (s) s.textContent = 'Uloženo ' + new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
      const it = $(`[data-n="${note.id}"] .nt`, m); if (it) { const l = ta.value.split('\n').map(x => x.replace(/^[☐☑]\s*/, '').trim()).find(Boolean); it.textContent = (note.pinned ? '📌 ' : '') + (l ? l.slice(0, 120) : 'Nová poznámka');
        const pv = $(`[data-n="${note.id}"] .np`, m); if (pv) { const rest = ta.value.split('\n').map(x => x.trim()).filter(Boolean).slice(1).join(' ').slice(0, 140); pv.innerHTML = `<span class="nd">${ago(new Date().toISOString())}</span> ${esc(rest || 'Žádný další text')}`; } } }, 600); };
  ta.addEventListener('input', sync);
  const lineBounds = () => { const v = ta.value, p = ta.selectionStart; const a = v.lastIndexOf('\n', p - 1) + 1; let b = v.indexOf('\n', p); if (b < 0) b = v.length; return [a, b]; };
  const toggleCheck = () => { const [a, b] = lineBounds(); const line = ta.value.slice(a, b); let nl;
    if (/^\s*☐/.test(line)) nl = line.replace('☐', '☑'); else if (/^\s*☑/.test(line)) nl = line.replace(/☑\s?/, ''); else nl = '☐ ' + line;
    const pos = ta.selectionStart + (nl.length - line.length); ta.setRangeText(nl, a, b, 'end'); ta.setSelectionRange(Math.max(a, pos), Math.max(a, pos)); ta.focus(); sync(); };
  $('#ncheck', m).onclick = toggleCheck;
  ta.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') { e.preventDefault(); toggleCheck(); }
    if (e.key === 'Enter' && !e.shiftKey) { const [a] = lineBounds(); const line = ta.value.slice(a, ta.selectionStart); const mm = line.match(/^(\s*)([☐☑]|[-•]|\d+\.)\s/);
      if (mm) { e.preventDefault(); if (line.trim() === mm[0].trim()) { ta.setRangeText('', a, ta.selectionStart, 'end'); sync(); return; } // empty item ends the list
        const next = /\d+\./.test(mm[2]) ? (parseInt(mm[2], 10) + 1) + '.' : mm[2] === '☑' ? '☐' : mm[2]; ta.setRangeText('\n' + mm[1] + next + ' ', ta.selectionStart, ta.selectionEnd, 'end'); sync(); } }
  });
  // clicking the box at the start of a checklist line ticks it
  ta.addEventListener('click', () => { const [a] = lineBounds(); const ch = ta.value.slice(a).match(/^\s*([☐☑])/); if (ch && ta.selectionStart - a <= ch[0].length && ta.selectionStart === ta.selectionEnd) { const i = a + ch[0].length - 1; ta.setRangeText(ch[1] === '☐' ? '☑' : '☐', i, i + 1, 'preserve'); sync(); } });
  $('#npin', m).onclick = async () => { await flush(); await call('pinNote', note.id, !note.pinned); rerender(); };
  $('#nmove', m).onchange = async (e) => { await flush(); await call('moveNote', note.id, e.target.value); toast(e.target.value ? `Přesunuto do ${e.target.value}` : 'Přesunuto mezi poznámky bez složky'); rerender(); };
  $('#ndel', m).onclick = async () => { await flush(); await call('deleteNote', note.id); st.sel = null; toast('Přesunuto do Nedávno smazaných'); rerender(); };
  if (extra && extra.focus) ta.focus();
  bindKeys(newNote);
}
let keyNew = null, keyBound = false;
function bindKeys(newNote) { keyNew = newNote; if (keyBound) return; keyBound = true;
  window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n' && document.querySelector('.notes') && !document.querySelector('.modal') && keyNew) { e.preventDefault(); keyNew(); } }); }
function folderDialog(name, done) {
  modal(`<h2>${name ? 'Přejmenovat složku' : 'Nová složka'}</h2><div class="form"><label class="f wide">Název<input type="text" name="name" value="${esc(name || '')}" autofocus></label></div>
    <div class="foot"><span class="sp"></span><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>Uložit</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close; const go = async () => { try { await done($('[name=name]', root).value); close(); } catch (e) { toast(e.message || String(e), true); } };
    $('[data-save]', root).onclick = go; $('[name=name]', root).onkeydown = (e) => { if (e.key === 'Enter') go(); };
  });
}
window.Pages.notes = { render, leave: flush };
})();
