// Milda Stock Manager – Electron main process: window, tray, database, backups, updates.
'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, Notification, Tray, Menu, nativeImage, protocol, net, safeStorage, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { Db } = require('./lib/db');
const svc = require('./lib/service');
const fx = require('./lib/fx');
const C = require('./lib/calc');
// ordinary Chrome on Windows; real Chrome sends only the major version (Chrome/130.0.0.0)
const CHROME_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome.split('.')[0]}.0.0.0 Safari/537.36`;
const xlsx = require('./lib/xlsx');
const importer = require('./lib/importer');
const catalog = require('./lib/catalog');
const stockx = require('./lib/stockx');

const APP_NAME = 'Milda Stock Manager';
protocol.registerSchemesAsPrivileged([{ scheme: 'ssm', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.commandLine.appendSwitch('lang', 'cs');
app.setAppUserModelId('cz.sneakerstock.management');

// a second start (double click on the shortcut while the app runs in the tray) just shows the window
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => showWindow());

let win = null, tray = null, db = null, quitting = false, updateState = { state: 'idle' };
const dataDir = () => app.getPath('userData');
const sub = (name) => { const d = path.join(dataDir(), name); fs.mkdirSync(d, { recursive: true }); return d; };
const imgDir = () => sub('obrazky'), attDir = () => sub('prilohy'), backupDir = () => sub('zalohy');
const icon = () => path.join(__dirname, 'build', 'icon.png');

// ---- errors go to error.log instead of popping up ----
function logError(where, e) {
  const line = `[${new Date().toISOString()}] ${where}: ${e && e.stack || e}\n`;
  try { const f = path.join(dataDir(), 'error.log'); fs.appendFileSync(f, line); if (fs.statSync(f).size > 400000) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').slice(-200000)); } catch (_) {}
}
process.on('uncaughtException', (e) => logError('uncaught', e));
process.on('unhandledRejection', (e) => logError('promise', e));
const send = (ch, payload) => { try { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); } catch (_) {} };

// ---- window and tray ----
function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1080, minHeight: 680, backgroundColor: '#120f2b', show: false, autoHideMenuBar: true, title: APP_NAME, icon: icon(),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win.show(); });
  // sitting down at the computer: look for the other computer's changes right away
  win.on('focus', () => { if (Date.now() - syLastRun > 15000) syncNow().catch(() => {}); });
  // closing the window keeps the app in the tray (so reminders still arrive), unless turned off in Settings
  win.on('close', (e) => {
    if (quitting || !settings().background) return;
    e.preventDefault(); win.hide(); ensureTray();
    // the first time, say where the app went
    if (!settings().trayHintShown) { svc.setSettings(db, { trayHintShown: true }); notify(APP_NAME + ' běží dál', 'Najdeš ji v liště vpravo dole u hodin. Ukončit ji jde přes pravé tlačítko na ikoně.'); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}
function showWindow(nav) {
  if (!win || win.isDestroyed()) createWindow();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus(); if (nav) send('nav', nav);
}
function ensureTray() {
  if (tray) return;
  tray = new Tray(nativeImage.createFromPath(icon()).resize({ width: 16, height: 16 })); tray.setToolTip(APP_NAME);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Otevřít ${APP_NAME}`, click: () => showWindow() }, { label: 'Sklad', click: () => showWindow({ page: 'stock' }) }, { label: 'Vratky', click: () => showWindow({ page: 'returns' }) },
    { type: 'separator' }, { label: 'Ukončit', click: () => { quitting = true; app.quit(); } }]));
  tray.on('click', () => showWindow());
}
function notify(title, body, nav) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: icon() }); n.on('click', () => showWindow(nav)); n.show();
}
const settings = () => { try { return svc.getSettings(db); } catch (_) { return { background: true }; } };
function applyLogin() { try { app.setLoginItemSettings({ openAtLogin: !!settings().openAtLogin, args: ['--hidden'] }); } catch (e) { logError('login', e); } }

// ---- database and backups ----
function openDb() { db = new Db(path.join(dataDir(), 'data.db')); svc._seed(db); db.onWrite = (sql) => { if (!syQuiet && SY.counts(sql)) syncTouched(); }; }
const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; };
function backup(kind = 'auto') {
  const f = path.join(backupDir(), `${kind}_${stamp()}.db`); if (fs.existsSync(f)) fs.unlinkSync(f);
  db.backupTo(f);
  // keep the last 14 automatic backups (and the last 5 of the other kinds)
  for (const [k, keep] of [['auto', 14], ['aktualizace', 5], ['pred-obnovou', 5], ['pred-synchronizaci', 10], ['konflikt-tento-pocitac', 5]]) {
    const list = fs.readdirSync(backupDir()).filter(x => x.startsWith(k + '_') && x.endsWith('.db')).sort();
    for (const old of list.slice(0, Math.max(0, list.length - keep))) try { fs.unlinkSync(path.join(backupDir(), old)); } catch (_) {}
  }
  return f;
}
function listBackups() {
  return fs.readdirSync(backupDir()).filter(x => x.endsWith('.db')).map(name => { const st = fs.statSync(path.join(backupDir(), name)); return { name, size: st.size, at: st.mtime.toISOString() }; }).sort((a, b) => b.at.localeCompare(a.at));
}
function dailyBackup() {
  try {
    if (!settings().autoBackup) return;
    const today = C.isoDay(); if (listBackups().some(b => b.name.startsWith('auto_' + today))) return;
    backup('auto');
  } catch (e) { logError('backup', e); }
}
// a copy right after an update, so a new version can never cost data
function backupAfterUpdate() {
  try {
    const last = settings().lastVersion; const v = app.getVersion();
    if (last && last !== v) { backup('aktualizace'); svc.addLog(db, 'aplikace', `Aktualizováno z verze ${last} na ${v}, záloha uložena`); }
    if (last !== v) svc.setSettings(db, { lastVersion: v });
  } catch (e) { logError('backup-update', e); }
}
function restoreFrom(file) {
  const test = new Db(file); try { test.get('SELECT COUNT(*) AS n FROM products'); } finally { test.close(); }
  backup('pred-obnovou');
  const target = path.join(dataDir(), 'data.db');
  db.close(); db = null;
  for (const ext of ['-wal', '-shm']) try { fs.unlinkSync(target + ext); } catch (_) {}
  fs.copyFileSync(file, target);
  openDb(); svc.addLog(db, 'zaloha', `Obnoveno ze zálohy ${path.basename(file)}`);
  syncTouched(); // a restored backup goes to the other computer too
}


// ---- synchronisation with the other computer through a shared folder (lib/sync.js) ----
const SY = require('./lib/sync');
const { MIGRATIONS } = require('./lib/db');
const syncFile = () => path.join(dataDir(), 'synchronizace.json');
let syLastRun = 0;
let syQuiet = 0; // > 0 while an automatic job writes data the other computer fetches by itself (Trading 212)
let sy = null, syBusy = false, syTimer = null, syPushTimer = null, syStatus = { state: 'off' };
function syMeta() {
  if (!sy) {
    sy = SY.readJson(syncFile()) || {}; if (!sy.id) { sy.id = require('crypto').randomUUID(); sy.name = require('os').hostname(); syMetaSave(); }
    // a folder picked one level too deep (the app's own sync folder) is fixed, so both computers end up in the same place
    const fixed = sy.folder ? SY.baseFolder(sy.folder) : sy.folder;
    if (fixed !== sy.folder) { sy.folder = fixed; sy.baseHash = null; sy.unconfirmed = false; syMetaSave(); }
  }
  return sy;
}
function syMetaSave() { try { SY.writeAtomic(syncFile(), JSON.stringify(sy, null, 1)); } catch (e) { logError('sync-meta', e); } }
const syDir = () => { const m = syMeta(); return m.folder ? path.join(m.folder, SY.SUBDIR) : null; };
function syncTouched() { const m = syMeta(); if (!m.folder || !m.enabled) return; if (!m.dirty) { m.dirty = true; syMetaSave(); } clearTimeout(syPushTimer); syPushTimer = setTimeout(() => syncNow().catch(() => {}), 5000); }
function syInfo() {
  const m = syMeta(), dir = syDir();
  let others = []; try { others = dir ? SY.devices(dir, m.id) : []; } catch (_) {}
  return { enabled: !!m.enabled, folder: m.folder || '', dir: dir || '', name: m.name, dirty: !!m.dirty, lastAt: m.lastAt || null, lastWhat: m.lastWhat || '', log: m.log || [], ...syStatus, others };
}
function syLog(text) { const m = syMeta(); m.log = [{ at: new Date().toISOString(), text }, ...(m.log || [])].slice(0, 30); syMetaSave(); }
function syEmit() { send('sync:status', syInfo()); }
function syHeartbeat(open = true) {
  const dir = syDir(); if (!dir || !syMeta().enabled) return;
  try { const d = path.join(dir, 'pocitace'); fs.mkdirSync(d, { recursive: true }); SY.writeAtomic(path.join(d, syMeta().id + '.json'), JSON.stringify({ id: syMeta().id, name: syMeta().name, open, at: new Date().toISOString(), version: app.getVersion() })); } catch (_) {}
}
// sends this computer's data to the folder
async function syPush(dir) {
  const m = syMeta(); const tmp = path.join(app.getPath('temp'), `milda-sync-${process.pid}.db`); try { fs.unlinkSync(tmp); } catch (_) {}
  db.backupTo(tmp); const t = new Db(tmp); try { SY.stripLocal(t); } finally { t.close(); }
  for (const ext of ['-wal', '-shm']) try { fs.unlinkSync(tmp + ext); } catch (_) {}
  const hash = await SY.hashFile(tmp);
  for (const k of SY.FILE_DIRS) await SY.mirror(sub(k), path.join(dir, k));
  SY.copyAtomic(tmp, path.join(dir, 'data.db')); try { fs.unlinkSync(tmp); } catch (_) {}
  const prev = SY.readJson(path.join(dir, 'stav.json')) || {}; const rev = (prev.rev || 0) + 1;
  SY.writeAtomic(path.join(dir, 'stav.json'), JSON.stringify({ rev, hash, at: new Date().toISOString(), device: m.id, deviceName: m.name, version: app.getVersion(), schema: MIGRATIONS.length }, null, 1));
  Object.assign(m, { baseHash: hash, pushedRev: rev, dirty: false, unconfirmed: true, lastAt: new Date().toISOString(), lastWhat: 'Odesláno do složky' }); syMetaSave(); syLog(`Odesláno do složky (verze dat ${rev})`);
}
// takes the other computer's data from the folder (this computer's keys and preferences stay)
async function syPull(dir, remote, why = 'pred-synchronizaci') {
  const src = path.join(dir, 'data.db');
  if (!fs.existsSync(src) || await SY.hashFile(src) !== remote.hash) { syLog('Čekám, až cloud dokopíruje data z druhého počítače'); return false; } // the cloud is still copying it, next round
  const tmp = path.join(app.getPath('temp'), `milda-pull-${process.pid}.db`); fs.copyFileSync(src, tmp);
  const t = new Db(tmp); try { t.get('SELECT COUNT(*) AS n FROM products'); } finally { t.close(); }
  for (const k of SY.FILE_DIRS) await SY.mirror(path.join(dir, k), sub(k));
  const keep = SY.localPart(db); backup(why);
  const target = path.join(dataDir(), 'data.db');
  db.close(); db = null;
  for (const ext of ['-wal', '-shm']) try { fs.unlinkSync(target + ext); } catch (_) {}
  fs.copyFileSync(tmp, target); try { fs.unlinkSync(tmp); } catch (_) {}
  openDb(); const w = db.onWrite; db.onWrite = null; try { SY.putLocalPart(db, keep); } finally { db.onWrite = w; }
  const m = syMeta(); Object.assign(m, { baseHash: remote.hash, dirty: false, unconfirmed: false, lastAt: new Date().toISOString(), lastWhat: `Načteno z ${remote.deviceName || 'druhého počítače'}` }); syMetaSave();
  svc.addLog(db, 'aplikace', `Synchronizace: načtena data z ${remote.deviceName || 'druhého počítače'}`); syLog(`Načteno z ${remote.deviceName || 'druhého počítače'} (verze dat ${remote.rev})`);
  send('data:changed', { what: 'all' }); return true;
}
async function syncNow(force) {
  const m = syMeta(), dir = syDir(); if (!dir || !m.enabled || syBusy || !db) return syInfo();
  syBusy = true; syLastRun = Date.now(); clearTimeout(syPushTimer);
  try {
    if (!fs.existsSync(m.folder)) { if (syStatus.state !== 'error') syLog('Složka pro synchronizaci není dostupná'); syStatus = { state: 'error', error: 'Složka pro synchronizaci není dostupná (běží Google Drive / OneDrive?).' }; return syInfo(); }
    fs.mkdirSync(dir, { recursive: true }); syHeartbeat(true);
    const remote = SY.readJson(path.join(dir, 'stav.json'));
    if (remote && m.unconfirmed && remote.hash === m.baseHash) { m.unconfirmed = false; syMetaSave(); }
    const what = force || SY.decide({ meta: m, remote, dirty: m.dirty, schema: MIGRATIONS.length });
    if (what === 'push') { await syPush(dir); syStatus = { state: 'ok' }; }
    else if (what === 'pull') { syStatus = (await syPull(dir, remote)) ? { state: 'ok', pulled: true } : { state: 'waiting' }; }
    else if (what === 'newer-app') syStatus = { state: 'newer-app', other: remote.deviceName, otherVersion: remote.version };
    else if (what === 'first' || what === 'conflict') { if (syStatus.state !== what) syLog(what === 'conflict' ? `Data se změnila tady i na ${remote.deviceName || 'druhém počítači'} – čeká na tvoje rozhodnutí` : `Ve složce jsou data z ${remote.deviceName || 'druhého počítače'} – čeká na tvoje rozhodnutí`); syStatus = { state: what, other: remote.deviceName, otherAt: remote.at }; }
    else syStatus = { state: 'ok' };
  } catch (e) { logError('sync', e); if (syStatus.error !== (e.message || String(e))) syLog('Chyba: ' + (e.message || String(e))); syStatus = { state: 'error', error: e.message || String(e) }; }
  finally { syBusy = false; syEmit(); }
  return syInfo();
}
// the person decides after a clash: 'mine' sends this computer's data, 'theirs' takes the folder's; the losing side is kept as a backup
async function syResolve(which) {
  const m = syMeta(), dir = syDir(); if (!dir) throw new Error('Synchronizace není zapnutá.');
  const remote = SY.readJson(path.join(dir, 'stav.json'));
  if (which === 'mine') {
    if (remote && fs.existsSync(path.join(dir, 'data.db'))) try { fs.copyFileSync(path.join(dir, 'data.db'), path.join(backupDir(), `konflikt-${String(remote.deviceName || 'druhy').replace(/[^\w-]+/g, '_')}_${stamp()}.db`)); } catch (_) {}
    m.baseHash = remote ? remote.hash : m.baseHash; m.unconfirmed = false; m.dirty = true; syMetaSave();
    return syncNow('push');
  }
  if (!remote) throw new Error('Ve složce zatím nejsou žádná data.');
  m.dirty = false; m.unconfirmed = false; syMetaSave(); syBusy = true;
  try { syStatus = (await syPull(dir, remote, 'konflikt-tento-pocitac')) ? { state: 'ok', pulled: true } : { state: 'waiting' }; }
  finally { syBusy = false; syEmit(); }
  return syInfo();
}
async function sySetup({ pick, enabled, name }) {
  const m = syMeta();
  if (pick) { const r = await dialog.showOpenDialog(win, { title: 'Složka pro synchronizaci (např. ve OneDrive)', properties: ['openDirectory', 'createDirectory'] }); if (r.canceled || !r.filePaths[0]) return syInfo(); m.folder = SY.baseFolder(r.filePaths[0]); m.baseHash = null; m.unconfirmed = false; m.dirty = false; m.enabled = true; }
  if (typeof enabled === 'boolean') { if (!enabled) syHeartbeat(false); m.enabled = enabled && !!m.folder; }
  if (name != null) m.name = String(name).trim().slice(0, 40) || m.name;
  syMetaSave(); syStatus = { state: m.enabled ? 'ok' : 'off' };
  if (m.enabled) return syncNow(); syEmit(); return syInfo();
}
function syStart() {
  syncNow().catch(() => {}); syTimer = setInterval(() => syncNow().catch(() => {}), 60000);
  // after sleep (notebook lid) send what waits and fetch what came
  require('electron').powerMonitor.on('resume', () => setTimeout(() => syncNow().catch(() => {}), 8000));
  require('electron').powerMonitor.on('suspend', () => { if (syMeta().dirty) syncNow().catch(() => {}); });
}
let syQuitDone = false;
app.on('before-quit', (e) => {
  const m = syMeta(); if (syQuitDone || !m.enabled || !m.folder) return;
  e.preventDefault(); syQuitDone = true; clearInterval(syTimer);
  const end = () => { syHeartbeat(false); app.quit(); };
  const t = setTimeout(end, 15000);
  (m.dirty ? syncNow() : Promise.resolve()).catch(() => {}).finally(() => { clearTimeout(t); end(); });
});

// ---- customer catalog: a folder or Cloudflare Pages ----
const catOpts = () => ({ ...catalog.DEFAULTS, ...(settings().catalog || {}) });
const cfConf = () => settings().cloudflare || {};
// the API token is kept only encrypted by Windows (never readable in the database)
function cfToken() {
  const enc = cfConf().tokenEnc; if (!enc) return null;
  try { return safeStorage.decryptString(Buffer.from(enc, 'base64')); } catch (_) { return null; }
}
// smaller copies of the product pictures for the web
function catalogFiles() {
  const data = catalog.catalogData(db); const html = catalog.renderCatalog(data, catOpts(), { imgBase: 'img/' });
  const files = catalog.staticFiles(html);
  for (const p of data.products) {
    if (!p.image) continue;
    const img = nativeImage.createFromPath(path.join(imgDir(), path.basename(p.image))); if (img.isEmpty()) continue;
    const s = img.getSize(); const small = s.width > 700 ? img.resize({ width: 700, quality: 'best' }) : img;
    files['img/' + p.image.replace(/\.[^.]+$/, '') + '.jpg'] = small.toJPEG(82);
  }
  // the page asks for the original name; pictures are always JPG
  const fixed = Buffer.from(files['index.html'].toString().replace(/"image":"img\/([^"]+?)\.(png|webp|jpeg|gif)"/g, '"image":"img/$1.jpg"'));
  files['index.html'] = fixed;
  return { files, data };
}
// what the catalog shows, without its date line (a new day alone is no reason to publish again)
const catalogHash = (files) => require('crypto').createHash('sha256').update(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => k + catalog.assetHash(k === 'index.html' ? Buffer.from(v.toString().replace(/Aktualizováno [^<]+/, '')) : v, k)).join('|')).digest('hex');
const CF = require('./lib/cloudflare').client((url, opts) => fetch(url, opts));
async function cfConnect({ accountId, token }) {
  accountId = String(accountId || '').trim(); token = String(token || '').trim() || cfToken();
  if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new Error('Account ID je 32 znaků dlouhý kód (najdeš ho v Cloudflare vpravo na stránce Workers & Pages).');
  if (!token) throw new Error('Vlož API token.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows teď neumí token bezpečně uložit, zkus to po restartu aplikace.');
  const conf = cfConf(); const project = conf.accountId === accountId && conf.project ? conf.project : catalog.projectName();
  const url = await CF.ensureProject(accountId, token, project);
  svc.setSettings(db, { cloudflare: { ...conf, accountId, project, url, tokenEnc: safeStorage.encryptString(token).toString('base64') } });
  svc.addLog(db, 'katalog', `Katalog připojen ke Cloudflare (${project})`);
  return catStatus();
}
let publishing = null;
async function cfPublish({ quiet = false } = {}) {
  if (publishing) return publishing;
  publishing = (async () => {
    const conf = cfConf(); const token = cfToken(); if (!conf.accountId || !conf.project || !token) throw new Error('Katalog ještě není připojený ke Cloudflare.');
    const { files, data } = catalogFiles();
    const dep = await CF.deploy(conf.accountId, token, conf.project, files);
    svc.setSettings(db, { cloudflare: { ...cfConf(), lastPublished: new Date().toISOString(), lastHash: catalogHash(files), lastCount: data.products.length, lastDeployment: dep.url } });
    svc.addLog(db, 'katalog', `Katalog zveřejněn: ${data.products.length} modelů, ${data.pieces} ks (nahráno ${dep.uploaded} nových souborů)`);
    if (!quiet) send('data:changed', { what: 'catalog' });
    return catStatus();
  })();
  try { return await publishing; } finally { publishing = null; }
}
function catStatus() {
  const c = cfConf(); const data = catalog.catalogData(db);
  return { products: data.products.length, pieces: data.pieces, noImage: data.products.filter(p => !p.image).length, opts: catOpts(),
    cf: { connected: !!(c.accountId && c.project && c.tokenEnc), accountId: c.accountId || '', project: c.project || '', url: c.url || '', lastPublished: c.lastPublished || null, lastCount: c.lastCount || 0, auto: c.auto !== false } };
}
// hourly: publish again when the stock changed (only if switched on)
async function catalogTick() {
  try {
    const c = cfConf(); if (!(c.accountId && c.project && c.tokenEnc) || c.auto === false) return;
    if (catalogHash(catalogFiles().files) === c.lastHash) return;
    await cfPublish({ quiet: true });
  } catch (e) { logError('catalog', e); }
}

// ---- sales platforms: the seller account in the app's own window (the person signs in, the app keeps only the session) ----
const capture = require('./lib/pagecapture');
// a platform's whole session (page, its frames and background workers) speaks as one ordinary Chrome on Windows,
// so security checks such as Cloudflare's do not loop over a mismatch
const prepared = new Set();
function prepPlatformSession(id) {
  const ses = session.fromPartition(platPartition(id)); if (prepared.has(id)) return ses; prepared.add(id);
  ses.setUserAgent(CHROME_UA, 'cs-CZ,cs,en-US,en');
  ses.webRequest.onBeforeSendHeaders((d, cb) => { const h = d.requestHeaders; for (const k of Object.keys(h)) if (k.toLowerCase() === 'user-agent') h[k] = CHROME_UA; cb({ requestHeaders: h }); });
  return ses;
}
// a check stuck in a loop: forget only the security check's cookies and the cache (the sign-in stays), then try again
async function resetCheck(id, w) {
  const ses = prepPlatformSession(id);
  for (const c of await ses.cookies.get({})) if (/^(cf_|__cf|_cfuvid|cf_clearance)/.test(c.name)) { const url = `http${c.secure ? 's' : ''}://${String(c.domain).replace(/^\./, '')}${c.path || '/'}`; await ses.cookies.remove(url, c.name).catch(() => {}); }
  await ses.clearCache();
  if (w && !w.isDestroyed()) w.webContents.reloadIgnoringCache();
}
const platWins = new Map();
const platPartition = (id) => 'persist:plat-' + id;
const platOf = (id) => { const c = svc.listChannels(db, { all: true }).find(x => x.id === Number(id) && x.kind === 'platform'); if (!c) throw new Error('Platforma neexistuje.'); return c; };
async function captureLayout(w, plat) {
  const r = await w.webContents.executeJavaScript(capture.CAPTURE_JS, true);
  const dir = path.join(app.getPath('documents'), 'Milda platformy'); fs.mkdirSync(dir, { recursive: true });
  const d = new Date(); const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}-${String(d.getMinutes()).padStart(2, '0')}-${String(d.getSeconds()).padStart(2, '0')}`;
  const safe = plat.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  const file = path.join(dir, `${safe}_${stamp}.txt`);
  fs.writeFileSync(file, `Milda Stock Manager ${app.getVersion()} · stavba stránky platformy ${plat.name}\nAdresa: ${r.url}\nNázev: ${r.title}\nPrvků: ${r.count}\n(hodnoty polí a hesla se neukládají, e-maily a telefony jsou zamaskované)\n\n${r.lines}\n`);
  svc.addLog(db, 'sklad', `Uložena stavba stránky ${plat.name}: ${path.basename(file)}`);
  return file;
}
// the API description (Swagger / OpenAPI) a platform shows to signed-in sellers: saved as a file to send for wiring the API up
const SPEC_JS = `(async () => {
  try { if (window.ui && ui.specSelectors && ui.specSelectors.specStr) { const t = ui.specSelectors.specStr(); if (t && t.length > 50) return { text: t, from: 'swagger-ui' }; } } catch (_) {}
  const cand = [];
  try { if (window.ui && ui.getConfigs) { const c = ui.getConfigs(); if (c.url) cand.push(c.url); (c.urls || []).forEach(u => cand.push(u.url)); } } catch (_) {}
  document.querySelectorAll('a[href]').forEach(a => { if (/\\.(json|ya?ml)(\\?|$)|openapi|swagger/i.test(a.getAttribute('href'))) cand.push(a.href); });
  for (const u of [...new Set(cand)]) { try { const r = await fetch(u, { credentials: 'include' }); if (r.ok) { const t = await r.text(); if (/openapi|swagger|"paths"|paths:/.test(t)) return { text: t, from: u }; } } catch (_) {} }
  const pre = document.querySelector('pre'); if (pre && /"paths"|openapi/.test(pre.innerText)) return { text: pre.innerText, from: location.href };
  return null;
})()`;
async function saveApiSpec(w, plat) {
  const r = await w.webContents.executeJavaScript(SPEC_JS, true).catch(() => null);
  if (!r) return null;
  const dir = path.join(app.getPath('documents'), 'Milda platformy'); fs.mkdirSync(dir, { recursive: true });
  // a key typed into the docs' "Authorize" box is not part of the description; long key-like strings are blanked anyway
  const text = r.text.replace(/\b[a-z]{2,6}_[A-Za-z0-9_\-]{16,}/g, '[klíč]');
  const ext = /^\s*[{[]/.test(text) ? 'json' : 'yaml';
  const file = path.join(dir, `${plat.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}_API.${ext}`);
  fs.writeFileSync(file, text); svc.addLog(db, 'sklad', `Uložena dokumentace API ${plat.name}: ${path.basename(file)}`);
  return file;
}
function platWindow(id) { const w = platWins.get(Number(id)); return w && !w.isDestroyed() ? w : null; }
function openPlatform(id, url, { quiet = false } = {}) {
  const plat = platOf(id);
  const old = platWindow(plat.id); if (old) { if (url) old.loadURL(url).catch(() => {}); if (quiet) { if (!old.isVisible()) old.showInactive(); } else { old.show(); old.focus(); } return old; }
  prepPlatformSession(plat.id);
  const w = new BrowserWindow({ width: 1280, height: 900, title: plat.name, icon: path.join(__dirname, 'build', 'icon.png'), show: !quiet,
    webPreferences: { partition: platPartition(plat.id), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
  if (quiet) w.once('ready-to-show', () => w.showInactive());
  w.webContents.setUserAgent(CHROME_UA);
  // sign-in pop-ups (Google, Apple…) stay in the same session
  w.webContents.setWindowOpenHandler(() => ({ action: 'allow', overrideBrowserWindowOptions: { width: 600, height: 750, webPreferences: { partition: platPartition(plat.id), contextIsolation: true, sandbox: true } } }));
  const save = async () => { try { const f = await captureLayout(w, plat); shell.showItemInFolder(f);
    dialog.showMessageBox(w, { type: 'info', title: 'Uloženo', message: 'Stavba stránky je uložená.', detail: `${path.basename(f)}\n\nSoubor je v Dokumentech ve složce „Milda platformy“. Než ho pošleš, můžeš si ho otevřít v Poznámkovém bloku a zkontrolovat.` }); }
    catch (e) { dialog.showErrorBox('Nepovedlo se', String(e.message || e)); } };
  w.setMenu(Menu.buildFromTemplate([
    { label: '◀ Zpět', click: () => w.webContents.canGoBack() && w.webContents.goBack() },
    { label: '⟳ Obnovit', click: () => w.webContents.reload() },
    { label: '⌂ Domů', click: () => w.loadURL(plat.url) },
    { label: '💾 Uložit stavbu stránky (pro napojení)', click: save },
    { label: '📄 Uložit dokumentaci API (otevři nejdřív stránku s dokumentací)', click: async () => {
      const file = await saveApiSpec(w, plat);
      if (!file) return dialog.showMessageBox(w, { type: 'warning', title: 'Nenašel jsem dokumentaci', message: 'Na téhle stránce jsem dokumentaci API nenašel.', detail: 'Otevři v tomhle okně stránku s dokumentací API (Swagger), počkej, až se načte, a zkus to znovu.' });
      const b = await dialog.showMessageBox(w, { type: 'info', title: 'Uloženo', message: 'Dokumentace API je uložená.', detail: file + '\n\nPošli mi ten soubor. Neobsahuje tvůj klíč ani heslo.', buttons: ['Otevřít složku', 'OK'] });
      if (b.response === 0) shell.showItemInFolder(file);
    } },
    { label: '📌 Tady se zakládá nový inzerát', click: () => { const u = w.webContents.getURL(); const conf = svc.getSettings(db).platformSell || {};
      svc.setSettings(db, { platformSell: { ...conf, [plat.id]: u } }); svc.addLog(db, 'sklad', `${plat.name}: stránka pro nový inzerát ${u}`);
      dialog.showMessageBox(w, { type: 'info', title: 'Uloženo', message: 'Tuhle stránku bude aplikace používat při kontrole SKU.', detail: u }); send('data:changed', { what: 'platforms' }); } },
    { label: '🎯 Nový inzerát se otevírá tlačítkem', submenu: [
      { label: '1. Začít: ukážu tlačítko', click: async () => {
        w.__pickUrl = w.webContents.getURL(); await w.webContents.executeJavaScript(PL.PICK_START_JS, true).catch(() => {});
        dialog.showMessageBox(w, { type: 'info', title: 'Ukaž tlačítko', message: 'Teď klikni na tlačítko, které otevírá přidání nového inzerátu.', detail: 'Třeba malé okénko vpravo dole nebo zelený obdélník vlevo nahoře. Když se formulář otevírá na víc kliknutí, klikni postupně na všechna. Až uvidíš pole pro hledání produktu, dej v menu 🎯 → 2. Hotovo.' });
      } },
      { label: '2. Hotovo, formulář je otevřený', click: async () => {
        const clicks = (await w.webContents.executeJavaScript(PL.PICK_READ_JS, true).catch(() => [])).filter(c => c.selector).slice(0, 5);
        if (!w.__pickUrl || !clicks.length) return dialog.showMessageBox(w, { type: 'warning', title: 'Nic nezaznamenáno', message: 'Nejdřív dej 🎯 → 1. Začít a pak klikni na tlačítko na stránce.' });
        const conf = svc.getSettings(db).platformSell || {};
        svc.setSettings(db, { platformSell: { ...conf, [plat.id]: { url: w.__pickUrl, clicks } } }); svc.addLog(db, 'sklad', `${plat.name}: naučeno otevření nového inzerátu (${clicks.length} kliknutí)`);
        w.__pickUrl = null; send('data:changed', { what: 'platforms' });
        dialog.showMessageBox(w, { type: 'info', title: 'Uloženo', message: `Zapamatováno ${clicks.length === 1 ? '1 kliknutí' : clicks.length + ' kliknutí'}.`, detail: clicks.map((c, i) => `${i + 1}. ${c.text || c.aria || c.selector}`).join('\n') + '\n\nPři kontrole SKU je aplikace zopakuje a pak napíše SKU do hledání.' });
      } },
    ] },
    { label: '🛡 Zaseknuté ověření? Zkusit znovu', click: () => resetCheck(plat.id, w) },
  ]));
  w.on('closed', () => { platWins.delete(plat.id); send('data:changed', { what: 'platforms' }); });
  platWins.set(plat.id, w); w.loadURL(url || plat.url).catch(() => {});
  return w;
}
// ---- reading "my listings" of a platform in a hidden window of its session ----
const PL = require('./lib/platforms');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const syncing = new Map();
async function readUntil(w, def, ms = 45000) {
  const end = Date.now() + ms; let last = null, emptySince = 0, loginSince = 0;
  while (Date.now() < end) {
    if (w.isDestroyed()) throw new Error('Okno platformy se zavřelo.');
    try { last = await w.webContents.executeJavaScript(PL.script(def.read), true); } catch (_) { last = null; }
    // a sign-in form must stay for a while (pages can flash one while they load)
    if (last && last.login) { loginSince = loginSince || Date.now(); if (Date.now() - loginSince > 5000) throw new Error('Nejsi přihlášený. Přihlas se v okně platformy a zkus to znovu.'); } else loginSince = 0;
    if (last && last.ready && last.rows.length) return last;
    // an empty list only counts once it stays empty (tables that load their rows later show an empty table first)
    if (last && last.ready) { emptySince = emptySince || Date.now(); if (Date.now() - emptySince > 7000) return last; } else emptySince = 0;
    await wait(700);
  }
  const title = w.isDestroyed() ? '' : w.webContents.getTitle();
  if (/just a moment|moment|attention|cloudflare|ověř/i.test(title)) throw new Error('Platforma chce ověření. Otevři ji tlačítkem Otevřít, nech ověření projít a zkus to znovu.');
  throw new Error('Stránku s inzeráty se nepodařilo přečíst. Zkontroluj, že jsi přihlášený.');
}
// the platform's own window (the one the person signs in with): security checks pass there as they do for the person
async function loadIn(w, url) {
  await new Promise((resolve) => { const done = () => { clearTimeout(t); resolve(); }; const t = setTimeout(done, 30000); w.webContents.once('did-stop-loading', done); w.loadURL(url).catch(() => {}); });
}
async function readPlatform(plat, def, progress) {
  const w = openPlatform(plat.id, null, { quiet: true });
  const rows = []; const seen = new Set();
  const take = (list) => { let n = 0; for (const r of list) { const k = r.id ? 'id:' + r.id : null; if (k && seen.has(k)) continue; if (k) seen.add(k); rows.push(r); n++; } return n; };
  try {
    w.setTitle(`${plat.name} · načítám inzeráty…`);
    await loadIn(w, def.url);
    let page = await readUntil(w, def);
    if (def.paging === 'scroll') {
      let stable = 0, count = -1;
      for (let i = 0; i < 120 && stable < 4; i++) {
        await w.webContents.executeJavaScript('window.scrollTo(0, document.body.scrollHeight); true', true).catch(() => {});
        await wait(900); page = await readUntil(w, def, 10000);
        if (page.rows.length === count) stable++; else { stable = 0; count = page.rows.length; progress(count); }
      }
      take(page.rows);
    } else {
      take(page.rows); progress(rows.length);
      for (let p = 1; p < 80; p++) {
        if (def.paging === 'link') {
          const next = await w.webContents.executeJavaScript(PL.script(def.next), true).catch(() => null); if (!next) break;
          await loadIn(w, next); page = await readUntil(w, def);
        } else if (def.paging === 'click') {
          const sig = JSON.stringify(page.rows.slice(0, 3).map(r => [r.id, r.name, r.size]));
          const moved = await w.webContents.executeJavaScript(PL.script(def.next), true).catch(() => false); if (!moved) break;
          let changed = false;
          for (let t = 0; t < 40; t++) { await wait(500); const q = await readUntil(w, def, 10000); if (JSON.stringify(q.rows.slice(0, 3).map(r => [r.id, r.name, r.size])) !== sig) { page = q; changed = true; break; } }
          if (!changed) break;
          await wait(400); page = await readUntil(w, def, 10000);
        } else break;
        if (!take(page.rows)) break;
        progress(rows.length);
      }
    }
    return rows;
  } catch (e) {
    // keep a picture of the page that failed, so the reading can be fixed
    let file = null; try { if (!w.isDestroyed()) file = await captureLayout(w, { name: plat.name + ' chyba' }); } catch (_) {}
    const err = new Error(`${e.message}${file ? ` Stavba stránky je uložená ve složce Milda platformy (${path.basename(file)}), pošli mi ji.` : ''}`); throw err;
  } finally { if (!w.isDestroyed()) w.setTitle(plat.name); }
}
// ---- platforms with an API (NordicSneakers): everything goes through the API instead of the window ----
const NS = require('./lib/nordicapi');
const isNordic = (c) => /nordic/i.test((c.name || '') + ' ' + (c.url || ''));
function apiFor(c) {
  if (!isNordic(c)) return null; const key = platformApiKey(c.id); if (!key) return null;
  const conf = (svc.getSettings(db).platformApi || {})[c.id] || {};
  return NS.client(key, { base: conf.base && /^https:\/\//.test(conf.base) ? conf.base : NS.BASE, fetchFn: (u, o) => net.fetch(u, o) });
}
async function syncViaApi(plat, api, progress) {
  const listings = await api.listings(); progress(listings.length);
  const report = svc.applyPlatformSync(db, plat.id, listings.map(NS.rowOf));
  // new sales: orders waiting to be shipped, and consignment sales
  const orders = [...await api.orders({ group: 'unshipped' }), ...await api.orders({ consigned: true, pages: 1 })];
  const rows = orders.filter(o => o.item && o.status !== 'Cancelled').map(o => ({ ref: o.reference_id, status: o.status, sold_at: o.sold_at, listing_id: o.item.id, sku: o.item.sku, name: o.item.name, size: o.item.size,
    payout: o.item.payout_amount ? o.item.payout_amount.amount : null, currency: o.item.payout_amount ? o.item.payout_amount.currency : 'EUR', consigned: !!o.item.is_consigned })).filter(o => o.payout != null);
  return svc.storePlatformOrders(db, plat.id, rows, { via: 'api' }) || report;
}
async function syncPlatform(id) {
  const plat = platOf(id); const def = PL.defFor(plat);
  const api = apiFor(plat);
  if (api) {
    if (syncing.has(plat.id)) return syncing.get(plat.id);
    const job = (async () => {
      try { return await syncViaApi(plat, api, (n) => send('platform:progress', { id: plat.id, count: n })); }
      catch (e) { svc.applyPlatformSync(db, plat.id, null, { error: e.message || e }); throw e; }
      finally { syncing.delete(plat.id); send('data:changed', { what: 'items' }); }
    })();
    syncing.set(plat.id, job); return job;
  }
  if (!def) throw new Error(`Platformu ${plat.name} zatím neumím číst.`);
  if (def.pending) throw new Error(def.pending);
  if (syncing.has(plat.id)) return syncing.get(plat.id);
  const job = (async () => {
    const progress = (n) => send('platform:progress', { id: plat.id, count: n });
    try { const rows = await readPlatform(plat, def, progress); return svc.applyPlatformSync(db, plat.id, rows); }
    catch (e) { svc.applyPlatformSync(db, plat.id, null, { error: e.message || e }); throw e; }
    finally { syncing.delete(plat.id); send('data:changed', { what: 'items' }); }
  })();
  syncing.set(plat.id, job); return job;
}
// ---- API keys of the platforms: kept encrypted by Windows, never shown again or sent to the window ----
function savePlatformApi(id, { key, base, email }) {
  const plat = platOf(id); key = String(key || '').trim(); const old = (svc.getSettings(db).platformApi || {})[plat.id];
  if (!key && old && old.keyEnc) { const conf = svc.getSettings(db).platformApi || {}; svc.setSettings(db, { platformApi: { ...conf, [plat.id]: { ...old, base: String(base || '').trim(), email: String(email || '').trim() } } }); return platformStatus(); }
  if (!key) throw new Error('Vlož API klíč.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows teď neumí klíč bezpečně uložit, zkus to po restartu aplikace.');
  if (base && !/^https:\/\//i.test(String(base).trim())) throw new Error('Adresa API musí začínat https://');
  const conf = svc.getSettings(db).platformApi || {};
  svc.setSettings(db, { platformApi: { ...conf, [plat.id]: { keyEnc: safeStorage.encryptString(key).toString('base64'), base: String(base || '').trim(), email: String(email || '').trim(), at: new Date().toISOString(), hint: '…' + key.slice(-4) } } });
  svc.addLog(db, 'sklad', `${plat.name}: uložen API klíč`);
  return platformStatus();
}
function removePlatformApi(id) {
  const plat = platOf(id); const conf = { ...(svc.getSettings(db).platformApi || {}) }; delete conf[plat.id];
  svc.setSettings(db, { platformApi: conf }); svc.addLog(db, 'sklad', `${plat.name}: API klíč odebrán`); return platformStatus();
}
function platformApiKey(id) { const c = (svc.getSettings(db).platformApi || {})[id]; if (!c || !c.keyEnc) return null; try { return safeStorage.decryptString(Buffer.from(c.keyEnc, 'base64')); } catch (_) { return null; } }

// ---- SKU check: each SKU in stock typed into the platform's new-listing search; the ones it does not know go on the SKU list ----
const skuJobs = new Map();
function sellFor(c) { const own = (svc.getSettings(db).platformSell || {})[c.id]; if (own) return typeof own === 'string' ? { url: own, clicks: [] } : { url: own.url, clicks: own.clicks || [] }; const d = PL.defFor(c); return d && d.sellUrl ? { url: d.sellUrl, clicks: [] } : null; }
function sellUrlFor(c) { const s = sellFor(c); return s ? s.url : null; }
async function checkOneSku(w, sell, sku, name) {
  await loadIn(w, sell.url); await wait(1500);
  // the form opens from a button (a pop-up in the corner): press the taught buttons in order
  for (const [i, step] of sell.clicks.entries()) {
    let ok = false; for (let t = 0; t < 10 && !ok; t++) { ok = await w.webContents.executeJavaScript(PL.clickJs(step), true).catch(() => false); if (!ok) await wait(600); }
    if (!ok) throw new Error(`Nenašel jsem tlačítko ${i + 1} pro nový inzerát („${step.text || step.aria || step.selector}“). Nauč ho aplikaci znovu.`);
    await wait(1200);
  }
  let input = null;
  for (let t = 0; t < 12 && !(input && input.ok); t++) { input = await w.webContents.executeJavaScript(PL.FIND_INPUT_JS, true).catch(() => null); if (!(input && input.ok)) await wait(700); }
  if (!input || !input.ok) throw new Error('Na stránce pro nový inzerát jsem nenašel vyhledávací pole.');
  const before = await w.webContents.executeJavaScript(PL.PAGE_LINES_JS, true).catch(() => []);
  w.webContents.insertText(sku);
  let res = null;
  for (let t = 0; t < 14; t++) {
    await wait(700);
    if (t === 4) { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); w.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); }
    const after = await w.webContents.executeJavaScript(PL.PAGE_LINES_JS, true).catch(() => null); if (!after) continue;
    res = PL.judgeSku(before, after, sku, name);
    if (res.found) return res;
    if (!res.unsure && t >= 6) return res;
  }
  return res || { found: false, unsure: true };
}
async function checkSkus(id, { all = false } = {}) {
  const plat = platOf(id); const sell = sellFor(plat); const url = sell && sell.url;
  const api = apiFor(plat);
  if (api) {
    if (skuJobs.has(plat.id)) throw new Error('Kontrola už běží.');
    const list = svc.skusToCheck(db, plat.id, { all }); const job = { stop: false, progress: { done: 0, total: list.length, missing: 0 } }; skuJobs.set(plat.id, job);
    try {
      for (const it of list) { if (job.stop) break;
        const units = await api.search(it.sku, 10);
        if (svc.recordSkuCheck(db, plat.id, { ...it, found: NS.knowsSku(units, it.sku) }) === 'missing') job.progress.missing++;
        job.progress.done++; send('sku:progress', { id: plat.id, ...job.progress }); await wait(250);
      }
      svc.addLog(db, 'sklad', `${plat.name}: přes API zkontrolováno ${job.progress.done} SKU, chybí ${job.progress.missing}`);
      return { ...job.progress, stopped: job.stop };
    } finally { skuJobs.delete(plat.id); send('data:changed', { what: 'skus' }); }
  }
  if (!url) throw new Error(`U ${plat.name} zatím nevím, kde se zakládá nový inzerát. Otevři platformu, jdi na stránku pro nový inzerát a v menu okna klikni na „📌 Tady se zakládá nový inzerát“.`);
  if (skuJobs.has(plat.id)) throw new Error('Kontrola už běží.');
  const list = svc.skusToCheck(db, plat.id, { all });
  const job = { stop: false, progress: { done: 0, total: list.length, missing: 0 } }; skuJobs.set(plat.id, job);
  const w = openPlatform(plat.id, null, { quiet: true });
  try {
    for (const it of list) {
      if (job.stop || w.isDestroyed()) break;
      w.setTitle(`${plat.name} · kontrola SKU ${job.progress.done + 1}/${list.length}: ${it.sku}`);
      try { const r = await checkOneSku(w, sell, it.sku, it.name); if (svc.recordSkuCheck(db, plat.id, { ...it, ...r }) === 'missing') job.progress.missing++; }
      catch (e) { if (job.progress.done === 0) { let file = null; try { file = await captureLayout(w, { name: plat.name + ' novy inzerat' }); } catch (_) {} throw new Error(e.message + (file ? ` Stavba stránky je uložená ve složce Milda platformy (${path.basename(file)}), pošli mi ji.` : '')); } }
      job.progress.done++; send('sku:progress', { id: plat.id, ...job.progress });
    }
    svc.addLog(db, 'sklad', `${plat.name}: zkontrolováno ${job.progress.done} SKU, chybí ${job.progress.missing}`);
    return { ...job.progress, stopped: job.stop };
  } finally { skuJobs.delete(plat.id); if (!w.isDestroyed()) { w.setTitle(plat.name); w.loadURL(plat.url).catch(() => {}); } send('data:changed', { what: 'skus' }); }
}
// ---- after a sale: show the listing to take down / open the form for a new one, the person confirms on the platform ----
async function findOnPlatform(id, t) {
  const plat = platOf(id); const def = PL.defFor(plat);
  const w = openPlatform(plat.id, null, { quiet: false });
  await loadIn(w, def ? def.url : plat.url); await wait(1500);
  const look = () => w.webContents.executeJavaScript(PL.findRowJs(t), true).catch(() => ({ found: false }));
  let r = await look();
  for (let p = 0; !r.found && def && p < 60; p++) {
    if (def.paging === 'scroll') { await w.webContents.executeJavaScript('window.scrollTo(0, document.body.scrollHeight); true', true).catch(() => {}); await wait(1200); }
    else if (def.paging === 'link') { const next = await w.webContents.executeJavaScript(PL.script(def.next), true).catch(() => null); if (!next) break; await loadIn(w, next); await wait(800); }
    else if (def.paging === 'click') { const moved = await w.webContents.executeJavaScript(PL.script(def.next), true).catch(() => false); if (!moved) break; await wait(2000); }
    else break;
    r = await look();
  }
  w.focus(); return r;
}
async function prepareListing(id, { sku, name }) {
  const plat = platOf(id); const sell = sellFor(plat);
  if (!sell) { openPlatform(plat.id); return { form: false }; }
  const w = openPlatform(plat.id, null, { quiet: false });
  try { await checkOneSku(w, sell, sku, name); } catch (_) { return { form: true, typed: false }; }
  w.focus(); return { form: true, typed: true };
}
// API actions the person starts with a click in the app
async function apiDelist(taskId) {
  const t = svc.listListingTasks(db, { status: 'all' }).find(x => x.id === taskId); if (!t) throw new Error('Úkol neexistuje.');
  const plat = platOf(t.channel_id); const api = apiFor(plat); if (!api) throw new Error(`${plat.name} nemá uložený API klíč.`);
  let id = t.ext_id;
  if (!id) { const hits = (await api.listings()).filter(l => PL.normSku(l.sku) === PL.normSku(t.sku) && PL.normSize(l.size) === PL.normSize(t.size) && !l.is_consigned);
    if (hits.length !== 1) throw new Error(hits.length ? `Na ${plat.name} je ${hits.length}× ${t.sku} vel. ${t.size}, nevím který stáhnout. Načti inzeráty, nebo ho smaž ručně.` : `Na ${plat.name} jsem inzerát ${t.sku} vel. ${t.size} nenašel. Možná už je stažený.`);
    id = hits[0].id; }
  const r = await api.remove([id]);
  if (!(r && (r.deleted_ids || []).includes(id))) throw new Error(`${plat.name} inzerát nesmazal (u konsignace to nejde, ty stahuje sklad NordicSneakers).`);
  svc.setListingTask(db, t.id, 'done', 'Staženo přes API'); svc.addLog(db, 'sklad', `${plat.name}: přes API stažen inzerát ${t.name} vel. ${t.size}`);
  send('data:changed', { what: 'items' }); return true;
}
async function apiListInfo(channelId, itemId) {
  const plat = platOf(channelId); const api = apiFor(plat); if (!api) throw new Error(`${plat.name} nemá uložený API klíč.`);
  const it = svc.itemForListing(db, itemId); if (!it) throw new Error('Kus neexistuje.');
  const [me, units] = await Promise.all([api.me().catch(() => null), api.search(it.sku, 5)]);
  const known = NS.knowsSku(units, it.sku); let lowest = null;
  if (known) { const rows = await api.lowestAsks([{ sku: it.sku, size: it.size }]).catch(() => []); const r = (rows || [])[0]; if (r && r.lowest_ask) lowest = r.lowest_ask; }
  const unit = (units || []).find(u => (u.skus || []).some(s => PL.normSku(s) === PL.normSku(it.sku)));
  return { item: it, known, sizeKnown: unit ? (unit.sizes || []).some(z => PL.normSize(z) === PL.normSize(it.size)) : false, lowest, currency: me && NS.CURRENCIES.includes(me.preferred_currency) ? me.preferred_currency : 'EUR', vat: NS.VAT };
}
async function apiList(channelId, { item_id, payout, currency, terms, task_id }) {
  const plat = platOf(channelId); const api = apiFor(plat); if (!api) throw new Error(`${plat.name} nemá uložený API klíč.`);
  const it = svc.itemForListing(db, item_id); if (!it || !['skladem', 'vystaveno'].includes(it.status)) throw new Error('Kus už není skladem.');
  const amount = Number(String(payout).replace(',', '.')); if (!(amount > 0)) throw new Error('Zadej výplatu (kolik ti NordicSneakers pošle).');
  if (!NS.CURRENCIES.includes(currency)) throw new Error('Měna musí být EUR, DKK nebo SEK.');
  const made = await api.create([{ sku: it.sku, size: it.size, payout: amount, currency }], { termsAccepted: !!terms });
  if (!made.length) throw new Error(`${plat.name} inzerát nevytvořil (SKU nebo velikost v katalogu nesedí, nebo je výplata příliš vysoká).`);
  const l = made[0]; svc.markListedVia(db, it.id, plat.id, { id: l.id, price: l.payout_amount ? l.payout_amount.amount : amount, currency: l.payout_amount ? l.payout_amount.currency : currency });
  if (task_id) svc.setListingTask(db, task_id, 'done', 'Vystaveno přes API');
  svc.addLog(db, 'sklad', `${plat.name}: přes API vystaven ${it.name} vel. ${it.size} za ${amount} ${currency} (Margin scheme)`);
  send('data:changed', { what: 'items' }); return { id: l.id };
}
async function apiRecordOrder(channelId, ref, itemId) {
  const r = svc.platformSyncReport(db, channelId); const o = r && r.orders.find(x => x.ref === ref); if (!o) throw new Error('Objednávka už v seznamu není.');
  const rate = o.currency === 'CZK' ? { rate: 1 } : await fx.rateFor(db, svc, o.currency, (o.sold_at || '').slice(0, 10) || new Date().toISOString().slice(0, 10), (u) => net.fetch(u));
  const res = svc.recordPlatformOrder(db, channelId, { ref, item_id: itemId, fx_rate: rate.rate });
  send('data:changed', { what: 'sales' }); return res;
}
async function apiRequestSku(rowId) {
  const row = svc.listPlatformSkus(db).flatMap(c => c.skus).find(x => x.id === rowId); if (!row) throw new Error('Záznam neexistuje.');
  const plat = platOf(row.channel_id); const api = apiFor(plat); if (!api) throw new Error(`${plat.name} nemá uložený API klíč.`);
  await api.requestProduct(row.sku, `Please add ${row.sku}${row.name ? ' (' + row.name + ')' : ''}. Requested from Milda Stock Manager.`);
  svc.setPlatformSku(db, row.id, { status: 'requested', note: 'požádáno přes API' }); send('data:changed', { what: 'skus' }); return true;
}
// ---- investments: prices and history from Yahoo Finance ----
const INV = require('./lib/invest');
const yget = async (url) => { const r = await net.fetch(url, { headers: { 'User-Agent': CHROME_UA, Accept: 'application/json' } }); if (!r.ok) throw new Error(`Yahoo Finance odpověděl chybou ${r.status}.`); return r.json(); };
async function invRefresh() {
  const assets = db.all('SELECT * FROM inv_assets'); const errors = []; let ok = 0;
  for (const a of assets.filter(x => x.symbol)) { try { svc.storePrices(db, a.id, INV.parseChart(await yget(INV.chartUrl(a.symbol)))); ok++; } catch (e) { errors.push(`${a.name} (${a.symbol}): ${e.message}`); } }
  const curs = [...new Set(db.all('SELECT currency FROM inv_assets').map(r => r.currency).filter(c => c && c !== 'CZK'))];
  for (const c of curs) { try { svc.storeFx(db, c, INV.parseChart(await yget(INV.chartUrl(INV.fxSymbol(c))))); } catch (e) { errors.push(`kurz ${c}/CZK: ${e.message}`); } }
  if (t212Auth()) { try { const t = await t212Sync(); ok += t.updated; } catch (e) { errors.push(e.message); } }
  svc.setSettings(db, { invRefreshedAt: new Date().toISOString() });
  return { ok, errors };
}
// one asset's price for a chart range: intraday from Yahoo for short ranges, the stored weekly history otherwise
const RANGES = { '1D': ['1d', '5m'], '1T': ['5d', '30m'], '1M': ['1mo', '1d'], '3M': ['3mo', '1d'], '1R': ['1y', '1d'], 'MAX': ['max', '1wk'] };
async function invChart(id, range) {
  const a = db.get('SELECT * FROM inv_assets WHERE id = ?', id); if (!a) throw new Error('Investice neexistuje.');
  const [r, iv] = RANGES[range] || RANGES['3M'];
  if (a.symbol) { try { const j = await yget(INV.chartUrl(a.symbol, r, iv)); const res = j.chart.result[0]; const close = res.indicators.quote[0].close;
    return { live: true, currency: res.meta.currency || a.currency, points: res.timestamp.map((t, i) => ({ t: t * 1000, value: close[i] })).filter(p => p.value != null) }; } catch (_) { /* offline → stored history */ } }
  const days = { '1D': 1, '1T': 7, '1M': 31, '3M': 92, '1R': 366, 'MAX': 1e5 }[range] || 92; const from = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  return { live: false, currency: a.currency, points: db.all('SELECT date, close FROM inv_prices WHERE asset_id = ? AND date >= ? ORDER BY date', id, from).map(p => ({ t: Date.parse(p.date + 'T12:00:00Z'), value: p.close })) };
}
// ---- Trading 212 (Invest / Stocks ISA): open positions with the broker's average and current price ----
const T212 = 'https://live.trading212.com/api/v0';
function t212Auth() { const c = svc.getSettings(db).t212 || {}; if (!c.keyEnc) return null; try { return 'Basic ' + Buffer.from(safeStorage.decryptString(Buffer.from(c.keyEnc, 'base64')) + ':' + safeStorage.decryptString(Buffer.from(c.secretEnc, 'base64'))).toString('base64'); } catch (_) { return null; } }
function t212Save({ key, secret, remove }) {
  if (remove) { svc.setSettings(db, { t212: {} }); return { connected: false }; }
  key = String(key || '').trim(); secret = String(secret || '').trim(); if (!key || !secret) throw new Error('Vyplň API klíč i API secret z Trading 212.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows teď neumí klíč bezpečně uložit.');
  svc.setSettings(db, { t212: { keyEnc: safeStorage.encryptString(key).toString('base64'), secretEnc: safeStorage.encryptString(secret).toString('base64'), hint: '…' + key.slice(-4), at: new Date().toISOString() } });
  return { connected: true };
}
// GET with the account's rate limits respected: on 429 wait until the limit resets (header x-ratelimit-reset, seconds since epoch)
async function t212Get(pathOrUrl, auth) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const url = pathOrUrl.startsWith('http') ? pathOrUrl : pathOrUrl.startsWith('/api/v0') ? 'https://live.trading212.com' + pathOrUrl : T212 + pathOrUrl;
    const r = await net.fetch(url, { headers: { Authorization: auth, Accept: 'application/json' } });
    if (r.status === 429) { const reset = Number(r.headers.get('x-ratelimit-reset')); const ms = reset ? Math.max(1000, reset * 1000 - Date.now() + 300) : 5000 * (attempt + 1); await wait(Math.min(ms, 65000)); continue; }
    if (r.status === 401) throw new Error('Trading 212 odmítl API klíč. Zkontroluj klíč a secret.');
    if (r.status === 403) throw new Error('API klíč Trading 212 nemá potřebné oprávnění. Při vytváření klíče povol čtení účtu, portfolia a historie (obchodování nepovoluj).');
    if (!r.ok) throw new Error(`Trading 212 odpověděl chybou ${r.status}.`);
    return r.json();
  }
  throw new Error('Trading 212: moc požadavků, zkus to za chvíli.');
}
// pages of a history list, newest first; stops at the first item already in the app unless full
async function t212Pages(path, auth, { known, full, max = 60, progress }) {
  const out = []; let next = path;
  for (let p = 0; next && p < max; p++) {
    const d = await t212Get(next, auth); const items = (d && d.items) || []; let stop = false;
    for (const it of items) { if (!full && known(it)) { stop = true; break; } out.push(it); }
    if (progress) progress(out.length);
    if (stop || !d.nextPagePath) break; next = d.nextPagePath;
  }
  return out;
}
let t212Running = null;
async function t212Sync(o = {}) { syQuiet++; try { return await t212SyncRun(o); } finally { syQuiet--; } }
async function t212SyncRun({ full = false } = {}) {
  if (t212Running) return t212Running;
  const job = (async () => {
    const auth = t212Auth(); if (!auth) throw new Error('Nejdřív propoj Trading 212 (API klíč a secret).');
    const fxFor = (cur, date) => svc.cachedRate(db, cur, date) || (db.get('SELECT rate FROM fx_rates WHERE currency = ? AND date <= ? ORDER BY date DESC LIMIT 1', cur, date) || db.get('SELECT close AS rate FROM inv_fx WHERE currency = ? AND date <= ? ORDER BY date DESC LIMIT 1', cur, date) || {}).rate || null;
    const progress = (what, n) => send('invest:progress', { what, n });
    // account summary
    const sum = await t212Get('/equity/account/summary', auth);
    svc.setSettings(db, { t212Summary: { currency: sum.currency, total: sum.totalValue, cash: sum.cash && sum.cash.availableToTrade, inPies: sum.cash && sum.cash.inPies, value: sum.investments && sum.investments.currentValue, cost: sum.investments && sum.investments.totalCost, unrealized: sum.investments && sum.investments.unrealizedProfitLoss, realized: sum.investments && sum.investments.realizedProfitLoss, at: new Date().toISOString() } });
    // trades: filled orders → purchases and sales
    const first = !db.get('SELECT 1 FROM inv_tx WHERE ext_ref IS NOT NULL LIMIT 1');
    const orders = await t212Pages('/equity/history/orders?limit=50', auth, { full: full || first, known: (it) => it.fill && it.fill.id != null && svc.knownFill(db, 't212:' + it.fill.id), progress: (n) => progress('orders', n) });
    const fills = orders.map(INV.t212Fill).filter(Boolean);
    const tr = svc.storeT212Fills(db, fills.reverse(), { fxFor });
    // dividends
    let div = 0; try { const ds = await t212Pages('/equity/history/dividends?limit=50', auth, { full: full || first, known: (it) => svc.knownDividend(db, it.reference), progress: (n) => progress('dividends', n) });
      div = svc.storeT212Dividends(db, ds.map(d => ({ ref: d.reference, ticker: d.ticker, name: d.instrument && d.instrument.name, paidOn: String(d.paidOn).slice(0, 10), amount: d.amount, currency: d.currency || sum.currency, amountEur: d.amountInEuro, type: d.type }))); } catch (_) { /* dividends are optional */ }
    // open positions: broker's quantity, average and current price
    const list = await t212Get('/equity/positions', auth);
    const positions = (Array.isArray(list) ? list : []).map(INV.t212Position).filter(Boolean);
    const res = svc.storeT212(db, positions, { fxFor });
    // tickers no longer held: drop the broker's position figures
    const held = new Set(positions.map(p => p.ticker)); for (const a of db.all('SELECT id, t212_ticker FROM inv_assets WHERE t212_ticker IS NOT NULL AND t212_at IS NOT NULL')) if (!held.has(a.t212_ticker)) db.run('UPDATE inv_assets SET t212_qty = 0, t212_value = 0, t212_cost = 0 WHERE id = ?', a.id);
    svc.setSettings(db, { t212Sync: new Date().toISOString() });
    svc.addLog(db, 'sklad', `Trading 212: ${positions.length} pozic, ${tr.added} nových obchodů, ${div} dividend`);
    return { ...res, count: positions.length, trades: tr.added, dividends: div, created: res.created + tr.created };
  })();
  t212Running = job; try { return await job; } finally { t212Running = null; }
}
const t212Status = () => { const st = svc.getSettings(db); const c = st.t212 || {}; return { connected: !!c.keyEnc, hint: c.hint || '', lastSync: st.t212Sync || null, summary: c.keyEnc ? st.t212Summary || null : null }; };
async function invSearch(q) { return INV.parseSearch(await yget(INV.searchUrl(q))); }
async function invLookup(symbol) { const p = INV.parseChart(await yget(INV.chartUrl(symbol, '5d', '1d'))); return { currency: p.currency, price: p.price, name: p.name }; }

// ---- shipping labels: Zásilkovna API (password kept encrypted), PDFs in the app's folder ----
const PK = require('./lib/packeta');
const labelsDir = () => { const d = path.join(app.getPath('userData'), 'labels'); fs.mkdirSync(d, { recursive: true }); return d; };
function labelsConf() { const c = svc.getSettings(db).labels || {}; return { packeta: !!c.packetaEnc, hint: c.packetaHint || '', eshop: c.eshop || '', format: c.format || 'A6 on A6', homeCarrierId: c.homeCarrierId || 106, autoOpen: c.autoOpen !== false, dpd: false }; }
function packetaKey() { const c = svc.getSettings(db).labels || {}; if (!c.packetaEnc) return null; try { return safeStorage.decryptString(Buffer.from(c.packetaEnc, 'base64')); } catch (_) { return null; } }
function labelsSave(o) {
  const c = { ...(svc.getSettings(db).labels || {}) };
  if (o.packetaPassword) { if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows teď neumí heslo bezpečně uložit.'); const k = String(o.packetaPassword).trim(); c.packetaEnc = safeStorage.encryptString(k).toString('base64'); c.packetaHint = '…' + k.slice(-4); }
  if (o.removePacketa) { delete c.packetaEnc; delete c.packetaHint; }
  if ('eshop' in o) c.eshop = String(o.eshop || '').trim(); if (PK.FORMATS.includes(o.format)) c.format = o.format;
  if (o.homeCarrierId) c.homeCarrierId = Number(o.homeCarrierId) || 106; if ('autoOpen' in o) c.autoOpen = !!o.autoOpen;
  svc.setSettings(db, { labels: c }); return labelsConf();
}
const packeta = () => { const k = packetaKey(); if (!k) throw new Error('Nejdřív ulož API heslo Zásilkovny (tlačítko Nastavení na stránce Dopravní štítky).'); return PK.client(k, { fetchFn: (u, o) => net.fetch(u, o) }); };
async function labelPdfFile(api, packetId, barcode) { const conf = labelsConf(); const buf = await api.labelPdf(packetId, conf.format); const file = path.join(labelsDir(), `${(barcode || packetId).replace(/[^A-Za-z0-9-]/g, '')}.pdf`); fs.writeFileSync(file, buf); return file; }
async function labelCreate(form) {
  const o = svc.labelInput(form);
  if (o.carrier === 'dpd') throw new Error('DPD zatím napojené není: potřebuju přístup k DPD API a jeho dokumentaci (viz Nastavení štítků).');
  const conf = labelsConf(); const api = packeta();
  if (!o.number) o.number = 'MSM' + Date.now().toString(36).toUpperCase();
  const res = await api.createPacket(PK.attributes(o, { eshop: conf.eshop, homeCarrierId: conf.homeCarrierId }));
  try { res.file = await labelPdfFile(api, res.id, res.barcode); } catch (e) { res.error = `Zásilka je vytvořená, ale štítek se nestáhl: ${e.message}`; }
  const id = svc.saveLabel(db, o, res);
  if (res.file && conf.autoOpen) shell.openPath(res.file);
  send('data:changed', { what: 'sales' }); return { id, barcode: res.barcodeText || res.barcode, error: res.error || null };
}
async function labelRefetch(id) { const l = db.get('SELECT * FROM ship_labels WHERE id = ?', id); if (!l || !l.packet_id) throw new Error('Štítek nemá číslo zásilky.'); const file = await labelPdfFile(packeta(), l.packet_id, l.barcode); svc.setLabelFile(db, id, file); db.run("UPDATE ship_labels SET status = 'created', error = NULL WHERE id = ?", id); shell.openPath(file); return true; }
async function labelCancel(id) { const l = db.get('SELECT * FROM ship_labels WHERE id = ?', id); if (!l || !l.packet_id) throw new Error('Štítek nemá číslo zásilky.'); const k = packetaKey(); if (!k) throw new Error('Chybí API heslo Zásilkovny.');
  const r = await net.fetch(PK.URL, { method: 'POST', headers: { 'Content-Type': 'application/xml; charset=utf-8' }, body: `<cancelPacket>${PK.tag('apiPassword', k)}${PK.tag('packetId', l.packet_id)}</cancelPacket>` }); const out = PK.parse(await r.text());
  if (!out.ok) throw new Error(`Zásilkovna zásilku nezrušila: ${out.error}`); db.run("UPDATE ship_labels SET status = 'cancelled' WHERE id = ?", id); return true; }
// ---- Claude inside the app: the person's own Anthropic API key, kept encrypted; the chat lives in memory for this run ----
const AS = require('./lib/assistant');
let asMessages = [];
function asConf() { const c = svc.getSettings(db).assistant || {}; return { connected: !!c.keyEnc, hint: c.hint || '', model: c.model || AS.MODELS[0][0], models: AS.MODELS }; }
function asKey() { const c = svc.getSettings(db).assistant || {}; if (!c.keyEnc) return null; try { return safeStorage.decryptString(Buffer.from(c.keyEnc, 'base64')); } catch (_) { return null; } }
function asSave({ key, model, remove }) {
  const c = { ...(svc.getSettings(db).assistant || {}) };
  if (remove) { delete c.keyEnc; delete c.hint; }
  if (key) { key = String(key).trim(); if (!/^sk-ant-/.test(key)) throw new Error('Klíč Anthropic začíná sk-ant-. Zkopíruj ho celý z console.anthropic.com.'); if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows teď neumí klíč bezpečně uložit.'); c.keyEnc = safeStorage.encryptString(key).toString('base64'); c.hint = '…' + key.slice(-4); }
  if (model && AS.MODELS.some(m => m[0] === model)) c.model = model;
  svc.setSettings(db, { assistant: c }); return asConf();
}
async function asAsk(text, page) {
  const key = asKey(); if (!key) throw new Error('Nejdřív vlož API klíč Anthropic (ozubené kolečko v okně asistenta).');
  text = String(text || '').trim().slice(0, 8000); if (!text) throw new Error('Napiš otázku.');
  asMessages.push({ role: 'user', content: text });
  try {
    const r = await AS.chat({ key, model: asConf().model, messages: asMessages, page, svc, db, fetchFn: (u, o) => net.fetch(u, o), onTool: (label) => send('assistant:tool', { label }) });
    asMessages = r.messages.slice(-40);
    // never start the kept history with a bare tool result
    while (asMessages.length && !(asMessages[0].role === 'user' && typeof asMessages[0].content === 'string')) asMessages.shift();
    if (r.actions.length) send('data:changed', { what: 'all' });
    return { text: r.text, actions: r.actions };
  } catch (e) { asMessages.pop(); throw e; }
}
async function platformStatus() {
  const out = [];
  for (const c of svc.listingChannels(db)) {
    let cookies = 0; try { const host = new URL(c.url).hostname.split('.').slice(-2).join('.'); cookies = (await session.fromPartition(platPartition(c.id)).cookies.get({})).filter(k => String(k.domain).replace(/^\./, '').endsWith(host)).length; } catch (_) {}
    const def = PL.defFor(c); const apiConf = (svc.getSettings(db).platformApi || {})[c.id];
    out.push({ id: c.id, name: c.name, url: c.url, session: cookies > 0, open: !!platWindow(c.id), reader: def ? (def.pending ? 'pending' : 'ready') : 'none', syncing: syncing.has(c.id), listUrl: def ? def.url : null,
      viaApi: isNordic(c) && !!(apiConf && apiConf.keyEnc), apiActions: isNordic(c),
      docsUrl: (svc.getSettings(db).platformDocs || {})[c.id] || (/nordic/i.test(c.name + ' ' + (c.url || '')) ? 'https://cdn.nordicsneakers.dk/seller/api/docs' : ''),
      api: apiConf && apiConf.keyEnc ? { base: apiConf.base || '', email: apiConf.email || '', at: apiConf.at, hint: apiConf.hint } : null, sellUrl: sellUrlFor(c), sellClicks: (sellFor(c) || { clicks: [] }).clicks.length, checking: skuJobs.has(c.id) ? skuJobs.get(c.id).progress : null });
  }
  return out;
}

// ---- calendar reminders: checked every minute ----
function remindTick() {
  try {
    const due = svc.dueReminders(db); if (!due.length) return;
    syQuiet++; try { svc.markRemindersNotified(db, due.map(r => ({ id: r.id, when: r.when }))); } finally { syQuiet--; }
    const head = (r) => r.when === 'week' ? `Za týden (${C.fmtDate(r.date)})` : r.when === 'day' ? 'Zítra' : 'Dnes';
    const line = (r) => `${r.time ? r.time + ' ' : ''}${r.title}`;
    if (due.length === 1) notify(`${head(due[0])}: připomínka`, line(due[0]) + (due[0].note ? '\n' + due[0].note : ''), { page: 'calendar', date: due[0].date });
    else notify(`${due.length} připomínky`, due.slice(0, 4).map(r => `${head(r)}: ${line(r)}`).join('\n'), { page: 'calendar' });
    send('data:changed', { what: 'reminders' });
  } catch (e) { logError('reminders', e); }
}

// ---- reminders: returns stuck in one state for too long ----
function tick() {
  dailyBackup();
  try {
    const today = C.isoDay(); const s = settings(); const sent = s.stuckNotified || {}; const fresh = {};
    const stuck = svc.stuckReturns(db).filter(r => sent[r.id] !== today);
    for (const r of stuck) fresh[r.id] = today;
    if (stuck.length === 1) notify('Vratka čeká', `${stuck[0].name}: ${C.RETURN_STATUSES[stuck[0].status]} už ${C.daysBetween(stuck[0].status_at, today)} dní.`, { page: 'returns', ret: stuck[0].id });
    else if (stuck.length > 1) notify(`${stuck.length} vratky čekají`, `Stojí ve stejném stavu déle než ${s.returnStuckDays} dní.`, { page: 'returns' });
    if (stuck.length) svc.setSettings(db, { stuckNotified: { ...Object.fromEntries(Object.entries(sent).filter(([, d]) => d === today)), ...fresh } });
  } catch (e) { logError('tick', e); }
}

// ---- pictures and attachments ----
function serveFiles() {
  protocol.handle('ssm', (req) => {
    const u = new URL(req.url); const base = u.hostname === 'img' ? imgDir() : null;
    const full = base && path.resolve(base, decodeURIComponent(u.pathname.replace(/^\//, '')));
    if (!full || !full.startsWith(path.resolve(base) + path.sep) || !fs.existsSync(full)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(full).toString());
  });
}
// copies a picture into the app's folder, made smaller (max 1400 px) so the app and the catalog stay fast
// pictures are kept as JPG on white: transparent parts become white instead of black
const IC = require('./lib/imagecheck');
// orient: a shoe seen from the side is mirrored so its toe points right
function prepImage(img, { orient = false } = {}) {
  const { width, height } = img.getSize(); if (Math.max(width, height) > 1400) img = img.resize(width >= height ? { width: 1400, quality: 'best' } : { height: 1400, quality: 'best' });
  const size = img.getSize(); const bmp = img.toBitmap(); let changed = IC.flattenWhite(bmp); let flipped = false;
  if (orient && IC.toeDirection(bmp, size.width, size.height) === 'left') { IC.flipH(bmp, size.width, size.height); changed = true; flipped = true; }
  if (changed) img = nativeImage.createFromBitmap(bmp, size);
  return { img, bmp, size, flipped };
}
const whiteOk = ({ bmp, size }) => IC.hasWhiteBackground(bmp, size.width, size.height);
function saveJpg(img) { const name = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`; fs.writeFileSync(path.join(imgDir(), name), img.toJPEG(88)); return name; }
function storeImage(src, { orient = false } = {}) {
  const img = nativeImage.createFromPath(src);
  if (!img.isEmpty()) return saveJpg(prepImage(img, { orient }).img);
  const name = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${path.extname(src).toLowerCase()}`; fs.copyFileSync(src, path.join(imgDir(), name)); return name;
}
// requireWhite: pictures found automatically are kept only on a white background
function storeImageBuffer(buf, ext = '.jpg', { requireWhite = false, orient = false } = {}) {
  const img = nativeImage.createFromBuffer(buf);
  if (!img.isEmpty()) { const p = prepImage(img, { orient }); if (requireWhite && !whiteOk(p)) throw new Error('obrázek nemá bílé pozadí'); return saveJpg(p.img); }
  if (requireWhite) throw new Error('obrázek se nedá přečíst');
  const name = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`; fs.writeFileSync(path.join(imgDir(), name), buf); return name;
}
async function downloadImage(url, opts = {}) {
  const r = await net.fetch(url); if (!r.ok) throw new Error(`obrázek se nestáhl (${r.status})`);
  const type = r.headers.get('content-type') || ''; if (!/^image\//.test(type)) throw new Error('odkaz nevede na obrázek');
  const buf = Buffer.from(await r.arrayBuffer()); if (buf.length < 2000) throw new Error('obrázek je prázdný');
  return storeImageBuffer(buf, /png/.test(type) ? '.png' : /webp/.test(type) ? '.webp' : '.jpg', opts);
}
// main pictures of shoes turned toe-right; returns how many were checked, turned and could not be judged
function orientImages() {
  let checked = 0, flipped = 0; const unsure = [];
  for (const r of svc.mainImages(db)) {
    if (!svc.isShoeProduct(db, r.product_id)) continue;
    const full = path.join(imgDir(), path.basename(r.file)); const img = nativeImage.createFromPath(full); if (img.isEmpty()) continue; checked++;
    const small = img.resize({ width: 400, quality: 'good' }); const s = small.getSize(); const bmp = small.toBitmap(); IC.flattenWhite(bmp);
    const dir = IC.toeDirection(bmp, s.width, s.height);
    if (dir === 'left') { const file = saveJpg(prepImage(img, { orient: true }).img); svc.setProductImageFile(db, r.id, file); removeFile(imgDir(), r.file); flipped++; }
    else if (!dir) unsure.push({ id: r.id, product_id: r.product_id, name: r.name, sku: r.sku, file: r.file });
  }
  svc.addLog(db, 'produkt', `Kontrola směru špičky: ${checked} obrázků, otočeno ${flipped}`);
  return { checked, flipped, unsure };
}
function flipImage(imageId) {
  const im = db.get('SELECT * FROM product_images WHERE id = ?', imageId); if (!im) throw new Error('Obrázek neexistuje.');
  const img = nativeImage.createFromPath(path.join(imgDir(), path.basename(im.file))); if (img.isEmpty()) throw new Error('Obrázek se nedá přečíst.');
  const p = prepImage(img); IC.flipH(p.bmp, p.size.width, p.size.height);
  const file = saveJpg(nativeImage.createFromBitmap(p.bmp, p.size)); const prod = svc.setProductImageFile(db, imageId, file); removeFile(imgDir(), im.file); return prod;
}
// the first picture of a shoe is turned toe-right
const orientFor = (productId) => svc.isShoeProduct(db, productId) && !db.get('SELECT 1 FROM product_images WHERE product_id = ? LIMIT 1', productId);

// products whose main picture has a dark (not white) background
function darkImages() {
  const out = [];
  for (const r of db.all('SELECT im.id, im.file, im.product_id, p.name, p.sku FROM product_images im JOIN products p ON p.id = im.product_id WHERE im.id = (SELECT id FROM product_images WHERE product_id = im.product_id ORDER BY pos, id LIMIT 1)')) {
    const img = nativeImage.createFromPath(path.join(imgDir(), path.basename(r.file))); if (img.isEmpty()) continue;
    const small = img.resize({ width: 400, quality: 'good' }); const size = small.getSize(); const bmp = small.toBitmap(); IC.flattenWhite(bmp);
    if (!IC.hasWhiteBackground(bmp, size.width, size.height)) out.push(r);
  }
  return out;
}

// ---- pictures from StockX: a hidden window searches by SKU, opens the product, checks the SKU and takes its main picture ----
let imgJob = null;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function stockxWindow() {
  const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { partition: 'persist:stockx', images: false, backgroundThrottling: false, contextIsolation: true, sandbox: true } });
  w.webContents.setUserAgent(CHROME_UA);
  w.webContents.setAudioMuted(true); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  return w;
}
async function readPage(w, url, script, timeout = 15000) {
  try { await w.loadURL(url); } catch (_) { /* redirects end in ERR_ABORTED, the page still loads */ }
  const t0 = Date.now(); let r = null;
  while (Date.now() - t0 < timeout) {
    if (imgJob && imgJob.stop) return null;
    r = await w.webContents.executeJavaScript(script, true).catch(() => null);
    if (r && r.ready) return r; await sleep(600);
  }
  return r;
}
// a window that draws pictures (offscreen), used to photograph a 360° viewer when no picture can be downloaded
function shotWindow() {
  const w = new BrowserWindow({ show: false, width: 1280, height: 1000, webPreferences: { offscreen: true, partition: 'persist:stockx', backgroundThrottling: false, contextIsolation: true, sandbox: true } });
  w.webContents.setUserAgent(CHROME_UA);
  w.webContents.setAudioMuted(true); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.setFrameRate(10);
  return w;
}
async function screenshotImage(href, orient = false) {
  let w = null;
  try {
    w = shotWindow();
    const rect = await readPage(w, href, stockx.RECT_JS, 20000); if (!rect || !rect.ready) return null;
    await sleep(1800); // let the viewer finish drawing after scrolling
    const r2 = await w.webContents.executeJavaScript(stockx.RECT_JS, true).catch(() => null) || rect;
    const img = await w.webContents.capturePage({ x: r2.x, y: r2.y, width: r2.width, height: r2.height });
    if (!img || img.isEmpty()) return null;
    const jpg = img.toJPEG(90); if (jpg.length < 8000) return null; // blank picture
    try { return storeImageBuffer(jpg, '.jpg', { requireWhite: true, orient }); } catch (_) { return null; }
  } catch (e) { logError('images-shot', e); return null; }
  finally { try { w && w.destroy(); } catch (_) {} }
}
async function fromStockx(w, p) {
  const q = stockx.hasRealSku(p.sku) ? p.sku : p.name;
  const s = await readPage(w, stockx.searchUrl(q), stockx.SEARCH_JS);
  if (!s) return { stop: true };
  if (s.blocked) return { blocked: true };
  for (const c of stockx.candidates(s.tiles, p)) {
    await sleep(700 + Math.random() * 600);
    const page = await readPage(w, c.href, stockx.PRODUCT_JS);
    if (!page) return { stop: true }; if (page.blocked) return { blocked: true };
    if (!stockx.verify(page, p)) continue;
    // product confirmed: its main picture, a 360° frame, the picture named after the address, then a screenshot
    let why = null;
    const orient = svc.isShoeProduct(db, p.id);
    for (const url of stockx.imageUrls(page, c.href)) { try { return { file: await downloadImage(url, { requireWhite: true, orient }), url: c.href, from: 'StockX' }; } catch (e) { why = e.message; } }
    const shot = await screenshotImage(c.href, orient); if (shot) return { file: shot, url: c.href, from: 'StockX (snímek)' };
    return { error: why === 'obrázek nemá bílé pozadí' ? 'na StockX bez bílého pozadí' : 'na StockX se obrázek nedal uložit' };
  }
  return { none: true };
}
async function fromGoat(w, p) {
  const q = stockx.hasRealSku(p.sku) ? p.sku : p.name;
  const s = await readPage(w, stockx.goatSearchUrl(q), stockx.GOAT_SEARCH_JS);
  if (!s) return { stop: true };
  if (s.blocked) return { error: 'GOAT hledání zablokoval' };
  for (const c of stockx.goatCandidates(s.tiles, p)) {
    await sleep(700 + Math.random() * 600);
    const page = await readPage(w, c.href, stockx.GOAT_PRODUCT_JS);
    if (!page) return { stop: true }; if (page.blocked) return { error: 'GOAT hledání zablokoval' };
    if (!stockx.goatVerify(page, p, c.href)) continue;
    const url = stockx.goatImage(page, c); if (!url) return { error: 'na GOAT produkt bez fotky' };
    try { return { file: await downloadImage(url, { requireWhite: true, orient: svc.isShoeProduct(db, p.id) }), url: c.href, from: 'GOAT' }; } catch (e) { return { error: e.message === 'obrázek nemá bílé pozadí' ? 'na GOAT bez bílého pozadí' : e.message }; }
  }
  return { none: true };
}
// StockX first; when it has nothing usable (or blocks), GOAT
async function findImageFor(w, p) {
  const a = await fromStockx(w, p).catch(e => ({ error: e.message }));
  if (a.file || a.stop) return a;
  const b = await fromGoat(w, p).catch(e => ({ error: e.message }));
  if (b.file || b.stop) return b;
  return { blocked: a.blocked && !b.none, error: a.blocked ? 'StockX zablokoval, na GOAT nenalezeno' : b.error || a.error || 'na StockX ani GOAT nenalezeno' };
}
async function runImageJob(opts = {}) {
  const list = opts.productIds && opts.productIds.length ? opts.productIds.map(id => svc.getProduct(db, id)).filter(p => !p.images.length || opts.force)
    : svc.productsMissingImages(db, { retryMisses: !!opts.retryMisses });
  const job = imgJob = { stop: false, total: list.length, done: 0, found: 0, missed: [], current: '', state: 'running', started: Date.now() };
  const push = () => send('images:progress', { ...job, missed: job.missed.slice(-200) });
  push(); let w = null;
  try {
    w = stockxWindow();
    for (const p of list) {
      if (job.stop) break;
      job.current = p.name; push();
      const r = await findImageFor(w, p).catch(e => ({ error: e.message }));
      if (r.stop) break;
      if (r.blocked) { job.blocked = (job.blocked || 0) + 1; if (job.blocked >= 3 && !job.found) { job.state = 'blocked'; break; } }
      else job.blocked = 0;
      if (r.file) { svc.addProductImage(db, p.id, r.file); job.found++; }
      else { svc.markImageMiss(db, p.id, r.error || 'nenalezeno'); job.missed.push({ id: p.id, name: p.name, sku: p.sku, reason: r.error || 'nenalezeno' }); }
      job.done++; push();
      await sleep(1200 + Math.random() * 1300);
    }
    if (job.state === 'running') job.state = job.stop ? 'stopped' : 'done';
  } catch (e) { logError('images', e); job.state = 'error'; job.error = e.message; }
  finally { try { w && w.destroy(); } catch (_) {} job.current = ''; push(); svc.addLog(db, 'produkt', `Dohledání obrázků: nalezeno ${job.found} z ${job.done}${job.state === 'blocked' ? ', hledání se zablokovalo' : ''}`); imgJob = null; }
}

const removeFile = (dir, name) => { if (!name) return; try { fs.unlinkSync(path.join(dir, path.basename(name))); } catch (_) {} };
async function pickImages(multi = true) {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', ...(multi ? ['multiSelections'] : [])], filters: [{ name: 'Obrázky', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }] });
  return r.canceled ? [] : r.filePaths;
}

// ---- automatic updates from GitHub Releases ----
function setupUpdates() {
  if (!app.isPackaged) { updateState = { state: 'dev' }; ipcMain.handle('sys:checkUpdates', () => false); ipcMain.handle('sys:installUpdate', () => false); return; }
  let au; try { au = require('electron-updater').autoUpdater; } catch (e) { logError('updater', e); ipcMain.handle('sys:checkUpdates', () => false); ipcMain.handle('sys:installUpdate', () => false); return; }
  au.autoDownload = true; au.autoInstallOnAppQuit = true;
  const set = (s) => { updateState = s; send('update', s); };
  au.on('checking-for-update', () => set({ state: 'checking' }));
  au.on('update-available', (i) => set({ state: 'downloading', version: i.version, percent: 0 }));
  au.on('update-not-available', () => set({ state: 'latest', at: new Date().toISOString() }));
  au.on('download-progress', (p) => set({ ...updateState, state: 'downloading', percent: Math.round(p.percent) }));
  au.on('update-downloaded', (i) => { set({ state: 'ready', version: i.version }); notify('Nová verze je připravená', `Verze ${i.version} se nainstaluje po restartu aplikace.`, { page: 'settings' }); });
  au.on('error', (e) => { logError('updater', e); set({ state: 'error', error: String(e && e.message || e).slice(0, 300) }); });
  const check = () => au.checkForUpdates().catch(e => logError('updater-check', e));
  setTimeout(check, 15000); setInterval(check, 4 * 3600000);
  ipcMain.handle('sys:checkUpdates', () => { check(); return true; });
  ipcMain.handle('sys:installUpdate', () => { quitting = true; setImmediate(() => au.quitAndInstall(false, true)); return true; });
}

// ---- IPC ----
const RPC = new Set(Object.keys(svc).filter(k => typeof svc[k] === 'function' && !k.startsWith('_') && !['UserError', 'drainNotices'].includes(k)));
function registerIpc() {
  ipcMain.handle('rpc', (_, method, args = []) => {
    if (!RPC.has(method)) throw new Error('Neznámá akce: ' + method);
    try {
      let r = svc[method](db, ...args);
      // encrypted keys never leave the main process
      if (r && typeof r === 'object' && (method === 'getSettings' || method === 'setSettings')) { r = { ...r }; delete r.platformApi; delete r.labels; delete r.t212; delete r.t212Summary; delete r.assistant; if (r.cloudflare) { r.cloudflare = { ...r.cloudflare }; delete r.cloudflare.tokenEnc; } }
      for (const n of svc.drainNotices()) notify(n.title, n.body, n.nav);
      return r;
    } catch (e) {
      if (e instanceof svc.UserError) throw new Error(e.message);
      logError('rpc ' + method, e); throw new Error('Něco se pokazilo: ' + e.message);
    }
  });
  ipcMain.handle('sys:info', () => ({ version: app.getVersion(), name: APP_NAME, dataDir: dataDir(), dbKind: db.kind, update: updateState, packaged: app.isPackaged }));
  ipcMain.handle('sys:setSettings', (_, patch) => { const s = svc.setSettings(db, patch); if ('openAtLogin' in patch) applyLogin(); return s; });
  ipcMain.handle('sys:open', (_, url) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return true; });
  ipcMain.handle('sys:openDataDir', () => shell.openPath(dataDir()));
  ipcMain.handle('sys:openBackupDir', () => shell.openPath(backupDir()));
  ipcMain.handle('sys:errorLog', () => { try { return fs.readFileSync(path.join(dataDir(), 'error.log'), 'utf8').slice(-30000); } catch (_) { return ''; } });
  ipcMain.handle('sys:clearErrorLog', () => { try { fs.writeFileSync(path.join(dataDir(), 'error.log'), ''); } catch (_) {} return true; });
  ipcMain.handle('sys:fxRate', (_, currency, date) => fx.rateFor(db, svc, currency, date || C.isoDay(), (u) => net.fetch(u)));

  // pictures
  ipcMain.handle('sys:addProductImages', async (_, productId) => { let p = null; for (const f of await pickImages()) p = svc.addProductImage(db, productId, storeImage(f, { orient: orientFor(productId) })); return p; });
  ipcMain.handle('sys:flipProductImage', (_, imageId) => flipImage(Number(imageId)));
  ipcMain.handle('sys:orientImages', () => orientImages());
  ipcMain.handle('sys:findImages', (_, opts) => { if (imgJob) return { running: true }; runImageJob(opts || {}); return { started: true }; });
  ipcMain.handle('sys:findImagesStop', () => { if (imgJob) imgJob.stop = true; return true; });
  ipcMain.handle('sys:findImagesState', () => imgJob ? { ...imgJob } : null);
  ipcMain.handle('sys:addProductImageUrl', async (_, productId, url) => { if (!/^https?:\/\//i.test(String(url || '').trim())) throw new Error('Vlož odkaz na obrázek (začíná https://).'); try { return svc.addProductImage(db, productId, await downloadImage(String(url).trim(), { orient: orientFor(productId) })); } catch (e) { throw new Error('Obrázek se nepodařilo stáhnout: ' + e.message); } });
  ipcMain.handle('sys:findDarkImages', () => darkImages().map(r => ({ id: r.id, product_id: r.product_id, name: r.name, sku: r.sku, file: r.file })));
  ipcMain.handle('sys:removeDarkImages', (_, list) => { let n = 0; for (const id of (list || []).map(Number)) { const r = svc.removeProductImage(db, id); if (r) { removeFile(imgDir(), r.file); svc.markImageMiss(db, r.product.id, 'tmavé pozadí, doplnit ručně'); n++; } } svc.addLog(db, 'produkt', `Odebráno ${n} obrázků s tmavým pozadím`); return n; });
  ipcMain.handle('sys:removeProductImage', (_, imageId) => { const r = svc.removeProductImage(db, imageId); if (r) removeFile(imgDir(), r.file); return r && r.product; });
  ipcMain.handle('sys:addReturnPhotos', async (_, returnId) => { let r = null; for (const f of await pickImages()) r = svc.addReturnPhoto(db, returnId, storeImage(f)); return r; });
  ipcMain.handle('sys:removeReturnPhoto', (_, photoId) => { const r = svc.removeReturnPhoto(db, photoId); if (r) removeFile(imgDir(), r.file); return r && r.ret; });
  ipcMain.handle('sys:platformStatus', () => platformStatus());
  ipcMain.handle('sys:openPlatformFolder', () => { const dir = path.join(app.getPath('documents'), 'Milda platformy'); fs.mkdirSync(dir, { recursive: true }); shell.openPath(dir); return true; });
  ipcMain.handle('sys:platformSync', (_, id) => syncPlatform(id));
  // the API docs may live outside the platform's own pages: open them in the platform's window (its sign-in is there)
  ipcMain.handle('sys:platformDocs', (_, id, url) => { const p = platOf(id); url = String(url || '').trim(); if (!/^https:\/\//i.test(url)) throw new Error('Adresa musí začínat https://');
    const docs = { ...(svc.getSettings(db).platformDocs || {}), [p.id]: url }; svc.setSettings(db, { platformDocs: docs }); openPlatform(p.id, url); return true; });
  ipcMain.handle('sys:syncInfo', () => syInfo());
  ipcMain.handle('sys:syncSetup', (_, o) => sySetup(o || {}));
  ipcMain.handle('sys:syncNow', () => syncNow());
  ipcMain.handle('sys:syncResolve', (_, which) => syResolve(which === 'mine' ? 'mine' : 'theirs'));
  ipcMain.handle('sys:syncOpen', () => { const d = syDir(); if (d) shell.openPath(d); return true; });
  ipcMain.handle('sys:asConf', () => asConf());
  ipcMain.handle('sys:asSave', (_, o) => asSave(o || {}));
  ipcMain.handle('sys:asAsk', (_, text, page) => asAsk(text, page));
  ipcMain.handle('sys:asReset', () => { asMessages = []; return true; });
  ipcMain.handle('sys:invRefresh', () => invRefresh());
  ipcMain.handle('sys:invSearch', (_, q) => invSearch(String(q || '')));
  ipcMain.handle('sys:invChart', (_, id, range) => invChart(Number(id), String(range || '3M')));
  ipcMain.handle('sys:t212Status', () => t212Status());
  ipcMain.handle('sys:t212Save', (_, o) => t212Save(o || {}));
  ipcMain.handle('sys:t212Sync', (_, o) => t212Sync(o || {}));
  ipcMain.handle('sys:invLookup', (_, sym) => invLookup(String(sym || '')));
  ipcMain.handle('sys:labelsConf', () => labelsConf());
  ipcMain.handle('sys:labelsSave', (_, o) => labelsSave(o || {}));
  ipcMain.handle('sys:labelCreate', (_, f) => labelCreate(f || {}));
  ipcMain.handle('sys:labelOpen', (_, id) => { const l = db.get('SELECT file FROM ship_labels WHERE id = ?', id); if (!l || !l.file || !fs.existsSync(l.file)) throw new Error('Soubor se štítkem chybí, stáhni ho znovu.'); shell.openPath(l.file); return true; });
  ipcMain.handle('sys:labelRefetch', (_, id) => labelRefetch(Number(id)));
  ipcMain.handle('sys:labelCancel', (_, id) => labelCancel(Number(id)));
  ipcMain.handle('sys:labelDelete', (_, id) => { const f = svc.deleteLabel(db, Number(id)); if (f && fs.existsSync(f)) try { fs.unlinkSync(f); } catch (_) {} return true; });
  ipcMain.handle('sys:apiDelist', (_, taskId) => apiDelist(Number(taskId)));
  ipcMain.handle('sys:apiListInfo', (_, ch, itemId) => apiListInfo(Number(ch), Number(itemId)));
  ipcMain.handle('sys:apiList', (_, ch, o) => apiList(Number(ch), o || {}));
  ipcMain.handle('sys:apiRecordOrder', (_, ch, ref, itemId) => apiRecordOrder(Number(ch), String(ref), itemId ? Number(itemId) : null));
  ipcMain.handle('sys:apiRequestSku', (_, rowId) => apiRequestSku(Number(rowId)));
  ipcMain.handle('sys:apiTest', async (_, ch) => { const p = platOf(ch); const api = apiFor(p); if (!api) throw new Error('Nejdřív ulož API klíč.'); const me = await api.me(); return { username: me.username, currency: me.preferred_currency, vacation: !!me.vacation_mode }; });
  ipcMain.handle('sys:platformFind', (_, id, t) => findOnPlatform(id, t || {}));
  ipcMain.handle('sys:platformPrepare', (_, id, t) => prepareListing(id, t || {}));
  ipcMain.handle('sys:platformApiSave', (_, id, o) => savePlatformApi(id, o || {}));
  ipcMain.handle('sys:platformApiRemove', (_, id) => removePlatformApi(id));
  ipcMain.handle('sys:skuCheck', (_, id, o) => checkSkus(id, o || {}));
  ipcMain.handle('sys:skuCheckStop', (_, id) => { const j = skuJobs.get(Number(id)); if (j) j.stop = true; return true; });
  ipcMain.handle('sys:platformSellUrl', (_, id, url) => { const p = platOf(id); if (url && !/^https:\/\//i.test(url)) throw new Error('Adresa musí začínat https://'); const conf = { ...(svc.getSettings(db).platformSell || {}) }; if (url) conf[p.id] = url; else delete conf[p.id]; svc.setSettings(db, { platformSell: conf }); return platformStatus(); });
  ipcMain.handle('sys:platformOpen', (_, id, url) => { openPlatform(id, url); return true; });
  ipcMain.handle('sys:platformLogout', async (_, id) => { const p = platOf(id); const w = platWins.get(p.id); if (w && !w.isDestroyed()) w.close(); await session.fromPartition(platPartition(p.id)).clearStorageData(); svc.addLog(db, 'sklad', `Odhlášeno z platformy ${p.name}`); return platformStatus(); });
  ipcMain.handle('sys:catalogStatus', () => catStatus());
  ipcMain.handle('sys:catalogSaveOptions', (_, o) => { const k = Object.keys(catalog.DEFAULTS); svc.setSettings(db, { catalog: Object.fromEntries(k.map(x => [x, x in o ? o[x] : catOpts()[x]])) }); return catStatus(); });
  ipcMain.handle('sys:catalogData', () => catalog.catalogData(db));
  // preview in its own window, exactly as customers will see it (pictures straight from the app's folder)
  ipcMain.handle('sys:catalogPreview', () => {
    const f = path.join(app.getPath('temp'), 'milda-katalog-nahled.html');
    fs.writeFileSync(f, catalog.renderCatalog(catalog.catalogData(db), catOpts(), { imgBase: pathToFileURL(imgDir()).href + '/' }));
    const w = new BrowserWindow({ width: 1200, height: 860, title: 'Náhled katalogu', autoHideMenuBar: true, icon: path.join(__dirname, 'build', 'icon.png'), webPreferences: { contextIsolation: true, sandbox: true, javascript: true } });
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.loadFile(f); return true;
  });
  ipcMain.handle('sys:catalogExport', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Kam uložit katalog', properties: ['openDirectory', 'createDirectory'] }); if (r.canceled || !r.filePaths[0]) return null;
    const dir = path.join(r.filePaths[0], 'katalog'); const { files } = catalogFiles();
    fs.rmSync(dir, { recursive: true, force: true });
    for (const [k, v] of Object.entries(files)) { const f = path.join(dir, k); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, v); }
    fs.writeFileSync(path.join(dir, '_headers'), catalog.HEADERS);
    shell.showItemInFolder(path.join(dir, 'index.html')); return dir;
  });
  ipcMain.handle('sys:catalogConnect', (_, a) => cfConnect(a || {}));
  ipcMain.handle('sys:catalogPublish', () => cfPublish());
  ipcMain.handle('sys:catalogAuto', (_, on) => { svc.setSettings(db, { cloudflare: { ...cfConf(), auto: !!on } }); return catStatus(); });
  ipcMain.handle('sys:catalogDisconnect', () => { const c = cfConf(); svc.setSettings(db, { cloudflare: { project: c.project, accountId: c.accountId } }); svc.addLog(db, 'katalog', 'Katalog odpojen od Cloudflare (stránka na Cloudflare zůstala)'); return catStatus(); });
  ipcMain.handle('sys:addSalePhotos', async (_, saleId) => { let r = null; for (const f of await pickImages()) r = svc.addSalePhoto(db, saleId, storeImage(f)); return r; });
  ipcMain.handle('sys:removeSalePhoto', (_, photoId) => { const r = svc.removeSalePhoto(db, photoId); if (r) removeFile(imgDir(), r.file); return r && r.sale; });
  ipcMain.handle('sys:deleteSales', (_, list, opts) => { const r = svc.deleteSales(db, list, opts || {}); for (const f of r.files) removeFile(imgDir(), f); return r.count; });
  ipcMain.handle('sys:deleteReturn', (_, id) => { const r = svc.deleteReturn(db, id); for (const p of r.photos) removeFile(imgDir(), p.file); return true; });

  // purchase receipts
  ipcMain.handle('sys:pickAttachment', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Doklad', extensions: ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'xlsx', 'docx', 'txt'] }, { name: 'Všechny soubory', extensions: ['*'] }] });
    if (r.canceled || !r.filePaths[0]) return null; const src = r.filePaths[0];
    const name = `${Date.now()}_${path.basename(src).replace(/[^\w.\-]+/g, '_')}`; fs.copyFileSync(src, path.join(attDir(), name));
    return { file: name, name: path.basename(src) };
  });
  ipcMain.handle('sys:openAttachment', (_, name) => shell.openPath(path.join(attDir(), path.basename(String(name)))));
  ipcMain.handle('sys:deleteExpense', (_, id) => { const r = svc.deleteExpense(db, id); removeFile(attDir(), r.attachment); return true; });
  ipcMain.handle('sys:deletePurchase', (_, id) => { const r = svc.deletePurchase(db, id); removeFile(attDir(), r.attachment); return true; });

  // import
  ipcMain.handle('sys:importPickFile', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Vybrat tabulku', properties: ['openFile'], filters: [{ name: 'Tabulky', extensions: ['xlsx', 'csv', 'txt'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    try { return keepBook(path.basename(r.filePaths[0]), xlsx.readWorkbook(fs.readFileSync(r.filePaths[0]), r.filePaths[0])); }
    catch (e) { logError('import-read', e); throw new Error('Soubor se nepodařilo přečíst. Ulož ho prosím jako .xlsx nebo .csv (starý formát .xls aplikace neumí).'); }
  });
  ipcMain.handle('sys:importFromUrl', (_, url) => bookFromUrl(url));
  ipcMain.handle('sys:importAnalyze', async (_, o) => { try { return await analyzeImport(o); } catch (e) { if (e instanceof svc.UserError) throw new Error(e.message); logError('import-analyze', e); throw e; } });
  ipcMain.handle('sys:importRun', (_, o) => {
    if (!lastPreview) throw new Error('Nejdřív zobraz náhled importu.');
    try { const r = importer.run(db, svc, lastPreview, { ...o, source: lastPreview.source, sheets: lastPreview.sheets }); lastPreview = null; return r; }
    catch (e) { if (e instanceof svc.UserError) throw new Error(e.message); logError('import-run', e); throw new Error('Import se nepovedl: ' + e.message); }
  });

  // backups
  ipcMain.handle('sys:backups', () => listBackups());
  ipcMain.handle('sys:backupNow', async () => {
    const r = await dialog.showSaveDialog(win, { title: 'Uložit zálohu', defaultPath: path.join(app.getPath('documents'), `Milda-Stock-Manager-zaloha_${stamp()}.db`), filters: [{ name: 'Záloha', extensions: ['db'] }] });
    if (r.canceled || !r.filePath) return null; if (fs.existsSync(r.filePath)) fs.unlinkSync(r.filePath);
    db.backupTo(r.filePath); svc.addLog(db, 'zaloha', `Záloha uložena do ${r.filePath}`); return r.filePath;
  });
  ipcMain.handle('sys:restore', async (_, name) => {
    let file = name ? path.join(backupDir(), path.basename(name)) : null;
    if (!file) { const r = await dialog.showOpenDialog(win, { title: 'Obnovit ze zálohy', properties: ['openFile'], filters: [{ name: 'Záloha', extensions: ['db'] }] }); if (r.canceled || !r.filePaths[0]) return false; file = r.filePaths[0]; }
    const ok = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Obnovit', 'Zrušit'], defaultId: 1, cancelId: 1, title: 'Obnovit ze zálohy', message: 'Nahradit současná data zálohou?', detail: `${path.basename(file)}\n\nSoučasný stav se předtím sám zazálohuje, takže o nic nepřijdeš.` });
    if (ok.response !== 0) return false;
    try { restoreFrom(file); } catch (e) { logError('restore', e); if (!db) openDb(); throw new Error('Soubor není platná záloha této aplikace.'); }
    return true;
  });
}

// ---- import from Excel / CSV / Google Sheets ----
const books = new Map(); let lastPreview = null; let bookSeq = 0;
function keepBook(name, wb) {
  const id = String(++bookSeq); books.set(id, { name, wb }); if (books.size > 6) books.delete(books.keys().next().value);
  return { id, name, sheets: wb.sheets.map(s => ({ name: s.name, rows: s.rows.filter(r => r.some(c => c && c.v != null && String(c.v).trim() !== '')).length })) };
}
async function bookFromUrl(url) {
  const u = String(url || '').trim(); const g = u.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (!g && !/^https?:\/\//.test(u)) throw new Error('Vlož odkaz na tabulku Google Sheets (začíná https://docs.google.com/spreadsheets/…).');
  const target = g ? `https://docs.google.com/spreadsheets/d/${g[1]}/export?format=xlsx` : u;
  let r; try { r = await net.fetch(target, { redirect: 'follow' }); } catch (e) { throw new Error('Tabulku se nepodařilo stáhnout. Zkontroluj připojení k internetu.'); }
  const buf = Buffer.from(await r.arrayBuffer());
  const isZip = buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50;
  if (!r.ok || (g && !isZip)) throw new Error('Google tabulku nejde otevřít. V Google Sheets klikni na Sdílet → Obecný přístup → „Kdokoli s odkazem“ (stačí Čtenář) a zkus to znovu. Nebo tabulku stáhni jako .xlsx a vyber soubor.');
  return keepBook(g ? 'Google Sheets' : u.split('/').pop(), xlsx.readWorkbook(buf, target));
}
async function analyzeImport(o) {
  const b = books.get(String(o.book)); if (!b) throw new Error('Soubor už není načtený, vyber ho prosím znovu.');
  const mb = o.match && o.match.book ? books.get(String(o.match.book)) : null;
  const opts = { kind: o.kind, sheets: o.sheets, map: o.map, defCur: o.defCur || 'CZK', missingDate: o.missingDate || 'previous', colors: o.colors !== false, match: mb ? { sheet: o.match.sheet, map: o.match.map } : null };
  // 1st pass finds which years have foreign money, then the ČNB rates for those years are loaded once
  const probe = importer.analyze(db, svc, b.wb, opts, () => 1, mb && mb.wb);
  let rateOf, rateError = null; const manual = o.manualRates || {};
  const years = [...probe.totals.years, C.isoDay().slice(0, 4)];
  if (probe.totals.foreign || (probe.match && true)) {
    try { rateOf = await fx.rateBook(db, svc, years, (u) => net.fetch(u)); }
    catch (e) { rateError = String(e.message || e); logError('import-rates', e); }
  }
  const rates = (cur, iso) => cur === 'CZK' ? 1 : manual[cur] ? Number(String(manual[cur]).replace(',', '.')) || null : rateOf ? rateOf(cur, iso) : null;
  const p = importer.analyze(db, svc, b.wb, opts, rates, mb && mb.wb);
  lastPreview = { ...p, source: b.name + (mb && mb.name !== b.name ? ' + ' + mb.name : '') };
  return { ...p, rateError, source: lastPreview.source, rows: p.rows.map(r => ({ ...r })) };
}

app.whenReady().then(() => {
  try { openDb(); } catch (e) { logError('db', e); dialog.showErrorBox(APP_NAME, 'Nepodařilo se otevřít databázi:\n' + e.message); app.exit(1); return; }
  backupAfterUpdate(); serveFiles(); registerIpc(); createWindow(); applyLogin(); setupUpdates(); syStart();
  if (process.argv.includes('--hidden')) ensureTray();
  setTimeout(tick, 20000); setInterval(tick, 3600000);
  setTimeout(remindTick, 8000); syQuiet++; try { svc.emptyNoteTrash(db, { olderThanDays: 30 }); } catch (_) {} finally { syQuiet--; }
  setInterval(remindTick, 60000);
  setTimeout(catalogTick, 60000); setInterval(catalogTick, 3600000);
});
app.on('activate', () => showWindow());
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (!settings().background) app.quit(); });
app.on('will-quit', () => { try { db && db.close(); } catch (_) {} });
// test hook (two simulated computers in test/sync-sim.js); never set in the app
if (process.env.MILDA_SYNC_SIM) module.exports = { openDb, syncNow, sySetup, syResolve, syInfo, getDb: () => db };
