// Zásilkovna (Packeta) REST/XML API: https://www.zasilkovna.cz/api/rest/ — POST an XML body whose root element is the method,
// answer <response><status>ok|fault</status><result>…</result> or <fault>…</fault><string>…</string><detail>…</detail></response>.
'use strict';
const URL = 'https://www.zasilkovna.cz/api/rest/';
const FORMATS = ['A6 on A6', 'A7 on A7', 'A6 on A4', 'A7 on A4', '105x35mm on A4', 'A8 on A8'];
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const tag = (name, v) => v == null || v === '' ? '' : `<${name}>${typeof v === 'object' ? Object.entries(v).map(([k, x]) => tag(k, x)).join('') : esc(v)}</${name}>`;
const unesc = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const pick = (xml, name) => { const m = String(xml).match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`)); return m ? m[1] : null; };
function parse(xml) {
  const status = pick(xml, 'status');
  if (status === 'ok') return { ok: true, result: pick(xml, 'result') };
  // validation faults list the wrong attributes: <detail><attributes><fault><name>phone</name><fault>…</fault></fault>…
  const details = [...String(xml).matchAll(/<fault>\s*<name>([^<]+)<\/name>\s*<fault>([^<]+)<\/fault>\s*<\/fault>/g)].map(m => `${m[1]}: ${unesc(m[2])}`);
  return { ok: false, error: unesc(pick(xml, 'string') || pick(xml, 'fault') || 'neznámá chyba') + (details.length ? ' (' + details.join('; ') + ')' : '') };
}
// packet attributes from the label form (see labelInput): pickup point id, or a home-delivery carrier id with the address
function attributes(o, { eshop, homeCarrierId = 106 } = {}) {
  return { number: o.number, name: o.name, surname: o.surname, email: o.email, phone: o.phone, addressId: o.home ? homeCarrierId : o.point_id,
    cod: o.cod != null ? o.cod : null, value: o.value, weight: o.weight, currency: o.currency, eshop: eshop || null,
    ...(o.home ? { street: o.street, houseNumber: o.house_number, city: o.city, zip: o.zip } : {}) };
}
function client(apiPassword, { fetchFn = fetch } = {}) {
  if (!apiPassword) throw new Error('Chybí API heslo Zásilkovny.');
  async function call(method, body) {
    const xml = `<${method}>${tag('apiPassword', apiPassword)}${body}</${method}>`;
    const r = await fetchFn(URL, { method: 'POST', headers: { 'Content-Type': 'application/xml; charset=utf-8' }, body: xml });
    const text = await r.text(); const out = parse(text);
    if (!out.ok) throw new Error(`Zásilkovna: ${out.error}`);
    return out.result;
  }
  return {
    async createPacket(attrs) { const res = await call('createPacket', tag('packetAttributes', attrs)); return { id: pick(res, 'id'), barcode: pick(res, 'barcode'), barcodeText: pick(res, 'barcodeText') }; },
    async labelPdf(packetId, format = 'A6 on A6', offset = 0) { const b64 = await call('packetLabelPdf', tag('packetId', packetId) + tag('format', FORMATS.includes(format) ? format : 'A6 on A6') + `<offset>${Number(offset) || 0}</offset>`); return Buffer.from(String(b64).trim(), 'base64'); },
    async status(packetId) { const res = await call('packetStatus', tag('packetId', packetId)); return { code: pick(res, 'statusCode'), text: unesc(pick(res, 'codeText') || ''), at: pick(res, 'dateTime') }; },
  };
}
module.exports = { URL, FORMATS, client, attributes, parse, tag };
