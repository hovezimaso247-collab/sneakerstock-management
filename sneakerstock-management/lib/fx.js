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

module.exports = { parseCnb, cnbUrl, rateFor };
