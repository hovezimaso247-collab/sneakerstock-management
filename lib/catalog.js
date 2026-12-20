// Customer catalog: what is in stock, as one static page (index.html + pictures) for Cloudflare Pages or a folder.
// Private: reachable only by its link, search engines are told to stay away.
'use strict';
const crypto = require('crypto');
const C = require('./calc');
const { hasRealSku } = require('./stockx');

const DEFAULTS = { title: 'Skladem', intro: '', contact: '', showSku: true, showCondition: true, showCount: false };

// products with at least one piece in stock, in a warehouse that is in the catalog, not hidden from it
function catalogData(db) {
  const rows = db.all(`SELECT p.id, p.name, p.brand, p.sku, p.category, i.size, i.condition, i.created_at,
      (SELECT file FROM product_images WHERE product_id = p.id ORDER BY pos, id LIMIT 1) AS image
    FROM items i JOIN products p ON p.id = i.product_id JOIN warehouses w ON w.id = i.warehouse_id
    WHERE i.status IN ('skladem','vystaveno') AND w.in_catalog = 1 AND w.archived = 0 AND p.hide_catalog = 0`);
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.id)) map.set(r.id, { id: r.id, name: r.name, brand: r.brand || '', sku: hasRealSku(r.sku) ? r.sku : '', image: r.image || null, added: '', sizes: new Map() });
    const p = map.get(r.id); if (r.created_at > p.added) p.added = r.created_at;
    const size = String(r.size || '').trim() || '–';
    if (!p.sizes.has(size)) p.sizes.set(size, { size, count: 0, cond: new Set() });
    const s = p.sizes.get(size); s.count++;
    for (const f of C.condFlags(r.condition)) s.cond.add(C.COND_FLAGS[f]);
  }
  const products = [...map.values()].map(p => {
    const sizes = C.sortSizes([...p.sizes.keys()]).map(k => { const s = p.sizes.get(k); return { size: s.size, count: s.count, cond: [...s.cond] }; });
    const kind = sizes.every(s => C.isClothing(s.size)) ? 'obleceni' : sizes.every(s => /^(OS|ONE SIZE|–)$/i.test(s.size)) ? 'doplnky' : 'boty';
    return { id: p.id, name: p.name, brand: p.brand, sku: p.sku, image: p.image, added: p.added.slice(0, 10), kind, sizes };
  }).sort((a, b) => b.added.localeCompare(a.added) || a.name.localeCompare(b.name, 'cs'));
  return { products, pieces: rows.length };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// the page itself; imgBase: 'img/' when published, the app's own address in the preview
function renderCatalog(data, opts = {}, { imgBase = 'img/', updated = new Date() } = {}) {
  const o = { ...DEFAULTS, ...opts };
  const items = data.products.map(p => ({ ...p, image: p.image ? imgBase + p.image : null, sku: o.showSku ? p.sku : '',
    sizes: p.sizes.map(s => ({ size: s.size, count: o.showCount ? s.count : 0, cond: o.showCondition ? s.cond : [] })) }));
  const json = JSON.stringify({ items, updated: C.fmtDate(C.isoDay(updated)) }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${esc(o.title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif;background:#f5f5f4;color:#111;-webkit-font-smoothing:antialiased}
header{background:#111;color:#fff;padding:28px 20px 22px}header .in,main{max-width:1180px;margin:0 auto}
h1{margin:0;font-size:28px;letter-spacing:-.02em}.intro{margin:8px 0 0;color:#d6d6d6;font-size:15px;white-space:pre-line}.contact{margin:10px 0 0;font-size:14px;color:#ffd23a;white-space:pre-line}
.bar{position:sticky;top:0;z-index:5;background:rgba(245,245,244,.95);backdrop-filter:blur(8px);border-bottom:1px solid #e5e5e3;padding:12px 20px}
.bar .in{max-width:1180px;margin:0 auto;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.bar input,.bar select{font:inherit;font-size:14px;padding:9px 12px;border:1px solid #d6d6d3;border-radius:10px;background:#fff;color:#111}
.bar input{flex:1;min-width:180px}.tabs{display:flex;gap:4px}.tabs button{font:inherit;font-size:13px;font-weight:600;border:1px solid #d6d6d3;background:#fff;border-radius:999px;padding:7px 13px;cursor:pointer}
.tabs button.on{background:#111;color:#fff;border-color:#111}
.sizes{max-width:1180px;margin:10px auto 0;display:flex;flex-wrap:wrap;gap:5px}.sizes button{font:inherit;font-size:12.5px;border:1px solid #d6d6d3;background:#fff;border-radius:8px;padding:5px 9px;cursor:pointer;min-width:40px}
.sizes button.on{background:#ffd23a;border-color:#e0b400;font-weight:700}.sizes .lbl{font-size:12.5px;color:#666;align-self:center;margin-right:4px}
main{padding:18px 20px 40px}.count{color:#666;font-size:13px;margin:0 0 12px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:14px}
.card{background:#fff;border-radius:14px;overflow:hidden;border:1px solid #ebebe9;display:flex;flex-direction:column}
.pic{aspect-ratio:4/3;background:#fff;display:grid;place-items:center;border-bottom:1px solid #f0f0ee}.pic img{max-width:92%;max-height:92%;object-fit:contain}
.pic .none{color:#bbb;font-size:13px}.body{padding:12px 14px 14px;display:flex;flex-direction:column;gap:4px;flex:1}
.brand{font-size:11.5px;text-transform:uppercase;letter-spacing:.06em;color:#888;font-weight:700}.name{font-weight:650;font-size:15px;line-height:1.3}
.sku{font-size:12px;color:#888;font-family:ui-monospace,Consolas,monospace}.chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}
.chip{font-size:13px;font-weight:650;border:1px solid #d6d6d3;border-radius:7px;padding:4px 8px;background:#fafaf9}.chip.hit{background:#ffd23a;border-color:#e0b400}
.chip small{font-weight:500;color:#777;margin-left:3px}.chip.c{border-style:dashed}.note{font-size:11.5px;color:#777;margin-top:6px}
.empty{text-align:center;color:#777;padding:60px 0}footer{text-align:center;color:#999;font-size:12px;padding:0 20px 30px}
@media(max-width:520px){.bar{position:static}h1{font-size:23px}.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.body{padding:10px}.name{font-size:13.5px}.chip{font-size:12px;padding:3px 6px}}
</style></head><body>
<header><div class="in"><h1>${esc(o.title)}</h1>${o.intro ? `<p class="intro">${esc(o.intro)}</p>` : ''}${o.contact ? `<p class="contact">${esc(o.contact)}</p>` : ''}</div></header>
<div class="bar"><div class="in"><input type="search" id="q" placeholder="Hledat model, značku nebo SKU…"><div class="tabs" id="tabs"></div><select id="brand"></select></div><div class="sizes" id="sizes"></div></div>
<main><p class="count" id="count"></p><div class="grid" id="grid"></div></main>
<footer>Aktualizováno ${esc(C.fmtDate(C.isoDay(updated)))}</footer>
<script type="application/json" id="data">${json}</script>
<script>
const D=JSON.parse(document.getElementById('data').textContent);const $=(s)=>document.querySelector(s);
const e=(s)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const KINDS=[['','Vše'],['boty','Boty'],['obleceni','Oblečení'],['doplnky','Doplňky']].filter(([k])=>!k||D.items.some(i=>i.kind===k));
const st={q:'',kind:'',brand:'',sizes:new Set()};
const num=(s)=>{const m=String(s).replace(',','.').match(/\\d+(\\.\\d+)?/);return m?parseFloat(m[0]):999};
const CL=['XXS','XS','S','M','L','XL','XXL','XXXL'];const key=(s)=>{const i=CL.indexOf(String(s).toUpperCase());return i>=0?1000+i:num(s)};
function sizesFor(){const set=new Set();D.items.filter(i=>!st.kind||i.kind===st.kind).forEach(i=>i.sizes.forEach(s=>set.add(s.size)));return [...set].sort((a,b)=>key(a)-key(b)||a.localeCompare(b))}
function bar(){
  $('#tabs').innerHTML=KINDS.length>2?KINDS.map(([k,l])=>'<button data-k="'+k+'" class="'+(st.kind===k?'on':'')+'">'+l+'</button>').join(''):'';
  const brands=[...new Set(D.items.map(i=>i.brand).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  $('#brand').innerHTML='<option value="">Všechny značky</option>'+brands.map(b=>'<option '+(b===st.brand?'selected':'')+'>'+e(b)+'</option>').join('');$('#brand').style.display=brands.length>1?'':'none';
  const sz=sizesFor();for(const s of [...st.sizes])if(!sz.includes(s))st.sizes.delete(s);
  $('#sizes').innerHTML=sz.length>1?'<span class="lbl">Velikost:</span>'+sz.map(s=>'<button data-s="'+e(s)+'" class="'+(st.sizes.has(s)?'on':'')+'">'+e(s)+'</button>').join(''):'';
  document.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>{st.kind=b.dataset.k;bar();draw()});
  document.querySelectorAll('[data-s]').forEach(b=>b.onclick=()=>{const s=b.dataset.s;st.sizes.has(s)?st.sizes.delete(s):st.sizes.add(s);bar();draw()});
}
function draw(){
  const q=st.q.toLowerCase().trim();
  const list=D.items.filter(i=>(!st.kind||i.kind===st.kind)&&(!st.brand||i.brand===st.brand)&&(!q||(i.name+' '+i.brand+' '+i.sku).toLowerCase().includes(q))&&(!st.sizes.size||i.sizes.some(s=>st.sizes.has(s.size))));
  $('#count').textContent=list.length+' '+(list.length===1?'model':list.length>=2&&list.length<=4?'modely':'modelů')+(st.sizes.size?' ve vybraných velikostech':'');
  $('#grid').innerHTML=list.length?list.map(i=>{const cond=i.sizes.filter(s=>s.cond.length);
    return '<div class="card"><div class="pic">'+(i.image?'<img loading="lazy" src="'+e(i.image)+'" alt="'+e(i.name)+'">':'<span class="none">bez fotky</span>')+'</div><div class="body">'+
      (i.brand?'<span class="brand">'+e(i.brand)+'</span>':'')+'<span class="name">'+e(i.name)+'</span>'+(i.sku?'<span class="sku">'+e(i.sku)+'</span>':'')+
      '<div class="chips">'+i.sizes.map(s=>'<span class="chip'+(st.sizes.has(s.size)?' hit':'')+(s.cond.length?' c':'')+'" title="'+e(s.cond.join(', '))+'">'+e(s.size)+(s.count>1?'<small>×'+s.count+'</small>':'')+'</span>').join('')+'</div>'+
      (cond.length?'<div class="note">'+cond.map(s=>e(s.size)+': '+e(s.cond.join(', '))).join(' · ')+'</div>':'')+'</div></div>'}).join(''):'<p class="empty">Nic neodpovídá hledání.</p>';
}
$('#q').oninput=(ev)=>{st.q=ev.target.value;draw()};$('#brand').onchange=(ev)=>{st.brand=ev.target.value;draw()};bar();draw();
</script></body></html>`;
}

// files of the published catalog (pictures are added by the app); _headers keeps search engines away
function staticFiles(html) {
  return { 'index.html': Buffer.from(html), 'robots.txt': Buffer.from('User-agent: *\nDisallow: /\n') };
}
const HEADERS = '/*\n  X-Robots-Tag: noindex, nofollow\n  Referrer-Policy: no-referrer\n';

// Cloudflare Pages wants a 32-character content id per file
const assetHash = (buf, file) => crypto.createHash('sha256').update(buf.toString('base64') + (file.split('.').pop() || '')).digest('hex').slice(0, 32);
const contentType = (file) => ({ html: 'text/html', txt: 'text/plain', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' })[file.split('.').pop().toLowerCase()] || 'application/octet-stream';
const projectName = () => 'milda-katalog-' + crypto.randomBytes(5).toString('hex');

module.exports = { DEFAULTS, catalogData, renderCatalog, staticFiles, HEADERS, assetHash, contentType, projectName };
