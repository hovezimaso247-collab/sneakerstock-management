// "Uložit stavbu stránky": an outline of a platform's page (elements, classes, form fields, short texts) so that the reader
// and the clicker for that platform can be written. No field values, no passwords; e-mails, phone numbers and long numbers
// are masked. The result is plain text the user can read before sending it.
'use strict';

const CAPTURE_JS = `(() => {
  const SKIP = new Set(['SCRIPT','STYLE','NOSCRIPT','SVG','PATH','LINK','META','IFRAME','CANVAS','TEMPLATE','BR','HR','PICTURE','SOURCE']);
  const mask = (t) => String(t).replace(/[\\w.+-]+@[\\w-]+\\.[\\w.-]+/g, '[e-mail]').replace(/\\+?\\d[\\d \\-]{8,}\\d/g, '[číslo]').replace(/\\b[A-Z]{2}\\d{2}[A-Z0-9 ]{10,30}\\b/g, '[účet]')
    .replace(/\\b[a-z]{2,6}_[A-Za-z0-9_\\-]{8,}/g, '[klíč]').replace(/\\b(?=[A-Za-z0-9_\\-]*\\d)(?=[A-Za-z0-9_\\-]*[a-zA-Z])[A-Za-z0-9_\\-]{24,}\\b/g, '[klíč]');
  const cut = (t, n) => { t = mask(t.replace(/\\s+/g, ' ').trim()); return t.length > n ? t.slice(0, n) + '…' : t; };
  const keep = ['role','type','name','placeholder','aria-label','data-testid','data-test','data-cy','data-id','for','action','method','title','alt'];
  const lines = []; let count = 0;
  const own = (el) => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ');
  function walk(el, depth) {
    if (count > 12000 || SKIP.has(el.tagName)) return;
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return;
    count++;
    let s = el.tagName.toLowerCase();
    if (el.id && !/^[0-9a-f-]{20,}$/i.test(el.id)) s += '#' + el.id;
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\\s+/).filter(c => c && c.length < 40).slice(0, 6) : [];
    if (cls.length) s += '.' + cls.join('.');
    for (const a of keep) { let v = el.getAttribute(a); if (a === 'action' && v) v = v.split('?')[0]; if (v) s += ' [' + a + '=' + cut(v, 50) + ']'; }
    if (el.tagName === 'A' && el.getAttribute('href')) { const h = el.getAttribute('href').split('?')[0].split('#')[0]; s += ' [href=' + cut(h, 80) + ']'; }
    if (el.tagName === 'SELECT') s += ' {' + [...el.options].slice(0, 12).map(o => cut(o.textContent, 20)).join(' | ') + (el.options.length > 12 ? ' | …' + el.options.length : '') + '}';
    if (el.tagName === 'INPUT' && /checkbox|radio/.test(el.type)) s += el.checked ? ' (zaškrtnuto)' : ' (nezaškrtnuto)';
    const t = own(el); if (t.trim()) s += ' "' + cut(t, 70) + '"';
    lines.push('  '.repeat(Math.min(depth, 30)) + s);
    for (const c of el.children) walk(c, depth + 1);
    if (el.shadowRoot) for (const c of el.shadowRoot.children) walk(c, depth + 1);
  }
  walk(document.body, 0);
  return { url: location.origin + location.pathname, title: document.title, lines: lines.join('\\n'), count };
})()`;

module.exports = { CAPTURE_JS };
