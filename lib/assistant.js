// Claude inside the app: a chat that can look into the app's data through tools and do a few safe things (a note, a reminder).
// The conversation goes to Anthropic's Messages API with the person's own API key (kept encrypted by Windows in main.js).
'use strict';
const C = require('./calc');

const API = 'https://api.anthropic.com/v1/messages';
const MODELS = [['claude-sonnet-5-5', 'Claude Sonnet 5.5 (doporučeno)'], ['claude-haiku-5-5', 'Claude Haiku 5.5 (nejlevnější, nejrychlejší)'], ['claude-opus-5-5', 'Claude Opus 5.5 (nejchytřejší, dražší)']];
const kc = (h) => h == null ? null : Math.round(h) / 100; // haléře → Kč for the model
const cut = (s, n = 60000) => { const t = JSON.stringify(s); return t.length > n ? t.slice(0, n) + '…(zkráceno)' : t; };

const TOOLS = [
  { name: 'prehled', description: 'Přehled podnikání za období: tržby, zisk, marže, ROI, počet prodejů, hodnota skladu, otevřené vratky. Částky v Kč.', input_schema: { type: 'object', properties: { from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' } } } },
  { name: 'hledat_sklad', description: 'Najde kusy ve skladu. Vrací název, SKU, velikost, stav zboží, status, sklad, nákupní cenu (Kč), datum nákupu a na kterých platformách je kus zalistovaný a kde chybí.', input_schema: { type: 'object', properties: { q: { type: 'string', description: 'text v názvu, SKU, poznámce nebo umístění' }, status: { type: 'string', enum: ['aktivni', 'prodane', 'vse', 'skladem', 'vystaveno', 'vraceno', 'odepsano'], description: 'výchozí aktivni = skladem + vystaveno' }, size: { type: 'string' }, brand: { type: 'string' }, missing: { type: 'string', enum: ['any', 'none'], description: 'any = chybí aspoň na jedné platformě, none = není zalistovaný nikde' }, limit: { type: 'integer' } } } },
  { name: 'detail_kusu', description: 'Všechno o jednom kusu podle jeho id (historie, prodej, zalistování).', input_schema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] } },
  { name: 'hledat_prodeje', description: 'Prodeje s cenou, poplatky, ziskem (Kč), platformou, stavem odeslání, zaplacením a vratkou. Vrací i součty.', input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, q: { type: 'string' }, channel: { type: 'string', description: 'název platformy' }, unpaid: { type: 'boolean', description: 'jen nevyplacené' }, limit: { type: 'integer' } } } },
  { name: 'statistiky', description: 'Statistiky za období: součty, srovnání s předchozím obdobím a rozpad podle platformy, značky, modelu, velikosti, stavu, skladu; stárnutí skladu. Peněžní částky jsou v haléřích (vyděl 100 pro Kč), procenta jsou procenta.', input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } } } },
  { name: 'vratky', description: 'Vratky a jejich stav.', input_schema: { type: 'object', properties: { status: { type: 'string', description: 'stav vratky nebo open pro otevřené' } } } },
  { name: 'nakupy_a_naklady', description: 'Nákupy zboží a provozní náklady (krabice, pásky…) za období.', input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } } } },
  { name: 'inzeraty', description: 'Úkoly po prodejích (co stáhnout / znovu vystavit), co z hlavního skladu chybí zalistovat a SKU, která platformy nemají.', input_schema: { type: 'object', properties: {} } },
  { name: 'kalendar', description: 'Připomínky v kalendáři.', input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } } } },
  { name: 'investice_a_cile', description: 'Investice (ETF, krypto), cíle investic a osobní cíle s našetřenými částkami.', input_schema: { type: 'object', properties: {} } },
  { name: 'poznamky', description: 'Hledá v zápisníku (poznámkách).', input_schema: { type: 'object', properties: { q: { type: 'string' } } } },
  { name: 'pridat_pripominku', description: 'Přidá připomínku do kalendáře. Použij jen když o to uživatel požádá.', input_schema: { type: 'object', properties: { title: { type: 'string' }, date: { type: 'string', description: 'YYYY-MM-DD' }, time: { type: 'string', description: 'HH:MM, nepovinné' }, note: { type: 'string' } }, required: ['title', 'date'] } },
  { name: 'pridat_poznamku', description: 'Založí poznámku v zápisníku. Použij jen když o to uživatel požádá. První řádek je název; úkoly piš jako řádky začínající ☐.', input_schema: { type: 'object', properties: { text: { type: 'string' }, folder: { type: 'string' } }, required: ['text'] } },
];
const ACTION = { pridat_pripominku: 'Přidávám připomínku', pridat_poznamku: 'Zakládám poznámku' };
const LABEL = { prehled: 'Dívám se na přehled', hledat_sklad: 'Hledám ve skladu', detail_kusu: 'Otevírám kus', hledat_prodeje: 'Procházím prodeje', statistiky: 'Počítám statistiky', vratky: 'Dívám se na vratky', nakupy_a_naklady: 'Procházím nákupy a náklady', inzeraty: 'Kontroluji inzeráty', kalendar: 'Dívám se do kalendáře', investice_a_cile: 'Dívám se na investice a cíle', poznamky: 'Hledám v poznámkách', ...ACTION };

function itemRow(r) { return { id: r.id, nazev: r.name, sku: r.sku, velikost: r.size, stav: r.condition ? r.condition.split('+').map(c => C.COND_FLAGS[c] || C.CONDITIONS?.[c] || c).join(', ') : null, status: C.STATUSES?.[r.status] || r.status, sklad: r.warehouse_name || r.warehouse, nakup_kc: kc(r.purchase_price), koupeno: r.bought_at, umisteni: r.location || undefined, zalistovano: r.listedNames, chybi_na: r.missingNames }; }
function saleRow(r) { return { id: r.id, datum: r.date, nazev: r.name, velikost: r.size, sku: r.sku, platforma: r.channel_name, cena: r.price != null ? r.price / 100 : null, mena: r.currency, trzba_kc: kc(r.fin && r.fin.revenue), poplatky_kc: kc(r.fin && (r.fin.fees + r.fin.shipping)), zisk_kc: kc(r.fin && r.fin.profit), odeslano: r.ship_status, zaplaceno: r.received === 1, vratka: !!(r.fin && r.fin.returned), objednavka: r.order_no || undefined }; }

// runs one tool; svc = the service module, db = the database
function run(svc, db, name, a = {}) {
  const lim = (n, d = 40) => Math.max(1, Math.min(200, Number(n) || d));
  const chName = new Map(svc.listingChannels(db).map(c => [c.id, c.name]));
  switch (name) {
    case 'prehled': { const d = svc.dashboard(db, { from: a.from, to: a.to }); const t = d.totals || {}; return { obdobi: [a.from || 'od začátku', a.to || 'dnes'], prodeju: t.count, trzby_kc: kc(t.revenue), zisk_kc: kc(t.profit), marze_pct: t.margin, roi_pct: t.roi, nevyplaceno_kc: kc(t.payoutDue), naklady_kc: kc(d.expenses && d.expenses.total), sklad: d.stock ? { kusu: d.stock.count, hodnota_kc: kc(d.stock.value) } : undefined, tento_mesic: d.month ? { prodeju: d.month.count, zisk_kc: kc(d.month.profit), roi_pct: d.month.roi } : undefined }; }
    case 'hledat_sklad': { const r = svc.listItems(db, { q: a.q, status: a.status, size: a.size, brand: a.brand, missing: a.missing }); const rows = r.rows.slice(0, lim(a.limit)).map(x => itemRow({ ...x, listedNames: x.listed.map(id => chName.get(id)), missingNames: x.missing.map(id => chName.get(id)) })); return { pocet: r.count, hodnota_kc: kc(r.value), kusy: rows, zobrazeno: rows.length }; }
    case 'detail_kusu': { const it = svc.getItem(db, a.id); return { ...itemRow({ ...it, listedNames: (it.listed || []).map(id => chName.get(id)) }), poznamka: it.note, historie: it.history || it.log }; }
    case 'hledat_prodeje': { const ch = a.channel ? [...chName].find(([, n]) => n.toLowerCase().includes(String(a.channel).toLowerCase())) : null;
      const r = svc.listSales(db, { from: a.from, to: a.to, q: a.q, channel_id: ch ? ch[0] : undefined, unpaid: a.unpaid }); const t = r.totals;
      return { soucty: { prodeju: t.count, trzby_kc: kc(t.revenue), zisk_kc: kc(t.profit), marze_pct: t.margin, roi_pct: t.roi, poplatky_kc: kc(t.fees), vratek: t.returned }, prodeje: r.rows.slice(0, lim(a.limit)).map(saleRow) }; }
    case 'statistiky': return svc.stats(db, { from: a.from, to: a.to });
    case 'vratky': { const r = svc.listReturns(db, a.status && a.status !== 'open' ? { status: a.status } : {}); let rows = r.rows; if (a.status === 'open') rows = rows.filter(x => C.OPEN_RETURN.includes(x.status));
      return rows.slice(0, 60).map(x => ({ id: x.id, nazev: x.name, velikost: x.size, platforma: x.channel_name, stav: C.RETURN_STATUSES[x.status], nahlaseno: x.reported_at, zaseknuta: x.stuck, zbozi: x.goods_state, refundace_kc: kc(x.refund), lze_do_skladu: x.canStock })); }
    case 'nakupy_a_naklady': return { nakupy: svc.listPurchases(db, { from: a.from, to: a.to }), naklady: svc.listExpenses(db, { from: a.from, to: a.to }) };
    case 'inzeraty': { const m = svc.missingListings(db); return { ukoly: svc.listListingTasks(db).map(t => ({ id: t.id, co: t.kind === 'delist' ? 'stáhnout' : 'znovu vystavit', platforma: t.channel_name, nazev: t.name, velikost: t.size })), chybi_zalistovat: { platformy: m.platforms, polozky: m.rows.slice(0, 60).map(r => ({ nazev: r.name, sku: r.sku, velikost: r.size, kusu: r.count, chybi_na: r.missing.map(id => chName.get(id)) })) }, sku_ktera_platformy_nemaji: svc.listPlatformSkus(db).map(c => ({ platforma: c.name, sku: c.skus.map(s => s.sku) })) }; }
    case 'kalendar': return svc.listReminders(db, { from: a.from || C.isoDay(), to: a.to });
    case 'investice_a_cile': { const p = svc.investments(db); return { portfolio: { hodnota_kc: p.total.value, vlozeno_kc: p.total.cost, zisk_kc: p.total.gain, zisk_pct: p.total.gainPct }, investice: p.rows.map(r => ({ nazev: r.name, typ: r.kind, mnozstvi: r.qty, prumer: r.avg, cena: r.price, mena: r.currency, hodnota_kc: r.value, zisk_kc: r.gain })), cile_investic: svc.invGoals(db, p).map(g => ({ nazev: g.label, typ: g.kind, cil_kc: g.targetCzk, tento_mesic_kc: g.done, aktualne_kc: g.current, chybi_kc: g.left, termin: g.deadline })), osobni_cile: svc.listGoals(db).rows.map(g => ({ nazev: g.name, cil: g.target / 100, nasetreno: g.saved / 100, mena: g.currency, termin: g.deadline, splneno: !!g.done_at })) }; }
    case 'poznamky': return svc.listNotes(db, { q: a.q }).slice(0, 30).map(n => ({ id: n.id, nazev: n.title, text: (svc.getNote(db, n.id) || {}).body, slozka: n.folder }));
    case 'pridat_pripominku': { const id = svc.saveReminder(db, { title: a.title, date: a.date, time: a.time, note: a.note }); return { ok: true, id, hotovo: `Připomínka „${a.title}“ na ${C.fmtDate(a.date)}${a.time ? ' ' + a.time : ''}` }; }
    case 'pridat_poznamku': { const r = svc.saveNote(db, { body: a.text, folder: a.folder }); if (a.folder) svc.addNoteFolder(db, a.folder); return { ok: true, id: r.id, hotovo: 'Poznámka založená v zápisníku' }; }
    default: throw new Error('Neznámý nástroj.');
  }
}

function system({ page, today, user }) {
  return `Jsi Claude, asistent zabudovaný v desktopové aplikaci Milda Stock Manager (Windows). Pomáháš majiteli malého byznysu s tenisky a streetwearem: sklad, nákupy, prodeje přes platformy (NordicSneakers, PIKASTORE, Hypeboost, PureKickz, Sellect, The Beast, SneakerAsk), vratky, cross-listing, katalog, dopravní štítky, statistiky, a také osobní věci (objednávky, investice, cíle, zápisník, kalendář).
Dnes je ${today}. Uživatel je právě na stránce: ${page || 'neznámá'}.
Odpovídej česky, stručně a věcně, jako zkušený kolega. Čísla ber z nástrojů, nikdy si je nevymýšlej; když data chybí, řekni to. Částky piš s mezerami po tisících a „Kč“ (např. 12 500 Kč). Krátké odpovědi, odrážky jen když pomůžou.
Do dat se díváš přes nástroje (jen čtení). Měnit umíš jen dvě věci: přidat připomínku a založit poznámku, a jen když o to uživatel výslovně požádá. Ostatní změny (prodej, úprava kusu, mazání, vystavení na platformě, štítky) neprovádíš: řekni přesně, kde v aplikaci a jak to udělá on.
Jak aplikace funguje (pro rady): Sklad = kusy, hromadné akce nahoře po označení; Sklady = příjem zboží; Prodeje = záznam prodeje, vratka, Odesláno, Kam šly peníze; Vratky = stavy a přesun do skladu; Inzeráty = úkoly po prodejích, Chybí zalistovat, Platformy (načíst inzeráty, API); SKU = co platformy nemají; Katalog = veřejná stránka pro zákazníky; Statistiky; Dopravní štítky = Zásilkovna; Import/export; Nastavení = zálohy, platformy.
Nikdy nežádej ani neopakuj hesla, API klíče či tokeny. Data uživatele nikam jinam neposílej.`;
}

// one exchange with tool calls until the model answers; fetchFn posts to the API
async function chat({ key, model, messages, page, svc, db, fetchFn, onTool, maxSteps = 8 }) {
  const msgs = messages.slice(-30); const done = [];
  for (let step = 0; step < maxSteps; step++) {
    const r = await fetchFn(API, { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: model || MODELS[0][0], max_tokens: 2048, system: system({ page, today: C.isoDay() }), tools: TOOLS, messages: msgs }) });
    const text = await r.text(); let d; try { d = JSON.parse(text); } catch (_) { d = null; }
    if (r.status === 401) throw new Error('Anthropic odmítl API klíč. Zkontroluj ho v nastavení asistenta.');
    if (r.status === 429) throw new Error('Moc požadavků najednou nebo došel kredit, zkus to za chvíli.');
    if (r.status === 400 && d && d.error && /credit|balance/i.test(d.error.message || '')) throw new Error('Na účtu Anthropic došel kredit. Dobiješ ho v console.anthropic.com → Billing.');
    if (!r.ok) throw new Error(`Claude: ${(d && d.error && d.error.message) || 'chyba ' + r.status}`);
    msgs.push({ role: 'assistant', content: d.content });
    const uses = (d.content || []).filter(b => b.type === 'tool_use');
    if (d.stop_reason !== 'tool_use' || !uses.length) return { text: (d.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim(), messages: msgs, actions: done, usage: d.usage };
    const results = [];
    for (const u of uses) {
      if (onTool) onTool(LABEL[u.name] || u.name);
      try { const out = run(svc, db, u.name, u.input || {}); if (ACTION[u.name]) done.push(out.hotovo); results.push({ type: 'tool_result', tool_use_id: u.id, content: cut(out) }); }
      catch (e) { results.push({ type: 'tool_result', tool_use_id: u.id, content: 'Chyba: ' + (e.message || String(e)), is_error: true }); }
    }
    msgs.push({ role: 'user', content: results });
  }
  return { text: 'Na tuhle otázku jsem potřeboval moc kroků, zkus ji prosím rozdělit na menší.', messages: msgs, actions: done };
}

module.exports = { API, MODELS, TOOLS, run, chat, system };
