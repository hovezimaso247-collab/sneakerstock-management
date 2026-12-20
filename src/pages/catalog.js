// Katalog: what customers see (what is in stock), its texts, and publishing to Cloudflare Pages or a folder.
(function () {
'use strict';
const { C, api, $, $$, esc, ic, num, toast, call, sys, modal, confirmBox, formData, onSave, refs, loadRefs } = window.U;

const fmtWhen = (iso) => { if (!iso) return 'zatím nikdy'; const d = new Date(iso); return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

async function render(m, st, extra, alive) {
  const [S, D] = await Promise.all([sys('catalogStatus'), sys('catalogData')]); if (!alive()) return;
  const o = S.opts, cf = S.cf; const whs = refs.warehouses.filter(w => !w.archived);
  m.innerHTML = `
    <div class="top"><div><h1>Katalog</h1><p>Soukromá stránka se zbožím skladem pro zákazníky. Kdo nemá odkaz, ji nenajde, vyhledávače ji neindexují.</p></div><span class="sp"></span>
      <button class="btn" id="prev">${ic('eye')}Náhled</button>
      ${cf.connected ? `<button class="btn primary" id="pub">${ic('upload')}Zveřejnit teď</button>` : ''}</div>
    <div class="kpis">
      <div class="kpi lead"><span>Modelů v katalogu</span><b>${num(S.products)}</b><em>${num(S.pieces)} ks skladem</em></div>
      <div class="kpi"><span>Bez obrázku</span><b>${num(S.noImage)}</b><em>${S.noImage ? 'doplň je ve Skladu' : 'všechny mají fotku'}</em></div>
      <div class="kpi"><span>Naposledy zveřejněno</span><b style="font-size:17px">${fmtWhen(cf.lastPublished)}</b><em>${cf.lastPublished ? num(cf.lastCount) + ' modelů' : cf.connected ? 'klikni na Zveřejnit teď' : 'katalog zatím není online'}</em></div>
    </div>
    <div class="grid2">
      <div class="panel"><h2>Online odkaz</h2>
        ${cf.connected ? `
          <div class="row" style="flex-wrap:nowrap"><input type="text" readonly value="${esc(cf.url)}" id="url" style="flex:1"><button class="btn sm" id="copy">Kopírovat</button><button class="btn sm" id="open">Otevřít</button></div>
          <label class="check" style="margin-top:12px"><input type="checkbox" id="auto" ${cf.auto ? 'checked' : ''}> Aktualizovat automaticky (jednou za hodinu, když se sklad změní)</label>
          <p class="small muted" style="margin-top:10px">Projekt na Cloudflare: <b>${esc(cf.project)}</b>. Odkaz pošli zákazníkům. Stránka zůstává online, i když je počítač vypnutý.</p>
          <div class="row" style="margin-top:10px"><button class="btn sm ghost" id="disc">Odpojit od Cloudflare</button></div>`
        : `<ol class="howto small">
            <li>Na <a href="#" data-ext="https://dash.cloudflare.com/sign-up">dash.cloudflare.com</a> si založ účet zdarma (nebo se přihlas).</li>
            <li>Zkopíruj <b>Account ID</b>: v Cloudflare otevři Workers &amp; Pages, je vpravo na stránce.</li>
            <li>Vytvoř <b>API token</b>: <a href="#" data-ext="https://dash.cloudflare.com/profile/api-tokens">My Profile → API Tokens</a> → Create Token → Create Custom Token, oprávnění <b>Account · Cloudflare Pages · Edit</b>.</li>
            <li>Vlož obojí sem. Token se uloží zašifrovaný ve Windows, v aplikaci ani v zálohách nebude čitelný.</li></ol>
          <div class="form" style="margin-top:10px"><label class="f wide">Account ID<input type="text" name="accountId" value="${esc(cf.accountId)}" placeholder="32 znaků, např. 1a2b3c…"></label>
            <label class="f wide">API token<input type="password" name="token" autocomplete="off" placeholder="vlož token z Cloudflare"></label></div>
          <div class="row" style="margin-top:12px"><button class="btn primary" id="connect">Připojit a zveřejnit</button></div>`}
        <p class="small muted" style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px">Bez Cloudflare: <a href="#" id="export">Uložit katalog do složky</a> a nahrát ho, kam chceš (Cloudflare Pages → Upload assets, nebo vlastní web).</p>
      </div>
      <div class="panel"><h2>Jak katalog vypadá</h2>
        <div class="form" data-opts>
          <label class="f wide">Název nahoře<input type="text" name="title" value="${esc(o.title)}" placeholder="např. Milda – skladem"></label>
          <label class="f wide">Úvodní text<textarea name="intro" placeholder="např. Vše originál, osobní předání v Praze nebo zásilkovna.">${esc(o.intro)}</textarea></label>
          <label class="f wide">Kontakt<input type="text" name="contact" value="${esc(o.contact)}" placeholder="např. Instagram @milda · 777 123 456"></label>
          <label class="check wide"><input type="checkbox" name="showSku" ${o.showSku ? 'checked' : ''}> Ukazovat SKU</label>
          <label class="check wide"><input type="checkbox" name="showCondition" ${o.showCondition ? 'checked' : ''}> Ukazovat stav zboží (např. Krabice bez víka, B-grade)</label>
          <label class="check wide"><input type="checkbox" name="showCount" ${o.showCount ? 'checked' : ''}> Ukazovat počet kusů u velikosti (×2)</label>
        </div>
        <div class="row" style="margin-top:12px"><button class="btn" id="saveopts">Uložit</button></div>
        <h3 class="sec">Které sklady jsou v katalogu</h3>
        <div class="list">${whs.map(w => `<label class="li check"><input type="checkbox" data-wh="${w.id}" ${w.in_catalog ? 'checked' : ''}> <span class="sp">${esc(w.name)}</span> <span class="muted small">${num(w.in_stock || 0)} ks</span></label>`).join('')}</div>
        <p class="small muted" style="margin-top:8px">Jednotlivý produkt skryješ v jeho detailu (Sklad → produkt → Skrýt z katalogu).</p>
      </div>
    </div>
    <div class="panel"><h2>Co zákazníci uvidí <small>${num(D.products.length)} modelů, nejnovější první</small></h2>
      ${D.products.length ? `<div class="catgrid">${D.products.slice(0, 60).map(p => `<div class="catcard"><span class="thumb" ${p.image ? `style="background-image:url('${api.imgUrl(p.image)}')"` : ''}></span>
        <div><b>${esc(p.name)}</b><span class="muted small">${esc([p.brand, o.showSku ? p.sku : ''].filter(Boolean).join(' · '))}</span>
        <div class="chips">${p.sizes.map(s => `<span class="chip" title="${esc(s.cond.join(', '))}">${esc(s.size)}${s.count > 1 ? `<small>×${s.count}</small>` : ''}${s.cond.length && o.showCondition ? '*' : ''}</span>`).join('')}</div></div></div>`).join('')}</div>
        ${D.products.length > 60 ? `<p class="small muted" style="margin-top:10px">a dalších ${num(D.products.length - 60)}. Celý katalog uvidíš v Náhledu.</p>` : ''}`
      : '<p class="muted">Skladem teď nic není, nebo jsou všechny sklady z katalogu vypnuté.</p>'}
    </div>`;
  const rerender = () => window.App.refresh();
  $('#prev', m).onclick = () => sys('catalogPreview');
  $$('[data-ext]', m).forEach(a => a.onclick = (e) => { e.preventDefault(); sys('open', a.dataset.ext); });
  $('#export', m).onclick = async (e) => { e.preventDefault(); const d = await sys('catalogExport').catch(() => null); if (d) toast('Katalog uložen do složky ' + d); };
  $('#saveopts', m).onclick = async () => { await sys('catalogSaveOptions', formData($('[data-opts]', m))); toast(cf.connected && cf.auto ? 'Uloženo. Online se změna projeví do hodiny, nebo hned přes Zveřejnit teď.' : 'Uloženo'); rerender(); };
  $$('[data-wh]', m).forEach(cb => cb.onchange = async () => { const w = refs.warehouses.find(x => x.id === +cb.dataset.wh); await call('saveWarehouse', { ...w, in_catalog: cb.checked }); await loadRefs(); rerender(); });
  const pub = async (btn) => { const t = btn.innerHTML; btn.disabled = true; btn.textContent = 'Zveřejňuji…';
    try { const r = await sys('catalogPublish'); toast(`Katalog je online: ${num(r.cf.lastCount)} modelů`); rerender(); } catch (_) {} finally { btn.disabled = false; btn.innerHTML = t; } };
  const pb = $('#pub', m); if (pb) pb.onclick = () => pub(pb);
  const cn = $('#connect', m); if (cn) cn.onclick = async () => {
    const d = formData(m.querySelector('.form')); cn.disabled = true; cn.textContent = 'Připojuji…';
    try { await sys('catalogConnect', { accountId: d.accountId, token: d.token }); toast('Připojeno ke Cloudflare'); await sys('catalogPublish'); toast('Katalog je online'); } catch (_) {} finally { rerender(); }
  };
  const cp = $('#copy', m); if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(cf.url); toast('Odkaz zkopírován'); } catch (_) { $('#url', m).select(); document.execCommand('copy'); toast('Odkaz zkopírován'); } };
  const op = $('#open', m); if (op) op.onclick = () => sys('open', cf.url);
  const au = $('#auto', m); if (au) au.onchange = async () => { await sys('catalogAuto', au.checked); toast(au.checked ? 'Automatická aktualizace zapnutá' : 'Automatická aktualizace vypnutá'); };
  const dc = $('#disc', m); if (dc) dc.onclick = async () => { if (await confirmBox('Odpojit katalog?', 'Aplikace zapomene API token a přestane katalog aktualizovat. Stránka na Cloudflare zůstane se stavem z posledního zveřejnění (smazat ji jde v Cloudflare).', { ok: 'Odpojit', danger: true })) { await sys('catalogDisconnect'); rerender(); } };
}

window.Pages.catalog = { render };
})();
