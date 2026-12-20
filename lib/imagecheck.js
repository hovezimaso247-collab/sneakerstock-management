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

module.exports = { flattenWhite, cornerWhiteness, hasWhiteBackground };
