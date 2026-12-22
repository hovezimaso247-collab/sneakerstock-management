// Investments (ETF and crypto): holdings from buy/sell transactions, prices and history from Yahoo Finance,
// values in Kč. Pure functions here; fetching is done by the main process.
'use strict';

const YAHOO = 'https://query1.finance.yahoo.com';
const chartUrl = (symbol, range = 'max', interval = '1wk') => `${YAHOO}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`;
const searchUrl = (q) => `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0`;
const fxSymbol = (cur) => `${cur}CZK=X`;
const isoOf = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);

// { chart: { result: [{ meta: { currency, regularMarketPrice }, timestamp: [...], indicators: { quote: [{ close: [...] }] } }] } }
function parseChart(json) {
  const r = json && json.chart && json.chart.result && json.chart.result[0];
  if (!r) { const e = json && json.chart && json.chart.error; throw new Error(e && e.description ? e.description : 'Yahoo Finance nevrátil data.'); }
  const ts = r.timestamp || []; const close = ((r.indicators && r.indicators.quote && r.indicators.quote[0]) || {}).close || [];
  const points = []; for (let i = 0; i < ts.length; i++) if (close[i] != null && isFinite(close[i])) points.push({ date: isoOf(ts[i]), close: Number(close[i]) });
  const meta = r.meta || {};
  return { currency: meta.currency || null, price: meta.regularMarketPrice != null ? Number(meta.regularMarketPrice) : (points.length ? points[points.length - 1].close : null), name: meta.longName || meta.shortName || null, points };
}
function parseSearch(json) {
  return ((json && json.quotes) || []).filter(q => q.symbol && ['ETF', 'CRYPTOCURRENCY', 'EQUITY', 'MUTUALFUND', 'INDEX'].includes(q.quoteType))
    .map(q => ({ symbol: q.symbol, name: q.longname || q.shortname || q.symbol, type: q.quoteType, exchange: q.exchDisp || q.exchange || '', kind: q.quoteType === 'CRYPTOCURRENCY' ? 'crypto' : 'etf' }));
}

// the last known value on or before a day (series sorted by date)
function at(series, date) {
  if (!series || !series.length) return null;
  let lo = 0, hi = series.length - 1, best = null;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (series[mid].date <= date) { best = series[mid]; lo = mid + 1; } else hi = mid - 1; }
  return best ? best.close : null;
}
// weekly days from a start to today
function weeks(from, to) { const out = []; const d = new Date(from + 'T12:00:00Z'); const end = new Date(to + 'T12:00:00Z'); while (d <= end) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 7); } if (out[out.length - 1] !== to) out.push(to); return out; }

// assets: [{ id, kind, name, symbol, currency, price, manual_price }]
// txs: [{ asset_id, date, type: buy|sell, qty, price, fees, fx_rate }] (price and fees in the asset currency, fx_rate = Kč per unit)
// prices: { [asset_id]: [{ date, close }] }, fx: { [currency]: [{ date, close }] }, fxNow: { [currency]: rate }
function portfolio({ assets, txs, prices = {}, fx = {}, fxNow = {}, today }) {
  today = today || new Date().toISOString().slice(0, 10);
  const rate = (cur, date) => cur === 'CZK' ? 1 : (date ? at(fx[cur], date) : null) ?? fxNow[cur] ?? (fx[cur] && fx[cur].length ? fx[cur][fx[cur].length - 1].close : null);
  const rows = assets.map(a => {
    const t = txs.filter(x => x.asset_id === a.id).sort((p, q) => p.date.localeCompare(q.date) || p.id - q.id);
    let qty = 0, cost = 0, costCzk = 0, realized = 0, investedCzk = 0;
    for (const x of t) {
      const fxr = x.fx_rate || rate(a.currency, x.date) || 0;
      if (x.type === 'sell') {
        const avg = qty > 0 ? cost / qty : 0, avgCzk = qty > 0 ? costCzk / qty : 0; const q = Math.min(x.qty, qty);
        realized += (x.qty * x.price - (x.fees || 0)) * fxr - q * avgCzk; cost -= q * avg; costCzk -= q * avgCzk; qty -= q; investedCzk -= (x.qty * x.price - (x.fees || 0)) * fxr;
      } else { qty += x.qty; cost += x.qty * x.price + (x.fees || 0); costCzk += (x.qty * x.price + (x.fees || 0)) * fxr; investedCzk += (x.qty * x.price + (x.fees || 0)) * fxr; }
    }
    const price = a.manual_price != null ? a.manual_price : a.price != null ? a.price : at(prices[a.id], today);
    const fxr = rate(a.currency, null);
    const value = price != null && fxr ? qty * price * fxr : null;
    return { ...a, qty, avg: qty > 0 ? cost / qty : null, costCzk, investedCzk, realized, price, fx: fxr, value, gain: value != null ? value - costCzk : null, gainPct: value != null && costCzk > 0 ? (value - costCzk) / costCzk * 100 : null, txCount: t.length };
  });
  const sum = (list, k) => list.reduce((s, r) => s + (r[k] || 0), 0);
  const part = (kind) => { const l = rows.filter(r => !kind || r.kind === kind); const v = sum(l, 'value'), c = sum(l, 'costCzk'); return { value: v, cost: c, gain: v - c, gainPct: c > 0 ? (v - c) / c * 100 : null, realized: sum(l, 'realized'), count: l.filter(r => r.qty > 0).length }; };
  // history: holdings at each week × that week's price × that week's rate; invested = buys − sells so far
  const first = txs.length ? txs.map(x => x.date).sort()[0] : null;
  const history = [];
  if (first) for (const d of weeks(first, today)) {
    const pt = { date: d, value: 0, invested: 0, etf: 0, crypto: 0, etfIn: 0, cryptoIn: 0 };
    for (const a of assets) {
      let qty = 0, inv = 0;
      for (const x of txs) if (x.asset_id === a.id && x.date <= d) { const amt = (x.qty * x.price + (x.type === 'sell' ? -(x.fees || 0) : (x.fees || 0))) * (x.fx_rate || rate(a.currency, x.date) || 0); if (x.type === 'sell') { qty -= x.qty; inv -= amt; } else { qty += x.qty; inv += amt; } }
      if (!qty && !inv) continue;
      const p = d === today && a.manual_price != null ? a.manual_price : at(prices[a.id], d) ?? (d === today ? a.price : null) ?? a.manual_price ?? null;
      const v = p != null ? Math.max(0, qty) * p * (rate(a.currency, d) || 0) : 0;
      pt.value += v; pt.invested += inv; pt[a.kind] += v; pt[a.kind + 'In'] += inv;
    }
    history.push(pt);
  }
  return { rows, total: part(), etf: part('etf'), crypto: part('crypto'), history };
}

// Trading 212 → app rows (history item: { order: { ticker, side, currency, instrument }, fill: { id, price, quantity, filledAt, walletImpact: { taxes } } })
function t212Fill(it) {
  const o = it.order || {}, f = it.fill || {}, ins = o.instrument || {};
  if (f.id == null || !f.quantity || !f.price) return null;
  const cur = ins.currency || o.currency;
  const fees = ((f.walletImpact && f.walletImpact.taxes) || []).filter(t => !t.currency || t.currency === cur).reduce((a, t) => a + Math.abs(t.quantity || 0), 0);
  return { ref: 't212:' + f.id, ticker: o.ticker || ins.ticker, name: ins.name || o.ticker || ins.ticker, currency: cur, side: (o.side === 'SELL' || f.quantity < 0) ? 'sell' : 'buy', qty: Math.abs(f.quantity), price: f.price, date: String(f.filledAt || o.createdAt).slice(0, 10), fees };
}
function t212Position(p) {
  const i = p.instrument || {}; if (!i.ticker) return null; const w = p.walletImpact || {};
  return { ticker: i.ticker, name: i.name || i.ticker, isin: i.isin, currency: i.currency, qty: p.quantity, avg: p.averagePricePaid, price: p.currentPrice, value: w.currentValue, cost: w.totalCost, wallet: w.currency, createdAt: p.createdAt };
}
module.exports = { t212Fill, t212Position, YAHOO, chartUrl, searchUrl, fxSymbol, parseChart, parseSearch, at, weeks, portfolio };
