// Cíle: what I want to reach, short and long term, with a target amount and what is saved so far.
(function () {
'use strict';
const { C, api, $, $$, esc, num, ic, toast, call, modal, confirmBox, formData, onSave, opts, moneyIn, kc0 } = window.U;
const mo = (h, cur) => C.fmtMoney(h == null ? h : Math.round(h / 100) * 100, cur || 'CZK', { dec: 0 });
const TABS = [['short', 'Krátkodobé'], ['long', 'Dlouhodobé'], ['done', 'Splněné']];
const COLORS = ['yellow', 'green', 'blue', 'purple', 'orange', 'red'];
const CV = { yellow: 'var(--accent)', green: 'var(--green)', blue: 'var(--blue)', purple: 'var(--purple, #a78bfa)', orange: 'var(--orange)', red: 'var(--red)' };

function goalDialog(g, horizon, done) {
  const isNew = !g; g = g || { horizon, color: 'yellow', saved: 0 };
  modal(`<h2>${isNew ? 'Nový cíl' : 'Upravit cíl'}</h2>
    <div class="form three">
      <label class="f wide">Čeho chci dosáhnout <b>*</b><input type="text" name="name" value="${esc(g.name || '')}" placeholder="např. Nové auto, Rezerva na 6 měsíců, Dovolená" autofocus></label>
      <label class="f">Typ<select name="horizon">${opts([['short', 'Krátkodobý'], ['long', 'Dlouhodobý']], g.horizon)}</select></label>
      <label class="f">Měna<select name="currency">${opts([['CZK', 'Kč'], ['EUR', '€']], g.currency || 'CZK')}</select></label>
      <label class="f">Cílová částka <b>*</b><input type="text" name="target" inputmode="decimal" value="${g.target != null ? esc(moneyIn(g.target)) : ''}"></label>
      <label class="f">Aktuálně našetřeno<input type="text" name="saved" inputmode="decimal" value="${esc(moneyIn(g.saved || 0))}"></label>
      <label class="f">Termín<input type="date" name="deadline" value="${esc(g.deadline || '')}"></label>
      <label class="f">Barva<select name="color">${opts(COLORS.map(c => [c, { yellow: 'Žlutá', green: 'Zelená', blue: 'Modrá', purple: 'Fialová', orange: 'Oranžová', red: 'Červená' }[c]]), g.color || 'yellow')}</select></label>
      <label class="f wide">Poznámka<input type="text" name="note" value="${esc(g.note || '')}"></label>
    </div>
    <div class="foot">${isNew ? '' : `<button class="btn danger ghost" data-del>${ic('trash')}Smazat</button>`}<span class="sp"></span><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>${isNew ? 'Přidat cíl' : 'Uložit'}</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { await call('saveGoal', { ...(isNew ? {} : { id: g.id }), ...formData(root) }); toast(isNew ? 'Cíl přidán' : 'Uloženo'); close(); done(); });
    const d = $('[data-del]', root); if (d) d.onclick = async () => { if (await confirmBox('Smazat cíl?', esc(g.name), { ok: 'Smazat', danger: true })) { await call('deleteGoal', g.id); close(); done(); } };
  });
}
function moneyDialog(g, sign, done) {
  modal(`<h2>${sign > 0 ? 'Přidat našetřené' : 'Ubrat'} · ${esc(g.name)}</h2>
    <div class="form"><label class="f">Částka (${g.currency === 'EUR' ? '€' : 'Kč'})<input type="text" name="amount" inputmode="decimal" autofocus></label><label class="f">Datum<input type="date" name="date" value="${C.isoDay()}"></label>
      <label class="f wide">Poznámka<input type="text" name="note" placeholder="${sign > 0 ? 'např. výplata, bonus' : 'např. použito na zálohu'}"></label></div>
    <div class="foot"><span class="sp"></span><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>${sign > 0 ? 'Přidat' : 'Ubrat'}</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => { const d = formData(root); const n = Number(String(d.amount).replace(/\s/g, '').replace(',', '.'));
      const r = await call('addToGoal', g.id, { amount: sign * n, date: d.date, note: d.note }); toast(r.done_at && !g.done_at ? `Cíl „${g.name}“ je splněný! 🎉` : 'Uloženo'); close(); done(); });
  });
}

async function render(m, st, extra, alive) {
  st.tab = st.tab || 'short';
  const D = await api.call('listGoals'); if (!alive()) return;
  const rows = D.rows.filter(g => st.tab === 'done' ? g.done_at : !g.done_at && g.horizon === st.tab);
  const S = st.tab === 'done' ? null : D[st.tab];
  const card = (g) => `<div class="goal" style="--gc:${CV[g.color] || CV.yellow}">
      <div class="row" style="align-items:flex-start"><div class="sp"><h3>${esc(g.name)}${g.done_at ? ' <span class="pill ok">splněno</span>' : g.late ? ' <span class="pill bad">po termínu</span>' : ''}</h3>
        <span class="muted small">${g.deadline ? 'do ' + C.fmtDate(g.deadline) + (g.monthsLeft != null && !g.done_at && g.left && !g.late ? ` · zbývá ${num(g.monthsLeft)} měs.` : '') : 'bez termínu'}${g.note ? ' · ' + esc(g.note) : ''}</span></div>
        <button class="btn sm ghost" data-edit="${g.id}">Upravit</button></div>
      <div class="gbar"><i style="width:${g.pct}%"></i></div>
      <div class="row" style="justify-content:space-between;align-items:baseline"><span><b class="big">${mo(g.saved, g.currency)}</b> <span class="muted">z ${mo(g.target, g.currency)}</span></span><b>${g.pct.toFixed(0)} %</b></div>
      <div class="row small muted" style="justify-content:space-between;margin-top:4px"><span>${g.left ? `chybí ${mo(g.left, g.currency)}` : 'hotovo'}</span><span>${g.perMonth ? `potřeba ${mo(g.perMonth, g.currency)} měsíčně` : ''}</span></div>
      <div class="row" style="gap:6px;margin-top:10px">${g.done_at ? `<button class="btn sm ghost" data-undone="${g.id}">Vrátit mezi aktivní</button>` : `<button class="btn sm primary" data-add="${g.id}">${ic('plus')}Přidat</button><button class="btn sm ghost" data-sub="${g.id}">Ubrat</button>${g.left === 0 ? `<button class="btn sm" data-done="${g.id}">${ic('check')}Splněno</button>` : ''}`}</div>
      ${g.moves.length ? `<details class="small" style="margin-top:8px"><summary class="muted">Historie (${g.moves.length})</summary>${g.moves.map(x => `<div class="row" style="justify-content:space-between"><span>${C.fmtDate(x.date)}${x.note ? ' · ' + esc(x.note) : ''}</span><b class="${x.amount >= 0 ? 'up' : 'down'}">${x.amount >= 0 ? '+' : ''}${mo(x.amount, g.currency)}</b></div>`).join('')}</details>` : ''}
    </div>`;
  m.innerHTML = `
    <div class="top"><div><h1>Cíle</h1><p>Čeho chceš dosáhnout, kolik na to potřebuješ a kolik už máš našetřeno.</p></div><span class="sp"></span><button class="btn primary" id="new">${ic('plus')}Nový cíl</button></div>
    <div class="tabs2">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${st.tab === k ? 'on' : ''}">${l} (${k === 'done' ? D.done : D[k].count})</button>`).join('')}</div>
    ${S && S.count ? `<div class="kpis"><div class="kpi lead"><span>Našetřeno</span><b>${mo(S.saved, S.currency)}</b><em>${S.mixed ? (S.missingRate ? 'cíle v € se nezapočítaly, chybí kurz · ' : '≈ v Kč, € podle posledního kurzu · ') : ''}z ${mo(S.target, S.currency)} na ${num(S.count)} ${S.count === 1 ? 'cíl' : S.count < 5 ? 'cíle' : 'cílů'}</em></div>
      <div class="kpi"><span>Zbývá</span><b>${mo(Math.max(0, S.target - S.saved), S.currency)}</b><em>${S.target ? Math.round(S.saved / S.target * 100) : 0} % hotovo</em></div></div>` : ''}
    ${rows.length ? `<div class="goals">${rows.map(card).join('')}</div>` : `<div class="panel empty"><h3>${st.tab === 'done' ? 'Zatím žádný splněný cíl' : 'Zatím žádné cíle'}</h3><p>${st.tab === 'done' ? 'Splněné cíle se ukážou tady.' : 'Přidej cíl tlačítkem nahoře: název, cílovou částku a kolik už máš.'}</p></div>`}`;
  const rerender = () => window.App.refresh(); const byId = (id) => D.rows.find(g => g.id === +id);
  $('#new', m).onclick = () => goalDialog(null, st.tab === 'long' ? 'long' : 'short', rerender);
  $$('[data-tab]', m).forEach(b => b.onclick = () => { st.tab = b.dataset.tab; rerender(); });
  $$('[data-edit]', m).forEach(b => b.onclick = () => goalDialog(byId(b.dataset.edit), null, rerender));
  $$('[data-add]', m).forEach(b => b.onclick = () => moneyDialog(byId(b.dataset.add), 1, rerender));
  $$('[data-sub]', m).forEach(b => b.onclick = () => moneyDialog(byId(b.dataset.sub), -1, rerender));
  $$('[data-done]', m).forEach(b => b.onclick = async () => { await call('setGoalDone', +b.dataset.done, true); toast('Splněno 🎉'); rerender(); });
  $$('[data-undone]', m).forEach(b => b.onclick = async () => { await call('setGoalDone', +b.dataset.undone, false); rerender(); });
}
window.Pages.goals = { render };
})();
