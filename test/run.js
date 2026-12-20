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
  S.addItems(db, { sku: 'dd1391-100', size: '44', purchase_price: '2550', condition: 'nove_bez' }); const it44 = S.listItems(db, { size: '44' }).rows[0].id;
  assert.equal(db.all('SELECT * FROM products').length, 1); ok('přidání kusů: více velikostí a počtů, párování podle SKU');
  throwsMsg(() => S.addItems(db, { sku: 'NEW-1', size: '42', purchase_price: '100', condition: 'nove' }), /název/);
  throwsMsg(() => S.addItems(db, { sku: 'DD1391-100', size: '42', purchase_price: 'abc', condition: 'nove' }), /platná částka/);
  throwsMsg(() => S.addItems(db, { sku: 'DD1391-100', size: '42', purchase_price: '100' }), /stav zboží/); ok('povinná pole a kontrola ceny');
  assert.equal(S.listItems(db, { q: 'panda' }).count, 4); assert.equal(S.listItems(db, { size: '42' }).count, 2); assert.equal(S.listItems(db, { condition: 'nove_bez' }).count, 1);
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
  throwsMsg(() => S.updateReturn(db, ret.id, { goods_state: 'unsellable' }), /zpracované/);
  throwsMsg(() => S.deleteSale(db, sale.id), /vratka/);
  S.updateReturn(db, ret.id, { status: 'vyreseno' }); ok('vratka V pořádku: kus zpět Skladem v cílovém skladu, zisk přepočítaný, nejde vrátit zpět');
  // the returned item can be sold again
  const s5 = S.sellItem(db, { item_id: made[1], channel_id: ig.id, date: '2026-12-20', price: '3800' });
  assert.equal(s5.fin.profit, 380000 - 250000); ok('vrácený kus jde prodat znovu');

  // ---- returns: damaged, unsellable, rejected ----
  let r2 = S.createReturn(db, { sale_id: s3.id, reason: 'poskozeno', refund: '180' });
  r2 = S.updateReturn(db, r2.id, { goods_state: 'damaged', new_condition: 'poskozena', status: 'zkontrolovano' });
  assert.equal(S.getItem(db, made[2]).condition, 'poskozena'); assert.equal(S.getItem(db, made[2]).status, 'skladem');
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
