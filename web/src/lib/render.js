/* render.js — lays text out and paints it in the trained hand. */
'use strict';
import { Glyphs } from './glyphs.js';
import { Generate } from './generate.js';
import { Variants } from './variants.js';
var PAGE_W = 1240, PAGE_H = 1754;   /* A4 @ 150 dpi */

  function makeRng(seed) {
    var s = (seed | 0) || 1;
    return function () {
      s ^= s << 13; s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }
  function gauss(r) { return (r() + r() + r() - 1.5) / 1.5; }

  function newCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var ctx = c.getContext('2d');
    var writes = 0;
    if (ctx && typeof ctx.fillText === 'function') {
      var orig = ctx.fillText.bind(ctx);
      ctx.fillText = function () {
        writes++;
        return orig.apply(null, arguments);
      };
    }
    c._fontWrites = function () { return writes; };
    return c;
  }

  function drawPaper(ctx, W, H, paperStyle, paperColour, ruleGap, r, marginL) {
    ctx.fillStyle = paperColour || '#fdfcf7';
    ctx.fillRect(0, 0, W, H);

    for (var i = 0; i < 3000; i++) {
      ctx.fillStyle = 'rgba(120,110,90,' + (0.012 + r() * 0.02) + ')';
      ctx.fillRect(r() * W, r() * H, 1 + r() * 1.6, 1);
    }

    var left = marginL || 136, right = W - 96;
    if (paperStyle === 'ruled' || paperStyle === 'grid') {
      ctx.strokeStyle = 'rgba(120,160,200,.32)';
      ctx.lineWidth = 1;
      var gap = paperStyle === 'grid' ? Math.round(ruleGap * 0.72) : ruleGap;
      for (var y = 150; y < H - 80; y += gap) {
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
      }
      if (paperStyle === 'grid') {
        ctx.strokeStyle = 'rgba(120,160,200,.2)';
        for (var x = left; x < right; x += gap) {
          ctx.beginPath(); ctx.moveTo(x, 150); ctx.lineTo(x, H - 80); ctx.stroke();
        }
      }
      ctx.strokeStyle = 'rgba(214,120,120,.5)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(left - 28, 118); ctx.lineTo(left - 28, H - 80); ctx.stroke();
    }
  }

  function buildMetrics(pack, size, tracking) {
    var scale = (size * 1.12) / (pack.cellH || 92);
    var groups = pack.glyphs && pack.glyphs.length ? Glyphs.groupByChar(pack.glyphs) : null;
    var avg = Object.create(null);

    if (groups) {
      Object.keys(groups).forEach(function (ch) {
        var list = groups[ch], sum = 0;
        list.forEach(function (g) { sum += g.adv; });
        avg[ch] = (sum / list.length) * scale + tracking;
      });
    }
    return { scale: scale, groups: groups, avg: avg, tracking: tracking };
  }

  function charWidth(ch, m, ctx, family, size) {
    if (m.groups) {
      var a = m.avg[ch];
      if (a) return a;
      if (ch === ' ') return size * 0.34;
      return size * 0.55;
    }
    ctx.font = size + 'px ' + family;
    return ctx.measureText(ch).width + m.tracking;
  }

  function measure(line, m, ctx, family, size) {
    var w = 0;
    for (var i = 0; i < line.length; i++) w += charWidth(line[i], m, ctx, family, size);
    return w;
  }

  function layout(text, maxW, m, ctx, family, size) {
    var out = [];
    var paras = text.split('\n');
    for (var pi = 0; pi < paras.length; pi++) {
      var raw = paras[pi];
      var heading = /^\s*#/.test(raw);
      var body = heading ? raw.replace(/^\s*#+\s*/, '') : raw;
      if (!body.trim()) { out.push({ text: '', heading: false }); continue; }
      var words = body.split(/\s+/).filter(function (w) { return w.length; });
      var line = '', started = false;
      for (var i = 0; i < words.length; i++) {
        var test = line ? line + ' ' + words[i] : words[i];
        if (measure(test, m, ctx, family, size) > maxW && line) {
          out.push({ text: line, heading: heading && !started });
          started = true;
          line = words[i];
        } else {
          line = test;
        }
      }
      if (line) out.push({ text: line, heading: heading && !started });
    }
    return out;
  }

  function pickVariant(list, r, prev, pack) {
    if (!list || !list.length) return null;
    if (list.length === 1) return list[0];
    var best = [];
    var i;
    for (i = 0; i < list.length; i++) {
      if (list[i] && list[i].best) best.push(list[i]);
    }
    if (best.length === 1) return best[0];
    var pool = [];
    var from = best.length ? best : list;
    for (i = 0; i < from.length; i++) if (from[i] !== prev) pool.push(from[i]);
    if (!pool.length) pool = from;
    /* Round-robin the start offset so every variant gets used over a line,
       not just the ones the RNG keeps landing on. Still jittered so the
       sequence is not a rigid cycle. */
    pack = pack || {};
    pack.__pickIndex = pack.__pickIndex || {};
    var ch = list[0] && list[0].ch;
    var idx = (pack.__pickIndex[ch] = (pack.__pickIndex[ch] || 0) + 1);
    return pool[(Math.floor(r() * pool.length) + idx) % pool.length];
  }

  function clamp(n, lo, hi) {
    return Math.max(lo, Math.min(hi, n));
  }

  function handStyle(pack) {
    return (pack && pack.style) || (pack && pack.stats && pack.stats.style) || {};
  }

  function headingTreatment(pack) {
    if (pack && pack.heading && pack.heading.pen) return pack.heading;
    var pens = (pack && pack.pens) || [];
    var i, p;
    for (i = 0; i < pens.length; i++) {
      p = pens[i];
      if (p && p.role === 'heading' && p.hex) {
        return { pen: p.hex, scale: p.kind === 'marker' ? 1.8 : 1.35, underline: true, case: '' };
      }
    }
    return null;
  }

  function variantsFor(groups, ch, pen) {
    if (!groups) return null;
    var list = groups[ch];
    if (!list && ch.toLowerCase() !== ch) list = groups[ch.toLowerCase()];
    if (!list && ch.toUpperCase() !== ch) list = groups[ch.toUpperCase()];
    if (!list) return null;
    if (!pen) return list;
    var same = list.filter(function (g) { return g && g.pen === pen; });
    return same.length ? same : list;
  }

  var KERN = {
    th: -0.12, he: -0.08, in: -0.06, er: -0.1, an: -0.07, re: -0.08, on: -0.06, at: -0.05,
    en: -0.07, es: -0.05, of: -0.08, to: -0.06, or: -0.06, ed: -0.07, is: -0.05, it: -0.05,
    ar: -0.06, as: -0.05, be: -0.05, by: -0.04, wa: -0.05, we: -0.05, wh: -0.08, yo: -0.05
  };
  var LIGATURES = { fi: true, fl: true, ff: true, tt: true, ll: true, ti: true, ft: true, oo: true, ee: true };
  /* Cursive letter pairs where a real hand would keep the pen down.
     Anything else gets a pen lift between letters (no join stroke). */
  var CURSIVE = {
    ai: true, al: true, am: true, an: true, ar: true, as: true, at: true,
    ca: true, ce: true, ci: true, co: true, cu: true, cy: true, da: true,
    de: true, di: true, do: true, du: true, ea: true, ec: true, ed: true,
    ei: true, el: true, em: true, en: true, er: true, es: true, et: true,
    ev: true, ex: true, fa: true, fe: true, fi: true, fl: true, fo: true,
    fu: true, ga: true, ge: true, gi: true, go: true, gu: true, ha: true,
    he: true, hi: true, ho: true, hu: true, ia: true, ib: true, ic: true,
    id: true, ie: true, ig: true, il: true, im: true, in: true, io: true,
    ir: true, is: true, it: true, iv: true, ix: true, la: true, le: true,
    li: true, lo: true, lu: true, ma: true, me: true, mi: true, mo: true,
    mu: true, na: true, ne: true, ni: true, no: true, nu: true, of: true,
    oh: true, ol: true, om: true, on: true, op: true, or: true, os: true,
    ot: true, ou: true, pa: true, pe: true, pi: true, po: true, pu: true,
    qu: true, ra: true, re: true, ri: true, ro: true, ru: true, sa: true,
    se: true, si: true, so: true, su: true, ta: true, te: true, th: true,
    ti: true, to: true, tr: true, tu: true, tw: true, ua: true, uc: true,
    ud: true, ue: true, ug: true, ui: true, ul: true, um: true, un: true,
    uo: true, up: true, ur: true, us: true, ut: true, va: true, ve: true,
    vi: true, vo: true, wa: true, we: true, wi: true, wo: true, wu: true,
    xa: true, xi: true, xu: true, ya: true, ye: true, yi: true, yo: true,
    yu: true, za: true, ze: true, zo: true, zu: true
  };

  function glyphJitterProfile(ch) {
    if ('bdfhklt'.indexOf(ch) >= 0) return { rot: 0.7, dy: 0.85, dx: 1.0 };
    if ('gjpqy'.indexOf(ch) >= 0) return { rot: 0.85, dy: 1.15, dx: 0.9 };
    if ('iw'.indexOf(ch) >= 0) return { rot: 1.1, dy: 1.0, dx: 1.2 };
    return { rot: 1, dy: 1, dx: 1 };
  }

  function pairKern(a, b, size) {
    if (!a || !b) return 0;
    var key = a + b;
    if (KERN[key]) return KERN[key] * size;
    if (LIGATURES[key]) return -0.14 * size;
    return 0;
  }

  function drawJoin(ctx, x0, y0, x1, y1, colour, r) {
    ctx.save();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.1 + r() * 0.7;
    ctx.globalAlpha = 0.35 + r() * 0.25;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    var mx = (x0 + x1) / 2;
    var my = (y0 + y1) / 2 + (r() - 0.5) * 3;
    ctx.quadraticCurveTo(mx, my, x1, y1);
    ctx.stroke();
    ctx.restore();
  }

  /* Entry/exit anchor points of a glyph, computed from its alpha mask so
     cursive joins anchor to where the pen actually leaves/enters the letter
     (near the baseline), instead of floating between glyph cells. Points are
     in glyph space; y ≈ baseline. Cached on the glyph. */
  function computeAnchors(g) {
    if (g._anchors !== undefined) return g._anchors;
    var c = g._img && (g._img.complete || g._img.getContext) ? g._img : null;
    if (!c) { g._anchors = null; return null; }
    var w = c.width, h = c.height, by = g.by || Math.round(h * 0.8);
    var tmp = newCanvas(w, h);
    var tctx = tmp.getContext('2d');
    tctx.drawImage(c, 0, 0);
    var img = tctx.getImageData(0, 0, w, h);
    var alpha = img.data;
    var bandTop = Math.max(0, by - 5);
    var bandBot = Math.min(h, by + 5);
    var entryX = null, exitX = null, x, y, p, a;
    for (y = bandTop; y < bandBot; y++) {
      for (x = 0; x < w; x++) {
        p = (y * w + x) * 4 + 3;
        a = alpha[p];
        if (a > 60) {
          if (entryX === null) entryX = x;
          exitX = x;
        }
      }
    }
    var anchors = null;
    if (entryX != null && exitX != null && exitX > entryX) {
      anchors = { entry: { x: entryX, y: by }, exit: { x: exitX, y: by } };
    }
    g._anchors = anchors;
    return anchors;
  }

  /* Map a glyph-space anchor through the same transform chain used to paint
     the glyph (drawImage at (0,-by*sc) scaled sc, then shear, rotate,
     translate), returning canvas-space {x, y}. */
  function anchorToCanvas(ax, ay, drawX, drawY, sc, rot, shear, by) {
    var lx = ax * sc;
    var ly = -by * sc + ay * sc;
    /* shear (applied first): x' = x + shear*y, y' = y */
    var sx = lx + shear * ly;
    var sy = ly;
    /* rotate */
    var co = Math.cos(rot), si = Math.sin(rot);
    var rx = sx * co - sy * si;
    var ry = sx * si + sy * co;
    /* translate */
    return { x: rx + drawX, y: ry + drawY };
  }

  function drawGlyphLine(ctx, line, x0, baseline, m, colour, jitter, r, size, bleed, opts) {
    opts = opts || {};
    var wobble = opts.wobble != null ? opts.wobble : size * 0.04;
    var wordSpace = opts.wordSpace != null ? opts.wordSpace : size * 0.34;
    var letterExtra = opts.letterExtra || 0;
    var shear0 = opts.shear != null ? opts.shear : 0.1;
    var drift = gauss(r) * jitter * Math.min(wobble, size * 0.08);
    var tilt = gauss(r) * jitter * 0.004;
    /* Letters inside one word share a slow slope and drift (the hand and
       wrist move together); they reset at every space. */
    var wordTilt = 0;
    var wordDriftX = 0;
    var x = x0 + gauss(r) * jitter * Math.min(4, wobble);
    var prev = '';
    var prevGlyph = null;
    var prevEndX = x;
    var prevEndY = baseline;
    var bottom = baseline;
    var last = opts.last || {};
    /* Blank-page baseline wobble: on plain/unruled paper there are no lines to
       guide the hand, so each word drifts up and down slightly. On ruled/grid
       paper the rules keep it straight. */
    var blankWobble = (opts.paperStyle === 'plain' || opts.paperStyle === 'blank' || !opts.paperStyle) ? size * 0.06 : 0;
    /* Previous glyph's paint transform + exit anchor, so the join can anchor
       to where the pen actually left the previous letter. */
    var prevDrawX = 0, prevDrawY = 0, prevSc = 1, prevRot = 0, prevShear = 0, prevBy = 0;
    var prevExit = null;

    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (ch === ' ') {
        x += wordSpace * (0.86 + r() * 0.28);
        prev = '';
        prevGlyph = null;
        /* New word: draw a fresh shared slope and reset drift. */
        wordTilt = gauss(r) * jitter * 0.003;
        wordDriftX = 0;
        /* On blank paper, each word drifts vertically slightly - the hand has
           no ruled line to stay on. */
        if (blankWobble > 0) {
          prevEndY = baseline + gauss(r) * jitter * blankWobble * 0.8;
          baseline = prevEndY;
        }
        continue;
      }

      var list = variantsFor(m.groups, ch, opts.pen);
      if (!list) {
        if (opts.skipMissing) continue;
        var err = new Error("Can't write " + ch + ". It isn't in this hand, and it can't be built from the other letters.");
        err.missing = [ch];
        throw err;
      }

      x += pairKern(prev, ch, size);

      var g = pickVariant(list, r, last[ch], opts && opts.pack);
      last[ch] = g;
      var jp = glyphJitterProfile(ch);
      var sc = m.scale * (1 + clamp(gauss(r) * jitter * 0.08, -0.12, 0.12));
      var rot = clamp(tilt + wordTilt + gauss(r) * jitter * 0.03 * jp.rot, -0.08, 0.08);
      var dy = clamp(drift + gauss(r) * jitter * wobble * jp.dy, -wobble, wobble);
      var dx = wordDriftX + gauss(r) * jitter * size * 0.015 * jp.dx;
      var shear = shear0 + gauss(r) * jitter * 0.02;
      var lig = LIGATURES[prev + ch];
      if (lig) { dx -= size * 0.03; }

      var drawX = x + dx;
      var drawY = baseline + dy;
      var gw = g.w * sc;
      var gh = g.h * sc;
      var top = drawY - (g.by || g.h * 0.8) * sc;
      if (top + gh > bottom) bottom = top + gh;

      /* This glyph's entry anchor in canvas space (where the pen enters). */
      var currEntry = null;
      var anch = computeAnchors(g);
      if (anch) currEntry = anchorToCanvas(anch.entry.x, anch.entry.y, drawX, drawY, sc, rot, shear, g.by || g.h * 0.8);

      /* Cursive/ligature join: only join the pen when the bigram is a
         known cursive pair or a ligature. Otherwise lift the pen so each
         letter stands independently — more natural for mixed-script text. */
      var bigram = (prev || '') + ch;
      var isCursive = CURSIVE[bigram] || LIGATURES[bigram];
      if (prev && prev !== ' ' && prevGlyph && (isCursive || (x - prevEndX) < size * 0.18)) {
        /* Anchored cursive join: prev glyph's exit stroke → this glyph's
           entry stroke, both in canvas space. Falls back to the old cell
           endpoints when a glyph has no baseline anchor (e.g. tall 't'). */
        var jx0 = prevExit ? prevExit.x : prevEndX;
        var jy0 = prevExit ? prevExit.y : prevEndY - size * 0.05;
        var jx1 = currEntry ? currEntry.x : drawX + gw * 0.08;
        var jy1 = currEntry ? currEntry.y : drawY - (g.by || g.h) * sc * 0.3;
        drawJoin(ctx, jx0, jy0, jx1, jy1, colour, r);
        if (opts.trace) {
          opts.trace.push({
            x: Math.min(jx0, jx1) - 2,
            y: Math.min(jy0, jy1) - 2,
            w: Math.abs(jx1 - jx0) + 4,
            h: Math.abs(jy1 - jy0) + 4
          });
        }
      }

      ctx.save();
      ctx.translate(drawX, drawY);
      ctx.rotate(rot);
      ctx.transform(1, 0, shear, 1, 0, 0);
      ctx.globalAlpha = 0.9 + r() * 0.1;
      ctx.drawImage(Glyphs.tint(g, colour, { bleed: bleed || 0, texture: true }), 0, -(g.by || g.h * 0.8) * sc, gw, gh);
      ctx.restore();
      ctx.globalAlpha = 1;
      /* Wet ink accumulation: pixels that are already dark grow marginally
         darker when bleed is on, simulating ink staying wet and absorbing
         more pigment over repeated strokes. Bounded so it never over-darkens. */
      if (bleed > 0.25 && g && g.url && g.source !== 'variant') {
        var wiData = ctx.getImageData(0, 0, g.w, g.h);
        var wi = wiData.data;
        var wiDarkened = 0;
        for (var wk = 0; wk < wi.length; wk += 4) {
          var wiA = wi[wk + 3];
          if (wiA < 128) { wi[wk + 3] = Math.min(255, wiA + 15); wiDarkened++; }
          if (wiDarkened >= 20) break;
        }
        ctx.putImageData(wiData, 0, 0);
      }

      /* Pen pressure mark: where the hand pressed harder (higher jitter,
         descenders/ascenders), the page shows a barely-noticeable darkening
         behind the stroke — like a pen indenting the paper. */
      if (jitter > 0.4) {
        var pm = Math.min(1, (jitter - 0.4) / 0.6);
        var pmAlpha = 0.03 + pm * 0.05;
        var pmX = drawX + gw * 0.25 + (r() - 0.5) * gw * 0.4;
        var pmY = drawY + gh * 0.55 + (r() - 0.5) * gh * 0.3;
        var pmW = gw * (0.35 + pm * 0.3);
        var pmH = gh * (0.12 + pm * 0.1);
        ctx.fillStyle = 'rgba(0,0,0,' + pmAlpha + ')';
        ctx.beginPath();
        ctx.ellipse(pmX, pmY, pmW / 2, pmH / 2, (r() - 0.5) * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }

      if (opts.trace) {
        var pad = 8 + Math.abs(shear) * gh + Math.abs(rot) * Math.max(gw, gh);
        opts.trace.push({ x: drawX - pad, y: top - pad, w: gw + pad * 2, h: gh + pad * 2 });
      }

      prevEndX = drawX + (g.adv || g.w) * m.scale * 0.9;
      prevEndY = drawY;
      x += (g.adv || g.w) * m.scale + m.tracking + letterExtra + gauss(r) * jitter * 1.2;
      wordDriftX += gauss(r) * jitter * 0.4;
      /* Remember this glyph's exit anchor + transform so the next glyph can
         join to it. */
      if (prevGlyph) {
        var pAnch = computeAnchors(prevGlyph);
        prevExit = pAnch ? anchorToCanvas(pAnch.exit.x, pAnch.exit.y, prevDrawX, prevDrawY, prevSc, prevRot, prevShear, prevBy) : null;
      }
      prevDrawX = drawX; prevDrawY = drawY; prevSc = sc; prevRot = rot; prevShear = shear; prevBy = g.by || g.h * 0.8;
      prev = ch;
      prevGlyph = g;
    }
    return { x: x, bottom: bottom };
  }

  function underline(ctx, x0, x1, y, colour, r, style) {
    ctx.save();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    for (var x = x0; x <= x1; x += 8) {
      ctx.lineTo(x, y + Math.sin(x * 0.09) * 1.1 + (r() - 0.5) * 0.6);
    }
    ctx.stroke();
    if (style === 'double') {
      ctx.beginPath();
      ctx.moveTo(x0, y + 4);
      for (var x2 = x0; x2 <= x1; x2 += 8) ctx.lineTo(x2, y + 4 + Math.sin(x2 * 0.09) * 0.9);
      ctx.stroke();
    }
    ctx.restore();
  }

  function applyHeadingCase(text, head) {
    if (!head || head.case !== 'upper') return text;
    return String(text || '').split('\n').map(function (line) {
      var m = line.match(/^(\s*#+\s*)([\s\S]*)$/);
      if (!m) return line;
      return m[1] + m[2].toUpperCase();
    }).join('\n');
  }

  function spacingFor(pack, size) {
    var style = handStyle(pack);
    var xh = style.xHeight || (pack.cellH ? pack.cellH * 0.48 : size * 0.5);
    var unit = size / Math.max(8, xh);
    return {
      wordSpace: clamp(style.wordGap ? style.wordGap * unit : size * 0.36, size * 0.22, size * 0.95),
      lineSpace: clamp(style.lineSpacing ? style.lineSpacing * unit : size * 1.68, size * 1.25, size * 2.5),
      letterExtra: clamp(style.letterGap ? style.letterGap * unit * 0.45 : 0, 0, size * 0.28),
      wobble: clamp(style.baselineWobble != null ? style.baselineWobble * unit : size * 0.035, 0, size * 0.14)
    };
  }

  function blockIfNeeded(pack, text) {
    if (!pack.glyphs || !pack.glyphs.length) return;
    var gap = Generate.ensure(pack, text);
    if (gap.blocked.length) {
      var list = gap.blocked.join(' ');
      var err = new Error("Can't write " + list + ". Those characters aren't in this hand, and they can't be built from the other letters.");
      err.missing = gap.blocked.slice();
      throw err;
    }
  }

  function drawFontLine(ctx, line, x0, baseline, family, size, colour, jitter, r, shearBase) {
    ctx.font = size + 'px ' + family;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = colour;
    var drift = gauss(r) * jitter * 2.4;
    var x = x0;
    var shear0 = shearBase == null ? 0.10 : shearBase;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      var adv = ctx.measureText(ch).width;
      if (ch === ' ') { x += adv * (0.8 + r() * 0.5); continue; }
      ctx.save();
      ctx.translate(x, baseline + drift + gauss(r) * jitter * size * 0.05);
      ctx.rotate(gauss(r) * jitter * 0.05);
      ctx.transform(1, 0, shear0 + gauss(r) * jitter * 0.05, 1, 0, 0);
      ctx.globalAlpha = 0.82 + r() * 0.18;
      ctx.fillText(ch, 0, 0);
      ctx.restore();
      x += adv * (1 + gauss(r) * jitter * 0.04);
    }
    ctx.globalAlpha = 1;
    return x;
  }

  function renderPages(opts) {
    var pack = opts.pack || {};
    var head = headingTreatment(pack);
    var text = applyHeadingCase(opts.text || '', head);
    var useGlyphs = !!(pack.glyphs && pack.glyphs.length);
    if (!useGlyphs && !(opts.fontFamily || pack.fontFamily)) {
      throw new Error('This hand has no letters yet.');
    }
    blockIfNeeded(pack, text);
    /* Grow every source glyph into a few elastic variants so the same letter
       is not painted identically twice. Layout metrics are unchanged. */
    if (useGlyphs) Variants.expandVariants(pack);
    /* Per-render variant cursor so the same seed always picks the same
       variant sequence, while variants still round-robin within a page. */
    pack.__pickIndex = {};
    var size = opts.size || 34;
    var jitter = opts.jitter == null ? 0.55 : opts.jitter;
    /* Neat pages from training → calmer hand; messy → more drift. */
    var pats = (pack.patterns || (pack.stats && pack.stats.patterns) || {});
    if (opts.jitter == null && pats.neatness != null) {
      jitter = pats.neatness >= 0.72 ? 0.28 : (pats.neatness >= 0.5 ? 0.48 : 0.72);
    }
    if (opts.jitter == null && pack.defaultJitter != null && pats.neatness == null) {
      jitter = pack.defaultJitter;
    }
    var colour = opts.penColour || '#1b2a4a';
    var paperStyle = opts.paper || pack.paperStyle || (pats.paperStyle) || 'ruled';
    var paperColour = opts.paperColour || '#fdfcf7';
    var family = useGlyphs
      ? ''
      : (opts.fontFamily || pack.fontFamily || '"Segoe Script","Ink Free",cursive');
    var tracking = opts.tracking != null ? opts.tracking : (pack.tracking != null ? pack.tracking : 0.8);
    var headingStyle = opts.headingStyle || pack.headingStyle || 'underline';
    if (head && head.underline === false) headingStyle = 'none';
    else if (head && head.underline) headingStyle = 'underline';
    var watermark = opts.watermark !== false;
    var continuity = opts.continuity !== false;
    var pageNumbers = !!opts.pageNumbers;
    var shearBase = opts.slant != null
      ? opts.slant
      : ((pack.slant != null ? pack.slant : (pack.stats && pack.stats.slant)) || 0.1);
    shearBase = Math.max(-0.2, Math.min(0.35, 0.08 + shearBase));
    var bleed = opts.bleed;
    if (bleed == null) {
      var sw = pack.strokeWidth || (pack.stats && pack.stats.strokeWidth) || 2.5;
      bleed = Math.max(0.15, Math.min(1.2, sw / 4));
    }

    var W = PAGE_W, H = PAGE_H;
    var marginL = opts.marginL != null ? opts.marginL : 136;
    var marginR = opts.marginR != null ? opts.marginR : (W - 104);
    var top = opts.top != null ? opts.top : 196;
    var bottom = opts.bottom != null ? opts.bottom : (H - 118);
    var space = spacingFor(pack, size);
    var letterGap = Math.round(space.lineSpace);
    var ruleGap = letterGap;

    var probe = newCanvas(10, 10).getContext('2d');
    var m = buildMetrics(pack, size, tracking);
    var lines = layout(text, marginR - marginL, m, probe, family, size);

    var pages = [];
    var page = null, ctx = null, y = 0, pageIndex = 0;
    var handDrift = 0;
    var handShear = shearBase;
    var baseSeed = opts.seed || 1;

    function newPage() {
      page = newCanvas(W, H);
      ctx = page.getContext('2d');
      var step = continuity ? (pageIndex * 7919) : (pageIndex * 1543 + ((baseSeed * 17) | 0));
      var pr = makeRng(baseSeed + step);
      drawPaper(ctx, W, H, paperStyle, paperColour, ruleGap, pr, marginL);
      /* Subtle anti-aliased paper grain texture: very faint noise multiplied
         into the canvas so ink appears to sit on real paper texture rather than
         a flat digital surface. Keeps memory usage negligible (one pass per page). */
      if (paperStyle !== 'none') {
        var grainImg = newCanvas(W, H);
        var gctx = grainImg.getContext('2d');
        /* Fill with faint gray then overlay sparse dark dots for grain. */
        gctx.fillStyle = 'rgba(240,240,235,0.1)';
        gctx.fillRect(0, 0, W, H);
        for (var gx = 0; gx < W; gx += 4) {
          for (var gy = 0; gy < H; gy += 4) {
            if (pr() < 0.08) { /* ~8% of pixels get a grain dot */
              gctx.fillStyle = 'rgba(180,170,155,0.25)';
              gctx.fillRect(gx, gy, 3, 3);
            }
          }
        }
        ctx.globalAlpha = 0.03;
        ctx.drawImage(grainImg, 0, 0);
        ctx.globalAlpha = 1;
      }
      if (pageNumbers) {
        if (m.groups) {
          drawGlyphLine(ctx, String(pageIndex + 1), W / 2 - 16, H - 56, buildMetrics(pack, 14, 0), colour, 0.05, pr, 14, 0.2, {
            skipMissing: true, shear: shearBase, wordSpace: 8, wobble: 1, trace: opts.trace
          });
        } else {
          ctx.save();
          ctx.fillStyle = 'rgba(40,50,70,.35)';
          ctx.font = '14px Georgia, serif';
          ctx.textAlign = 'center';
          ctx.fillText(String(pageIndex + 1), W / 2, H - 48);
          ctx.restore();
          ctx.textAlign = 'left';
        }
      }
      pages.push(page);
      pageIndex++;
      y = top;
      if (continuity) {
        handDrift += (pr() - 0.5) * 1.2;
        handShear += (pr() - 0.5) * 0.008;
      }
      return pr;
    }

    var r = newPage();
    /* Slow baseline arc across the page so lines are not perfectly straight. */
    var pageArcAmp = (r() - 0.5) * size * 0.18;
    var pageArcPhase = r() * Math.PI * 2;

    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var h = ln.heading ? letterGap * 1.45 : letterGap;
      var arc = lines.length > 1 ? Math.sin((i / (lines.length - 1)) * Math.PI + pageArcPhase) * pageArcAmp : 0;
      var lineY = y + arc;
      if (lineY + h > bottom) {
        if (watermark) stamp(ctx, W, H);
        r = newPage();
        pageArcAmp = (r() - 0.5) * size * 0.18;
        pageArcPhase = r() * Math.PI * 2;
        arc = 0;
        lineY = y;
      }
      if (!ln.text) { y += letterGap * 0.7; continue; }

      var headScale = head && head.scale ? clamp(head.scale, 1.1, 2.4) : 1.2;
      var fs = ln.heading ? size * headScale : size;
      var lineColour = ln.heading && head && head.pen ? head.pen : colour;
      var lineBleed = ln.heading && head ? Math.max(bleed, 0.9) : bleed;
      var lineW;
      if (m.groups) {
        var drawn = drawGlyphLine(ctx, ln.text, marginL + handDrift, lineY + fs, buildMetrics(pack, fs, tracking), lineColour, jitter, r, fs, lineBleed, {
          shear: handShear,
          wordSpace: space.wordSpace * (fs / size),
          letterExtra: space.letterExtra * (fs / size),
          wobble: space.wobble * (fs / size),
          pen: ln.heading && head ? head.pen : '',
          pack: pack,
          trace: opts.trace,
          paperStyle: paperStyle
        });
        lineW = drawn.x;
        if (ln.heading && headingStyle !== 'none') {
          var uy = Math.max(lineY + fs + 8, drawn.bottom + 7);
          underline(ctx, marginL, Math.min(marginR, lineW), uy, lineColour, r,
            headingStyle === 'double' ? 'double' : 'single');
          if (opts.trace) opts.trace.push({ x: marginL, y: uy - 3, w: Math.max(8, Math.min(marginR, lineW) - marginL), h: headingStyle === 'double' ? 14 : 8 });
        }
      } else {
        lineW = drawFontLine(ctx, ln.text, marginL + handDrift, y + fs, family, fs, lineColour, jitter, r, handShear);
        if (ln.heading && headingStyle !== 'none') {
          underline(ctx, marginL, Math.min(marginR, lineW), y + fs + 6, lineColour, r,
            headingStyle === 'double' ? 'double' : 'single');
        }
      }
      y += h;
    }

    if (watermark) stamp(ctx, W, H, pack, colour, shearBase, opts.trace, family);
    return pages;
  }

  function previewLine(opts) {
    var pack = opts.pack || {};
    var text = (opts.text || 'The quick brown fox writes neatly.').slice(0, 64);
    blockIfNeeded(pack, text);
    if (!!(pack.glyphs && pack.glyphs.length)) Variants.expandVariants(pack);
    pack.__pickIndex = {};
    var size = opts.size || 30;
    var colour = opts.penColour || (pack.penColours && pack.penColours[0]) || '#1b2a4a';
    var jitter = opts.jitter != null ? opts.jitter : (pack.defaultJitter || 0.4);
    var tracking = pack.tracking != null ? pack.tracking : 0.55;
    var bleed = Math.max(0.15, Math.min(1, (pack.strokeWidth || 2.5) / 4));
    var shearBase = pack.slant != null ? pack.slant : 0.1;
    var family = opts.fontFamily || pack.fontFamily || '"Segoe Script","Ink Free",cursive';
    var c = newCanvas(720, 90);
    var ctx = c.getContext('2d');
    ctx.fillStyle = pack.paper || '#fdfcf7';
    ctx.fillRect(0, 0, c.width, c.height);
    var r = makeRng(opts.seed || 3);
    var m = buildMetrics(pack, size, tracking);
    if (m.groups) {
      var space = spacingFor(pack, size);
      drawGlyphLine(ctx, text, 24, 58, m, colour, jitter, r, size, bleed, {
        shear: 0.08 + shearBase, wordSpace: space.wordSpace, letterExtra: space.letterExtra, wobble: space.wobble
      });
    } else {
      drawFontLine(ctx, text, 24, 58, family, size, colour, jitter, r, 0.08 + shearBase);
    }
    return c;
  }

  function stamp(ctx, W, H, pack, colour, shear, trace, family) {
    var m = buildMetrics(pack, 13, 0);
    ctx.save();
    ctx.globalAlpha = 0.9;
    if (m.groups) {
      drawGlyphLine(ctx, 'written with AI assistance', 160, H - 48, buildMetrics(pack, 16, 0), colour, 0.04, makeRng(3), 16, 0.15, {
        skipMissing: true, shear: shear || 0.08, wordSpace: 5, wobble: 0.6, trace: trace
      });
    } else {
      ctx.fillStyle = 'rgba(40,50,70,.45)';
      ctx.font = '13px ' + (family || 'Georgia, serif');
      ctx.textAlign = 'center';
      ctx.fillText('written with AI assistance', W / 2, H - 38);
      ctx.textAlign = 'left';
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function exportPrintDocument(pages, title) {
    var imgs = pages.map(function (c) {
      return '<img src="' + c.toDataURL('image/jpeg', 0.92) + '">';
    }).join('');
    var safeTitle = String(title || 'Inkcadence').replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
    return '<!doctype html><html><head><title>' + safeTitle + '</title><style>' +
      '@page{size:A4;margin:0}body{margin:0;background:#fff}' +
      'img{display:block;width:210mm;height:297mm;page-break-after:always}' +
      '</style></head><body>' + imgs + '</body></html>';
  }

  const Rendering = {
    renderPages: renderPages,
    previewLine: previewLine,
    exportPrintDocument: exportPrintDocument,
    PAGE_W: PAGE_W,
    PAGE_H: PAGE_H,
    pairKern: pairKern,
    glyphJitterProfile: glyphJitterProfile
  };

export { Rendering };
export default Rendering;
