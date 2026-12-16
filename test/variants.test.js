'use strict';
/* Variants: elastic pseudo-variants keep layout metrics and change ink. */
const assert = require('assert');
const { installDocument, loadLib } = require('./load-lib');

let createCanvas;
try {
  ({ createCanvas } = require('canvas'));
} catch (e) {
  console.error('-- variants: canvas is required --');
  console.error(e);
  process.exit(1);
}

let pass = 0;
const failures = [];
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else {
    failures.push(name + (extra ? ' — ' + extra : ''));
    console.log('  FAIL ' + name + (extra ? ' — ' + extra : ''));
  }
}

function glyph(ch, w, h) {
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#111';
  ctx.fillRect(3, 3, w - 6, h - 6);
  return { ch: ch, url: c.toDataURL('image/png'), w: w, h: h, by: Math.round(h * 0.82), adv: w + 2, cellH: h, cellW: w, _img: c };
}

async function main() {
  console.log('\n-- variants: elastic pseudo-variants keep layout, change ink --');
  installDocument(() => createCanvas(1, 1));
  const Variants = await loadLib('variants', 'Variants');

  const pack = {
    id: 'pk_v',
    glyphs: [glyph('a', 28, 36), glyph('n', 26, 36), glyph('a', 34, 36)]
  };
  const before = pack.glyphs.length;

  const res = Variants.expandVariants(pack, 3);
  check('expands variants for each source char', res.added > 0, String(res.added));
  check('idempotent: re-expansion adds nothing', Variants.expandVariants(pack, 3).added === 0);

  const srcA = pack.glyphs[0];
  const variantsA = pack.glyphs.filter(function (g) { return g.ch === 'a' && g.source === 'variant'; });
  check('creates variants for a', variantsA.length === 3, String(variantsA.length));
  check('each variant keeps the source advance', variantsA.every(function (g) { return g.adv === srcA.adv; }));
  check('each variant keeps the source baseline', variantsA.every(function (g) { return g.by === srcA.by; }));
  check('each variant keeps the source cell height', variantsA.every(function (g) { return g.cellH === srcA.cellH; }));
  check('variants differ from source pixels', variantsA.every(function (g) { return g.url !== srcA.url; }));
  check('each variant has a distinct warp', new Set(variantsA.map(function (g) { return g.url; })).size === variantsA.length);
  check('variants are marked variant', variantsA.every(function (g) { return g.variant >= 0 && g.variantOf === 'a'; }));

  console.log('\n' + '='.repeat(52));
  console.log('  passed: ' + pass + '   failed: ' + failures.length);
  if (failures.length) {
    failures.forEach(function (f) { console.log('   - ' + f); });
    process.exit(1);
  }
  console.log('  all green');
}

main().catch(function (e) {
  console.error(e);
  process.exit(1);
});
