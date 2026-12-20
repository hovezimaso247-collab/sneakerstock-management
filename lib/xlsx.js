// Small reader for .xlsx (Excel, Google Sheets export) and .csv files, without extra libraries.
// Every cell comes back as { v, f }: v = value (number, text, true/false, null), f = its number format,
// because the format is where Excel keeps whether 1300 means "1 300 Kč" or "€1 300".
'use strict';
const zlib = require('zlib');

// ---------- zip ----------
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Soubor není platný .xlsx (nejde otevřít jako zip).');
  const count = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    const lnlen = buf.readUInt16LE(off + 26), lelen = buf.readUInt16LE(off + 28);
    const data = buf.slice(off + 30 + lnlen + lelen, off + 30 + lnlen + lelen + csize);
    files[name] = () => method === 8 ? zlib.inflateRawSync(data) : data;
    p += 46 + nlen + elen + clen;
  }
  return files;
}

// ---------- xml helpers ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e] ?? m));
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? unesc(m[1]) : null; };
const texts = (xml) => { let out = ''; const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g; let m; while ((m = re.exec(xml))) out += m[1] ? unesc(m[1]) : ''; return out; };

const BUILTIN_FMT = { 0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 12: '# ?/?', 13: '# ??/??', 14: 'd.m.yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'd.m.yyyy h:mm', 49: '@' };
// a date format has d/m/y outside quotes and brackets ("[$€]#,##0" is money, "d.m.yyyy" is a date)
const isDateFmt = (f) => { const s = String(f || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''); return /[dy]/i.test(s) || /m/i.test(s) && !/[#0?]/.test(s); };
const serialToIso = (n) => { const d = new Date(Math.round((n - 25569) * 86400000)); return d.toISOString().slice(0, 10); };
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
const colName = (i) => { let s = ''; i++; while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };

// ---------- colours ----------
// theme colours in Excel's order: lt1, dk1, lt2, dk2, accent1–6, hlink, folHlink
function themeColors(xml) {
  if (!xml) return [];
  const cs = xml.match(/<a:clrScheme\b[^>]*>([\s\S]*?)<\/a:clrScheme>/); if (!cs) return [];
  const get = (tag) => { const m = cs[1].match(new RegExp(`<a:${tag}>([\\s\\S]*?)</a:${tag}>`)); if (!m) return null; const c = m[1].match(/(?:srgbClr val|lastClr)="([0-9A-Fa-f]{6})"/); return c ? c[1].toUpperCase() : null; };
  const t = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map(get);
  return [t[1], t[0], t[3], t[2], ...t.slice(4)];
}
const hexToHsl = (h) => { const r = parseInt(h.slice(0, 2), 16) / 255, g = parseInt(h.slice(2, 4), 16) / 255, b = parseInt(h.slice(4, 6), 16) / 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let hh = 0, ss = 0; const l = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; ss = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh *= 60; } return [hh, ss, l]; };
const hslToHex = (h, s, l) => { const f = (n) => { const k = (n + h / 30) % 12; const a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return (f(0) + f(8) + f(4)).toUpperCase(); };
function colorOf(tag, theme) {
  let hex = null; const rgb = attr(tag, 'rgb'), th = attr(tag, 'theme'), idx = attr(tag, 'indexed');
  if (rgb) hex = rgb.slice(-6).toUpperCase(); else if (th != null) hex = theme[Number(th)] || null; else if (idx != null) hex = { 2: 'FF0000', 3: '00FF00', 5: 'FFFF00', 10: 'FF0000', 11: '00FF00', 13: 'FFFF00', 52: 'FFCC00', 53: 'FF9900' }[idx] || null;
  if (!hex) return null;
  const tint = Number(attr(tag, 'tint') || 0);
  if (tint) { let [h, s, l] = hexToHsl(hex); l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint; hex = hslToHex(h, s, l); }
  return '#' + hex;
}
// "#FF0000" → 'red' | 'orange' | 'yellow' | 'green' | 'blue' | null (white, grey, black)
function colorName(bg) {
  if (!bg) return null; const [h, s, l] = hexToHsl(bg.replace('#', ''));
  if (s < 0.25 || l > 0.95 || l < 0.08) return null;
  if (h < 15 || h >= 340) return 'red'; if (h < 52) return 'orange'; if (h < 70) return 'yellow'; if (h < 170) return 'green'; if (h < 260) return 'blue'; return null;
}

function readXlsx(buf) {
  const z = unzip(buf); const get = (n) => z[n] ? z[n]().toString('utf8') : null;
  const wb = get('xl/workbook.xml'); if (!wb) throw new Error('V souboru chybí list (xl/workbook.xml).');
  const rels = {}; const relXml = get('xl/_rels/workbook.xml.rels') || '';
  for (const m of relXml.matchAll(/<Relationship\b[^>]*>/g)) rels[attr(m[0], 'Id')] = attr(m[0], 'Target');
  const shared = []; const ss = get('xl/sharedStrings.xml');
  if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) shared.push(m[1] ? texts(m[1]) : '');
  const fmts = { ...BUILTIN_FMT }; const xfs = []; const st = get('xl/styles.xml');
  const theme = themeColors(get('xl/theme/theme1.xml'));
  if (st) {
    for (const m of st.matchAll(/<numFmt\b[^>]*>/g)) fmts[attr(m[0], 'numFmtId')] = attr(m[0], 'formatCode');
    // background colours of cells (users colour rows: paid / unpaid / returned)
    const fills = []; const fx = st.match(/<fills\b[^>]*>([\s\S]*?)<\/fills>/);
    if (fx) for (const m of fx[1].matchAll(/<fill>([\s\S]*?)<\/fill>|<fill\/>/g)) {
      const body = m[1] || ''; const solid = /patternType="solid"/.test(body); const fg = body.match(/<fgColor\b[^>]*>/);
      fills.push(solid && fg ? colorOf(fg[0], theme) : null);
    }
    const cx = st.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/);
    if (cx) for (const m of cx[1].matchAll(/<xf\b[^>]*>/g)) xfs.push({ f: fmts[attr(m[0], 'numFmtId') || '0'] || 'General', bg: fills[Number(attr(m[0], 'fillId') || 0)] || null });
  }
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], 'name'); let target = rels[attr(m[0], 'r:id')] || '';
    target = target.replace(/^\/?xl\//, '').replace(/^\//, '');
    const xml = get('xl/' + target); if (xml == null) continue;
    sheets.push({ name, rows: parseSheet(xml, shared, xfs) });
  }
  return { sheets };
}
function parseSheet(xml, shared, xfs) {
  const rows = [];
  for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b([^>]*)\/>/g)) {
    const r = Number(attr(' ' + (rm[1] || rm[3]), 'r')) - 1; const row = [];
    if (rm[2]) for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = ' ' + cm[1], body = cm[2] || ''; const ref = attr(a, 'r'); const t = attr(a, 't'); const s = Number(attr(a, 's') || 0);
      const vm = body.match(/<v>([\s\S]*?)<\/v>/); const raw = vm ? unesc(vm[1]) : null; const xf = xfs[s] || { f: 'General', bg: null }; const f = xf.f;
      let v = null;
      if (t === 's') v = raw != null ? shared[Number(raw)] ?? '' : null;
      else if (t === 'inlineStr') v = texts(body);
      else if (t === 'b') v = raw === '1';
      else if (t === 'str' || t === 'e') v = raw;
      else if (raw != null && raw !== '') { v = Number(raw); if (isDateFmt(f) && v > 0 && v < 2958466) v = { date: serialToIso(v) }; }
      const ci = ref ? colIndex(ref) : row.length; row[ci] = { v: v && v.date ? v.date : v, f: v && v.date ? 'date' : f }; if (xf.bg) row[ci].bg = xf.bg;
    }
    rows[isNaN(r) ? rows.length : r] = row;
  }
  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  return rows;
}

// CSV (also Google Sheets "export?format=csv"): separator guessed from the first line
function readCsv(text, name = 'CSV') {
  text = String(text).replace(/^\uFEFF/, ''); const first = text.split(/\r?\n/)[0] || '';
  const sep = [';', ',', '\t'].map(s => [s, first.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
    if (ch === '"') q = true; else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return { sheets: [{ name, rows: rows.map(r => r.map(v => ({ v: v === '' ? null : v, f: 'General' }))) }] };
}

function readWorkbook(buf, fileName = '') {
  if (buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50) return readXlsx(buf);
  return readCsv(buf.toString('utf8'), fileName.replace(/\.[^.]+$/, '') || 'CSV');
}

module.exports = { readWorkbook, readXlsx, readCsv, unzip, colName, colIndex, isDateFmt, serialToIso, colorName };
