// Exchange rates from the Czech National Bank (ČNB): the official rate for the day of the sale.
'use strict';

// "19.12.2026 #245\nzemě|měna|množství|kód|kurz\nEMU|euro|1|EUR|24,330\n…" → { date: '2026-12-19', rates: { EUR: 24.33, … } }
function parseCnb(text) {
  const lines = String(text).trim().split(/\r?\n/);
  const m = (lines[0] || '').match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/); if (!m) throw new Error('ČNB vrátila neznámý formát kurzů.');
  const date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; const rates = {};
  for (const l of lines.slice(2)) {
    const p = l.split('|'); if (p.length < 5) continue;
    const amount = Number(p[2]), rate = Number(p[4].replace(',', '.'));
    if (amount > 0 && rate > 0) rates[p[3].trim()] = Math.round(rate / amount * 1e6) / 1e6;
  }
  return { date, rates };
}
const cnbUrl = (iso) => { const [y, mo, d] = iso.split('-'); return `https://www.cnb.cz/cs/financni-trhy/devizovy-trh/kurzy-devizoveho-trhu/kurzy-devizoveho-trhu/denni_kurz.txt?date=${d}.${mo}.${y}`; };

// rate of one currency for a day: from the database if known, otherwise from ČNB (and stored).
// On weekends and holidays ČNB answers with the last valid day, which is what the law uses too.
async function rateFor(db, svc, currency, iso, fetchImpl = fetch) {
  if (currency === 'CZK') return { rate: 1, date: iso };
  const cached = svc.cachedRate(db, currency, iso); if (cached) return { rate: cached, date: iso };
  const r = await fetchImpl(cnbUrl(iso)); if (!r.ok) throw new Error(`ČNB neodpověděla (chyba ${r.status}). Kurz můžeš vyplnit ručně.`);
  const { date, rates } = parseCnb(await r.text());
  if (!rates[currency]) throw new Error(`ČNB nemá kurz pro ${currency}. Vyplň ho ručně.`);
  svc.saveRates(db, iso, rates);
  return { rate: rates[currency], date };
}

// whole year at once: "Datum|1 AUD|…|1 EUR|…\n02.01.2025|15,064|…|25,185|…" (a new header line can appear mid-year)
function parseCnbYear(text) {
  const out = {}; let head = null;
  for (const line of String(text).split(/\r?\n/)) {
    const p = line.split('|'); if (p.length < 2) continue;
    if (/^datum/i.test(p[0])) { head = p.slice(1).map(h => { const m = h.trim().match(/^(\d+)\s+([A-Z]{3})$/); return m ? { amount: Number(m[1]), code: m[2] } : null; }); continue; }
    const m = p[0].match(/^(\d{2})\.(\d{2})\.(\d{4})$/); if (!m || !head) continue;
    const iso = `${m[3]}-${m[2]}-${m[1]}`; const day = out[iso] = {};
    p.slice(1).forEach((v, i) => { const h = head[i]; const r = Number(String(v).replace(',', '.')); if (h && r > 0) day[h.code] = Math.round(r / h.amount * 1e6) / 1e6; });
  }
  return out;
}
const cnbYearUrl = (y) => `https://www.cnb.cz/cs/financni-trhy/devizovy-trh/kurzy-devizoveho-trhu/kurzy-devizoveho-trhu/rok.txt?rok=${y}`;
// loads the given years into the database (once per year), then answers "rate of CUR on day X" from it.
// A weekend or holiday gets the last rate before it, like ČNB itself.
async function rateBook(db, svc, years, fetchImpl = fetch) {
  const today = new Date().toISOString().slice(0, 10);
  for (const y of [...new Set(years)].filter(Boolean).sort()) {
    const have = db.get('SELECT COUNT(*) AS n, MAX(date) AS last FROM fx_rates WHERE date >= ? AND date <= ?', `${y}-01-01`, `${y}-12-31`);
    const complete = have.n > 200 && (String(y) < today.slice(0, 4) || have.last >= today);
    if (complete) continue;
    const r = await fetchImpl(cnbYearUrl(y)); if (!r.ok) throw new Error(`ČNB neodpověděla (kurzy ${y}, chyba ${r.status}).`);
    const days = parseCnbYear(await r.text());
    db.tx(() => { for (const [d, rates] of Object.entries(days)) svc.saveRates(db, d, rates); });
  }
  return (cur, iso) => {
    if (!cur || cur === 'CZK') return 1;
    const row = db.get('SELECT rate FROM fx_rates WHERE currency = ? AND date <= ? ORDER BY date DESC LIMIT 1', cur, iso) || db.get('SELECT rate FROM fx_rates WHERE currency = ? ORDER BY date ASC LIMIT 1', cur);
    return row ? row.rate : null;
  };
}

module.exports = { parseCnb, cnbUrl, rateFor, parseCnbYear, cnbYearUrl, rateBook };
