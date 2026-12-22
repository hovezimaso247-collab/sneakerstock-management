// Dopravní štítky: shipping labels made straight from the app (Zásilkovna through its API; DPD once its API access is set up).
(function () {
'use strict';
const { C, api, $, $$, esc, num, ic, toast, call, sys, modal, confirmBox, formData, onSave, opts, kc, trackLink } = window.U;
const FORMATS = ['A6 on A6', 'A7 on A7', 'A6 on A4', 'A7 on A4', '105x35mm on A4', 'A8 on A8'];

function settingsDialog(conf, done) {
  modal(`<h2>Nastavení štítků</h2>
    <h3>Zásilkovna</h3>
    <p class="small muted">API heslo najdeš v klientské sekci Zásilkovny (client.packeta.com → Podpora / API). Uloží se zašifrovaně ve Windows a už se neukáže. Nikomu ho neposílej.</p>
    <div class="form three">
      <label class="f wide">API heslo${conf.packeta ? ` <span class="muted small">(uložené ${esc(conf.hint)})</span>` : ''}<input type="password" name="packetaPassword" autocomplete="off" placeholder="${conf.packeta ? 'Nové heslo (přepíše uložené)' : 'Vlož API heslo'}"></label>
      <label class="f">Odesílatel (označení)<input type="text" name="eshop" value="${esc(conf.eshop)}" placeholder="z Zásilkovna → Odesílatelé"></label>
      <label class="f">Formát štítku<select name="format">${opts(FORMATS.map(f => [f, f]), conf.format)}</select></label>
      <label class="f">Doručení na adresu (ID dopravce)<input type="text" name="homeCarrierId" value="${esc(String(conf.homeCarrierId))}"><span class="small muted">106 = Zásilkovna domů CZ, 131 = SK</span></label>
      <label class="chk wide"><input type="checkbox" name="autoOpen" ${conf.autoOpen ? 'checked' : ''}> Po vytvoření štítek rovnou otevřít (k tisku)</label>
    </div>
    <h3 style="margin-top:14px">DPD</h3>
    <p class="small">DPD zatím napojené není. DPD vydává přístup k API jen smluvním zákazníkům. Požádej svého obchodníka DPD o <b>přístup k DPD API pro tisk štítků</b> a pošli mi jeho dokumentaci (pozor, ne přihlašovací údaje). Pak DPD doplním sem.</p>
    <div class="foot">${conf.packeta ? '<button class="btn danger ghost" data-rm>Odebrat heslo Zásilkovny</button>' : ''}<span class="sp"></span><button class="btn" data-close>Zavřít</button><button class="btn primary" data-save>Uložit</button></div>`, (root, close) => {
    $('[data-close]', root).onclick = close;
    const rm = $('[data-rm]', root); if (rm) rm.onclick = async () => { await sys('labelsSave', { removePacketa: true }); toast('Heslo odebráno'); close(); done(); };
    onSave($('[data-save]', root), async () => { const d = formData(root); await sys('labelsSave', { ...d, autoOpen: $('[name=autoOpen]', root).checked }); toast('Uloženo'); close(); done(); });
  });
}

async function newDialog(conf, done, preset = {}) {
  const sales = await call('salesToShip');
  modal(`<h2>Nový štítek</h2>
    <div class="tabs2" style="margin:0 0 10px"><button data-car="zasilkovna" class="on">Zásilkovna</button><button data-car="dpd" ${conf.dpd ? '' : 'disabled title="DPD zatím není napojené (viz Nastavení)"'}>DPD</button></div>
    <input type="hidden" name="carrier" value="zasilkovna">
    <div class="form three">
      <label class="f wide">K prodeji <span class="muted small">(sledovací číslo se zapíše k prodeji)</span><select name="sale_id"><option value="">— bez prodeje —</option>${sales.map(s => `<option value="${s.id}" ${preset.sale_id === s.id ? 'selected' : ''}>${esc(C.fmtDate(s.date))} · ${esc(s.name)}${s.size ? ' vel. ' + esc(s.size) : ''}${s.order_no ? ' · ' + esc(s.order_no) : ''}${s.channel_name ? ' · ' + esc(s.channel_name) : ''}</option>`).join('')}</select></label>
      <label class="f">Číslo objednávky<input type="text" name="number" placeholder="vyplní se samo"></label>
      <label class="f">Jméno <b>*</b><input type="text" name="name" autofocus></label>
      <label class="f">Příjmení <b>*</b><input type="text" name="surname"></label>
      <label class="f">Telefon<input type="tel" name="phone" placeholder="+420…"></label>
      <label class="f">E-mail<input type="email" name="email"></label>
      <label class="f">Doručení<select name="delivery"><option value="point">Na výdejní místo / Z-BOX</option><option value="home">Na adresu</option></select></label>
      <label class="f" data-pt>Číslo výdejního místa <b>*</b><input type="text" name="point_id" inputmode="numeric" placeholder="např. 12345"><a href="#" class="small" data-map>najít na mapě Zásilkovny</a></label>
      <label class="f" data-ad>Ulice<input type="text" name="street"></label><label class="f" data-ad>Číslo popisné<input type="text" name="house_number"></label>
      <label class="f" data-ad>Město<input type="text" name="city"></label><label class="f" data-ad>PSČ<input type="text" name="zip"></label>
      <label class="f">Hodnota zásilky <b>*</b><input type="text" name="value" inputmode="decimal" placeholder="pro pojištění"></label>
      <label class="f">Dobírka<input type="text" name="cod" inputmode="decimal" placeholder="prázdné = bez dobírky"></label>
      <label class="f">Měna<select name="currency">${opts(['CZK', 'EUR', 'HUF', 'PLN', 'RON'].map(c => [c, c]), 'CZK')}</select></label>
      <label class="f">Hmotnost (kg) <b>*</b><input type="text" name="weight" inputmode="decimal" value="1"></label>
    </div>
    <div class="foot"><span class="sp"></span><button class="btn" data-close>Zrušit</button><button class="btn primary" data-save>${ic('label')}Vytvořit štítek</button></div>`, (root, close) => {
    const upd = () => { const home = $('[name=delivery]', root).value === 'home'; $$('[data-ad]', root).forEach(x => { x.style.display = home ? '' : 'none'; }); $('[data-pt]', root).style.display = home ? 'none' : ''; };
    $('[name=delivery]', root).onchange = upd; upd();
    $('[data-map]', root).onclick = (e) => { e.preventDefault(); api.sys('open', 'https://www.zasilkovna.cz/pobocky'); };
    $('[data-close]', root).onclick = close;
    onSave($('[data-save]', root), async () => {
      const r = await sys('labelCreate', formData(root));
      toast(r.error ? r.error : `Štítek ${r.barcode} je vytvořený`, !!r.error); close(); done();
    });
  });
}

async function render(m, st, extra, alive) {
  const [conf, rows] = await Promise.all([sys('labelsConf'), call('listLabels', { q: st.q || undefined })]); if (!alive()) return;
  m.innerHTML = `
    <div class="top"><div><h1>Dopravní štítky</h1><p>Štítky pro Zásilkovnu vytvoříš rovnou tady. Sledovací číslo se zapíše k prodeji a PDF se otevře k tisku.</p></div><span class="sp"></span>
      <button class="btn" id="conf">${ic('gear')}Nastavení</button><button class="btn primary" id="new" ${conf.packeta ? '' : 'disabled'}>${ic('plus')}Nový štítek</button></div>
    ${!conf.packeta ? `<div class="panel"><h2>Začni nastavením</h2><p>Pro Zásilkovnu je potřeba API heslo z klientské sekce Zásilkovny. Klikni na <b>Nastavení</b>, vlož ho a vyplň označení odesílatele.</p><p class="small muted">DPD doplním, jakmile budeš mít od DPD přístup k jejich API (víc v Nastavení).</p></div>` : ''}
    <div class="toolbar"><input type="search" id="f-q" placeholder="Hledat jméno, číslo zásilky, prodej…" value="${esc(st.q || '')}"></div>
    ${rows.length ? `<div class="tablewrap"><table class="t"><thead><tr><th>Vytvořeno</th><th>Dopravce</th><th>Příjemce</th><th>Kam</th><th>Zásilka</th><th class="n">Dobírka</th><th>Prodej</th><th></th></tr></thead><tbody>
      ${rows.map(l => `<tr><td class="small">${C.fmtDateTime(l.created_at)}</td><td>${l.carrier === 'dpd' ? 'DPD' : 'Zásilkovna'}</td>
        <td><b>${esc(l.name)} ${esc(l.surname)}</b><br><span class="muted small">${esc(l.phone || l.email || '')}</span></td>
        <td class="small">${l.point_id ? 'Výdejní místo ' + esc(l.point_id) : esc([l.street, l.house_number].filter(Boolean).join(' ') + ', ' + (l.city || ''))}</td>
        <td class="small">${l.barcode ? trackLink(l.barcode, l.carrier) : '–'}${l.status === 'cancelled' ? ' <span class="pill bad">zrušeno</span>' : l.status === 'error' ? ` <span class="pill bad" title="${esc(l.error || '')}">štítek chybí</span>` : ''}</td>
        <td class="n">${l.cod ? kc(Math.round(l.cod * 100), l.currency) : '–'}</td><td class="small">${l.sale_name ? esc(l.sale_name) + (l.sale_size ? ' vel. ' + esc(l.sale_size) : '') : '–'}</td>
        <td style="white-space:nowrap">${l.file && l.status !== 'error' ? `<button class="btn sm" data-open="${l.id}">${ic('label')}Tisk</button>` : ''}${l.packet_id && (l.status === 'error' || !l.file) ? `<button class="btn sm" data-refetch="${l.id}">Stáhnout štítek</button>` : ''}
          ${l.packet_id && l.status !== 'cancelled' ? `<button class="btn sm ghost" data-cancel="${l.id}" title="Zrušit zásilku u Zásilkovny (jen dokud není podaná)">Zrušit</button>` : ''}<button class="btn sm ghost" data-del="${l.id}" title="Smazat záznam z aplikace">${ic('trash')}</button></td></tr>`).join('')}
      </tbody></table></div>` : conf.packeta ? '<div class="panel empty"><h3>Zatím žádné štítky</h3><p>Nový štítek vytvoříš tlačítkem nahoře.</p></div>' : ''}`;
  const rerender = () => window.App.refresh();
  $('#conf', m).onclick = () => settingsDialog(conf, rerender);
  $('#new', m).onclick = () => newDialog(conf, rerender, extra || {});
  if (extra && extra.sale_id && conf.packeta && !st.presetDone) { st.presetDone = true; newDialog(conf, rerender, extra); }
  const q = $('#f-q', m); q.oninput = () => { st.q = q.value; clearTimeout(st.t); st.t = setTimeout(() => rerender().then(() => { const n = $('#f-q'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }), 250); };
  const act = (sel, fn) => $$(sel, m).forEach(b => b.onclick = async () => { b.disabled = true; try { await fn(+Object.values(b.dataset)[0]); } catch (e) { toast(e.message || String(e), true); } rerender(); });
  act('[data-open]', (id) => sys('labelOpen', id));
  act('[data-refetch]', (id) => sys('labelRefetch', id));
  act('[data-cancel]', async (id) => { if (await confirmBox('Zrušit zásilku?', 'Zásilkovna zásilku zruší, jen pokud ještě nebyla podaná na pobočce.', { ok: 'Zrušit zásilku' })) { await sys('labelCancel', id); toast('Zásilka zrušena'); } });
  act('[data-del]', async (id) => { if (await confirmBox('Smazat záznam?', 'Smaže se jen záznam a PDF v aplikaci. Zásilka u Zásilkovny zůstane (zrušíš ji tlačítkem Zrušit).', { ok: 'Smazat', danger: true })) await sys('labelDelete', id); });
}
window.Pages.labels = { render };
})();
