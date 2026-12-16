/* variants.js — elastic pseudo-variants for a hand's glyphs.
   The same letter is painted from several slightly different ink shapes so
   handwriting does not look like a cut-and-paste stamp. Layout metrics
   (advance, baseline, cell) stay identical to the source glyph, so line
   breaking is unchanged. */
'use strict';
import { Glyphs } from './glyphs.js';

function makeRng(seed) {
  var s = ((seed | 0) || 1) >>> 0;
  return function () {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function canvas(w, h) {
  var c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/* Alpha of a drawable glyph. */
function glyphAlpha(g) {
  var c = g._img && (g._img.complete || g._img.getContext) ? g._img : null;
  if (!c) return null;
  var w = c.width, h = c.height;
  var tmp = canvas(w, h);
  var tctx = tmp.getContext('2d');
  tctx.drawImage(c, 0, 0);
  var img = tctx.getImageData(0, 0, w, h);
  var alpha = new Uint8ClampedArray(w * h);
  for (var i = 0, p = 0; i < img.data.length; i += 4, p++) alpha[p] = img.data[i + 3];
  return { w: w, h: h, alpha: alpha };
}

function sampleAlpha(alpha, w, h, x, y) {
  x = Math.max(0, Math.min(w - 1, x | 0));
  y = Math.max(0, Math.min(h - 1, y | 0));
  return alpha[y * w + x];
}

function randomField(w, h, seed) {
  var r = makeRng(seed);
  var f = new Float32Array(w * h);
  for (var i = 0; i < f.length; i++) f[i] = (r() - 0.5) * 2;
  return f;
}

function blur(f, w, h, passes) {
  var cur = f;
  for (var p = 0; p < passes; p++) {
    var nxt = new Float32Array(w * h);
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var s = 0, n = 0, dy, dx;
        for (dy = -1; dy <= 1; dy++) {
          for (dx = -1; dx <= 1; dx++) {
            var nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            s += cur[ny * w + nx];
            n++;
          }
        }
        nxt[y * w + x] = s / n;
      }
    }
    cur = nxt;
  }
  return cur;
}

/* Displace each output pixel by a smoothed random vector: smooth elastic
   warp so a stroke bows like a real pen stroke instead of staying rigid. */
function warpAlpha(src, w, h, amount, seedA, seedB) {
  var dx = blur(randomField(w, h, seedA), w, h, 2);
  var dy = blur(randomField(w, h, seedB), w, h, 2);
  var out = new Uint8ClampedArray(w * h);
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      var p = y * w + x;
      var sx = x - dx[p] * amount;
      var sy = y - dy[p] * amount;
      var x0 = sx | 0, y0 = sy | 0;
      var fx = sx - x0, fy = sy - y0;
      var a = sampleAlpha(src, w, h, x0, y0);
      var b = sampleAlpha(src, w, h, x0 + 1, y0);
      var cc = sampleAlpha(src, w, h, x0, y0 + 1);
      var d = sampleAlpha(src, w, h, x0 + 1, y0 + 1);
      out[p] = (a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) +
                cc * (1 - fx) * fy + d * fx * fy) | 0;
    }
  }
  return out;
}

/* Morphological dilate (thicken) / erode (thin) over a 1px radius. */
function dilate(alpha, w, h) {
  var out = new Uint8ClampedArray(w * h);
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      var m = 0, dy, dx;
      for (dy = -1; dy <= 1; dy++) {
        for (dx = -1; dx <= 1; dx++) {
          var v = sampleAlpha(alpha, w, h, x + dx, y + dy);
          if (v > m) m = v;
        }
      }
      out[y * w + x] = m;
    }
  }
  return out;
}
function erode(alpha, w, h) {
  var out = new Uint8ClampedArray(w * h);
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      var m = 255, dy, dx;
      for (dy = -1; dy <= 1; dy++) {
        for (dx = -1; dx <= 1; dx++) {
          var v = sampleAlpha(alpha, w, h, x + dx, y + dy);
          if (v < m) m = v;
        }
      }
      out[y * w + x] = m;
    }
  }
  return out;
}

function alphaToCanvas(alpha, w, h, src) {
  var c = canvas(w, h);
  var ctx = c.getContext('2d');
  var img = ctx.createImageData(w, h);
  var srcImg = null;
  if (src && src._img && (src._img.complete || src._img.getContext)) {
    var t = canvas(w, h);
    var tctx = t.getContext('2d');
    tctx.drawImage(src._img, 0, 0);
    srcImg = tctx.getImageData(0, 0, w, h).data;
  }
  for (var i = 0, p = 0; i < alpha.length; i++, p += 4) {
    var a = alpha[i];
    img.data[p] = srcImg ? srcImg[p] : 0;
    img.data[p + 1] = srcImg ? srcImg[p + 1] : 0;
    img.data[p + 2] = srcImg ? srcImg[p + 2] : 0;
    img.data[p + 3] = a;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function chSeed(ch, v) {
  var s = 0;
  for (var i = 0; i < ch.length; i++) s = (s * 31 + ch.charCodeAt(i)) | 0;
  return (s * 1000003 + v) | 0;
}

/* Build one variant of glyph g. kind 0-4: light warp, strong warp, thicken,
   thin, light warp + thin. Metrics are copied from the source unchanged. */
function makeVariant(g, kind, v) {
  var base = glyphAlpha(g);
  if (!base) return null;
  var seed = chSeed(g.ch, v * 7 + kind);
  var alpha = base.alpha;
  if (kind === 0) alpha = warpAlpha(alpha, base.w, base.h, 0.5, seed, seed + 1);
  else if (kind === 1) alpha = warpAlpha(alpha, base.w, base.h, 1.0, seed, seed + 1);
  else if (kind === 2) alpha = dilate(alpha, base.w, base.h);
  else if (kind === 3) alpha = erode(alpha, base.w, base.h);
  else alpha = erode(warpAlpha(alpha, base.w, base.h, 0.5, seed, seed + 1), base.w, base.h);
  var img = alphaToCanvas(alpha, base.w, base.h, g);
  var copy = Object.assign({}, g);
  copy.url = img.toDataURL('image/png');
  copy._img = img;
  copy.source = 'variant';
  copy.variant = v;
  copy.variantOf = g.ch;
  copy.confidence = Math.min(0.99, (g.confidence || 0.5) + 0.05);
  return copy;
}

function expandVariants(pack, perChar) {
  if (pack.__variantsExpanded) return { added: 0 };
  perChar = perChar == null ? 4 : perChar;
  var groups = Glyphs.groupByChar(pack.glyphs || []);
  var added = 0;
  Object.keys(groups).forEach(function (ch) {
    var list = groups[ch];
    var source = list[0];
    if (!source || source.source === 'variant') return;
    for (var v = 0; v < perChar; v++) {
      var variant = makeVariant(source, v % 5, v);
      if (variant) {
        pack.glyphs.push(variant);
        added++;
      }
    }
  });
  pack.__variantsExpanded = true;
  return { added: added };
}

const Variants = {
  makeVariant: makeVariant,
  expandVariants: expandVariants,
  warpAlpha: warpAlpha,
  dilate: dilate,
  erode: erode
};

export { Variants };
export default Variants;
