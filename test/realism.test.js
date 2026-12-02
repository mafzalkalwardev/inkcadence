'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

async function loadModule(name, exportName) {
  const file = path.join(__dirname, '..', 'web', 'src', 'lib', name + '.js');
  const mod = await import(pathToFileURL(file).href);
  return mod[exportName] || mod.default;
}

async function main() {
  const Assignment = await loadModule('assignment', 'Assignment');
  const PackShare = await loadModule('packshare', 'PackShare');
  const Presets = await loadModule('presets', 'Presets');

  const formatted = Assignment.formatAssignment('Assignment 1\n1) What is ML?\nIt learns from data.\n2. Define loss');
  assert.ok(formatted.includes('# '), 'formats title as heading');
  assert.ok(formatted.includes('1. '), 'normalizes numbered questions');

  const layouts = Assignment.layouts();
  assert.ok(layouts.length >= 3, 'layout presets exist');
  assert.strictEqual(Assignment.layoutById('notes_plain').paper, 'plain');

  const score = Assignment.styleScore({
    pages: 2,
    inkRatio: 0.04,
    strokeConfidence: 0.8,
    patterns: { neatness: 0.85, qualityGuess: 'best' },
  });
  assert.ok(score.score >= 50 && score.score <= 98, 'style score in range');

  const builtins = Presets.list();
  assert.ok(builtins.length >= 15, 'at least fifteen builtin styles');
  assert.ok(builtins.every((p) => p.builtin && p.fontFamily && p.name), 'builtins are ready font styles');
  const matched = Presets.matchFromStats({ slant: 0.05, strokeWidth: 2.2, patterns: { neatness: 0.9 } });
  assert.ok(matched && matched.id, 'matchFromStats returns pack');

  const pack = {
    id: 'pk_test',
    name: 'Test Hand',
    glyphs: [{ ch: 'a', url: 'data:image/png;base64,aaa', w: 10, h: 12, by: 8, adv: 12 }],
    stats: { thumbs: ['secret-photo'], pages: 1, slant: 0.1, strokeWidth: 2, palette: [] },
    penColours: ['#123'],
  };
  const encoded = PackShare.encodeShare(pack);
  assert.ok(encoded.startsWith('INK1.'), 'share encode prefix');
  const decoded = PackShare.decodeShare(encoded);
  assert.strictEqual(decoded.name, 'Test Hand');
  assert.ok(!decoded.stats.thumbs.length, 'photos stripped on import');
  assert.ok(decoded.id.indexOf('pk_import_') === 0, 'import gets new id');

  // Ensure Pages workflow includes classic app.
  const pagesYml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'pages.yml'), 'utf8');
  assert.ok(pagesYml.includes('_site/classic'), 'Pages deploys classic writer');
  assert.ok(!pagesYml.includes('check:engines'), 'Pages no longer syncs engines from js/');
  assert.ok(!fs.existsSync(path.join(__dirname, '..', 'scripts', 'sync_engines_to_web.js')), 'sync script removed');
  assert.ok(!fs.existsSync(path.join(__dirname, '..', 'scripts', 'convert-engines.mjs')), 'convert script removed');
  const engines = ['imaging', 'glyphs', 'render', 'presets', 'charcnn', 'harvest', 'assignment', 'packshare'];
  const repo = path.join(__dirname, '..');
  function copiesOutsideJs(fileName) {
    const found = [];
    function walk(dir) {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent.name === 'node_modules' || ent.name === 'dist' || ent.name === '.git') continue;
        const p = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          if (ent.name === 'js' && dir === repo) continue;
          walk(p);
        } else if (ent.name === fileName) found.push(p);
      }
    }
    walk(repo);
    return found;
  }
  for (const name of engines) {
    const found = copiesOutsideJs(name + '.js');
    assert.strictEqual(found.length, 1, name + ' copies outside js/: ' + found.join(', '));
    assert.ok(found[0].replace(/\\/g, '/').endsWith('web/src/lib/' + name + '.js'), found[0]);
  }
  const webLib = path.join(__dirname, '..', 'web', 'src', 'lib');
  fs.readdirSync(webLib).filter((f) => f.endsWith('.js')).forEach((f) => {
    const src = fs.readFileSync(path.join(webLib, f), 'utf8');
    assert.ok(!/\bglobal\.[A-Z]/.test(src), f + ' must not use Node-only `global.X` (breaks in browsers)');
  });

  const Harvest = await loadModule('harvest', 'Harvest');
  assert.ok(typeof Harvest.harvestFromPages === 'function', 'Harvest');
  assert.ok(typeof Harvest.medianCellMetrics === 'function', 'medianCellMetrics');

  const Imaging = await loadModule('imaging', 'Imaging');
  assert.ok(typeof Imaging.guessPaperStyle === 'function', 'guessPaperStyle');

  const assignDir = path.join(__dirname, 'fixtures', 'samples', 'assignments');
  if (fs.existsSync(assignDir)) {
    const names = fs.readdirSync(assignDir).filter((f) => f.endsWith('.jpg'));
    assert.ok(names.length >= 8, 'assignment fixtures present');
    assert.ok(names.some((n) => n.includes('exam_lined')), 'lined exam fixture');
    assert.ok(names.some((n) => n.includes('essay_blank')), 'blank essay fixture');
    assert.ok(names.some((n) => n.includes('lab_grid')), 'lab grid fixture');
    assert.ok(names.some((n) => n.includes('phone')), 'phone-photo fixture');
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.scripts['fixtures:assignments'], 'fixtures:assignments script');

  console.log('realism.test.js ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
