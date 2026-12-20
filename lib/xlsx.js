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

function readXlsx(buf) {
  const z = unzip(buf); const get = (n) => z[n] ? z[n]().toString('utf8') : null;
  const wb = get('xl/workbook.xml'); if (!wb) throw new Error('V souboru chybí list (xl/workbook.xml).');
  const rels = {}; const relXml = get('xl/_rels/workbook.xml.rels') || '';
  for (const m of relXml.matchAll(/<Relationship\b[^>]*>/g)) rels[attr(m[0], 'Id')] = attr(m[0], 'Target');
  const shared = []; const ss = get('xl/sharedStrings.xml');
  if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) shared.push(m[1] ? texts(m[1]) : '');
  const fmts = { ...BUILTIN_FMT }; const xfs = []; const st = get('xl/styles.xml');
  if (st) {
    for (const m of st.matchAll(/<numFmt\b[^>]*>/g)) fmts[attr(m[0], 'numFmtId')] = attr(m[0], 'formatCode');
    const cx = st.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/);
    if (cx) for (const m of cx[1].matchAll(/<xf\b[^>]*>/g)) xfs.push(fmts[attr(m[0], 'numFmtId') || '0'] || 'General');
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
      const vm = body.match(/<v>([\s\S]*?)<\/v>/); const raw = vm ? unesc(vm[1]) : null; const f = xfs[s] || 'General';
      let v = null;
      if (t === 's') v = raw != null ? shared[Number(raw)] ?? '' : null;
      else if (t === 'inlineStr') v = texts(body);
      else if (t === 'b') v = raw === '1';
      else if (t === 'str' || t === 'e') v = raw;
      else if (raw != null && raw !== '') { v = Number(raw); if (isDateFmt(f) && v > 0 && v < 2958466) v = { date: serialToIso(v) }; }
      const ci = ref ? colIndex(ref) : row.length; row[ci] = { v: v && v.date ? v.date : v, f: v && v.date ? 'date' : f };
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

module.exports = { readWorkbook, readXlsx, readCsv, unzip, colName, colIndex, isDateFmt, serialToIso };
