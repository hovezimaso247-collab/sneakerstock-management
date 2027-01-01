// Synchronisation between two (or more) computers through a shared folder (OneDrive, Google Drive, Dropbox, a NAS…).
// Each computer keeps its own database. When something changes here, a copy goes to the folder; when the other computer
// put a newer copy there, this one takes it. Photos and attachments are copied both ways. If both computers changed
// data before they could sync, nothing is overwritten on its own: the person chooses which version wins, the other one is kept as a backup.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SUBDIR = 'Milda Stock Manager - synchronizace';
const FILE_DIRS = ['obrazky', 'prilohy', 'labels'];
// tables whose writes don't count as a change worth syncing (caches, logs, this computer's preferences)
const QUIET = new Set(['inv_prices', 'inv_fx', 'fx_rates', 'image_misses', 'activity', 'settings']);
// settings that belong to this computer: encrypted keys work only on the computer that made them, and a few preferences
const LOCAL_SETTINGS = ['platformApi', 't212', 't212Summary', 'assistant', 'lastVersion', 'openAtLogin', 'background'];
const LOCAL_FIELDS = { cloudflare: ['tokenEnc'], labels: ['packetaEnc', 'packetaHint'] };
const ONLINE_MS = 3 * 60 * 1000;

// the folder the person meant: picking the app's own sync folder (or one inside it) means its parent
function baseFolder(f) { let d = String(f || '').replace(/[\\/]+$/, ''); while (d && path.basename(d) === SUBDIR) d = path.dirname(d); return d; }
// which table a write goes to, from its SQL
function tableOf(sql) { const m = /^\s*(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s+["`]?(\w+)/i.exec(sql); return m ? m[1].toLowerCase() : null; }
const counts = (sql) => { const t = tableOf(sql); return !!t && !QUIET.has(t); };

const hashFile = (f) => new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(f).on('error', rej).on('data', d => h.update(d)).on('end', () => res(h.digest('hex'))); });
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } };
// write next to the target and rename, so the other computer never sees half a file
// on Windows a cloud client (OneDrive, Google Drive) often holds the file for a moment while it uploads it: try again, then write over it
function sleepMs(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
function replaceFile(tmp, f) {
  for (let i = 0; i < 6; i++) {
    try { fs.renameSync(tmp, f); return; } catch (e) { if (!['EPERM', 'EBUSY', 'EACCES', 'EEXIST'].includes(e.code)) throw e; sleepMs(300 * (i + 1)); }
  }
  fs.copyFileSync(tmp, f); try { fs.unlinkSync(tmp); } catch (_) {}
}
function writeAtomic(f, data) { const tmp = f + '.tmp-' + process.pid; fs.writeFileSync(tmp, data); replaceFile(tmp, f); }
function copyAtomic(src, f) { const tmp = f + '.tmp-' + process.pid; fs.copyFileSync(src, tmp); replaceFile(tmp, f); }

// what to do now: meta = this computer's sync memory, remote = state.json in the folder, dirty = local changes not sent yet
function decide({ meta = {}, remote, dirty, schema }) {
  if (!remote) return dirty || !meta.baseHash ? 'push' : 'none';
  if (remote.schema && schema && remote.schema > schema) return 'newer-app';
  if (!meta.baseHash) return 'first';                       // this computer joins a folder that already has data
  // both sent at the same moment and the other one's copy won (same revision number, other computer)
  if (meta.unconfirmed && remote.hash !== meta.baseHash && !((remote.rev || 0) > (meta.pushedRev || 0))) return 'conflict';
  if (remote.hash === meta.baseHash) return dirty ? 'push' : 'none';
  return dirty ? 'conflict' : 'pull';
}

// the copy that goes to the folder: no encrypted keys and no machine preferences
function stripLocal(db) {
  for (const k of LOCAL_SETTINGS) db.run('DELETE FROM settings WHERE key = ?', k);
  for (const [k, fields] of Object.entries(LOCAL_FIELDS)) {
    const r = db.get('SELECT value FROM settings WHERE key = ?', k); if (!r) continue;
    let v; try { v = JSON.parse(r.value); } catch (_) { continue; } if (!v || typeof v !== 'object') continue;
    for (const f of fields) delete v[f]; db.run('UPDATE settings SET value = ? WHERE key = ?', JSON.stringify(v), k);
  }
}
// what of this computer's settings to keep when a copy from the other computer comes in
function localPart(db) {
  const out = {};
  for (const r of db.all('SELECT key, value FROM settings')) {
    if (LOCAL_SETTINGS.includes(r.key)) out[r.key] = { whole: r.value };
    else if (LOCAL_FIELDS[r.key]) { try { const v = JSON.parse(r.value) || {}; const keep = {}; for (const f of LOCAL_FIELDS[r.key]) if (f in v) keep[f] = v[f]; if (Object.keys(keep).length) out[r.key] = { fields: keep }; } catch (_) {} }
  }
  return out;
}
function putLocalPart(db, part) {
  db.tx(() => {
    for (const k of LOCAL_SETTINGS) db.run('DELETE FROM settings WHERE key = ?', k);
    for (const [k, p] of Object.entries(part || {})) {
      if (p.whole != null) { db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, p.whole); continue; }
      const r = db.get('SELECT value FROM settings WHERE key = ?', k); let v = {}; try { v = (r && JSON.parse(r.value)) || {}; } catch (_) {}
      db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, JSON.stringify({ ...v, ...p.fields }));
    }
  });
}

// copies files that are only on one side (names are unique, so a file with the same name is the same file)
async function mirror(fromDir, toDir) {
  if (!fs.existsSync(fromDir)) return 0; fs.mkdirSync(toDir, { recursive: true });
  const have = new Set(fs.readdirSync(toDir)); let n = 0;
  for (const name of fs.readdirSync(fromDir)) {
    if (have.has(name) || name.includes('.tmp-') || name.startsWith('.')) continue;
    const src = path.join(fromDir, name); let st; try { st = fs.statSync(src); } catch (_) { continue; } if (!st.isFile()) continue;
    try { await fs.promises.copyFile(src, path.join(toDir, name + '.tmp-' + process.pid)); replaceFile(path.join(toDir, name + '.tmp-' + process.pid), path.join(toDir, name)); n++; } catch (_) {}
  }
  return n;
}

// the newest copy in the folder. Cloud clients keep both versions when two computers write at once
// (OneDrive: "stav-NOTEBOOK.json" + "data-NOTEBOOK.db", Dropbox/Drive: "stav (1).json"…), so every copy counts
function readRemote(dir) {
  let names = []; try { names = fs.readdirSync(dir); } catch (_) { return null; }
  const list = [];
  for (const n of names) {
    if (!/^stav(?:[-_ (].*)?\.json$/i.test(n) || n.includes('.tmp-')) continue;
    const st = readJson(path.join(dir, n)); if (!st || !st.hash) continue;
    const dn = n.replace(/^stav/i, 'data').replace(/\.json$/i, '.db');
    list.push({ ...st, file: n, dataFile: path.join(dir, fs.existsSync(path.join(dir, dn)) ? dn : 'data.db') });
  }
  if (!list.length) return null;
  list.sort((a, b) => (b.rev || 0) - (a.rev || 0) || String(b.at || '').localeCompare(String(a.at || '')));
  return { ...list[0], copies: list };
}
// after this computer wrote the one true copy, the cloud's duplicate copies only confuse
function dropCopies(dir) {
  for (const n of fs.readdirSync(dir)) if (/^(stav|data)[-_ (].*\.(json|db)$/i.test(n) && !n.includes('.tmp-')) try { fs.unlinkSync(path.join(dir, n)); } catch (_) {}
}
// the other computers that use the folder, and whether the app is open there right now
function devices(dir, meId, now = Date.now()) {
  const d = path.join(dir, 'pocitace'); if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter(f => f.endsWith('.json')).map(f => readJson(path.join(d, f))).filter(x => x && x.id && x.id !== meId)
    .map(x => ({ ...x, online: !!x.open && now - Date.parse(x.at || 0) < ONLINE_MS }));
}

module.exports = { readRemote, dropCopies, baseFolder, SUBDIR, FILE_DIRS, QUIET, LOCAL_SETTINGS, tableOf, counts, decide, stripLocal, localPart, putLocalPart, mirror, devices, hashFile, readJson, writeAtomic, copyAtomic };
