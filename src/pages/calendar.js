// Kalendář: a month with reminders, the chosen day on the right, overdue reminders on top.
(function () {
'use strict';
const { C, api, $, $$, esc, ic, toast, call, modal, confirmBox, formData, onSave } = window.U;

const MONTHS = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
const DAYS = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
const DAY_NAMES = ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota'];
const COLORS = [['yellow', 'Žlutá'], ['green', 'Zelená'], ['blue', 'Modrá'], ['red', 'Červená'], ['violet', 'Fialová']];
const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const longDate = (d) => { const x = new Date(d + 'T12:00'); return `${DAY_NAMES[x.getDay()]} ${x.getDate()}. ${x.getMonth() + 1}. ${x.getFullYear()}`; };

async function render(m, st, extra, alive) {
  const today = C.isoDay();
  if (extra && extra.date) { st.day = extra.date; st.month = extra.date.slice(0, 7); }
  st.month = st.month || today.slice(0, 7); st.day = st.day || today;
  const [y, mo] = st.month.split('-').map(Number); const m0 = mo - 1;
  const first = new Date(y, m0, 1); const lead = (first.getDay() + 6) % 7; const days = new Date(y, mo, 0).getDate();
  const cells = []; for (let i = 0; i < lead; i++) { const d = new Date(y, m0, 1 - lead + i); cells.push({ d: iso(d.getFullYear(), d.getMonth(), d.getDate()), out: true }); }
  for (let d = 1; d <= days; d++) cells.push({ d: iso(y, m0, d) });
  while (cells.length % 7) { const last = new Date(cells[cells.length - 1].d + 'T12:00'); last.setDate(last.getDate() + 1); cells.push({ d: iso(last.getFullYear(), last.getMonth(), last.getDate()), out: true }); }
  const [list, overdue] = await Promise.all([api.call('listReminders', { from: cells[0].d, to: cells[cells.length - 1].d }), api.call('listReminders', { to: today, open: true })]); if (!alive()) return;
  const byDay = new Map(); for (const r of list) { if (!byDay.has(r.date)) byDay.set(r.date, []); byDay.get(r.date).push(r); }
  const late = overdue.filter(r => r.date < today);
  const dayList = byDay.get(st.day) || [];
  const item = (r, showDate) => `<div class="rem c-${r.color} ${r.done ? 'done' : ''}" data-rem="${r.id}">
      <input type="checkbox" data-done="${r.id}" ${r.done ? 'checked' : ''} title="Hotovo">
      <div class="sp"><b>${r.time ? `<span class="tm">${esc(r.time)}</span>` : ''}${esc(r.title)}</b>${r.remind_week || r.remind_day ? `<span class="small muted">🔔 ${[r.remind_week ? 'týden' : '', r.remind_day ? 'den' : ''].filter(Boolean).join(' a ')} předem</span>` : ''}${showDate ? `<span class="small muted">${C.fmtDate(r.date)}</span>` : ''}${r.note ? `<p>${esc(r.note)}</p>` : ''}</div>
      <button class="btn sm ghost" data-edit="${r.id}" title="Upravit">${ic('edit')}</button></div>`;
  m.innerHTML = `
    <div class="top"><div><h1>Kalendář</h1><p>Připomínky a úkoly. Upozornění přijde v nastavený čas, bez času ráno v 8:00.</p></div><span class="sp"></span>
      <button class="btn primary" id="add">${ic('plus')}Nová připomínka</button></div>
    <div class="calwrap">
      <div class="panel">
        <div class="calhead"><button class="btn sm" data-mv="-1">‹</button><h2>${MONTHS[m0]} ${y}</h2><button class="btn sm" data-mv="1">›</button><span class="sp" style="flex:1"></span><button class="btn sm ghost" data-today>Dnes</button></div>
        <div class="cal">${DAYS.map(d => `<div class="dh">${d}</div>`).join('')}
          ${cells.map(c => { const rs = byDay.get(c.d) || []; const n = +c.d.slice(8);
            return `<div class="cd ${c.out ? 'out' : ''} ${c.d === today ? 'today' : ''} ${c.d === st.day ? 'on' : ''}" data-day="${c.d}"><span class="n">${n}</span>
              ${rs.slice(0, 3).map(r => `<span class="ev c-${r.color} ${r.done ? 'done' : ''}">${r.time ? esc(r.time) + ' ' : ''}${esc(r.title)}</span>`).join('')}${rs.length > 3 ? `<span class="more">+${rs.length - 3} další</span>` : ''}</div>`; }).join('')}
        </div>
      </div>
      <div class="calside">
        ${late.length ? `<div class="panel warnp"><h2>Nevyřízené z minulých dnů <small>${late.length}</small></h2>${late.map(r => item(r, true)).join('')}</div>` : ''}
        <div class="panel"><h2>${st.day === today ? 'Dnes, ' : ''}${longDate(st.day)}</h2>
          ${dayList.length ? dayList.map(r => item(r)).join('') : '<p class="muted small">Na tento den nic není.</p>'}
          <form class="quick" data-quick><input type="text" name="title" placeholder="Rychlá připomínka na tento den…"><input type="text" name="time" placeholder="čas" style="width:70px"><button class="btn sm primary">${ic('plus')}</button></form>
        </div>
      </div>
    </div>`;
  const rerender = () => window.App.refresh();
  $$('[data-mv]', m).forEach(b => b.onclick = () => { const d = new Date(y, m0 + Number(b.dataset.mv), 1); st.month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; rerender(); });
  $('[data-today]', m).onclick = () => { st.month = today.slice(0, 7); st.day = today; rerender(); };
  $$('[data-day]', m).forEach(c => { c.onclick = () => { st.day = c.dataset.day; if (c.classList.contains('out')) st.month = st.day.slice(0, 7); rerender(); }; c.ondblclick = () => remDialog({ date: c.dataset.day }, rerender); });
  $('#add', m).onclick = () => remDialog({ date: st.day }, rerender);
  $$('[data-done]', m).forEach(cb => cb.onchange = async () => { await call('setReminderDone', +cb.dataset.done, cb.checked); window.App.updateBadge && window.App.updateBadge(); rerender(); });
  $$('[data-edit]', m).forEach(b => b.onclick = () => remDialog([...list, ...overdue].find(r => r.id === +b.dataset.edit), rerender));
  $('[data-quick]', m).onsubmit = async (e) => { e.preventDefault(); const d = formData(e.target); if (!d.title) return;
    try { await call('saveReminder', { date: st.day, title: d.title, time: d.time }); toast('Připomínka přidána'); window.App.updateBadge && window.App.updateBadge(); rerender(); } catch (_) {} };
}

function remDialog(r, done) {
  const isNew = !r.id;
  modal(`<h2>${isNew ? 'Nová připomínka' : 'Upravit připomínku'}</h2>
    <div class="form three">
      <label class="f" style="grid-column:span 3">Co si připomenout <b>*</b><input type="text" name="title" value="${esc(r.title || '')}" placeholder="např. odeslat balík pro Hypeboost" autofocus></label>
      <label class="f">Datum <b>*</b><input type="date" name="date" value="${esc(r.date || C.isoDay())}"></label>
      <label class="f">Čas<input type="time" name="time" value="${esc(r.time || '')}"></label>
      <label class="f">Barva<select name="color">${COLORS.map(([v, l]) => `<option value="${v}" ${v === (r.color || 'yellow') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f" style="grid-column:span 3">Poznámka<textarea name="note">${esc(r.note || '')}</textarea></label>
      <label class="check" style="grid-column:span 3"><input type="checkbox" name="notify" ${r.notify === 0 ? '' : 'checked'}> Upozornit (v zadaný čas, bez času ráno v 8:00)</label>
      <div style="grid-column:span 3" class="row" data-ahead>
        <label class="check"><input type="checkbox" name="remind_week" ${r.remind_week ? 'checked' : ''}> Připomenout <b>týden</b> předem</label>
        <label class="check"><input type="checkbox" name="remind_day" ${r.remind_day ? 'checked' : ''}> Připomenout <b>den</b> předem</label></div>
      <label class="f" style="grid-column:span 3">Zkopírovat i na stejný den v dalších měsících
        <div class="row" style="flex-wrap:nowrap"><input type="number" name="copy_months" min="0" max="36" value="0" style="width:90px"><span class="muted small" data-copyinfo>měsíců (0 = nekopírovat)</span></div></label>
      ${isNew ? '' : `<label class="check" style="grid-column:span 3"><input type="checkbox" name="done" ${r.done ? 'checked' : ''}> Hotovo</label>`}
    </div>
    <div class="foot">${isNew ? '' : `<button class="btn danger ghost" data-del>${ic('trash')}Smazat</button>`}<span class="sp"></span><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>${isNew ? 'Přidat' : 'Uložit'}</button></div>`,
  (root, close) => {
    $('[data-close]', root).onclick = close;
    const cm = $('[name=copy_months]', root), info = $('[data-copyinfo]', root), dt = $('[name=date]', root);
    const showInfo = () => { const n = Math.round(Number(cm.value) || 0); if (n < 1) { info.textContent = 'měsíců (0 = nekopírovat)'; return; }
      const [y, m, d] = (dt.value || C.isoDay()).split('-').map(Number); const t = new Date(y, m - 1 + n, 1); const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
      info.textContent = `měsíců: ${d}. den každého měsíce, poslední ${Math.min(d, last)}. ${t.getMonth() + 1}. ${t.getFullYear()}${d > 28 ? ' (v kratších měsících poslední den)' : ''}`; };
    cm.oninput = showInfo; dt.onchange = showInfo;
    const nt = $('[name=notify]', root); const syncAhead = () => $$('[data-ahead] input', root).forEach(i => { i.disabled = !nt.checked; }); nt.onchange = syncAhead; syncAhead();
    onSave($('[data-save]', root), async () => {
      const d = formData(root); const n = Math.round(Number(d.copy_months) || 0); delete d.copy_months;
      if (!d.notify) { d.remind_week = false; d.remind_day = false; }
      const saved = await call('saveReminder', { ...(isNew ? {} : { id: r.id }), ...d });
      if (n > 0) await call('copyReminderMonths', saved.id, n);
      toast(n > 0 ? `Uloženo a zkopírováno na ${n} dalších měsíců` : isNew ? 'Připomínka přidána' : 'Uloženo'); close(); window.App.updateBadge && window.App.updateBadge(); done(); });
    const del = $('[data-del]', root); if (del) del.onclick = async () => { if (await confirmBox('Smazat připomínku?', esc(r.title), { ok: 'Smazat', danger: true })) { await call('deleteReminder', r.id); close(); toast('Smazáno'); window.App.updateBadge && window.App.updateBadge(); done(); } };
  });
}

window.Pages.calendar = { render };
})();
