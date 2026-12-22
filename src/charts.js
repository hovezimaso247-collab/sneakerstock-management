// Tiny SVG charts, no dependencies. Every chart sizes itself to its container width.
'use strict';
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  let tip;
  function showTip(e, html) {
    if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; document.body.appendChild(tip); }
    tip.innerHTML = html; tip.style.display = 'block';
    const r = tip.getBoundingClientRect();
    let x = e.clientX + 14, y = e.clientY - r.height - 10;
    if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
    if (y < 8) y = e.clientY + 16;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }
  function hideTip() { if (tip) tip.style.display = 'none'; }
  function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
  const short = (n) => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace('.', ',') + ' mil.' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace('.', ',') + ' tis.' : String(Math.round(n));
  function svg(w, h) { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', `0 0 ${w} ${h}`); s.setAttribute('class', 'chart'); s.setAttribute('height', h); return s; }
  function el(tag, attrs, parent) { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent && parent.appendChild(e); return e; }
  function frame(host, h, max, fmtY, lo = 0) {
    const w = Math.max(260, host.clientWidth || 600); const s = svg(w, h); const pad = { l: 46, r: 6, t: 10, b: 24 };
    const top = lo ? lo + niceMax(Math.max(1, max - lo)) : niceMax(max);
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + (h - pad.t - pad.b) * (1 - i / 4);
      el('line', { x1: pad.l, x2: w - pad.r, y1: y, y2: y, class: 'grid-l' }, s);
      const t = el('text', { x: pad.l - 8, y: y + 4, 'text-anchor': 'end', class: 'axis' }, s); t.textContent = (fmtY || short)(lo + (top - lo) * i / 4);
    }
    return { s, w, h, pad, top, lo, iw: w - pad.l - pad.r, ih: h - pad.t - pad.b };
  }
  function xLabels(f, items, xOf, every) {
    items.forEach((it, i) => { const last = i === items.length - 1; if (i % every && !(last && (i % every) > every / 2)) return; const t = el('text', { x: xOf(i), y: f.h - 6, 'text-anchor': 'middle', class: 'axis' }, f.s); t.textContent = it.label; });
  }

  // items: [{label, value, tip}]
  function bars(host, items, { height = 220, fmtY } = {}) {
    host.innerHTML = ''; if (!items.length) return;
    const f = frame(host, height, Math.max(0, ...items.map(i => i.value ?? 0)), fmtY);
    const bw = f.iw / items.length; const gap = Math.min(6, bw * 0.28);
    items.forEach((it, i) => {
      const w0 = Math.min(Math.max(1, bw - gap), 72); const x = f.pad.l + i * bw + (bw - w0) / 2;
      if (it.future) return;
      if (it.value == null) { const r = el('rect', { x, y: f.pad.t, width: w0, height: f.ih, rx: Math.min(5, w0 / 2), class: 'bar nodata' }, f.s); r.addEventListener('mousemove', e => showTip(e, it.tip || `${it.label}: neměřeno`)); r.addEventListener('mouseleave', hideTip); return; }
      const bh = it.value / f.top * f.ih;
      const r = el('rect', { x, y: f.pad.t + f.ih - Math.max(bh, 2), width: w0, height: Math.max(bh, 2), rx: Math.min(5, w0 / 2), class: 'bar' + (it.value ? '' : ' zero') + (it.part ? ' part' : ''), style: `animation-delay:${Math.min(i * 18, 500)}ms` }, f.s);
      r.addEventListener('mousemove', e => showTip(e, it.tip || `${it.label}: <b>${it.value}</b>`)); r.addEventListener('mouseleave', hideTip);
    });
    const every = Math.ceil(items.length / Math.max(2, Math.floor(f.iw / 64)));
    xLabels(f, items, i => f.pad.l + i * bw + bw / 2, every);
    host.appendChild(f.s);
  }

  // points: [{label, value, tip}] drawn as area + line; optional fixed max (e.g. 100 for %)
  let gid = 0;
  // fromMin: start the axis near the lowest value (for totals like followers)
  function area(host, pts, { height = 220, max, fmtY, color = 'var(--accent)', fromMin = false } = {}) {
    host.innerHTML = ''; if (pts.length < 2) { host.innerHTML = '<div class="muted" style="padding:30px 0">Zatím málo dat pro graf. Přibude s každým dalším dnem.</div>'; return; }
    const vals = pts.map(p => p.value); const mn = Math.min(...vals), mx = Math.max(...vals);
    const lo = fromMin && mn > 0 ? Math.max(0, Math.floor((mn - (mx - mn) * 0.25 - 1) / 10) * 10) : 0;
    const f = frame(host, height, max || mx, fmtY, lo);
    const X = i => f.pad.l + i / (pts.length - 1) * f.iw, Y = v => f.pad.t + f.ih - (Math.min(v, f.top) - f.lo) / (f.top - f.lo) * f.ih;
    const id = 'grad' + (++gid); const defs = el('defs', {}, f.s); const g = el('linearGradient', { id, x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
    el('stop', { offset: '0', 'stop-color': color, 'stop-opacity': '.38' }, g); el('stop', { offset: '1', 'stop-color': color, 'stop-opacity': '0' }, g);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.value).toFixed(1)}`).join('');
    el('path', { d: `${line}L${X(pts.length - 1)},${f.pad.t + f.ih}L${X(0)},${f.pad.t + f.ih}Z`, class: 'ar', fill: `url(#${id})` }, f.s);
    const ln = el('path', { d: line, class: 'ln', pathLength: 1, style: `stroke:${color}` }, f.s);
    const dot = el('circle', { r: 5, fill: color, stroke: 'var(--surface)', 'stroke-width': 2, style: 'display:none' }, f.s);
    const hit = el('rect', { x: f.pad.l, y: f.pad.t, width: f.iw, height: f.ih, fill: 'transparent' }, f.s);
    hit.addEventListener('mousemove', e => {
      const r = f.s.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width * f.w;
      const i = Math.max(0, Math.min(pts.length - 1, Math.round((x - f.pad.l) / f.iw * (pts.length - 1))));
      dot.setAttribute('cx', X(i)); dot.setAttribute('cy', Y(pts[i].value)); dot.style.display = '';
      showTip(e, pts[i].tip || `${pts[i].label}: <b>${pts[i].value}</b>`);
    });
    hit.addEventListener('mouseleave', () => { dot.style.display = 'none'; hideTip(); });
    const every = Math.ceil(pts.length / Math.max(2, Math.floor(f.iw / 70)));
    xLabels(f, pts, X, every);
    host.appendChild(f.s);
  }

  // a price over time with horizontal reference lines (entry price, current price) labelled on the right, and markers for buys/sells
  // pts: [{ t (ms), value, label }], refs: [{ value, text, color, dash }], marks: [{ t, kind: 'buy'|'sell', tip }]
  function price(host, pts, { height = 300, refs = [], marks = [], fmt = (v) => String(v), color = 'var(--blue)' } = {}) {
    host.innerHTML = ''; if (pts.length < 2) { host.innerHTML = '<div class="muted" style="padding:40px 0;text-align:center">Pro tohle období nejsou data.</div>'; return; }
    const w = Math.max(320, host.clientWidth || 700), h = height, pad = { l: 8, r: 92, t: 12, b: 24 }; const s = svg(w, h);
    const vals = [...pts.map(p => p.value), ...refs.map(r => r.value).filter(v => v != null)];
    let mn = Math.min(...vals), mx = Math.max(...vals); const span = (mx - mn) || mx * 0.02 || 1; mn -= span * 0.08; mx += span * 0.08;
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t; const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const X = t => pad.l + (t1 === t0 ? 0 : (t - t0) / (t1 - t0) * iw), Y = v => pad.t + ih - (v - mn) / (mx - mn) * ih;
    for (let i = 0; i <= 4; i++) { const v = mn + (mx - mn) * i / 4, y = Y(v); el('line', { x1: pad.l, x2: w - pad.r, y1: y, y2: y, class: 'grid-l' }, s); const tx = el('text', { x: w - pad.r + 8, y: y + 4, class: 'axis' }, s); tx.textContent = fmt(v); }
    const id = 'grad' + (++gid); const defs = el('defs', {}, s); const g = el('linearGradient', { id, x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
    el('stop', { offset: '0', 'stop-color': color, 'stop-opacity': '.30' }, g); el('stop', { offset: '1', 'stop-color': color, 'stop-opacity': '0' }, g);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.value).toFixed(1)}`).join('');
    el('path', { d: `${line}L${X(t1)},${pad.t + ih}L${X(t0)},${pad.t + ih}Z`, fill: `url(#${id})` }, s);
    el('path', { d: line, class: 'ln', style: `stroke:${color};stroke-width:2` }, s);
    for (const r of refs) { if (r.value == null) continue; const y = Y(r.value);
      el('line', { x1: pad.l, x2: w - pad.r, y1: y, y2: y, stroke: r.color, 'stroke-width': 1.5, 'stroke-dasharray': r.dash ? '6 5' : '' }, s);
      el('rect', { x: w - pad.r + 2, y: y - 10, width: pad.r - 4, height: 20, rx: 6, fill: r.color }, s);
      const tx = el('text', { x: w - pad.r + 8, y: y + 4, class: 'axis', style: 'fill:#fff;font-weight:600' }, s); tx.textContent = r.text || fmt(r.value); }
    for (const m of marks) { if (m.t < t0 || m.t > t1) continue; let best = pts[0]; for (const p of pts) if (Math.abs(p.t - m.t) < Math.abs(best.t - m.t)) best = p;
      const c = el('circle', { cx: X(m.t), cy: Y(m.value ?? best.value), r: 6, fill: m.kind === 'sell' ? 'var(--orange)' : 'var(--green)', stroke: 'var(--surface)', 'stroke-width': 2 }, s);
      c.addEventListener('mousemove', e => showTip(e, m.tip)); c.addEventListener('mouseleave', hideTip); }
    const dot = el('circle', { r: 5, fill: color, stroke: 'var(--surface)', 'stroke-width': 2, style: 'display:none;pointer-events:none' }, s);
    const hit = el('rect', { x: pad.l, y: pad.t, width: iw, height: ih, fill: 'transparent' }, s); s.insertBefore(hit, s.querySelector('circle'));
    hit.addEventListener('mousemove', e => { const r = s.getBoundingClientRect(); const t = t0 + ((e.clientX - r.left) / r.width * w - pad.l) / iw * (t1 - t0);
      let best = pts[0]; for (const p of pts) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
      dot.setAttribute('cx', X(best.t)); dot.setAttribute('cy', Y(best.value)); dot.style.display = ''; showTip(e, `${best.label}<br><b>${fmt(best.value)}</b>`); });
    hit.addEventListener('mouseleave', () => { dot.style.display = 'none'; hideTip(); });
    const n = Math.max(2, Math.floor(iw / 110)); for (let i = 0; i <= n; i++) { const p = pts[Math.round(i / n * (pts.length - 1))]; const tx = el('text', { x: X(p.t), y: h - 6, 'text-anchor': i === 0 ? 'start' : i === n ? 'end' : 'middle', class: 'axis' }, s); tx.textContent = p.axis || p.label; }
    host.appendChild(s);
  }

  // several lines over the same labels: series = [{ values, color, name }]
  function lines(host, series, labels, { height = 200, fmtY, fmtTip } = {}) {
    host.innerHTML = ''; const f = frame(host, height, Math.max(...series.flatMap(x => x.values)), fmtY);
    const X = i => f.pad.l + i / (labels.length - 1) * f.iw, Y = v => f.pad.t + f.ih - Math.min(v, f.top) / f.top * f.ih;
    for (const sr of series) el('path', { d: sr.values.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(''), class: 'ln', pathLength: 1, style: `stroke:${sr.color}` }, f.s);
    const hit = el('rect', { x: f.pad.l, y: f.pad.t, width: f.iw, height: f.ih, fill: 'transparent' }, f.s);
    hit.addEventListener('mousemove', e => { const r = f.s.getBoundingClientRect(); const i = Math.max(0, Math.min(labels.length - 1, Math.round(((e.clientX - r.left) / r.width * f.w - f.pad.l) / f.iw * (labels.length - 1)))); showTip(e, `${labels[i]}<br>${series.map(sr => `${sr.name}: <b>${fmtTip ? fmtTip(sr.values[i]) : sr.values[i]}</b>`).join('<br>')}`); });
    hit.addEventListener('mouseleave', hideTip);
    const every = Math.ceil(labels.length / Math.max(2, Math.floor(f.iw / 60))); xLabels(f, labels.map(l => ({ label: l })), X, every);
    host.appendChild(f.s);
  }

  // revenue as wide bars with profit as a narrower bar inside (red when a period ended in a loss)
  function combo(host, items, { height = 240, fmtY } = {}) {
    host.innerHTML = ''; if (!items.length) return;
    const f = frame(host, height, Math.max(0, ...items.map(i => Math.max(i.a || 0, i.b || 0))), fmtY);
    const bw = f.iw / items.length; const gap = Math.min(6, bw * 0.25);
    items.forEach((it, i) => {
      const w0 = Math.min(Math.max(1, bw - gap), 64); const x = f.pad.l + i * bw + (bw - w0) / 2; const H = (v) => Math.max(Math.abs(v) / f.top * f.ih, v ? 2 : 0);
      const g = el('g', {}, f.s);
      const ra = H(it.a || 0); el('rect', { x, y: f.pad.t + f.ih - Math.max(ra, 2), width: w0, height: Math.max(ra, 2), rx: Math.min(4, w0 / 2), class: 'bar' + (it.a ? '' : ' zero'), style: `animation-delay:${Math.min(i * 14, 400)}ms` }, g);
      if (it.b) { const w1 = Math.max(1, w0 * 0.5); const rb = Math.min(H(it.b), f.ih); el('rect', { x: x + (w0 - w1) / 2, y: f.pad.t + f.ih - rb, width: w1, height: rb, rx: Math.min(3, w1 / 2), class: 'bar2' + (it.b < 0 ? ' neg' : '') }, g); }
      const hit = el('rect', { x: f.pad.l + i * bw, y: f.pad.t, width: bw, height: f.ih, fill: 'transparent' }, g);
      hit.addEventListener('mousemove', e => showTip(e, it.tip || it.label)); hit.addEventListener('mouseleave', hideTip);
    });
    const every = Math.ceil(items.length / Math.max(2, Math.floor(f.iw / 64)));
    xLabels(f, items, i => f.pad.l + i * bw + bw / 2, every);
    host.appendChild(f.s);
  }

  window.Charts = { bars, area, lines, combo, short, price };
})();
