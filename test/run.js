// Tests for the data logic (no Electron needed): money, sizes, warehouses, items, purchases, sales, returns.
'use strict';
const assert = require('assert');
const { Db } = require('../lib/db');
const S = require('../lib/service');
const C = require('../lib/calc');
const { parseCnb, rateFor } = require('../lib/fx');

let n = 0; const ok = (name) => { n++; console.log('✓', name); };
const throwsMsg = (fn, re) => assert.throws(fn, (e) => re.test(e.message));

(async () => {
  // ---- money and sizes ----
  assert.equal(C.parseMoney('2 500 Kč'), 250000); assert.equal(C.parseMoney('1 234,50'), 123450); assert.equal(C.parseMoney('1,234.50'), 123450);
  assert.equal(C.parseMoney('1.234,5'), 123450); assert.equal(C.parseMoney('99,9'), 9990); assert.equal(C.parseMoney('1,500'), 150000); assert.equal(C.parseMoney(''), null); assert.ok(isNaN(C.parseMoney('abc')));
  assert.equal(C.fmtMoney(250000).replace(/\s/g, ' '), '2 500 Kč'); assert.equal(C.fmtMoney(123450).replace(/\s/g, ' '), '1 234,50 Kč');
  ok('částky: české i anglické formáty, haléře bez zaokrouhlení');
  assert.deepEqual(C.sortSizes(['45.5', '41 1/3', 'M', '41', '42 2/3', 'XS', '41,5']), ['41', '41 1/3', '41,5', '42 2/3', '45.5', 'XS', 'M']);
  ok('řazení velikostí: půlky, třetiny, oblečení');

  // ---- finance ----
  const base = { price: 400000, fees: 40000, shipping: 10000, fx_rate: 1, purchase_price: 250000, wh_kind: 'own' };
  assert.equal(C.finance(base).profit, 100000); assert.equal(Math.round(C.finance(base).margin), 25);
  assert.equal(C.finance({ ...base, currency: 'EUR', price: 20000, fees: 2000, shipping: 0, fx_rate: 25.12 }).price, 502400);
  const comm = { ...base, wh_kind: 'external', settle: 'commission', commission_pct: 15, fees_by: 'me' };
  assert.equal(C.finance(comm).commission, 60000); assert.equal(C.finance(comm).payout, 340000); assert.equal(C.finance(comm).profit, 10000);
  assert.equal(C.finance({ ...comm, fees_by: 'owner' }).payout, 290000); assert.equal(C.finance({ ...comm, fees_by: 'owner' }).profit, 60000);
  assert.equal(C.finance({ ...base, wh_kind: 'external', settle: 'fixed' }).payout, 250000);
  assert.equal(C.finance({ ...base, purchase_price: null }).profit, null);
  const fullRet = { status: 'vyreseno', refund: 400000, cost_shipping: 15000, cost_fees: 0, cost_other: 0, goods_state: 'ok', applied: 1 };
  assert.equal(C.finance(base, fullRet).profit, -65000); // poplatky + doprava + doprava zpět, kus je zpět skladem
  assert.equal(C.finance(base, { ...fullRet, goods_state: 'unsellable' }).profit, -315000); // + odepsaná nákupní cena
  assert.equal(C.finance(base, { ...fullRet, status: 'zamitnuto' }).profit, 100000);
  ok('zisk: vlastní sklad, cizí měna, provize, pevná částka, vratky');

  // ---- ČNB ----
  const cnb = parseCnb('19.12.2026 #245\nzemě|měna|množství|kód|kurz\nEMU|euro|1|EUR|24,330\nMaďarsko|forint|100|HUF|6,123\n');
  assert.equal(cnb.date, '2026-12-19'); assert.equal(cnb.rates.EUR, 24.33); assert.equal(cnb.rates.HUF, 0.06123);
  ok('kurzy ČNB: formát i přepočet na 1 jednotku');

  // ---- database ----
  const db = new Db(':memory:'); S._seed(db); S._seed(db);
  const whs = S.listWarehouses(db); assert.equal(whs.length, 1); assert.equal(whs[0].kind, 'main');
  assert.equal(S.listChannels(db).length, 12); ok('první spuštění: hlavní sklad a kanály, jen jednou');
  const r1 = await rateFor(db, S, 'EUR', '2026-12-19', async () => ({ ok: true, text: async () => '19.12.2026 #245\nzemě|měna|množství|kód|kurz\nEMU|euro|1|EUR|24,330\n' }));
  assert.equal(r1.rate, 24.33); assert.equal((await rateFor(db, S, 'EUR', '2026-12-19', async () => { throw new Error('nemá se volat'); })).rate, 24.33); ok('kurz se uloží a podruhé se nestahuje');

  const main = whs[0];
  const brno = S.saveWarehouse(db, { name: 'Sklad Brno', kind: 'own' });
  const petr = S.saveWarehouse(db, { name: 'Sklad – Petr', kind: 'external', owner: 'Petr', settle: 'commission', commission_pct: '15', crosslist: true });
  throwsMsg(() => S.saveWarehouse(db, { name: 'X', kind: 'external', settle: 'commission', commission_pct: '150' }), /Provize/);
  throwsMsg(() => S.saveWarehouse(db, { id: main.id, name: 'Hlavní sklad', kind: 'own' }), /hlavní/);
  S.saveWarehouse(db, { id: brno.id, name: 'Sklad Brno', kind: 'main' });
  assert.equal(S.listWarehouses(db).filter(w => w.kind === 'main').length, 1); assert.equal(S.listWarehouses(db)[0].id, brno.id);
  S.saveWarehouse(db, { id: main.id, name: 'Hlavní sklad', kind: 'main' }); ok('sklady: přesně jeden hlavní, provize se kontroluje');

  // ---- items ----
  const made = S.addItems(db, { sku: 'DD1391-100', name: 'Nike Dunk Low Panda', brand: 'Nike', category: 'Boty', condition: 'nove', bought_at: '2026-11-02', supplier: 'Raffle',
    lines: [{ size: '42', qty: 2, purchase_price: '2 500' }, { size: '43', qty: 1, purchase_price: '2600' }] });
  assert.equal(made.length, 3);
  let L = S.listItems(db, {}); assert.equal(L.count, 3); assert.equal(L.value, 760000); assert.equal(L.rows[0].warehouse_name, 'Hlavní sklad');
  S.addItems(db, { sku: 'dd1391-100', size: '44', purchase_price: '2550', condition: 'bgrade' }); const it44 = S.listItems(db, { size: '44' }).rows[0].id;
  assert.equal(db.all('SELECT * FROM products').length, 1); ok('přidání kusů: více velikostí a počtů, párování podle SKU');
  throwsMsg(() => S.addItems(db, { sku: 'NEW-1', size: '42', purchase_price: '100', condition: 'nove' }), /název/);
  throwsMsg(() => S.addItems(db, { sku: 'DD1391-100', size: '42', purchase_price: 'abc', condition: 'nove' }), /platná částka/);
  ok('povinná pole a kontrola ceny');
  assert.equal(C.normCondition(['bgrade', 'bez_vika']), 'bez_vika+bgrade'); assert.equal(C.normCondition([]), 'nove'); assert.equal(C.normCondition('pouzite'), 'bgrade');
  assert.equal(C.condLabel('bez_vika+bgrade'), 'Krabice bez víka · B-grade'); assert.equal(C.condLabel('nove'), 'Nové s krabicí');
  const multi = S.addItems(db, { sku: 'DD1391-100', size: '41', purchase_price: '100', condition: 'bez_vika+oranzova' })[0];
  assert.equal(S.listItems(db, { condition: 'oranzova' }).count, 1); assert.equal(S.listItems(db, { condition: 'bez_vika' }).count, 1); S.deleteItems(db, [multi]);
  ok('stav zboží: více značek najednou (bez víka + B-grade + oranžová), filtr podle značky');
  assert.equal(S.listItems(db, { q: 'panda' }).count, 4); assert.equal(S.listItems(db, { size: '42' }).count, 2); assert.equal(S.listItems(db, { condition: 'bgrade' }).count, 1);
  ok('filtry skladu: hledání, velikost, stav');

  // ---- transfers ----
  const it42 = made[0];
  S.moveItems(db, [it42], petr.id, { date: '2026-12-01', note: 'k prodeji' });
  const g = S.getItem(db, it42); assert.equal(g.warehouse_name, 'Sklad – Petr'); assert.equal(g.transfers.length, 1); assert.equal(g.transfers[0].from_name, 'Hlavní sklad');
  assert.equal(S.warehouseTransfers(db, petr.id).length, 1);
  throwsMsg(() => S.archiveWarehouse(db, petr.id), /přesuň/); ok('přesun mezi sklady s historií, sklad se zbožím nejde archivovat');

  // ---- purchases ----
  const pu = S.savePurchase(db, { date: '2026-12-05', supplier: 'Footshop', warehouse_id: brno.id, lines: [
    { sku: 'IE0421', name: 'adidas Samba OG', brand: 'adidas', size: '41 1/3', qty: 2, unit_price: '1 999', condition: 'nove' },
    { sku: 'DD1391-100', size: '45.5', qty: 1, unit_price: '2400' }] });
  assert.equal(pu.items.length, 3); assert.equal(pu.total, 199900 * 2 + 240000);
  assert.equal(S.listPurchases(db).rows[0].items, 3); ok('nákup vytvoří kusy ve vybraném skladu a sečte cenu');

  // ---- sale with own warehouse ----
  const nordic = S.listChannels(db).find(c => c.name === 'NordicSneakers');
  const sale = S.sellItem(db, { item_id: made[1], channel_id: nordic.id, date: '2026-12-10', price: '4 000', fees: '400', shipping: '100', order_no: 'NS-1001' });
  assert.equal(sale.fin.profit, 100000); assert.equal(S.getItem(db, made[1]).status, 'prodano');
  throwsMsg(() => S.sellItem(db, { item_id: made[1], channel_id: nordic.id, price: '1' }), /nejde ho prodat/);
  S.updateSale(db, sale.id, { ship_status: 'odeslano' }); assert.equal(S.getItem(db, made[1]).status, 'odeslano');
  ok('prodej: zisk, status kusu, nejde prodat dvakrát, stav odeslání');

  // ---- sale from external warehouse (commission) ----
  const s2 = S.sellItem(db, { item_id: it42, channel_id: nordic.id, date: '2026-12-11', price: '4000', fees: '400', shipping: '100' });
  assert.equal(s2.fin.payout, 340000); assert.equal(s2.fin.profit, 10000);
  const notes = S.drainNotices(); assert.equal(notes.length, 1); assert.ok(/vyplať vlastníkovi/.test(notes[0].body));
  assert.equal(S.listSales(db, { unpaid: true }).rows.length, 1); S.setPayoutPaid(db, [s2.id]); assert.equal(S.listSales(db, { unpaid: true }).rows.length, 0);
  S.saveWarehouse(db, { ...petr, commission_pct: '50' }); assert.equal(S.getSale(db, s2.id).fin.payout, 340000);
  ok('externí sklad: provize, upozornění, vyplacení, pozdější změna provize nemění starý prodej');

  // ---- EUR sale + manual sale ----
  const s3 = S.sellItem(db, { item_id: made[2], channel_id: nordic.id, date: '2026-12-12', currency: 'EUR', fx_rate: '24,33', price: '180', fees: '18' });
  assert.equal(s3.fin.price, 437940); assert.equal(s3.fin.profit, 437940 - 43794 - 260000);
  throwsMsg(() => S.sellItem(db, { item_id: it44, channel_id: nordic.id, currency: 'EUR', price: '1' }), /kurz/);
  const ig = S.listChannels(db).find(c => c.name === 'Instagram');
  const s4 = S.addManualSale(db, { name: 'Jordan 4', sku: 'FV5029', size: '43', channel_id: ig.id, date: '2025-06-01', price: '6000' });
  assert.equal(s4.fin.profit, null); assert.equal(S.listSales(db, { from: '2025-01-01', to: '2025-12-31' }).totals.noPurchase, 1);
  ok('prodej v EUR s kurzem, prodej mimo sklad bez nákupní ceny');

  // ---- returns: OK → back in stock, profit recalculated ----
  throwsMsg(() => S.createReturn(db, { sale_id: sale.id }), /důvod/);
  let ret = S.createReturn(db, { sale_id: sale.id, reason: 'velikost', reported_at: '2026-12-14', refund: '4000', cost_shipping: '150' });
  assert.equal(S.getItem(db, made[1]).status, 'vraceno');
  throwsMsg(() => S.createReturn(db, { sale_id: sale.id, reason: 'jine' }), /už vratka/);
  ret = S.updateReturn(db, ret.id, { status: 'na_ceste' }); ret = S.updateReturn(db, ret.id, { status: 'prijato' }); assert.ok(ret.received_at);
  throwsMsg(() => S.updateReturn(db, ret.id, { status: 'zkontrolovano' }), /stavu zboží dorazilo|v jakém stavu/);
  ret = S.updateReturn(db, ret.id, { goods_state: 'ok', warehouse_id: brno.id, status: 'zkontrolovano' });
  const back = S.getItem(db, made[1]); assert.equal(back.status, 'skladem'); assert.equal(back.warehouse_id, brno.id); assert.equal(back.transfers[0].note, 'Vratka');
  const sr = S.getSale(db, sale.id); assert.equal(sr.fin.returned, true); assert.equal(sr.fin.profit, -(40000 + 10000 + 15000));
  assert.equal(ret.impact, sr.fin.profit - 100000);
  S.updateReturn(db, ret.id, { goods_state: 'unsellable' }); assert.equal(S.getItem(db, made[1]).status, 'odepsano'); // another state → processed again
  ret = S.updateReturn(db, ret.id, { goods_state: 'ok', warehouse_id: brno.id }); assert.equal(S.getItem(db, made[1]).status, 'skladem');
  S.updateReturn(db, ret.id, { status: 'vyreseno' }); ok('vratka V pořádku: kus zpět Skladem v cílovém skladu, zisk přepočítaný, stav zboží jde změnit');
  // the returned item can be sold again
  const s5 = S.sellItem(db, { item_id: made[1], channel_id: ig.id, date: '2026-12-20', price: '3800' });
  assert.equal(s5.fin.profit, 380000 - 250000); ok('vrácený kus jde prodat znovu');

  // ---- returns: damaged, unsellable, rejected ----
  let r2 = S.createReturn(db, { sale_id: s3.id, reason: 'poskozeno', refund: '180' });
  r2 = S.updateReturn(db, r2.id, { goods_state: 'damaged', status: 'zkontrolovano' });
  assert.equal(S.getItem(db, made[2]).condition, 'bgrade'); assert.equal(S.getItem(db, made[2]).status, 'skladem');
  const s6 = S.sellItem(db, { item_id: it44, channel_id: nordic.id, date: '2026-12-15', price: '3000' });
  let r3 = S.createReturn(db, { sale_id: s6.id, reason: 'legit', refund: '3000' });
  S.updateReturn(db, r3.id, { goods_state: 'unsellable', status: 'vyreseno' });
  assert.equal(S.getItem(db, it44).status, 'odepsano'); assert.equal(S.getSale(db, s6.id).fin.profit, -255000);
  const s7 = S.sellItem(db, { item_id: pu.items[0].id, channel_id: nordic.id, date: '2026-12-16', price: '3000', ship_status: 'doruceno' });
  let r4 = S.createReturn(db, { sale_id: s7.id, reason: 'rozmyslel' });
  S.updateReturn(db, r4.id, { status: 'zamitnuto' });
  assert.equal(S.getItem(db, pu.items[0].id).status, 'dokonceno'); assert.equal(S.getSale(db, s7.id).fin.returned, false);
  ok('vratka poškozené / neprodejné / zamítnuté');

  // ---- return stats + overview ----
  const rs = S.returnStats(db, { from: '2026-12-01', to: '2026-12-31' });
  assert.equal(rs.returns, 3); assert.equal(rs.sales, 6); assert.equal(Math.round(rs.rate), 50);
  assert.equal(rs.reasons[0].count, 1); assert.equal(rs.writeOffs, 255000);
  const L2 = S.listReturns(db, { status: 'otevrene' }); assert.equal(L2.rows.length, 1); assert.equal(L2.rows[0].status, 'zkontrolovano');
  const dash = S.dashboard(db, { from: '2026-01-01', to: '2026-12-31' });
  assert.equal(dash.totals.count, 6); assert.equal(dash.stock.count, S.listItems(db, {}).count);
  const sum = S.listSales(db, { from: '2026-01-01', to: '2026-12-31' }).rows.reduce((a, s) => a + (s.fin.profit || 0), 0); assert.equal(dash.totals.profit, sum);
  assert.equal(dash.byWarehouse.reduce((a, w) => a + w.profit, 0), sum);
  ok('statistiky vratek a přehled: počty, míra vratek, zisk celkem = součet po skladech');

  // ---- deleting ----
  throwsMsg(() => S.deleteItems(db, [made[1]]), /prodeji/);
  throwsMsg(() => S.deletePurchase(db, pu.id), /prodané/);
  const s8 = S.sellItem(db, { item_id: pu.items[1].id, channel_id: nordic.id, price: '100' });
  S.deleteSale(db, s8.id); assert.equal(S.getItem(db, pu.items[1].id).status, 'skladem');
  throwsMsg(() => S.deleteWarehouse(db, petr.id), /archivovat/);
  const empty = S.saveWarehouse(db, { name: 'Prázdný', kind: 'own' }); S.deleteWarehouse(db, empty.id);
  ok('mazání: kus s prodejem ne, smazaný prodej vrátí kus skladem, sklad s historií jen archivovat');

  // ---- settings, log, backup ----
  assert.equal(S.getSettings(db).returnStuckDays, 7); S.setSettings(db, { returnStuckDays: 3 }); assert.equal(S.getSettings(db).returnStuckDays, 3);
  assert.ok(S.listActivity(db, { kind: 'vratka' }).length >= 4); assert.ok(S.listActivity(db, { q: 'Footshop' }).length >= 1);
  ok('nastavení a log aktivit');
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ssm-')); const f = path.join(dir, 'data.db');
  const fdb = new Db(f); S._seed(fdb); S.addItems(fdb, { sku: 'A1', name: 'Test', size: '42', purchase_price: '10', condition: 'nove' });
  const bk = path.join(dir, 'zaloha.db'); fdb.backupTo(bk); fdb.close();
  const b = new Db(bk); assert.equal(S.listItems(b, {}).count, 1); b.close(); ok('záloha databáze do souboru a její otevření');

  console.log(`\n${n} testů prošlo (${db.kind})`);
})().catch(e => { console.error(e); process.exit(1); });

// ---------- import (1.1) ----------
(async () => {
  await new Promise(r => setTimeout(r, 50));
  const fs = require('fs'), path = require('path');
  const X = require('../lib/xlsx'); const I = require('../lib/importer');
  const wb = X.readWorkbook(fs.readFileSync(path.join(__dirname, 'fixtures', 'sample.xlsx')));
  assert.deepEqual(wb.sheets.map(s => s.name), ['stock', '2025', 'sold']);
  assert.equal(wb.sheets[0].rows[1][3].v, 150); assert.ok(/€/.test(wb.sheets[0].rows[1][3].f)); assert.equal(wb.sheets[1].rows[1][7].v, true);
  ok('čtení .xlsx: listy, čísla, formát měny, ano/ne');
  const csv = X.readCsv('Název;SKU;Velikost;Cena\n"Boty; s středníkem";AB1234;42;"1 200 Kč"\n');
  assert.equal(csv.sheets[0].rows[1][0].v, 'Boty; s středníkem'); assert.equal(csv.sheets[0].rows[1][3].v, '1 200 Kč'); ok('čtení CSV se středníky a uvozovkami');
  assert.equal(I.size({ v: 38 + 2 / 3 }), '38 2/3'); assert.equal(I.size({ v: '48 1/2' }), '48.5'); assert.equal(I.size({ v: 44 }), '44'); assert.equal(I.size({ v: '42,5' }), '42.5');
  assert.equal(I.dateOf({ v: '08.01.' }, '2025'), '2025-01-08'); assert.equal(I.dateOf({ v: '6.11' }, '2023'), '2023-11-06'); assert.equal(I.dateOf({ v: '31.02.' }, '2025'), null); assert.equal(I.dateOf({ v: '2024-03-05', f: 'date' }), '2024-03-05');
  assert.deepEqual(I.money({ v: 150, f: '[$€]#,##0' }, 'CZK'), { amount: 15000, cur: 'EUR', guessed: false }); assert.equal(I.money({ v: '2 167,5 Kč' }, 'CZK').amount, 216750);
  assert.equal(I.conditionOf('Half + B-Grade'), 'bez_vika+bgrade'); assert.equal(I.conditionOf('half orange - bgrade'), 'bez_vika+bgrade+oranzova'); assert.equal(I.conditionOf('halfbox blbej label'), 'bez_vika'); assert.equal(I.conditionOf('full'), 'nove'); assert.equal(I.yesNo({ v: 'mám' }), 1); assert.equal(I.yesNo({ v: 'nemam' }), 0);
  ok('import: velikosti, data bez roku, měny, halfbox, mám/nemam');

  const db = new Db(':memory:'); S._seed(db);
  const rate = (cur) => cur === 'CZK' ? 1 : cur === 'EUR' ? 25 : null;
  const inv = I.analyze(db, S, wb, { kind: 'inventory', sheets: ['stock'] }, rate);
  assert.deepEqual(inv.map, { name: 0, sku: 1, size: 2, price: 3, note: 4 }); assert.equal(inv.totals.rows, 5); assert.equal(inv.errors.length, 0); assert.equal(inv.skipped.headings, 2);
  assert.equal(inv.rows[0].priceCzk, 375000); assert.equal(inv.rows[1].condition, 'bez_vika'); assert.equal(inv.rows[2].condition, 'nove'); assert.equal(inv.rows[4].size, 'OS'); assert.equal(inv.rows[3].sku, null);
  const r1 = I.run(db, S, inv, { warehouse_id: 1, source: 'sample.xlsx' });
  assert.equal(r1.created, 5); assert.equal(S.listItems(db, {}).value, 375000 + 130000 * 2 + 162500 + 120000);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM products WHERE sku IS NULL").n, 2); assert.equal(db.get("SELECT brand FROM products WHERE sku = 'FD9871-400'").brand, 'Nike');
  assert.ok(/kurz ČNB/.test(S.listItems(db, { q: 'Test One' }).rows[0].note));
  ok('import inventáře: nadpisy přeskočené, € přepočtené, halfbox, bez SKU, značka z názvu');
  const inv2 = I.analyze(db, S, wb, { kind: 'inventory', sheets: ['stock'] }, rate); assert.equal(inv2.totals.dups, 5); assert.throws(() => I.run(db, S, inv2, { warehouse_id: 1 }), /Není co/);
  ok('opakovaný import inventáře se pozná jako duplicita');

  const sal = I.analyze(db, S, wb, { kind: 'sales', sheets: ['2025'], match: { sheet: 'sold' } }, rate, wb);
  assert.equal(sal.map.date, 6); assert.equal(sal.map.received, 7); assert.equal(sal.map.channel, 5); assert.equal(sal.totals.rows, 3); assert.equal(sal.errors.length, 1);
  assert.deepEqual(sal.match.stats, { exact: 2, loose: 1, none: 0 }); // 1 000 Kč vs 950 Kč → only by SKU and size
  const j4 = sal.rows.find(r => r.sku === 'DH6927-161'); assert.equal(j4.price.cur, 'EUR'); assert.equal(j4.priceCzk, 500000); assert.equal(j4.buyCzk, 375000); assert.equal(j4.profit, 125000); assert.equal(j4.received, 1);
  assert.equal(sal.rows.find(r => r.sku === 'JI4395').size, '38 2/3');
  const ch = Object.fromEntries(sal.channels.map(c => [c.raw, c])); assert.ok(ch['PikaStore'].channel_id); assert.equal(ch['Sneak Emil'].rare, true); // jen 1 prodej → do „Jiné“, jméno zůstane v poznámce
  const r2 = I.run(db, S, sal, { source: 'sample.xlsx', channelMap: { [ch['FB'].key]: 'none' } });
  assert.equal(r2.created, 3); const L = S.listSales(db, {}); assert.equal(L.rows.length, 3); assert.equal(L.totals.profit, 125000 + 30000 + 40000);
  assert.equal(L.rows.find(s => s.sku === 'JI4395').channel_id, null); assert.ok(!S.listChannels(db, { all: true }).some(c => c.name === 'Sneak Emil')); assert.ok(L.rows.some(s => s.channel_name === 'Jiné' && /kde: Sneak Emil/.test(s.note || '')));
  assert.equal(S.listItems(db, {}).count, 5); assert.equal(S.listSales(db, { unreceived: true }).rows.length, 1);
  ok('import prodejů: sloupce, nákupní ceny z druhé tabulky, kanály, peníze přijaty, sklad se nemění');
  assert.equal(I.analyze(db, S, wb, { kind: 'sales', sheets: ['2025'] }, rate).totals.dups, 3); ok('opakovaný import prodejů se pozná jako duplicita');

  assert.equal(S.listImportBatches(db).length, 2);
  S.undoImport(db, r2.batch); assert.equal(S.listSales(db, {}).rows.length, 0);
  const it = S.listItems(db, {}).rows[0]; S.sellItem(db, { item_id: it.id, channel_id: 1, price: '100' });
  assert.throws(() => S.undoImport(db, r1.batch), /prodan/);
  ok('vrácení importu zpět, a ne když už je kus z importu prodaný');
  // ---- running costs ----
  {
    const d2 = new Db(':memory:'); S._seed(d2);
    S.saveExpense(d2, { date: '2026-12-01', category: 'Krabice', description: '50 krabic', amount: '1 250' });
    S.saveExpense(d2, { date: '2026-12-05', category: 'Toner a tisk', amount: '20', currency: 'EUR', fx_rate: '24,5' });
    assert.throws(() => S.saveExpense(d2, { date: '2026-12-05', category: 'Krabice', amount: '' }), /Částka/);
    assert.throws(() => S.saveExpense(d2, { date: '2026-12-05', category: 'Toner a tisk', amount: '5', currency: 'EUR' }), /kurz/);
    const E = S.listExpenses(d2, { from: '2026-12-01', to: '2026-12-31' }); assert.equal(E.total, 125000 + 49000); assert.equal(E.byCategory[0].label, 'Krabice');
    assert.ok(S.expenseCategories(d2).includes('Lepicí pásky'));
    const it2 = S.addItems(d2, { sku: 'X1', name: 'Test bota', size: '42', purchase_price: '1000', condition: 'nove' })[0];
    S.sellItem(d2, { item_id: it2, channel_id: 1, date: '2026-12-10', price: '3000' });
    const D2 = S.dashboard(d2, { from: '2026-12-01', to: '2026-12-31' }); assert.equal(D2.expenses.total, 174000); assert.equal(D2.totals.profit - D2.expenses.total, 200000 - 174000);
    S.deleteExpense(d2, E.rows[0].id); assert.equal(S.listExpenses(d2, {}).rows.length, 1);
    ok('náklady: Kč i €, kategorie, součty, zisk po nákladech v přehledu');
  }
  // ---- tracking numbers, shipped tick, new return steps ----
  {
    const d3 = new Db(':memory:'); S._seed(d3);
    const it3 = S.addItems(d3, { sku: 'T1', name: 'Track bota', size: '43', purchase_price: '1000', condition: 'nove' })[0];
    const sl = S.sellItem(d3, { item_id: it3, channel_id: 1, price: '2000', tracking_no: 'Z 123 456 7890' });
    assert.equal(S.getSale(d3, sl.id).tracking_no, 'Z1234567890'); assert.equal(C.trackingUrl('Z1234567890'), 'https://tracking.packeta.com/cs/?id=Z1234567890');
    S.setSaleShipped(d3, sl.id, true); assert.equal(S.getSale(d3, sl.id).ship_status, 'odeslano'); assert.equal(S.getItem(d3, it3).status, 'odeslano');
    S.setSaleShipped(d3, sl.id, false); assert.equal(S.getSale(d3, sl.id).ship_status, 'ceka');
    let rt = S.createReturn(d3, { sale_id: sl.id, reason: 'velikost', tracking_no: 'RR123456789CZ', carrier: 'cpost' });
    for (const st of ['schvaleno', 'stitek', 'na_ceste', 'prijato']) rt = S.updateReturn(d3, rt.id, { status: st });
    assert.equal(rt.tracking_no, 'RR123456789CZ'); assert.ok(rt.received_at);
    const pu3 = S.savePurchase(d3, { date: '2026-12-01', warehouse_id: 1, tracking_no: '1Z999AA10123456784', lines: [{ sku: 'T2', name: 'Nákup bota', size: '42', unit_price: '500' }] });
    assert.equal(S.getPurchase(d3, pu3.id).tracking_no, '1Z999AA10123456784');
    ok('sledovací čísla u prodeje, vratky a nákupu, odkaz na dopravce, odesláno ano/ne, nové kroky vratky');
  }
  // ---- 1.5: payouts, listings, receiving, bulk edit ----
  {
    const d5 = new Db(':memory:'); S._seed(d5);
    const main = S.listWarehouses(d5).find(w => w.kind === 'main');
    const ext = S.saveWarehouse(d5, { name: 'Příjem', kind: 'own' });
    const ids5 = S.addItems(d5, { sku: 'L1', name: 'List bota', warehouse_id: ext.id, condition: 'nove', lines: [{ size: '42', qty: 3, purchase_price: '1500' }] });
    const plats = S.listingChannels(d5); assert.ok(plats.length >= 7);
    S.setItemListings(d5, ids5[0], [plats[0].id, plats[1].id]);
    assert.equal(S.getItem(d5, ids5[0]).status, 'vystaveno');
    let L5 = S.listItems(d5, {}); const r0 = L5.rows.find(r => r.id === ids5[0]);
    assert.equal(r0.listed.length, 2); assert.equal(r0.missing.length, plats.length - 2);
    assert.equal(S.listItems(d5, { missing: 'none' }).count, 2);
    assert.equal(S.listItems(d5, { missing: String(plats[0].id) }).count, 2);
    assert.equal(S.bulkListings(d5, ids5, { add: [plats[2].id] }), 3);
    assert.equal(S.listItems(d5, { missing: String(plats[2].id) }).count, 0);
    S.setItemListings(d5, ids5[0], [plats[2].id]); assert.equal(S.getItem(d5, ids5[0]).status, 'vystaveno'); // still listed on plats[2]
    S.bulkListings(d5, [ids5[0]], { remove: [plats[2].id] }); assert.equal(S.getItem(d5, ids5[0]).status, 'skladem');
    // switching a platform off removes it from "missing"
    S.saveChannel(d5, { ...plats[6], listing: false }); assert.equal(S.listingChannels(d5).length, plats.length - 1);
    // bulk edit
    assert.equal(S.setItemsFields(d5, ids5, { condition: 'bez_vika+bgrade', location: 'B3' }), 3);
    assert.equal(S.getItem(d5, ids5[1]).condition, 'bez_vika+bgrade'); assert.equal(S.getItem(d5, ids5[1]).location, 'B3');
    // receiving: piece moves to the main warehouse
    const rc = S.receiveItem(d5, ids5[1]); assert.equal(rc.moved, 1); assert.equal(S.getItem(d5, ids5[1]).warehouse_id, main.id);
    assert.equal(S.receiveItem(d5, ids5[1]).moved, 0);
    // a sold piece leaves its listings
    const sl5 = S.sellItem(d5, { item_id: ids5[2], channel_id: plats[2].id, price: '3000', paid_to: 'Banka' });
    assert.equal(S.getItem(d5, ids5[2]).listed.length, 0); assert.equal(S.getSale(d5, sl5.id).paid_to, 'Banka');
    S.updateSale(d5, sl5.id, { paid_to: 'Viktor' }); assert.equal(S.getSale(d5, sl5.id).paid_to, 'Viktor');
    assert.deepEqual(S.payees(d5), ['Banka', 'Viktor']);
    assert.equal(S.listSales(d5, { paid_to: 'viktor' }).rows.length, 1); assert.equal(S.listSales(d5, { paid_to: '__none' }).rows.length, 0);
    S.setSalesPaidTo(d5, [sl5.id], 'Banka', { received: true }); assert.equal(S.getSale(d5, sl5.id).received, 1);
    ok('kam šly peníze, zalistování a chybějící platformy, příjem do hlavního skladu, hromadná úprava');
  }
  // ---- 1.6: calendar reminders, white backgrounds ----
  {
    const d6 = new Db(':memory:'); S._seed(d6);
    const today = C.isoDay(); const y = C.isoDay(new Date(Date.now() - 86400000));
    const a1 = S.saveReminder(d6, { date: today, time: '09:30', title: 'Odeslat balík', color: 'blue' });
    S.saveReminder(d6, { date: y, title: 'Zaplatit krabice' });
    S.saveReminder(d6, { date: '2099-01-01', title: 'Daleko' });
    assert.throws(() => S.saveReminder(d6, { date: today, title: '' }), /Napiš/); assert.throws(() => S.saveReminder(d6, { date: today, title: 'x', time: '25:00' }), /Čas/);
    assert.equal(S.listReminders(d6, { from: today, to: today }).length, 1);
    assert.equal(S.reminderBadge(d6), 2);
    const at = new Date(); at.setHours(9, 0, 0, 0); let due = S.dueReminders(d6, at); assert.deepEqual(due.map(r => r.title), ['Zaplatit krabice']);
    at.setHours(9, 31); due = S.dueReminders(d6, at); assert.equal(due.length, 2);
    S.markRemindersNotified(d6, due.map(r => r.id)); assert.equal(S.dueReminders(d6, at).length, 0);
    S.saveReminder(d6, { ...a1, time: '10:00' }); at.setHours(10, 1); assert.equal(S.dueReminders(d6, at).length, 1); // moved reminder rings again
    S.setReminderDone(d6, a1.id, true); assert.equal(S.reminderBadge(d6), 1);
    S.deleteReminder(d6, a1.id); assert.equal(S.listReminders(d6, {}).length, 2);
    // white background check on raw pixels
    const IC = require('../lib/imagecheck');
    const img = (w, h, bg, alpha = 255) => { const b = Buffer.alloc(w * h * 4); for (let i = 0; i < b.length; i += 4) { b[i] = b[i + 1] = b[i + 2] = bg; b[i + 3] = alpha; } return b; };
    const shoe = (b, w, h) => { for (let y = Math.floor(h * .3); y < h * .7; y++) for (let x = Math.floor(w * .15); x < w * .85; x++) { const i = (y * w + x) * 4; b[i] = 40; b[i + 1] = 60; b[i + 2] = 200; b[i + 3] = 255; } return b; };
    assert.equal(IC.hasWhiteBackground(shoe(img(200, 140, 255), 200, 140), 200, 140), true);
    assert.equal(IC.hasWhiteBackground(shoe(img(200, 140, 0), 200, 140), 200, 140), false);
    assert.equal(IC.hasWhiteBackground(shoe(img(200, 140, 70), 200, 140), 200, 140), false);
    const tr = shoe(img(200, 140, 0, 0), 200, 140); assert.equal(IC.flattenWhite(tr), true); assert.equal(IC.hasWhiteBackground(tr, 200, 140), true);
    ok('kalendář s připomínkami a upozorněním, obrázky jen s bílým pozadím (průhledné → bílé)');
  }
  // ---- 1.7: toe pointing right, Refurbished ----
  {
    const IC = require('../lib/imagecheck');
    const W = 300, H = 200; const b = Buffer.alloc(W * H * 4, 255);
    for (let x = 40; x < 260; x++) { const t = (x - 40) / 220; const top = Math.round(60 + t * t * 70); for (let y = top; y < 160; y++) { const i = (y * W + x) * 4; b[i] = b[i + 1] = b[i + 2] = 30; } }
    assert.equal(IC.toeDirection(b, W, H), 'right'); IC.flipH(b, W, H); assert.equal(IC.toeDirection(b, W, H), 'left');
    const box = Buffer.alloc(W * H * 4, 255); for (let x = 50; x < 250; x++) for (let y = 50; y < 150; y++) box[(y * W + x) * 4] = 0;
    assert.equal(IC.toeDirection(box, W, H), null); // cannot tell → picture is left as it is
    const d7 = new Db(':memory:'); S._seed(d7);
    const shoe = S.addItems(d7, { sku: 'SH1', name: 'Bota', lines: [{ size: '42', purchase_price: '100' }] })[0];
    const tee = S.addItems(d7, { sku: 'TE1', name: 'Triko', category: 'Oblečení', lines: [{ size: 'L', purchase_price: '100' }] })[0];
    const cap = S.addItems(d7, { sku: 'CP1', name: 'Kšiltovka', lines: [{ size: 'OS', purchase_price: '100' }] })[0];
    assert.equal(S.isShoeProduct(d7, S.getItem(d7, shoe).product_id), true);
    assert.equal(S.isShoeProduct(d7, S.getItem(d7, tee).product_id), false);
    assert.equal(S.isShoeProduct(d7, S.getItem(d7, cap).product_id), false);
    S.setItemsFields(d7, [shoe], { condition: 'refurb+bez_vika' });
    assert.equal(C.condLabel(S.getItem(d7, shoe).condition), 'Krabice bez víka · Refurbished');
    assert.equal(S.listItems(d7, { condition: 'refurb' }).count, 1);
    assert.equal(require('../lib/importer').conditionOf('refurbished, half'), 'bez_vika+refurb');
    ok('obrázky bot se špičkou doprava, stav Refurbished');
  }
  // ---- 1.8: sale photos, deleting a sale completely ----
  {
    const d8 = new Db(':memory:'); S._seed(d8);
    const its = S.addItems(d8, { sku: 'D1', name: 'Mazací bota', lines: [{ size: '42', qty: 3, purchase_price: '1000' }] });
    const s1 = S.sellItem(d8, { item_id: its[0], channel_id: 1, price: '2000' });
    let g = S.addSalePhoto(d8, s1.id, 'a.jpg'); g = S.addSalePhoto(d8, s1.id, 'b.jpg'); assert.equal(g.photos.length, 2);
    assert.equal(S.listSales(d8, {}).rows.find(x => x.id === s1.id).photo_count, 2);
    const rm = S.removeSalePhoto(d8, g.photos[0].id); assert.equal(rm.file, 'a.jpg'); assert.equal(rm.sale.photos.length, 1);
    // sold by mistake: the piece comes back
    assert.deepEqual(S.deleteSale(d8, s1.id).files, ['b.jpg']); assert.equal(S.getItem(d8, its[0]).status, 'skladem');
    // sold with a processed return: everything goes, the returned piece stays in stock
    const s2 = S.sellItem(d8, { item_id: its[1], channel_id: 1, price: '2000' });
    const r2 = S.createReturn(d8, { sale_id: s2.id, reason: 'velikost' }); S.addReturnPhoto(d8, r2.id, 'r.jpg');
    S.updateReturn(d8, r2.id, { status: 'prijato' }); S.updateReturn(d8, r2.id, { goods_state: 'ok', status: 'zkontrolovano' });
    assert.equal(S.getItem(d8, its[1]).status, 'skladem');
    assert.deepEqual(S.deleteSale(d8, s2.id).files, ['r.jpg']); assert.equal(S.listReturns(d8, {}).rows.length, 0); assert.equal(S.getItem(d8, its[1]).status, 'skladem');
    // the piece is gone too
    const s3 = S.sellItem(d8, { item_id: its[2], channel_id: 1, price: '2000' });
    assert.equal(S.deleteSales(d8, [s3.id], { removeItem: true }).count, 1); assert.throws(() => S.getItem(d8, its[2]), /neexistuje/);
    assert.equal(S.listSales(d8, {}).rows.length, 0);
    ok('fotky u prodeje, úplné smazání prodeje i s vratkou, kus zpět nebo smazat');
  }
  // ---- 1.9: a week / a day ahead, copying to the next months ----
  {
    const d9 = new Db(':memory:'); S._seed(d9);
    const r = S.saveReminder(d9, { date: '2027-03-20', time: '10:00', title: 'Raffle', remind_week: true, remind_day: true }); d9.run("UPDATE reminders SET created_at = '2027-03-01T10:00:00' WHERE id = ?", r.id);
    const at = (d, h) => { const x = new Date(d + 'T00:00'); x.setHours(h, 0, 0, 0); return x; };
    assert.equal(S.dueReminders(d9, at('2027-03-13', 9)).length, 0);
    let due = S.dueReminders(d9, at('2027-03-13', 11)); assert.deepEqual(due.map(x => x.when), ['week']);
    S.markRemindersNotified(d9, due); assert.equal(S.dueReminders(d9, at('2027-03-15', 11)).length, 0);
    due = S.dueReminders(d9, at('2027-03-19', 10)); assert.deepEqual(due.map(x => x.when), ['day']); S.markRemindersNotified(d9, due);
    due = S.dueReminders(d9, at('2027-03-20', 10)); assert.deepEqual(due.map(x => x.when), ['now']); S.markRemindersNotified(d9, due);
    assert.equal(S.dueReminders(d9, at('2027-03-21', 10)).length, 0);
    // created only 3 days ahead: no late week notice, the day notice comes
    const lt = S.saveReminder(d9, { date: '2027-05-10', title: 'Pozdě', remind_week: true, remind_day: true }); d9.run("UPDATE reminders SET created_at = '2027-05-07T08:00:00' WHERE id = ?", lt.id);
    assert.equal(S.dueReminders(d9, at('2027-05-07', 9)).length, 0); assert.deepEqual(S.dueReminders(d9, at('2027-05-09', 9)).map(x => x.when), ['day']);
    // copies on the same day; the 31st falls on the last day of shorter months
    const e = S.saveReminder(d9, { date: '2027-01-31', title: 'Nájem skladu', remind_day: true });
    assert.deepEqual(S.copyReminderMonths(d9, e.id, 3), ['2027-02-28', '2027-03-31', '2027-04-30']);
    const copies = S.listReminders(d9, { from: '2027-02-01', to: '2027-04-30' }).filter(x => x.title === 'Nájem skladu');
    assert.equal(copies.length, 3); assert.equal(copies[0].remind_day, 1);
    assert.throws(() => S.copyReminderMonths(d9, e.id, 0), /od 1 do 36/);
    ok('připomínky týden a den předem, kopírování na stejný den v dalších měsících');
  }
  // ---- 1.9: customer catalog ----
  {
    const K = require('../lib/catalog');
    const dk = new Db(':memory:'); S._seed(dk);
    const ext = S.saveWarehouse(dk, { name: 'Komise Pepa', kind: 'external', owner: 'Pepa', settle: 'commission', commission_pct: '10', in_catalog: false });
    const a = S.addItems(dk, { sku: 'FD9871-400', name: 'Air Max Plus <script>', brand: 'Nike', condition: 'bez_vika', lines: [{ size: '43', purchase_price: '1' }, { size: '42', qty: 2, purchase_price: '1' }] });
    S.addItems(dk, { sku: 'EXT-12345', name: 'Cizí bota', warehouse_id: ext.id, lines: [{ size: '44', purchase_price: '1' }] });
    const hid = S.addItems(dk, { sku: 'HID-12345', name: 'Skrytá', lines: [{ size: '41', purchase_price: '1' }] });
    const hp = S.getItem(dk, hid[0]); S.saveProduct(dk, { id: hp.product_id, sku: 'HID-12345', name: 'Skrytá', hide_catalog: true });
    S.addItems(dk, { sku: 'TEE-12345', name: 'Triko', lines: [{ size: 'M', purchase_price: '1' }, { size: 'S', purchase_price: '1' }] });
    S.sellItem(dk, { item_id: a[0], channel_id: 1, price: '100' }); // the only 43 is sold
    const data = K.catalogData(dk);
    assert.deepEqual(data.products.map(p => p.name).sort(), ['Air Max Plus <script>', 'Triko']);
    const shoe = data.products.find(p => p.kind === 'boty'); assert.deepEqual(shoe.sizes.map(s => [s.size, s.count]), [['42', 2]]); assert.deepEqual(shoe.sizes[0].cond, ['Krabice bez víka']);
    assert.deepEqual(data.products.find(p => p.kind === 'obleceni').sizes.map(s => s.size), ['S', 'M']);
    const html = K.renderCatalog(data, { title: 'Milda <i>', showSku: false, showCondition: false });
    assert.ok(!html.includes('<script>"') && !html.includes('Air Max Plus <script>') && html.includes('Milda &lt;i&gt;') && html.includes('noindex'));
    assert.ok(!html.includes('FD9871-400') && !html.includes('Krabice bez víka'));
    assert.ok(K.renderCatalog(data, {}).includes('FD9871-400'));
    assert.equal(K.assetHash(Buffer.from('x'), 'index.html').length, 32); assert.ok(/^milda-katalog-[a-f0-9]{10}$/.test(K.projectName()));
    ok('katalog: jen skladem, sklady v katalogu, skryté produkty pryč, velikosti a stav, bezpečné texty');
  }
  // ---- 1.9: publishing to Cloudflare Pages (simulated Cloudflare) ----
  await (async () => {
    const CF = require('../lib/cloudflare'); const calls = []; let known = new Set();
    const res = (result, status = 200) => ({ ok: status < 400, status, json: async () => ({ success: status < 400, result, errors: status < 400 ? [] : [{ code: 8000007, message: 'Project not found' }] }) });
    const fake = async (url, o) => {
      const p = url.replace('https://api.cloudflare.com/client/v4', ''); calls.push([o.method, p, o.headers.Authorization]);
      if (/\/pages\/projects\/milda-x$/.test(p) && o.method === 'GET') return calls.filter(c => c[1].endsWith('/pages/projects')).length ? res({ subdomain: 'milda-x.pages.dev' }) : res(null, 404);
      if (p.endsWith('/pages/projects') && o.method === 'POST') { assert.equal(JSON.parse(o.body).name, 'milda-x'); return res({ subdomain: 'milda-x.pages.dev' }); }
      if (p.endsWith('/upload-token')) return res({ jwt: 'JWT' });
      if (p === '/pages/assets/check-missing') { assert.equal(o.headers.Authorization, 'Bearer JWT'); return res(JSON.parse(o.body).hashes.filter(h => !known.has(h))); }
      if (p === '/pages/assets/upload') { const b = JSON.parse(o.body); for (const x of b) { assert.equal(x.base64, true); assert.ok(x.metadata.contentType); known.add(x.key); } return res(null); }
      if (p === '/pages/assets/upsert-hashes') return res(null);
      if (p.endsWith('/deployments')) { const m = JSON.parse(o.body.get('manifest')); assert.ok(m['/index.html'] && m['/img/a.jpg']); assert.ok(o.body.get('_headers')); return res({ url: 'https://abc.milda-x.pages.dev' }); }
      return res(null, 500);
    };
    const c = CF.client(fake);
    assert.equal(await c.ensureProject('acc', 'TOK', 'milda-x'), 'https://milda-x.pages.dev');
    const files = { 'index.html': Buffer.from('<h1>x</h1>'), 'robots.txt': Buffer.from('no'), 'img/a.jpg': Buffer.from('jpg-bytes') };
    let d = await c.deploy('acc', 'TOK', 'milda-x', files); assert.equal(d.uploaded, 3); assert.equal(d.url, 'https://abc.milda-x.pages.dev');
    files['index.html'] = Buffer.from('<h1>y</h1>'); d = await c.deploy('acc', 'TOK', 'milda-x', files); assert.equal(d.uploaded, 1); // only the changed page goes up again
    const bad = CF.client(async () => ({ ok: false, status: 403, json: async () => ({ success: false, errors: [{ message: 'Authentication error' }] }) }));
    await assert.rejects(() => bad.deploy('acc', 'X', 'p', files), /odmítl token/);
    ok('zveřejnění na Cloudflare Pages: projekt, nahrání jen změněných souborů, chybný token');
  })();
  // ---- 2.0: statistics ----
  {
    const ds = new Db(':memory:'); S._seed(ds);
    const a = S.addItems(ds, { sku: 'ST-1', name: 'Bota A', brand: 'Nike', bought_at: '2026-10-01', lines: [{ size: '42', qty: 3, purchase_price: '1000' }] });
    const b = S.addItems(ds, { sku: 'ST-2', name: 'Bota B', brand: 'Adidas', bought_at: '2026-11-20', lines: [{ size: '44', purchase_price: '2000' }] });
    S.sellItem(ds, { item_id: a[0], channel_id: 1, price: '2000', date: '2026-11-15' });  // previous period
    S.sellItem(ds, { item_id: a[1], channel_id: 1, price: '2500', date: '2026-12-05' });
    S.sellItem(ds, { item_id: b[0], channel_id: 2, price: '1500', date: '2026-12-10' });  // a loss
    S.saveExpense(ds, { date: '2026-12-03', category: 'Krabice', amount: '300' });
    const st = S.stats(ds, { from: '2026-12-01', to: '2026-12-20' });
    assert.equal(st.totals.count, 2); assert.equal(st.totals.revenue, 400000); assert.equal(st.totals.profit, 100000);
    assert.equal(st.totals.net, 70000); assert.equal(st.totals.avgPrice, 200000);
    assert.equal(st.prev.count, 1); assert.equal(st.prevTo, '2026-11-30'); assert.equal(st.prevFrom, '2026-11-11');
    assert.equal(st.totals.avgDays, Math.round((65 + 20) / 2)); // bought 1.10. sold 5.12. = 65 days, 20.11. → 10.12. = 20 days
    assert.equal(st.series.unit, 'day'); assert.equal(st.series.points.length, 20);
    assert.deepEqual(st.by.brand.map(x => [x.label, x.profit]), [['Nike', 150000], ['Adidas', -50000]]);
    assert.deepEqual(st.by.size.map(x => x.label), ['42', '44']);
    assert.equal(st.stock.count, 1); assert.equal(st.stock.byBrand[0].label, 'Nike');
    assert.equal(S.stats(ds, { from: '2026-01-01', to: '2026-12-20' }).series.unit, 'month');
    ok('statistiky: součty, srovnání s předchozím obdobím, doba prodeje, rozpad, stáří skladu');
  }
  // ---- 2.1: cross-listing after a sale ----
  {
    const dx = new Db(':memory:'); S._seed(dx); const P = S.listingChannels(dx); const [A, B, Cc] = P.map(c => c.id);
    // two identical pieces: the second takes over the listings and is put up again where the first sold
    const tw = S.addItems(dx, { sku: 'CL-1', name: 'Cross bota', lines: [{ size: '42', qty: 2, purchase_price: '1500' }] });
    const other = S.addItems(dx, { sku: 'CL-1', name: 'Cross bota', lines: [{ size: '42', purchase_price: '1700' }] })[0]; // different price → not a twin
    S.setItemListings(dx, tw[0], [A, B, Cc]);
    S.sellItem(dx, { item_id: tw[0], channel_id: A, price: '3000' });
    let T = S.listListingTasks(dx); assert.deepEqual(T.map(t => [t.kind, t.channel_id, t.item_id]), [['relist', A, tw[1]]]);
    assert.deepEqual(S.getItem(dx, tw[1]).listed.sort(), [B, Cc].sort()); assert.equal(S.getItem(dx, tw[1]).status, 'vystaveno');
    S.setListingTask(dx, T[0].id, 'done'); assert.deepEqual(S.getItem(dx, tw[1]).listed.sort(), [A, B, Cc].sort()); assert.equal(S.listingTaskBadge(dx), 0);
    // the last piece: taken down everywhere else
    S.sellItem(dx, { item_id: tw[1], channel_id: B, price: '3000' });
    T = S.listListingTasks(dx); assert.deepEqual(T.map(t => [t.kind, t.channel_id]).sort(), [['delist', A], ['delist', Cc]].sort());
    assert.equal(S.getItem(dx, other).listed.length, 0);
    S.setListingTask(dx, T[0].id, 'skipped'); assert.equal(S.listingTaskBadge(dx), 1);
    // sold outside the platforms (Instagram): a twin keeps every listing, nothing to do
    const tw2 = S.addItems(dx, { sku: 'CL-2', name: 'Druhá', lines: [{ size: '44', qty: 2, purchase_price: '900' }] });
    S.setItemListings(dx, tw2[0], [A, B]); const insta = S.listChannels(dx).find(c => c.kind !== 'platform');
    S.sellItem(dx, { item_id: tw2[0], channel_id: insta.id, price: '2000' });
    assert.deepEqual(S.getItem(dx, tw2[1]).listed.sort(), [A, B].sort()); assert.equal(S.listingTaskBadge(dx), 1);
    ok('cross-listing: stejný kus převezme inzeráty a vystaví se znovu, poslední kus se jinde stáhne');
  }
  // ---- 2.3: reading the seller accounts ----
  {
    const PL = require('../lib/platforms');
    assert.deepEqual(['EU43', '45,5', '43 1/3', '43⅓', '42.0', 'O/S', 'XL'].map(PL.normSize), ['43', '45.5', '43 1/3', '43 1/3', '42', 'OS', 'XL']);
    assert.equal(PL.parsePrice('4 590 Kč'), 459000); assert.equal(PL.parsePrice('EUR 60.00'), 6000); assert.equal(PL.parsePrice('122 €'), 12200);
    assert.ok(PL.nameScore("Nike Wmns Dunk Low Next Nature 'Blue Tint'", 'Nike Dunk Low Next Nature Blue Tint (W)') >= 0.6);
    for (const d of PL.DEFS) { if (d.read) new Function('return ' + PL.script(d.read)); if (d.next) new Function('return ' + PL.script(d.next)); }
    const dp = new Db(':memory:'); S._seed(dp); const P = S.listingChannels(dp); const A = P[0].id;
    const dunk = S.addItems(dp, { sku: 'DD1873-400', name: "Nike Dunk Low Next Nature Blue Tint (W)", lines: [{ size: '44', qty: 2, purchase_price: '1500' }] });
    const aj = S.addItems(dp, { sku: 'DC0774-105', name: 'Air Jordan 1 Low Wolf Grey', lines: [{ size: '38', purchase_price: '1500' }] });
    const shox = S.addItems(dp, { sku: 'bez SKU 1', name: "Nike Shox TL Tattoo Black (Women's)", lines: [{ size: '42', purchase_price: '1500' }] });
    const old = S.addItems(dp, { sku: 'OLD-1', name: 'Stará bota', lines: [{ size: '41', purchase_price: '1500' }] });
    S.setItemListings(dp, old[0], [A]); S.setItemListings(dp, dunk[1], [A]);
    const rows = [
      { id: 'u1', sku: 'DD1873-400', name: "Nike Wmns Dunk Low Next Nature 'Blue Tint'", size: '44', price: '2 490 Kč', currency: 'CZK' }, // SKU
      { id: 'c1', name: 'Air Jordan 1 Low Wolf Grey', sku: 'DC0774-105', size: 'EU38', price: 'EUR 60.00', currency: 'EUR' },
      { id: '5185578', name: "Nike Shox TL Tattoo Black (Women's)", size: '42', price: '75 €', currency: 'EUR' }, // by name
      { id: 'x', name: 'Neznámá věc', size: '40', price: '1 000 Kč' },
      { id: 'u2', sku: 'DD1873-400', name: 'Dunk', size: '45', price: '2 490 Kč' }, // size not in stock
    ];
    const r = S.applyPlatformSync(dp, A, rows);
    assert.equal(r.total, 5); assert.equal(r.matched, 3); assert.equal(r.added, 2);
    assert.deepEqual(r.unmatched.map(u => u.reason), ['produkt jsem ve skladu nenašel', 'tahle velikost není skladem']);
    assert.deepEqual(r.gone.map(g => g.id), [old[0]]); // marked here, not on the platform any more
    assert.ok(S.getItem(dp, dunk[1]).listed.includes(A)); assert.equal(S.getItem(dp, dunk[0]).listed.length, 0); // the already-marked piece is the one paired
    assert.ok(S.getItem(dp, aj[0]).listed.includes(A)); assert.equal(S.getItem(dp, shox[0]).status, 'vystaveno');
    const ext = dp.get('SELECT ext_id, ext_price, ext_currency FROM item_listings WHERE item_id = ? AND channel_id = ?', aj[0], A); assert.deepEqual({ ...ext }, { ext_id: 'c1', ext_price: 6000, ext_currency: 'EUR' });
    // qty 2 on one row pairs both pieces; reading again changes nothing
    S.applyPlatformSync(dp, A, [{ sku: 'DD1873-400', name: 'x', size: '44', qty: 2 }]);
    assert.ok(S.getItem(dp, dunk[0]).listed.includes(A));
    const r2 = S.unmarkGone(dp, A, [old[0]]); assert.deepEqual(r2.gone.map(g => g.id).sort(), [aj[0], shox[0]].sort()); // the 2nd reading lacks them; old was unmarked
    assert.equal(S.getItem(dp, old[0]).status, 'skladem');
    assert.equal(S.applyPlatformSync(dp, A, null, { error: 'Nejsi přihlášený.' }).error, 'Nejsi přihlášený.'); assert.equal(S.platformSyncReport(dp, A).error, 'Nejsi přihlášený.');
    ok('platformy: přečtené inzeráty se spárují se skladem podle SKU nebo názvu a velikosti');
  }
  // ---- 2.4: what is left to list, SKUs a platform lacks ----
  {
    const PL = require('../lib/platforms');
    const dm = new Db(':memory:'); S._seed(dm); const P = S.listingChannels(dm); const [A, B] = P.map(c => c.id);
    const a = S.addItems(dm, { sku: 'DD1391-100', name: 'Panda', lines: [{ size: '42', qty: 2, purchase_price: '2000' }, { size: '43', purchase_price: '2000' }] });
    S.setItemListings(dm, a[0], P.map(c => c.id)); // size 42: one piece everywhere → complete
    S.setItemListings(dm, a[2], [A]);
    let mL = S.missingListings(dm);
    assert.deepEqual(mL.rows.map(r => [r.size, r.count, r.missing.length]), [['43', 1, P.length - 1]]);
    assert.equal(mL.platforms.find(p => p.id === A).missing, 0); assert.equal(mL.platforms.find(p => p.id === B).missing, 1);
    assert.equal(S.missingListings(dm, { channel: A }).rows.length, 0);
    // SKU lists
    const b = S.addItems(dm, { sku: 'FZ4811-001', name: 'AJ3 WYWS', lines: [{ size: '38', purchase_price: '3000' }] });
    S.addItems(dm, { sku: 'bez SKU 7', name: 'Bez kódu', lines: [{ size: 'M', purchase_price: '100' }] });
    assert.deepEqual(S.skusToCheck(dm, A).map(x => x.sku), ['FZ4811-001']); // DD1391-100 listed on A, bez SKU skipped
    assert.deepEqual(S.skusToCheck(dm, B).map(x => x.sku), ['FZ4811-001']); // DD1391-100 is listed on every platform
    assert.equal(S.recordSkuCheck(dm, B, { sku: 'FZ4811-001', name: 'AJ3 WYWS', found: false }), 'missing');
    assert.equal(S.recordSkuCheck(dm, B, { sku: 'DD1391-100', name: 'Panda', found: true }), 'found');
    assert.deepEqual(S.skusToCheck(dm, B), []); // both tried this week
    assert.equal(S.skusToCheck(dm, B, { all: true }).length, 1);
    let L = S.listPlatformSkus(dm).find(c => c.id === B); assert.deepEqual(L.skus.map(x => [x.sku, x.status, x.in_stock]), [['FZ4811-001', 'missing', 1]]); assert.equal(L.checked.n, 2);
    assert.equal(S.skuBadge(dm), 1);
    assert.equal(S.missingListings(dm, { channel: B }).rows.find(r => r.sku === 'FZ4811-001').blocked[0], B);
    S.markSkusRequested(dm, B); assert.equal(S.skuBadge(dm), 0);
    S.recordSkuCheck(dm, B, { sku: 'FZ4811-001', found: false }); assert.equal(S.listPlatformSkus(dm).find(c => c.id === B).skus[0].status, 'requested'); // stays requested
    S.recordSkuCheck(dm, B, { sku: 'FZ4811-001', found: true }); assert.equal(S.listPlatformSkus(dm).find(c => c.id === B).skus.length, 0); // added by the shop
    S.addPlatformSku(dm, A, { sku: 'iv4311-100', note: 'napsat' }); L = S.listPlatformSkus(dm).find(c => c.id === A); assert.equal(L.skus[0].sku, 'IV4311-100'); assert.equal(L.skus[0].source, 'manual');
    S.recordSkuCheck(dm, A, { sku: 'IV4311-100', found: true }); assert.equal(S.listPlatformSkus(dm).find(c => c.id === A).skus.length, 1); // manual entries stay until "Už jde"
    S.setPlatformSku(dm, L.skus[0].id, { status: 'done' }); assert.equal(S.listPlatformSkus(dm).find(c => c.id === A).skus.length, 0);
    // judging a search
    const before = ['Nový inzerát', 'Hledat produkt'];
    assert.deepEqual(PL.judgeSku(before, [...before, 'Air Jordan 3 Retro WYWS', 'FZ4811 001'], 'FZ4811-001', 'x'), { found: true });
    assert.equal(PL.judgeSku(before, [...before, "A Ma Maniére x Air Jordan 3 Retro 'While You Were Sleeping'"], 'FZ4811-001', "A Ma Maniére x Air Jordan 3 Retro 'While You Were Sleeping'").found, true);
    assert.deepEqual(PL.judgeSku(before, [...before, 'Nebyly nalezeny žádné výsledky'], 'FZ4811-001', 'x'), { found: false });
    assert.equal(PL.judgeSku(before, before, 'FZ4811-001', 'x').unsure, true);
    new Function('return ' + PL.FIND_INPUT_JS); new Function('return ' + PL.PAGE_LINES_JS);
    ok('chybí zalistovat (hlavní sklad) a seznam SKU, která platforma nemá');
  }
  // ---- 2.5: pairing by hand, remembered pairings, the listing id on after-sale tasks ----
  {
    const PL = require('../lib/platforms');
    const dq = new Db(':memory:'); S._seed(dq); const P = S.listingChannels(dq); const [A, B] = P.map(c => c.id);
    const g = S.addItems(dq, { sku: 'HQ2037-100', name: 'Nike Air Force 1 Low Jewel', lines: [{ size: '40.5', qty: 2, purchase_price: '2000' }] });
    const row = { id: '', name: 'AF1 "Swoosh Gems"', size: '40.5', price: '2 780 Kč', currency: 'CZK' };
    let r = S.applyPlatformSync(dq, A, [row]); assert.equal(r.unmatched.length, 1); // The Beast shows no SKU and another name
    const cand = S.pairCandidates(dq, { name: row.name, size: row.size }); assert.equal(cand[0].size, '40.5');
    r = S.pairListing(dq, A, { row, item_id: g[0] }); assert.equal(r.unmatched.length, 0); assert.ok(S.getItem(dq, g[0]).listed.includes(A));
    assert.equal(S.listAliases(dq, A)[0].key, PL.aliasKey(row));
    r = S.applyPlatformSync(dq, A, [row, row]); assert.equal(r.matched, 2); assert.equal(r.unmatched.length, 0); // remembered: both pieces now
    S.removeAlias(dq, A, PL.aliasKey(row)); assert.equal(S.listAliases(dq, A).length, 0);
    // the after-sale task carries the platform's listing id; moved listings keep theirs
    const h = S.addItems(dq, { sku: 'DD1391-100', name: 'Panda', lines: [{ size: '42', purchase_price: '2000' }] });
    S.applyPlatformSync(dq, B, [{ id: 'L266086', sku: 'DD1391-100', name: 'Panda', size: 'EU42' }]);
    S.setItemListings(dq, h[0], [A, B]);
    const sale = S.sellItem(dq, { item_id: h[0], channel_id: A, price: '3000', date: '2026-12-22' });
    const tk = S.listListingTasks(dq).find(t => t.channel_id === B && t.kind === 'delist'); assert.equal(tk.ext_id, 'L266086');
    // the table of what is left to list: one click marks / unmarks
    S.toggleGroupListing(dq, { product_id: S.getItem(dq, g[0]).product_id, size: '40.5', channel_id: B, on: true });
    assert.equal(S.missingListings(dq).rows.find(x => x.size === '40.5').per[B], 1);
    S.toggleGroupListing(dq, { product_id: S.getItem(dq, g[0]).product_id, size: '40.5', channel_id: B, on: false });
    assert.equal(S.missingListings(dq).rows.find(x => x.size === '40.5').per[B], 0);
    new Function('return ' + PL.findRowJs({ ext_id: 'L1', name: 'x', size: '42' }));
    ok('ruční párování (zapamatuje se), ID inzerátu u úkolů po prodeji, rychlé označení v Chybí zalistovat');
  }
  // ---- 2.5.1: one purchase date for many pieces ----
  {
    const dz = new Db(':memory:'); S._seed(dz);
    const z = S.addItems(dz, { sku: 'DD1391-100', name: 'Panda', lines: [{ size: '42', qty: 3, purchase_price: '2000' }] });
    assert.equal(S.setItemsFields(dz, z.slice(0, 2), { bought_at: '2026-11-03' }), 2);
    assert.deepEqual(z.map(id => S.getItem(dz, id).bought_at), ['2026-11-03', '2026-11-03', null]);
    S.setItemsFields(dz, [z[0]], { bought_at: '' }); assert.equal(S.getItem(dz, z[0]).bought_at, null);
    assert.throws(() => S.setItemsFields(dz, [z[0]], { bought_at: '31.13.2026' }));
    ok('hromadně stejné datum nákupu');
  }
  // ---- 2.5.2: ROI ----
  {
    const dr = new Db(':memory:'); S._seed(dr); const ch = S.listingChannels(dr)[0].id;
    const a = S.addItems(dr, { sku: 'DD1391-100', name: 'Panda', lines: [{ size: '42', qty: 2, purchase_price: '2000' }] });
    S.sellItem(dr, { item_id: a[0], channel_id: ch, price: '3000', fees: '200', date: '2026-12-01' }); // profit 800 on 2000
    S.sellItem(dr, { item_id: a[1], channel_id: ch, price: '2400', date: '2026-12-02' });              // profit 400 on 2000
    const st = S.stats(dr, { from: '2026-12-01', to: '2026-12-31' });
    assert.equal(Math.round(st.totals.roi * 10) / 10, 30); // 1200 / 4000
    S.saveExpense(dr, { date: '2026-12-05', category: 'Krabice', amount: '1000' });
    const st2 = S.stats(dr, { from: '2026-12-01', to: '2026-12-31' });
    assert.equal(Math.round(st2.totals.roiNet * 10) / 10, 4); // (1200-1000)/(4000+1000)
    assert.ok(st.by.channel[0].roi > 29);
    const d = S.dashboard(dr, { from: '2026-12-01', to: '2026-12-31' }); assert.equal(Math.round(d.totals.roi), 30);
    ok('ROI ve statistikách a v přehledu (i po nákladech)');
  }
  // ---- 2.7: private orders, investments, shipping labels ----
  await (async () => {
    const dp = new Db(':memory:'); S._seed(dp);
    // private orders
    const o1 = S.savePrivateOrder(dp, { date: '2026-12-20', shop: 'Alza', item: 'Sluchátka', price: '7 990', currency: 'CZK', tracking_no: 'Z 123 4567 890', carrier: 'zasilkovna', eta: '2026-12-21', status: 'na_ceste' });
    S.savePrivateOrder(dp, { date: '2026-12-01', item: 'Bunda', status: 'doruceno' });
    assert.throws(() => S.savePrivateOrder(dp, { date: '2026-12-01' }), /objednal/);
    let L = S.listPrivateOrders(dp, { status: 'open' }); assert.equal(L.rows.length, 1); assert.equal(L.rows[0].tracking_no, 'Z1234567890'); assert.equal(L.spentOpen, 799000); assert.equal(L.onWay, 1);
    S.setPrivateOrderStatus(dp, o1, 'doruceno'); assert.equal(S.listPrivateOrders(dp, { status: 'open' }).rows.length, 0); assert.equal(S.listPrivateOrders(dp, { q: 'bunda' }).rows.length, 1);
    // investments: 2 ETF buys + 1 partial sell, BTC with history; values in Kč
    const INV = require('../lib/invest');
    const etf = S.saveAsset(dp, { kind: 'etf', name: 'Vanguard FTSE All-World', symbol: 'vwce.de', currency: 'EUR' });
    const btc = S.saveAsset(dp, { kind: 'crypto', name: 'Bitcoin', symbol: 'BTC-EUR', currency: 'EUR' });
    S.saveInvTx(dp, { asset_id: etf, date: '2026-01-05', qty: '10', price: '100', fees: '2', fx_rate: '25' });
    S.saveInvTx(dp, { asset_id: etf, date: '2026-06-01', qty: '10', price: '120', fx_rate: '24' });
    S.saveInvTx(dp, { asset_id: etf, date: '2026-09-01', type: 'sell', qty: '5', price: '130', fx_rate: '24' });
    assert.throws(() => S.saveInvTx(dp, { asset_id: etf, date: '2026-10-01', type: 'sell', qty: '100', price: '1', fx_rate: '24' }), /držíš jen 15/);
    S.saveInvTx(dp, { asset_id: btc, date: '2026-03-01', qty: '0,01', price: '60000', fx_rate: '25' });
    const yahoo = (closes, cur, price) => ({ chart: { result: [{ meta: { currency: cur, regularMarketPrice: price }, timestamp: closes.map(c => Date.parse(c[0] + 'T00:00:00Z') / 1000), indicators: { quote: [{ close: closes.map(c => c[1]) }] } }] } });
    const pe = INV.parseChart(yahoo([['2026-01-05', 100], ['2026-06-01', 120], ['2026-12-14', 140]], 'EUR', 140)); assert.equal(pe.points.length, 3); assert.equal(pe.price, 140);
    S.storePrices(dp, etf, pe); S.storePrices(dp, btc, INV.parseChart(yahoo([['2026-03-02', 60000], ['2026-12-14', 80000]], 'EUR', 80000)));
    S.storeFx(dp, 'EUR', INV.parseChart(yahoo([['2026-01-05', 25], ['2026-12-14', 24.5]], 'CZK', 24.5)));
    assert.throws(() => INV.parseChart({ chart: { result: null, error: { description: 'No data found, symbol may be delisted' } } }), /delisted/);
    const P = S.investments(dp);
    const e = P.rows.find(r => r.id === etf); assert.equal(e.qty, 15); assert.equal(e.symbol, 'VWCE.DE');
    assert.equal(Math.round(e.value), Math.round(15 * 140 * 24.5)); // 51450
    const b = P.rows.find(r => r.id === btc); assert.equal(Math.round(b.value), Math.round(0.01 * 80000 * 24.5));
    assert.ok(P.etf.value > 0 && P.crypto.value > 0); assert.ok(P.history.length > 40); assert.equal(Math.round(P.history[P.history.length - 1].value), Math.round(P.total.value));
    assert.ok(P.history[0].invested > 0 && P.history[0].crypto === 0);
    assert.deepEqual(INV.parseSearch({ quotes: [{ symbol: 'VWCE.DE', longname: 'Vanguard FTSE All-World', quoteType: 'ETF', exchDisp: 'XETRA' }, { symbol: 'BTC-EUR', shortname: 'Bitcoin EUR', quoteType: 'CRYPTOCURRENCY' }, { symbol: 'X', quoteType: 'OPTION' }] }).map(x => x.kind), ['etf', 'crypto']);
    // Zásilkovna: XML request, packet created, PDF label, faults readable
    const PK = require('../lib/packeta'); const sent = [];
    const fake = async (url, o) => { sent.push(o.body); const m = o.body.match(/^<(\w+)>/)[1];
      const ok = (r) => ({ text: async () => `<response><status>ok</status><result>${r}</result></response>` });
      if (!o.body.includes('<apiPassword>tajne</apiPassword>')) return { text: async () => '<response><status>fault</status><fault>IncorrectApiPasswordFault</fault><string>Incorrect API password.</string></response>' };
      if (m === 'createPacket') return o.body.includes('<addressId>') ? ok('<id>1234567890</id><barcode>Z1234567890</barcode><barcodeText>Z 123 4567 890</barcodeText>') : { text: async () => '<response><status>fault</status><fault>PacketAttributesFault</fault><string>Invalid attributes</string><detail><attributes><fault><name>addressId</name><fault>Neplatné místo</fault></fault></attributes></detail></response>' };
      if (m === 'packetLabelPdf') return ok(Buffer.from('%PDF-1.4 fake').toString('base64'));
      return ok(''); };
    await assert.rejects(() => PK.client('spatne', { fetchFn: fake }).createPacket({}), /Incorrect API password/);
    const pk = PK.client('tajne', { fetchFn: fake });
    const form = S.labelInput({ carrier: 'zasilkovna', name: 'Jan', surname: 'Novák', phone: '+420777111222', point_id: '12345', value: '3000', cod: '', weight: '1,2', currency: 'CZK', delivery: 'point' });
    assert.throws(() => S.labelInput({ name: 'Jan', surname: 'N', phone: '1', value: '1', weight: '1', delivery: 'point' }), /výdejního místa/);
    assert.throws(() => S.labelInput({ name: 'Jan', surname: 'N', value: '1', weight: '1', point_id: '1' }), /e-mail nebo telefon/);
    assert.throws(() => S.labelInput({ name: 'Jan', surname: 'N', phone: '1', value: '1', weight: '1', delivery: 'home' }), /adresu/);
    form.number = 'MSM1';
    const res = await pk.createPacket(PK.attributes(form, { eshop: 'Milda' })); assert.equal(res.barcode, 'Z1234567890');
    assert.ok(sent[1].includes('<addressId>12345</addressId>') && sent[1].includes('<eshop>Milda</eshop>') && !sent[1].includes('<cod>'));
    const home = PK.attributes({ ...form, home: true, street: 'Dlouhá', house_number: '5', city: 'Praha', zip: '11000' }); assert.equal(home.addressId, 106); assert.equal(home.houseNumber, '5');
    assert.equal((await pk.labelPdf('1234567890')).toString(), '%PDF-1.4 fake'); assert.ok(sent[2].includes('<format>A6 on A6</format>'));
    await assert.rejects(() => pk.createPacket({ number: '1' }), /addressId: Neplatné místo/);
    const ch = S.listingChannels(dp)[0].id; const it = S.addItems(dp, { sku: 'DD1391-100', name: 'Panda', lines: [{ size: '42', purchase_price: '2000' }] });
    const sale = S.sellItem(dp, { item_id: it[0], channel_id: ch, price: '3000', date: '2026-12-20' });
    assert.ok(S.salesToShip(dp).some(x => x.id === (sale.id || sale)));
    const lid = S.saveLabel(dp, { ...form, sale_id: sale.id || sale }, { ...res, file: '/tmp/x.pdf' });
    assert.equal(dp.get('SELECT tracking_no, carrier FROM sales WHERE id = ?', sale.id || sale).tracking_no, 'Z1234567890');
    assert.equal(S.listLabels(dp, { q: 'novák' })[0].id, lid);
    // goals
    const g1 = S.saveGoal(dp, { name: 'Rezerva', target: '100 000', saved: '20000', horizon: 'long', deadline: '2027-12-22' });
    assert.throws(() => S.saveGoal(dp, { name: 'X', target: '0' }), /větší než 0/);
    S.addToGoal(dp, g1, { amount: '5000', note: 'výplata' }); assert.throws(() => S.addToGoal(dp, g1, { amount: '-999999' }), /ubrat nejde/);
    let G = S.listGoals(dp); let g = G.rows[0]; assert.equal(g.saved, 2500000); assert.equal(g.left, 7500000); assert.equal(g.pct, 25); assert.ok(g.perMonth > 0); assert.equal(g.moves[0].amount, 500000);
    assert.equal(G.long.count, 1); assert.equal(G.short.count, 0);
    S.addToGoal(dp, g1, { amount: '75000' }); assert.ok(S.listGoals(dp).rows[0].done_at); assert.equal(S.listGoals(dp).long.count, 0); // reached → done
    S.saveGoal(dp, { id: g1, name: 'Rezerva', target: '150000', saved: '100000', horizon: 'long' }); assert.equal(S.listGoals(dp).rows[0].moves.length, 2);
    const ge = S.saveGoal(dp, { name: 'Auto', target: '10000', saved: '2500', currency: 'EUR', horizon: 'short' });
    dp.run("INSERT OR REPLACE INTO fx_rates (currency, date, rate) VALUES ('EUR', '2026-12-21', 25)");
    G = S.listGoals(dp); assert.equal(G.rows.find(x => x.id === ge).currency, 'EUR'); assert.equal(G.short.currency, 'EUR'); assert.equal(G.short.target, 1000000);
    S.saveGoal(dp, { name: 'Kolo', target: '20000', horizon: 'short' }); G = S.listGoals(dp); assert.equal(G.short.currency, 'CZK'); assert.equal(G.short.target, 25000000 + 2000000); assert.ok(G.short.mixed);
    // Trading 212 positions → assets (existing by name, new ones created with an opening purchase), broker's price kept over Yahoo
    const t = S.storeT212(dp, [{ ticker: 'VWCEd_EQ', name: 'Vanguard FTSE All-World', currency: 'EUR', qty: 15.5, avg: 118.2, price: 141.3, value: 2190.15, cost: 1832.1, wallet: 'EUR', createdAt: '2025-03-03T10:00:00Z' },
      { ticker: 'CSPXl_EQ', name: 'iShares Core S&P 500', currency: 'USD', qty: 2, avg: 600, price: 650, value: 1250, cost: 1150, wallet: 'EUR', createdAt: '2026-02-01T10:00:00Z' }], { fxFor: () => 22 });
    assert.deepEqual(t, { updated: 2, created: 1, opened: 1 });
    const vw = dp.get("SELECT * FROM inv_assets WHERE t212_ticker = 'VWCEd_EQ'"); assert.equal(vw.id, etf); assert.equal(vw.price, 141.3);
    S.storePrices(dp, etf, INV.parseChart(yahoo([['2026-12-14', 139]], 'EUR', 139))); assert.equal(dp.get('SELECT price FROM inv_assets WHERE id = ?', etf).price, 141.3);
    const cs = dp.get("SELECT * FROM inv_assets WHERE t212_ticker = 'CSPXl_EQ'"); const ctx = dp.get('SELECT * FROM inv_tx WHERE asset_id = ?', cs.id); assert.equal(ctx.qty, 2); assert.equal(ctx.price, 600); assert.equal(ctx.fx_rate, 22); assert.equal(ctx.date, '2026-02-01');
    const det = S.assetDetail(dp, etf); assert.equal(det.txs.length, 3); assert.ok(det.prices.length >= 3);
    // Trading 212 history: fills replace the opening purchase, never twice; dividends once
    const items = [{ order: { ticker: 'CSPXl_EQ', side: 'BUY', instrument: { ticker: 'CSPXl_EQ', name: 'iShares Core S&P 500', currency: 'USD' } }, fill: { id: 11, price: 590, quantity: 1, filledAt: '2026-02-01T10:00:00Z', walletImpact: { taxes: [{ currency: 'USD', quantity: 0.5 }] } } },
      { order: { ticker: 'CSPXl_EQ', side: 'BUY', instrument: { ticker: 'CSPXl_EQ', name: 'iShares Core S&P 500', currency: 'USD' } }, fill: { id: 12, price: 610, quantity: 1.5, filledAt: '2026-05-01T10:00:00Z' } },
      { order: { ticker: 'CSPXl_EQ', side: 'SELL', instrument: { ticker: 'CSPXl_EQ', name: 'iShares Core S&P 500', currency: 'USD' } }, fill: { id: 13, price: 640, quantity: -0.5, filledAt: '2026-08-01T10:00:00Z' } },
      { order: { ticker: 'AAPL_US_EQ', side: 'BUY', instrument: { ticker: 'AAPL_US_EQ', name: 'Apple', currency: 'USD' } }, fill: { id: 14, price: 200, quantity: 0.1, filledAt: '2026-06-01T10:00:00Z' } },
      { order: { ticker: 'X', status: 'CANCELLED' }, fill: null }].map(INV.t212Fill).filter(Boolean);
    assert.equal(items.length, 4); assert.equal(items[0].fees, 0.5); assert.equal(items[2].side, 'sell'); assert.equal(items[2].qty, 0.5);
    let tf = S.storeT212Fills(dp, items, { fxFor: () => 23 }); assert.deepEqual(tf, { added: 4, known: 0, created: 1 });
    const cTx = dp.all('SELECT * FROM inv_tx WHERE asset_id = ? ORDER BY date', cs.id); assert.equal(cTx.length, 3); assert.ok(cTx.every(x => x.ext_ref)); // opening purchase gone
    tf = S.storeT212Fills(dp, items, { fxFor: () => 23 }); assert.equal(tf.added, 0); assert.equal(tf.known, 4);
    assert.equal(S.investments(dp).rows.find(r => r.id === cs.id).qty, 2);
    assert.equal(INV.t212Position({ instrument: { ticker: 'A', name: 'A', currency: 'EUR' }, quantity: 1, averagePricePaid: 2, currentPrice: 3, walletImpact: { currentValue: 3, totalCost: 2, currency: 'EUR' } }).value, 3);
    assert.equal(S.storeT212Dividends(dp, [{ ref: 'D1', ticker: 'CSPXl_EQ', paidOn: '2026-06-10', amount: 1.25, currency: 'EUR', type: 'ORDINARY' }]), 1);
    assert.equal(S.storeT212Dividends(dp, [{ ref: 'D1', ticker: 'CSPXl_EQ', paidOn: '2026-06-10', amount: 1.25, currency: 'EUR' }]), 0); assert.equal(S.dividends(dp).rows[0].asset_id, cs.id);
    // investment goals: monthly contribution and long-term target
    const thisM = C.isoDay().slice(0, 7);
    S.saveInvTx(dp, { asset_id: etf, date: thisM + '-01', qty: '2', price: '100', fx_rate: '25' }); // 5000 Kč this month into ETF
    const gm = S.saveInvGoal(dp, { kind: 'monthly', scope: 'etf', amount: '4000', currency: 'CZK', start: '2026-01-01' });
    const gl = S.saveInvGoal(dp, { kind: 'long', scope: 'all', amount: '1000000', currency: 'CZK', measure: 'value', deadline: '2036-12-31' });
    assert.throws(() => S.saveInvGoal(dp, { kind: 'monthly', scope: 'asset', amount: '1' }), /Vyber investici/);
    const IG = S.invGoals(dp); const m1 = IG.find(g => g.id === gm), l1 = IG.find(g => g.id === gl);
    assert.ok(m1.done >= 5000 - 0.01); assert.equal(m1.left, 0); assert.ok(m1.months[m1.months.length - 1].met); assert.ok(m1.streak >= 1); assert.ok(m1.daysLeft >= 0);
    assert.ok(l1.current > 0 && l1.left > 0 && l1.perMonth > 0 && l1.monthsLeft > 100);
    S.saveInvGoal(dp, { id: gm, kind: 'monthly', scope: 'etf', amount: '400', currency: 'EUR', start: '2026-01-01' });
    assert.ok(Math.abs(S.invGoals(dp).find(g => g.id === gm).targetCzk - 10000) < 1); // 400 € at the latest rate 25
    ok('objednávky, investice (ETF, krypto, historie v Kč, Trading 212, cíle investic), štítky Zásilkovny a cíle (Kč i €)');
  })();
  // ---- 3.0: notebook ----
  {
    const dn = new Db(':memory:'); S._seed(dn);
    const a = S.saveNote(dn, { body: 'Nákup\n☐ krabice\n☑ páska\nnezapomenout toner' }).id;
    const b = S.saveNote(dn, { body: 'Nápady na Vánoce', folder: 'Osobní' }).id;
    S.saveNote(dn, { body: '' }); // empty note
    let L = S.listNotes(dn); assert.equal(L.length, 3); const na = L.find(n => n.id === a); assert.equal(na.title, 'Nákup'); assert.deepEqual(na.tasks, { open: 1, done: 1 }); assert.ok(na.preview.includes('krabice'));
    S.pinNote(dn, b, true); assert.equal(S.listNotes(dn)[0].id, b);
    assert.equal(S.listNotes(dn, { folder: 'Osobní' }).length, 1); assert.equal(S.listNotes(dn, { folder: '__none' }).length, 2); assert.equal(S.listNotes(dn, { q: 'toner' })[0].id, a);
    S.addNoteFolder(dn, 'Práce'); let F = S.noteFolders(dn); assert.deepEqual(F.folders.map(f => [f.name, f.count]), [['Osobní', 1], ['Práce', 0]]); assert.equal(F.all, 3);
    S.moveNote(dn, a, 'Práce'); S.renameNoteFolder(dn, 'Práce', 'Byznys'); assert.equal(S.getNote(dn, a).folder, 'Byznys');
    S.deleteNoteFolder(dn, 'Byznys'); assert.equal(S.getNote(dn, a).folder, null);
    S.deleteNote(dn, a); assert.equal(S.listNotes(dn).length, 2); assert.equal(S.listNotes(dn, { trash: true })[0].id, a); assert.equal(S.noteFolders(dn).trash, 1);
    S.restoreNote(dn, a); assert.equal(S.listNotes(dn).length, 3);
    const empty = S.listNotes(dn).find(n => n.title === 'Nová poznámka').id; S.deleteNote(dn, empty); assert.ok(!S.getNote(dn, empty)); // an empty note just goes away
    S.deleteNote(dn, a); dn.run("UPDATE notes SET deleted_at = '2020-01-01' WHERE id = ?", a); S.emptyNoteTrash(dn, { olderThanDays: 30 }); assert.ok(!S.getNote(dn, a));
    const before = S.getNote(dn, b).updated_at; S.saveNote(dn, { id: b, body: 'Nápady na Vánoce' }); assert.equal(S.getNote(dn, b).updated_at, before); // unchanged text keeps its time
    ok('zápisník: složky, připnuté, úkoly ☐/☑, hledání, nedávno smazané');
  }
  // ---- 2.6.1: return to stock ----
  {
    const dt = new Db(':memory:'); S._seed(dt); const ch = S.listingChannels(dt)[0].id;
    const a = S.addItems(dt, { sku: 'DD1391-100', name: 'Panda', lines: [{ size: '42', purchase_price: '2000' }] });
    const sale = S.sellItem(dt, { item_id: a[0], channel_id: ch, price: '3000', date: '2026-12-01' });
    const ret = S.createReturn(dt, { sale_id: sale.id || sale, reason: 'jine', reported_at: '2026-12-05' });
    const rid = ret.id || ret;
    assert.equal(S.getReturn(dt, rid).canStock, true);
    S.returnToStock(dt, rid, { goods_state: 'damaged' });
    let it = S.getItem(dt, a[0]); assert.equal(it.status, 'skladem'); assert.ok(C.condFlags(it.condition).includes('bgrade'));
    assert.equal(S.getReturn(dt, rid).status, 'zkontrolovano'); assert.equal(S.getReturn(dt, rid).canStock, false);
    assert.throws(() => S.returnToStock(dt, rid, {}), /zpracované/);
    // going back a step: the piece leaves the warehouse again, condition as before; forward again puts it back
    S.setItemListings(dt, a[0], [ch]);
    S.updateReturn(dt, rid, { status: 'na_ceste' });
    it = S.getItem(dt, a[0]); assert.equal(it.status, 'vraceno'); assert.ok(!C.condFlags(it.condition).includes('bgrade')); assert.equal(it.listed.length, 0);
    assert.equal(S.getReturn(dt, rid).applied, 0); assert.equal(S.getReturn(dt, rid).status, 'na_ceste');
    S.updateReturn(dt, rid, { status: 'zkontrolovano', goods_state: 'ok' }); assert.equal(S.getItem(dt, a[0]).status, 'skladem');
    S.updateReturn(dt, rid, { status: 'zamitnuto' }); assert.notEqual(S.getItem(dt, a[0]).status, 'skladem');
    S.updateReturn(dt, rid, { status: 'zkontrolovano', goods_state: 'ok' }); assert.equal(S.getItem(dt, a[0]).status, 'skladem');
    // sold again meanwhile → cannot go back
    const again = S.sellItem(dt, { item_id: a[0], channel_id: ch, price: '2900', date: '2026-12-10' });
    assert.throws(() => S.updateReturn(dt, rid, { status: 'prijato' }), /nejde vrátit zpět/);
    // an imported return: no piece in the app → a new piece from the sale
    const imp = dt.run(`INSERT INTO sales (source, name, sku, size, channel_id, currency, fx_rate, price, fees, shipping, purchase_price, wh_kind, date, ship_status, created_at) VALUES ('import','AJ1 Low','DC0774-105','38',?, 'CZK',1, 300000,0,0, 150000,'own','2026-10-01','doruceno',?)`, ch, '2026-10-01').id;
    const ir = dt.run(`INSERT INTO returns (sale_id, reported_at, reason, status, status_at, goods_state, refund, applied, created_at) VALUES (?, '2026-10-02', 'jine', 'vyreseno', '2026-10-02', 'ok', 300000, 1, '2026-10-02')`, imp).id;
    assert.deepEqual(S.stockableReturns(dt).map(r => r.id), [ir]);
    const res = S.returnToStock(dt, ir, {}); assert.equal(res.created, true);
    it = S.getItem(dt, res.item_id); assert.equal(it.status, 'skladem'); assert.equal(it.size, '38'); assert.equal(it.purchase_price, 150000);
    assert.equal(dt.get('SELECT item_id FROM sales WHERE id = ?', imp).item_id, res.item_id); assert.equal(S.stockableReturns(dt).length, 0);
    ok('vratka do skladu: zkontroluje a vrátí kus, u vratky z importu vytvoří nový kus');
  }
  // ---- 2.6: NordicSneakers Seller API ----
  await (async () => {
    const NS = require('../lib/nordicapi');
    // a fake NordicSneakers that answers like the documentation says
    const live = [{ id: 'L1', slug: 'panda', name: 'Nike Dunk Low Panda', sku: 'DD1391-100', size: '42', payout_amount: { amount: 90, currency: 'EUR' }, vat_type: 'Margin scheme', note: '', is_consigned: false },
      { id: 'L2', slug: 'aj3', name: 'Air Jordan 3', sku: 'FZ4811-001', size: '38,5', payout_amount: { amount: 150, currency: 'EUR' }, vat_type: 'Margin scheme', note: '', is_consigned: true }];
    const calls = []; let n = 100;
    const fake = async (url, o) => {
      const u = new URL(url); const body = o.body ? JSON.parse(o.body) : null; calls.push([o.method, u.pathname + u.search, body, o.headers.Authorization]);
      const json = (status, d) => ({ ok: status < 300, status, text: async () => JSON.stringify(d) });
      if (o.headers.Authorization !== 'Bearer nsk_test') return json(401, { error: 'Unauthorized' });
      const p = u.pathname.replace('/seller/api', '');
      if (p === '/me') return json(200, { username: 'milda', preferred_currency: 'EUR', vacation_mode: false });
      if (p === '/listings' && o.method === 'GET') { const c = u.searchParams.get('is_consigned') === 'true'; const rows = live.filter(l => l.is_consigned === c); return json(200, { listings: u.searchParams.get('page') === '1' ? rows : [], total: rows.length, page: 1, limit: 100 }); }
      if (p === '/listings' && o.method === 'POST') { const made = body.filter(r => r.terms_accepted && r.vat_type === 'Margin scheme' && r.sku === 'DD1391-100').map(r => ({ id: 'L' + (++n), sku: r.sku, size: r.size, name: 'Nike Dunk Low Panda', payout_amount: { amount: r.payout_amount, currency: r.currency }, is_consigned: false })); live.push(...made); return json(201, { listings: made }); }
      if (p === '/listings' && o.method === 'DELETE') { const ids = body.listing_ids.filter(id => live.some(l => l.id === id && !l.is_consigned)); return json(200, { message: `${ids.length} listings deleted`, deleted_ids: ids }); }
      if (p === '/products' && o.method === 'POST') return json(200, /DD1391/i.test(body.query) ? [{ slug: 'panda', skus: ['DD1391-100', 'DD1503-101'], name: 'Nike Dunk Low Panda', sizes: ['42', '42 2/3'] }] : []);
      if (p === '/lowest-asks') return json(200, body.pairs.map(x => ({ slug: 'panda', size: x.size, vat_type: x.vat_type, is_consigned: false, lowest_ask: { amount: 85.5, currency: 'EUR' }, is_my_listing: false })));
      if (p === '/orders') return json(200, { total: 1, page: 1, limit: 100, orders: u.searchParams.get('is_consigned') === 'true' ? [] : [{ reference_id: 'NS9522', status: 'Pending', is_shipped: false, is_paid: false, sold_at: '2026-12-21T17:34:00', item: live[0] }] });
      if (p === '/product-requests') return json(201, { ok: true });
      return json(404, { error: 'nope' });
    };
    await assert.rejects(() => NS.client('spatny', { fetchFn: fake }).me(), /odmítl API klíč/);
    const api = NS.client('nsk_test', { fetchFn: fake, wait: async () => {} });
    assert.equal((await api.me()).username, 'milda');
    const L = await api.listings(); assert.deepEqual(L.map(l => l.id), ['L1', 'L2']);
    assert.equal(NS.toNordicSize('42.5'), '42,5'); assert.equal(NS.toNordicSize('EU 43⅓'), '43 1/3');
    assert.ok(NS.knowsSku(await api.search('dd1391-100'), 'DD1391-100')); assert.ok(!NS.knowsSku(await api.search('XX'), 'XX123-456'));
    assert.equal((await api.lowestAsks([{ sku: 'DD1391-100', size: '42.5' }]))[0].size, '42,5');
    await assert.rejects(() => api.create([{ sku: 'DD1391-100', size: '42', payout: 90, currency: 'EUR' }], { termsAccepted: false }), /podmínky/);
    const made = await api.create([{ sku: 'DD1391-100', size: '42', payout: 88, currency: 'EUR' }], { termsAccepted: true }); assert.equal(made.length, 1);
    assert.equal(calls.find(c => c[0] === 'POST' && c[1] === '/seller/api/listings')[2][0].vat_type, 'Margin scheme');
    assert.deepEqual((await api.remove(['L1', 'L2'])).deleted_ids, ['L1']); // consigned cannot be deleted
    assert.ok((await api.requestProduct('XX123-456', 'Please add')).ok);
    // through the app: reading pairs pieces, an order becomes a sale, other platforms get their tasks
    const dn = new Db(':memory:'); S._seed(dn); const P = S.listingChannels(dn); const A = P[0].id, B = P[1].id;
    const pc = S.addItems(dn, { sku: 'DD1391-100', name: 'Nike Dunk Low Panda', lines: [{ size: '42', purchase_price: '2000' }] });
    S.setItemListings(dn, pc[0], [B]);
    const rep = S.applyPlatformSync(dn, A, L.map(NS.rowOf)); assert.equal(rep.matched, 1); assert.equal(rep.unmatched.length, 1);
    const ords = (await api.orders({ group: 'unshipped' })).map(o => ({ ref: o.reference_id, status: o.status, sold_at: o.sold_at, listing_id: o.item.id, sku: o.item.sku, name: o.item.name, size: o.item.size, payout: o.item.payout_amount.amount, currency: o.item.payout_amount.currency }));
    let r2 = S.storePlatformOrders(dn, A, ords, { via: 'api' }); assert.equal(r2.orders[0].item_id, pc[0]);
    const done = S.recordPlatformOrder(dn, A, { ref: 'NS9522', fx_rate: '25' });
    assert.equal(S.getItem(dn, pc[0]).status !== 'skladem', true); assert.equal(done.report.orders.length, 0);
    const sale = dn.get("SELECT * FROM sales WHERE order_no = 'NS9522'"); assert.equal(sale.currency, 'EUR'); assert.equal(sale.price, 9000); assert.equal(sale.date, '2026-12-21');
    assert.ok(S.listListingTasks(dn).some(t => t.channel_id === B && t.kind === 'delist'));
    assert.throws(() => S.recordPlatformOrder(dn, A, { ref: 'NS9522', fx_rate: '25' }));
    const pd = S.addItems(dn, { sku: 'DD1391-100', name: 'Nike Dunk Low Panda', lines: [{ size: '42.5', purchase_price: '2000' }] });
    S.markListedVia(dn, pd[0], A, { id: 'L999', price: 88, currency: 'EUR' });
    assert.deepEqual({ ...dn.get('SELECT ext_id, ext_price FROM item_listings WHERE item_id = ?', pd[0]) }, { ext_id: 'L999', ext_price: 8800 });
    // an order already written down (imported, no order number) → pair instead of a second sale
    const old = dn.run(`INSERT INTO sales (source, name, sku, size, currency, fx_rate, price, fees, shipping, wh_kind, date, ship_status, created_at) VALUES ('import','Nike Air Max 1','FZ5808-102','42','EUR',25, 12530,0,0,'own','2026-12-08','doruceno','x')`).id;
    let rr = S.storePlatformOrders(dn, A, [{ ref: 'NS13738', status: 'Delivered', sold_at: '2026-12-08T10:00:00', listing_id: 'X1', sku: 'FZ5808-102', name: 'Nike Air Max 1 Essential', size: '42', payout: 125.3, currency: 'EUR', consigned: true },
      { ref: 'BTB0519', status: 'Delivered', sold_at: '2026-11-19T10:00:00', listing_id: 'X2', sku: 'IB1087-500', name: 'Nike Shox TL', size: '40', payout: 107, currency: 'EUR', consigned: true }], { via: 'api' });
    assert.equal(rr.orders.find(o => o.ref === 'NS13738').candidates, 1); assert.equal(rr.orders.find(o => o.ref === 'BTB0519').candidates, 0);
    const al = S.autoLinkOrders(dn, A); assert.equal(al.linked, 1); assert.deepEqual(al.report.orders.map(o => o.ref), ['BTB0519']);
    assert.equal(dn.get('SELECT order_no, channel_id FROM sales WHERE id = ?', old).order_no, 'NS13738');
    const man = dn.run(`INSERT INTO sales (source, name, sku, size, currency, fx_rate, price, fees, shipping, wh_kind, date, ship_status, created_at) VALUES ('manual','Shox','IB1087-500','40.5','CZK',1, 260000,0,0,'own','2026-11-20','doruceno','x')`).id;
    assert.ok(S.orderSaleCandidates(dn, A, rr.orders[1], { q: 'shox' }).some(x => x.id === man));
    assert.equal(S.linkOrderToSale(dn, A, 'BTB0519', man).orders.length, 0);
    S.storePlatformOrders(dn, A, [{ ref: 'NS1', sold_at: '2026-01-01', sku: 'A1', name: 'x', size: '1', payout: 1, currency: 'EUR' }]);
    assert.equal(S.ignoreOrder(dn, A, 'NS1').orders.length, 0);
    ok('NordicSneakers API: klíč, inzeráty, vystavení (Margin scheme), stažení, katalog, objednávky → prodej');
  })();
  // ---- picture search helpers (StockX, 360°, GOAT) ----
  {
    const X = require('../lib/stockx');
    const p = { sku: 'FD9871-400', name: 'Nike Air Max Plus Blue Topaz Gold' };
    assert.equal(X.verify({ style: 'FD9871-400', title: '' }, p), true);
    const urls = X.imageUrls({ og: '', img: 'https://images.stockx.com/360/Nike-X/Images/Nike-X/Lv2/img01.jpg?w=576', frames: ['https://images.stockx.com/360/Nike-X/Images/Nike-X/Lv2/img01.jpg'] }, 'https://stockx.com/nike-x');
    assert.ok(/\/360\/.*img01\.jpg$/.test(urls[0])); assert.ok(/Nike-X-Product\.jpg/.test(urls[urls.length - 1]));
    assert.ok(/^https:\/\/images\.stockx\.com\/images\/Nike-Air-Max-Plus-Product/.test(X.imageUrls({ og: 'https://images.stockx.com/images/Nike-Air-Max-Plus-Product.jpg?x=1' }, null)[0]));
    const tiles = [{ name: 'Nike Air Max Plus White', href: 'https://www.goat.com/sneakers/air-max-plus-604133-139' }, { name: "Nike Wmns Air Max Plus 'University Blue Topaz Gold'", href: 'https://www.goat.com/sneakers/wmns-air-max-plus-university-blue-topaz-gold-fd9871-400', img: 'https://image.goat.com/x.jpg' }];
    const gc = X.goatCandidates(tiles, p); assert.equal(gc.length, 1); assert.ok(gc[0].href.endsWith('fd9871-400'));
    assert.equal(X.goatVerify({ title: "Buy Nike Wmns Air Max Plus 'University Blue Topaz Gold' - FD9871 400 | GOAT" }, p, ''), true);
    assert.equal(X.goatVerify({ title: 'Buy Nike Air Max Plus White - 604133 139 | GOAT' }, p, 'https://www.goat.com/sneakers/air-max-plus-604133-139'), false);
    assert.equal(X.goatImage({ og: 'https://image.goat.com/og.jpg' }, null), 'https://image.goat.com/og.jpg');
    assert.equal(X.goatImage({ og: '', img: '' }, gc[0]), 'https://image.goat.com/x.jpg');
    for (const k of ['SEARCH_JS', 'PRODUCT_JS', 'RECT_JS', 'GOAT_SEARCH_JS', 'GOAT_PRODUCT_JS']) new Function('return ' + X[k]);
    ok('hledání obrázků: 360° snímky ze StockX a záloha přes GOAT podle SKU');
  }
  // ---- colours of rows ----
  { const X = require('../lib/xlsx'); assert.equal(X.colorName('#FF0000'), 'red'); assert.equal(X.colorName('#FFC000'), 'orange'); assert.equal(X.colorName('#A9D18E'), 'green'); assert.equal(X.colorName('#FFFFFF'), null);
    ok('barvy řádků: červená, oranžová, zelená, bílá se ignoruje'); }
  // ---- Claude assistant: tools on real data, tool loop against a fake Anthropic API ----
  { const svc = S; const A = require('../lib/assistant'); const db = new Db(':memory:'); svc._seed(db); const ch = svc.listingChannels(db)[0].id;
    const ids = svc.addItems(db, { sku: 'DD1391-100', name: 'Dunk Panda', lines: [{ size: '42', qty: 2, purchase_price: '2000' }] }); svc.sellItem(db, { item_id: ids[0], channel_id: ch, price: '3000', date: C.isoDay() });
    const sk = A.run(svc, db, 'hledat_sklad', { q: 'panda' }); assert.equal(sk.pocet, 1); assert.equal(sk.kusy[0].nakup_kc, 2000);
    const pr = A.run(svc, db, 'hledat_prodeje', {}); assert.equal(pr.soucty.zisk_kc, 1000);
    let calls = 0, sent = [];
    const fake = async (url, o) => { const b = JSON.parse(o.body); sent.push(b); assert.equal(o.headers['x-api-key'], 'sk-ant-test'); calls++;
      if (calls === 1) return { ok: true, status: 200, text: async () => JSON.stringify({ stop_reason: 'tool_use', content: [{ type: 'text', text: 'Podívám se.' }, { type: 'tool_use', id: 't1', name: 'hledat_prodeje', input: {} }, { type: 'tool_use', id: 't2', name: 'pridat_pripominku', input: { title: 'Poslat Pandy', date: '2027-01-05' } }] }) };
      const last = b.messages[b.messages.length - 1]; assert.equal(last.role, 'user'); assert.equal(last.content[0].tool_use_id, 't1'); assert.ok(last.content[0].content.includes('"zisk_kc":1000'));
      return { ok: true, status: 200, text: async () => JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Zisk je **1 000 Kč**.' }] }) }; };
    const tools = []; const r = await A.chat({ key: 'sk-ant-test', model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: 'Jaký mám zisk?' }], page: 'Přehled', svc, db, fetchFn: fake, onTool: (l) => tools.push(l) });
    assert.equal(r.text, 'Zisk je **1 000 Kč**.'); assert.equal(calls, 2); assert.equal(sent[0].model, 'claude-sonnet-5-5'); assert.ok(sent[0].system.includes('Přehled'));
    assert.deepEqual(r.actions.length, 1); assert.equal(svc.listReminders(db, { from: '2027-01-01', to: '2027-01-31' }).length, 1); assert.equal(tools.length, 2);
    const bad = async () => ({ ok: false, status: 401, text: async () => '{"error":{"message":"invalid x-api-key"}}' });
    await assert.rejects(A.chat({ key: 'x', messages: [{ role: 'user', content: 'a' }], svc, db, fetchFn: bad }), /odmítl API klíč/);
    ok('asistent Claude: nástroje nad daty, smyčka s nástroji, připomínka, špatný klíč'); }
  { const db = new Db(':memory:'); S._seed(db); const ch = S.listingChannels(db)[0].id; const ids = S.addItems(db, { sku: 'X1', name: 'Test', lines: [{ size: '42', qty: 1, purchase_price: '1000' }] });
    const sid = S.sellItem(db, { item_id: ids[0], channel_id: ch, price: '2000', date: C.isoDay() }).id || S.listSales(db, {}).rows[0].id;
    assert.equal(S.getSale(db, sid).packed, 0); S.setSalePacked(db, sid, true); assert.equal(S.getSale(db, sid).packed, 1);
    S.updateSale(db, sid, { packed: false }); assert.equal(S.getSale(db, sid).packed, 0); ok('prodej: zaškrtnutí Zabaleno'); }
  { const db = new Db(':memory:'); S._seed(db); const ids = S.addItems(db, { sku: 'X2', name: 'Test', lines: [{ size: '42', qty: 2, purchase_price: '1000' }] });
    S.sellItem(db, { item_id: ids[0], channel_id: 'new', channel_new: 'Kamarád Petr', price: '2000', date: C.isoDay() });
    S.sellItem(db, { item_id: ids[1], channel_id: 'new', channel_new: 'kamarád petr', price: '2100', date: C.isoDay() });
    const rows = S.listSales(db, {}).rows; assert.ok(rows.every(r => r.channel_name === 'Kamarád Petr')); assert.equal(S.listChannels(db).filter(c => /petr/i.test(c.name)).length, 1);
    assert.throws(() => S.addManualSale(db, { name: 'Y', channel_id: 'new', channel_new: '', price: '100', date: C.isoDay() }), /odběratele/);
    ok('prodej: ručně napsaný odběratel se uloží a příště se nabídne'); }
  // ---- synchronisation between computers ----
  { const Y = require('../lib/sync'); const fs = require('fs'), os = require('os'), path = require('path');
    { const P = require('path'); const b = P.join('C:', 'OneDrive', 'MSM'); assert.equal(Y.baseFolder(P.join(b, Y.SUBDIR, Y.SUBDIR)), b); assert.equal(Y.baseFolder(b), b); assert.equal(Y.baseFolder(P.join(b, Y.SUBDIR) + P.sep), b); }
    assert.equal(Y.tableOf('INSERT OR REPLACE INTO inv_prices (a) VALUES (1)'), 'inv_prices'); assert.equal(Y.tableOf('  UPDATE sales SET x=1'), 'sales'); assert.equal(Y.tableOf('DELETE FROM items WHERE id=1'), 'items');
    assert.equal(Y.counts('UPDATE sales SET packed=1'), true); assert.equal(Y.counts('INSERT INTO activity (a) VALUES (1)'), false); assert.equal(Y.counts("INSERT INTO settings (key) VALUES ('x')"), false);
    // decisions
    assert.equal(Y.decide({ meta: {}, remote: null, dirty: false }), 'push');
    assert.equal(Y.decide({ meta: { baseHash: 'a' }, remote: null, dirty: false }), 'none');
    assert.equal(Y.decide({ meta: {}, remote: { hash: 'a' }, dirty: true }), 'first');
    assert.equal(Y.decide({ meta: { baseHash: 'a' }, remote: { hash: 'a' }, dirty: true }), 'push');
    assert.equal(Y.decide({ meta: { baseHash: 'a' }, remote: { hash: 'a' }, dirty: false }), 'none');
    assert.equal(Y.decide({ meta: { baseHash: 'a' }, remote: { hash: 'b' }, dirty: false }), 'pull');
    assert.equal(Y.decide({ meta: { baseHash: 'a' }, remote: { hash: 'b' }, dirty: true }), 'conflict');
    assert.equal(Y.decide({ meta: { baseHash: 'a', unconfirmed: true, pushedRev: 5 }, remote: { hash: 'b', rev: 5 }, dirty: false }), 'conflict');
    assert.equal(Y.decide({ meta: { baseHash: 'a', unconfirmed: true, pushedRev: 5 }, remote: { hash: 'b', rev: 6 }, dirty: false }), 'pull');
    assert.equal(Y.decide({ meta: { baseHash: 'a' }, remote: { hash: 'b', schema: 99 }, dirty: false, schema: 50 }), 'newer-app');
    // keys and machine preferences never leave the computer, and survive a pull
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sy-')); const f1 = path.join(tmp, 'a.db'); const a = new Db(f1); S._seed(a);
    S.setSettings(a, { t212: { keyEnc: 'SECRET' }, assistant: { keyEnc: 'K' }, cloudflare: { project: 'p', tokenEnc: 'T' }, labels: { eshop: 'Milda', packetaEnc: 'P' }, openAtLogin: true, autoBackup: true });
    const keep = Y.localPart(a); a.backupTo(path.join(tmp, 'out.db')); a.close();
    const out = new Db(path.join(tmp, 'out.db')); Y.stripLocal(out); const so = S.getSettings(out);
    assert.equal(so.t212, undefined); assert.equal(so.assistant, undefined); assert.equal(so.cloudflare.tokenEnc, undefined); assert.equal(so.cloudflare.project, 'p'); assert.equal(so.labels.packetaEnc, undefined); assert.equal(so.labels.eshop, 'Milda'); assert.equal(so.autoBackup, true);
    Y.putLocalPart(out, keep); const sb = S.getSettings(out); assert.equal(sb.t212.keyEnc, 'SECRET'); assert.equal(sb.cloudflare.tokenEnc, 'T'); assert.equal(sb.cloudflare.project, 'p'); assert.equal(sb.labels.packetaEnc, 'P'); assert.equal(sb.openAtLogin, true); out.close();
    // photos copied both ways, nothing overwritten
    const d1 = path.join(tmp, 'p1'), d2 = path.join(tmp, 'p2'); fs.mkdirSync(d1); fs.mkdirSync(d2); fs.writeFileSync(path.join(d1, 'a.jpg'), 'A'); fs.writeFileSync(path.join(d2, 'b.jpg'), 'B'); fs.writeFileSync(path.join(d2, 'a.jpg'), 'keep');
    assert.equal(await Y.mirror(d1, d2), 0); assert.equal(await Y.mirror(d2, d1), 1); assert.equal(fs.readFileSync(path.join(d1, 'b.jpg'), 'utf8'), 'B'); assert.equal(fs.readFileSync(path.join(d2, 'a.jpg'), 'utf8'), 'keep');
    // the other computer is "open" only with a fresh heartbeat
    const pc = path.join(tmp, 'pocitace'); fs.mkdirSync(pc); fs.writeFileSync(path.join(pc, 'x.json'), JSON.stringify({ id: 'x', name: 'Notebook', open: true, at: new Date().toISOString() })); fs.writeFileSync(path.join(pc, 'me.json'), JSON.stringify({ id: 'me', open: true, at: new Date().toISOString() }));
    const ds = Y.devices(tmp, 'me'); assert.equal(ds.length, 1); assert.equal(ds[0].online, true); assert.equal(Y.devices(tmp, 'me', Date.now() + 600000)[0].online, false);
    // a write hook only fires for real changes
    const h = new Db(':memory:'); S._seed(h); const seen = []; h.onWrite = (q) => seen.push(Y.tableOf(q)); S.saveNote(h, { body: 'Ahoj' }); assert.ok(seen.includes('notes'));
    const rd = path.join(tmp, 'rr'); fs.mkdirSync(rd);
    fs.writeFileSync(path.join(rd, 'stav.json'), JSON.stringify({ rev: 17, hash: 'a', at: '2027-01-01T20:27:00Z', deviceName: 'PC' })); fs.writeFileSync(path.join(rd, 'data.db'), 'A');
    fs.writeFileSync(path.join(rd, 'stav-NOTEBOOK.json'), JSON.stringify({ rev: 18, hash: 'b', at: '2027-01-01T20:28:00Z', deviceName: 'NOTEBOOK' })); fs.writeFileSync(path.join(rd, 'data-NOTEBOOK.db'), 'B');
    const rr = Y.readRemote(rd); assert.equal(rr.deviceName, 'NOTEBOOK'); assert.ok(rr.dataFile.endsWith('data-NOTEBOOK.db')); assert.equal(rr.copies.length, 2);
    Y.dropCopies(rd); assert.deepEqual(fs.readdirSync(rd).sort(), ['data.db', 'stav.json']); assert.equal(Y.readRemote(path.join(tmp, 'nic')), null);
    fs.rmSync(tmp, { recursive: true, force: true }); ok('synchronizace: dvojí kopie od cloudu; rozhodování, klíče zůstávají v počítači, fotky oběma směry, druhý počítač'); }
  console.log(`\nVšechny testy importu prošly`);
})().catch(e => { console.error(e); process.exit(1); });
