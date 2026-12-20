// Product pictures must have a white background. Works on raw 4-byte pixels (Electron's nativeImage.toBitmap(),
// channel order does not matter here), so it is tested without Electron.
'use strict';

// transparent parts become white (a transparent PNG saved as JPG would otherwise turn black).
// Electron's bitmap is premultiplied, so a pixel over white is colour + (255 - alpha). Returns true if anything changed.
function flattenWhite(buf) {
  let changed = false;
  for (let i = 0; i < buf.length; i += 4) {
    const a = buf[i + 3]; if (a === 255) continue;
    const add = 255 - a; buf[i] = Math.min(255, buf[i] + add); buf[i + 1] = Math.min(255, buf[i + 1] + add); buf[i + 2] = Math.min(255, buf[i + 2] + add); buf[i + 3] = 255; changed = true;
  }
  return changed;
}

// share of near-white pixels in each of the four corners (patch = 6 % of the shorter side)
function cornerWhiteness(buf, width, height, { min = 225 } = {}) {
  const k = Math.max(4, Math.round(Math.min(width, height) * 0.06));
  const patch = (x0, y0) => {
    let white = 0, n = 0;
    for (let y = y0; y < y0 + k; y++) for (let x = x0; x < x0 + k; x++) {
      const i = (y * width + x) * 4; n++;
      if (buf[i] >= min && buf[i + 1] >= min && buf[i + 2] >= min) white++;
    }
    return n ? white / n : 0;
  };
  return [patch(0, 0), patch(width - k, 0), patch(0, height - k), patch(width - k, height - k)];
}

// white background = at least three corners almost all white (the product itself may touch one corner)
function hasWhiteBackground(buf, width, height) {
  if (!buf || width < 16 || height < 16) return false;
  return cornerWhiteness(buf, width, height).filter(v => v >= 0.85).length >= 3;
}

// which way the toe of a shoe seen from the side points: the heel end (collar) is tall, the toe end is low.
// Compares how tall the shoe is in the outer quarter on each side. Returns 'right', 'left' or null when unsure.
function toeDirection(buf, width, height, { min = 235 } = {}) {
  const fg = (x, y) => { const i = (y * width + x) * 4; return buf[i] < min || buf[i + 1] < min || buf[i + 2] < min; };
  const step = Math.max(1, Math.floor(Math.min(width, height) / 300));
  const cols = [];
  for (let x = 0; x < width; x += step) {
    let top = -1, bottom = -1, n = 0;
    for (let y = 0; y < height; y += step) if (fg(x, y)) { if (top < 0) top = y; bottom = y; n++; }
    cols.push(n >= 2 ? bottom - top : 0);
  }
  let a = cols.findIndex(v => v > 0), b = cols.length - 1 - [...cols].reverse().findIndex(v => v > 0);
  if (a < 0 || b - a < 10) return null;
  const tall = Math.max(...cols.slice(a, b + 1)); if (!tall) return null;
  const band = Math.max(2, Math.round((b - a + 1) * 0.25));
  const avg = (from, to) => { const v = cols.slice(from, to); return v.reduce((s, x) => s + x, 0) / v.length; };
  const left = avg(a, a + band), right = avg(b - band + 1, b + 1);
  if (Math.abs(left - right) / tall < 0.1) return null; // e.g. slides, boxes, photos from above
  return left > right ? 'right' : 'left';
}
// mirror the picture left ↔ right (in place)
function flipH(buf, width, height) {
  const row = width * 4;
  for (let y = 0; y < height; y++) {
    const o = y * row;
    for (let x = 0; x < width >> 1; x++) {
      const i = o + x * 4, j = o + (width - 1 - x) * 4;
      for (let k = 0; k < 4; k++) { const t = buf[i + k]; buf[i + k] = buf[j + k]; buf[j + k] = t; }
    }
  }
  return buf;
}

module.exports = { flattenWhite, cornerWhiteness, hasWhiteBackground, toeDirection, flipH };
