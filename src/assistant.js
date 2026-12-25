// Claude in the app: a round button in the corner opens a chat panel on any page.
(function () {
'use strict';
const { $, $$, esc, toast } = window.U;
const sys = (n, ...a) => window.api.sys(n, ...a);
const PAGES = { dashboard: 'Přehled', stock: 'Sklad', warehouses: 'Sklady', purchases: 'Nákupy', expenses: 'Náklady', sales: 'Prodeje', returns: 'Vratky', labels: 'Dopravní štítky', calendar: 'Kalendář', listings: 'Inzeráty', skus: 'SKU', stats: 'Statistiky', import: 'Import/export', catalog: 'Katalog', orders: 'Objednávky', invest: 'Investice', goals: 'Cíle', notes: 'Zápisník', log: 'Log aktivit', settings: 'Nastavení' };
const SUGGEST = ['Jak jsem na tom tento měsíc?', 'Co mám ve skladu nejdéle?', 'Které prodeje ještě nejsou vyplacené?', 'Co chybí zalistovat na NordicSneakers?', 'Na které platformě mám nejlepší marži?'];
let open = false, busy = false, chat = [], conf = null;

// light formatting of the answer: **bold**, `code`, lists, paragraphs
function md(t) {
  const lines = esc(t).split('\n'); let html = '', list = null;
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  for (const l of lines) { const m = l.match(/^\s*([-•*]|\d+\.)\s+(.*)/);
    if (m) { const tag = /\d/.test(m[1]) ? 'ol' : 'ul'; if (list !== tag) { if (list) html += `</${list}>`; html += `<${tag}>`; list = tag; } html += `<li>${inline(m[2])}</li>`; continue; }
    if (list) { html += `</${list}>`; list = null; }
    if (/^#{1,3}\s/.test(l)) html += `<p><b>${inline(l.replace(/^#+\s/, ''))}</b></p>`; else if (l.trim()) html += `<p>${inline(l)}</p>`; }
  if (list) html += `</${list}>`; return html;
}
function draw() {
  let el = $('#asst'); if (!el) { el = document.createElement('div'); el.id = 'asst'; document.body.appendChild(el); }
  el.innerHTML = `<button class="asst-fab ${open ? 'on' : ''}" title="Claude – asistent">✦</button>
    ${open ? `<div class="asst-panel">
      <div class="asst-head"><b>✦ Claude</b><span class="muted small">asistent v aplikaci</span><span class="sp"></span>
        <button class="btn sm ghost" data-new title="Nový rozhovor">Nový</button><button class="btn sm ghost" data-conf title="Nastavení">⚙</button><button class="btn sm ghost" data-x title="Zavřít">✕</button></div>
      <div class="asst-body">${!conf || !conf.connected ? setupHtml() : chat.length ? chat.map(m => `<div class="msg ${m.role}">${m.role === 'user' ? esc(m.text) : m.role === 'tool' ? `<span class="muted small">⋯ ${esc(m.text)}…</span>` : m.role === 'error' ? `<span class="down">${esc(m.text)}</span>` : md(m.text) + (m.actions && m.actions.length ? m.actions.map(a => `<div class="pill ok" style="margin-top:6px">✓ ${esc(a)}</div>`).join('') : '')}</div>`).join('') + (busy ? '<div class="msg assistant"><span class="dots"><i></i><i></i><i></i></span></div>' : '')
        : `<div class="asst-hello"><p>Ahoj! Jsem Claude a vidím do dat v aplikaci. Zeptej se třeba:</p>${SUGGEST.map(q => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}<p class="muted small">Umím i přidat připomínku do kalendáře nebo poznámku do zápisníku. Ostatní věci ti poradím, jak udělat.</p></div>`}</div>
      ${conf && conf.connected ? `<form class="asst-in"><textarea rows="1" placeholder="Napiš otázku…" title="Enter odešle, Shift+Enter nový řádek" ${busy ? 'disabled' : ''}></textarea><button class="btn primary sm" ${busy ? 'disabled' : ''}>Poslat</button></form>` : ''}
    </div>` : ''}`;
  $('.asst-fab', el).onclick = async () => { open = !open; if (open && !conf) conf = await sys('asConf').catch(() => null); draw(); focus(); };
  if (!open) return;
  $('[data-x]', el).onclick = () => { open = false; draw(); };
  $('[data-new]', el).onclick = async () => { await sys('asReset'); chat = []; draw(); focus(); };
  $('[data-conf]', el).onclick = () => settings();
  $$('[data-q]', el).forEach(b => b.onclick = () => ask(b.dataset.q));
  const form = $('.asst-in', el); if (form) { const ta = $('textarea', form);
    form.onsubmit = (e) => { e.preventDefault(); ask(ta.value); };
    ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(ta.value); } };
    ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; }; }
  const sb = $('[data-setup]', el); if (sb) sb.onclick = () => settings();
  const body = $('.asst-body', el); body.scrollTop = body.scrollHeight;
}
const focus = () => setTimeout(() => { const t = $('#asst textarea'); if (t) t.focus(); }, 30);
function setupHtml() {
  return `<div class="asst-hello"><p><b>Abych ti mohl pomáhat, potřebuju API klíč Anthropic.</b></p>
    <ol class="small"><li>Otevři <b>console.anthropic.com</b> a přihlas se (nebo si založ účet).</li><li>V <b>Billing</b> dobij kredit (stačí pár dolarů, platí se podle použití).</li><li>V <b>API Keys</b> klikni na <b>Create Key</b> a klíč zkopíruj.</li><li>Vlož ho sem přes tlačítko níž. Uloží se zašifrovaně ve Windows.</li></ol>
    <p class="muted small">Otázky a potřebná data z aplikace se posílají ke zpracování společnosti Anthropic. Klíč nikomu neposílej.</p>
    <button class="btn primary" data-setup>Vložit API klíč</button></div>`;
}
function settings() {
  window.U.modal(`<h2>Asistent Claude</h2>
    <div class="form"><label class="f wide">API klíč Anthropic${conf && conf.connected ? ` <span class="muted small">(uložený ${esc(conf.hint)})</span>` : ''}<input type="password" name="key" autocomplete="off" placeholder="${conf && conf.connected ? 'nový klíč (přepíše uložený)' : 'sk-ant-…'}"></label>
      <label class="f wide">Model<select name="model">${(conf ? conf.models : []).map(([v, l]) => `<option value="${v}" ${conf.model === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label></div>
    <p class="small muted">Klíč vytvoříš na console.anthropic.com → API Keys. Platí se podle použití: běžná otázka stojí zlomek koruny až pár korun podle modelu.</p>
    <div class="foot">${conf && conf.connected ? '<button class="btn danger ghost" data-rm>Odebrat klíč</button>' : ''}<span class="sp"></span><button class="btn" data-close>Zavřít</button><button class="btn primary" data-save>Uložit</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    const rm = $('[data-rm]', root); if (rm) rm.onclick = async () => { conf = await sys('asSave', { remove: true }); close(); draw(); };
    $('[data-save]', root).onclick = async () => { try { conf = await sys('asSave', { key: $('[name=key]', root).value, model: $('[name=model]', root).value }); toast('Uloženo'); close(); draw(); focus(); } catch (e) { toast(e.message || String(e), true); } };
  });
}
async function ask(text) {
  text = String(text || '').trim(); if (!text || busy) return;
  chat.push({ role: 'user', text }); busy = true; draw();
  try { const r = await sys('asAsk', text, PAGES[window.App.page()] || window.App.page());
    chat = chat.filter(m => m.role !== 'tool'); chat.push({ role: 'assistant', text: r.text || '(bez odpovědi)', actions: r.actions });
    if (r.actions && r.actions.length) { window.App.updateBadge(); window.App.refresh(); } }
  catch (e) { chat = chat.filter(m => m.role !== 'tool'); chat.push({ role: 'error', text: String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }); }
  busy = false; draw(); focus();
}
window.api.on('assistant:tool', (p) => { if (!busy) return; chat = chat.filter(m => m.role !== 'tool'); chat.push({ role: 'tool', text: p.label }); draw(); });
window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open = !open; (open && !conf ? sys('asConf').then(c => { conf = c; draw(); focus(); }) : Promise.resolve(draw())); focus(); } });
document.addEventListener('DOMContentLoaded', draw); if (document.readyState !== 'loading') draw();
})();
