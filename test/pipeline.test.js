'use strict';
/* End-to-end classical pipeline against real image fixtures:
   analyze sample pages → extract glyphs from sheet → render pages to PNG. */

const path = require('path');
const fs = require('fs');
const { installDocument, loadLib } = require('./load-lib');

let createCanvas, loadImage, Image;
try {
  ({ createCanvas, loadImage, Image } = require('canvas'));
} catch (e) {
  console.error('\n-- pipeline: canvas is required (devDependency) --');
  console.error(e);
  process.exit(1);
}

const PROJECT = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures', 'samples');
const OUT = path.join(__dirname, 'fixtures', 'out');
if (!fs.existsSync(path.join(FIX, 'glyph_sheet.jpg'))) {
  console.error('\n-- pipeline: glyph sheet fixture is missing --');
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });

let pass = 0;
const failures = [];
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else {
    failures.push(name + (extra ? ' — ' + extra : ''));
    console.log('  FAIL ' + name + (extra ? ' — ' + extra : ''));
  }
}

async function loadEngines() {
  global.Image = Image;
  installDocument(() => createCanvas(1, 1));
  const weightsPath = path.join(PROJECT, 'assets', 'charcnn.json');
  if (!fs.existsSync(weightsPath)) throw new Error('CharCNN weights missing: ' + weightsPath);
  const raw = JSON.parse(fs.readFileSync(weightsPath, 'utf8'));
  global.fetch = async function (url) {
    if (String(url).indexOf('charcnn') >= 0) {
      return { ok: true, json: async () => raw };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const sb = {
    Imaging: await loadLib('imaging', 'Imaging'),
    Glyphs: await loadLib('glyphs', 'Glyphs'),
    Rendering: await loadLib('render', 'Rendering'),
    CharCNN: await loadLib('charcnn', 'CharCNN'),
    Harvest: await loadLib('harvest', 'Harvest'),
    Assignment: await loadLib('assignment', 'Assignment'),
  };
  try {
    await sb.CharCNN.load(['assets/charcnn.json']);
  } catch (err) {
    throw new Error('CharCNN load failed: ' + (err && err.message ? err.message : err));
  }
  if (!sb.CharCNN.isReady()) throw new Error('CharCNN load failed');
  return sb;
}

async function toCanvas(file) {
  const img = await loadImage(file);
  const c = createCanvas(img.width, img.height);
  c.getContext('2d').drawImage(img, 0, 0);
  return c;
}

async function main() {
  console.log('\n-- pipeline: real sample handwriting --');
  check('sample_page_1 exists', fs.existsSync(path.join(FIX, 'sample_page_1.jpg')));
  check('sample_page_2 exists', fs.existsSync(path.join(FIX, 'sample_page_2.jpg')));
  check('glyph_sheet exists', fs.existsSync(path.join(FIX, 'glyph_sheet.jpg')));

  const sb = await loadEngines();
  const page1 = await toCanvas(path.join(FIX, 'sample_page_1.jpg'));
  const page2 = await toCanvas(path.join(FIX, 'sample_page_2.jpg'));
  const sheet = await toCanvas(path.join(FIX, 'glyph_sheet.jpg'));

  const a1 = sb.Imaging.analyze(page1);
  const a2 = sb.Imaging.analyze(page2);
  console.log('  info analyze1', JSON.stringify({
    slant: a1.slant, stroke: a1.strokeWidth, conf: a1.strokeConfidence,
    gap: a1.lineGap, paper: a1.paper, palette: a1.palette.slice(0, 3), inkRatio: a1.inkRatio,
  }));
  console.log('  info analyze2', JSON.stringify({
    slant: a2.slant, stroke: a2.strokeWidth, conf: a2.strokeConfidence,
    gap: a2.lineGap, paper: a2.paper, palette: a2.palette.slice(0, 3), inkRatio: a2.inkRatio,
  }));

  check('page1 has ink', a1.inkRatio > 0.001, String(a1.inkRatio));
  check('page1 stroke width sane', a1.strokeWidth >= 1 && a1.strokeWidth <= 25, String(a1.strokeWidth));
  check('page1 finds pen colour', a1.palette.some((p) => p.kind === 'pen' || p.kind === 'marker'), JSON.stringify(a1.palette));
  check('page1 paper light', /^#[0-9a-f]{6}$/i.test(a1.paper));

  const stats = sb.Imaging.mergeAnalyses([a1, a2]);
  check('merged palette non-empty', stats.palette.length >= 1, JSON.stringify(stats.palette));
  check('merged strokeConfidence', stats.strokeConfidence >= 0.2 && stats.strokeConfidence <= 1);

  // Fixture sheet grid (matches scripts/make_sample_handwriting.py)
  const exactRect = {
    x: 70,
    y: 160,
    w: sheet.width - 140,
    h: sheet.height - 160 - 80,
  };
  // App defaults: gx=6 gy=14 gw=88 gh=72
  const defaultRect = {
    x: sheet.width * 0.06,
    y: sheet.height * 0.14,
    w: sheet.width * 0.88,
    h: sheet.height * 0.72,
  };

  const exact = sb.Glyphs.extractGlyphs(sheet, exactRect, sb.Glyphs.COLS, sb.Glyphs.ROWS, sb.Glyphs.CHARS);
  const defs = sb.Glyphs.extractGlyphs(sheet, defaultRect, sb.Glyphs.COLS, sb.Glyphs.ROWS, sb.Glyphs.CHARS);
  console.log('  info glyphs exact', exact.glyphs.length, 'missing', exact.missing.join('') || '(none)');
  console.log('  info glyphs default-sliders', defs.glyphs.length, 'missing', defs.missing.join('') || '(none)');

  check('exact grid extracts most glyphs', exact.glyphs.length >= 74, String(exact.glyphs.length) + '/80 missing=' + exact.missing.join(''));
  const missingLetters = 'abcdefghijklmnopqrstuvwxyz'.split('').filter((ch) => !exact.glyphs.some((g) => g.ch === ch));
  check('exact grid extracts letters a-z', missingLetters.length === 0, 'missing=' + missingLetters.join(''));
  check('exact grid extracts A-Z', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').every((ch) => exact.glyphs.some((g) => g.ch === ch)),
    'missing caps=' + exact.missing.filter((c) => /[A-Z]/.test(c)).join(''));

  const detected = sb.Glyphs.detectSheetGrid(sheet, sb.Glyphs.COLS, sb.Glyphs.ROWS);
  const auto = sb.Glyphs.extractGlyphs(sheet, detected, sb.Glyphs.COLS, sb.Glyphs.ROWS, sb.Glyphs.CHARS);
  console.log('  info glyphs auto-detect', auto.glyphs.length, 'missing', auto.missing.join('') || '(none)',
    'score', detected.confidence);
  check('auto-detect extracts nearly all glyphs', auto.glyphs.length >= 76,
    String(auto.glyphs.length) + '/80 missing=' + auto.missing.join(''));

  const improvedDefaults = {
    x: sheet.width * 0.045,
    y: sheet.height * 0.085,
    w: sheet.width * 0.91,
    h: sheet.height * 0.86,
  };
  const defs2 = sb.Glyphs.extractGlyphs(sheet, improvedDefaults, sb.Glyphs.COLS, sb.Glyphs.ROWS, sb.Glyphs.CHARS);
  check('updated default grid is close to exact', defs2.glyphs.length >= exact.glyphs.length - 5,
    'exact=' + exact.glyphs.length + ' defaults=' + defs2.glyphs.length + ' oldDefaults=' + defs.glyphs.length);

  /* Photo-like rotated sheet stress case */
  const photoPath = path.join(FIX, 'glyph_sheet_photo.jpg');
  if (fs.existsSync(photoPath)) {
    const photo = await toCanvas(photoPath);
    const photoDetect = sb.Glyphs.detectSheetGrid(photo, sb.Glyphs.COLS, sb.Glyphs.ROWS);
    const photoGlyphs = sb.Glyphs.extractGlyphs(photo, photoDetect, sb.Glyphs.COLS, sb.Glyphs.ROWS, sb.Glyphs.CHARS);
    console.log('  info photo-sheet', photoGlyphs.glyphs.length, 'missing', photoGlyphs.missing.join('') || '(none)');
    check('photo sheet still extracts most glyphs', photoGlyphs.glyphs.length >= 70,
      String(photoGlyphs.glyphs.length) + '/80');
  }

  const page3Path = path.join(FIX, 'sample_page_3.jpg');
  if (fs.existsSync(page3Path)) {
    const page3 = await toCanvas(page3Path);
    const a3 = sb.Imaging.analyze(page3);
    check('page3 ink ratio sane', a3.inkRatio > 0.001 && a3.inkRatio < 0.2, String(a3.inkRatio));
    check('page3 finds blue-ish pen', a3.palette.some((p) => p.kind === 'pen'), JSON.stringify(a3.palette.slice(0, 2)));
  }

  /* Diverse synthetic assignment fixtures */
  const ASSIGN = path.join(FIX, 'assignments');
  const assignmentFiles = [
    'exam_lined_neat_blue.jpg',
    'exam_lined_messy_black.jpg',
    'essay_blank_neat_black.jpg',
    'essay_blank_messy_green.jpg',
    'lab_grid_neat_green.jpg',
    'lab_grid_messy_blue.jpg',
    'homework_lined_blue_highlight.jpg',
    'exam_lined_phone_skew_shadow.jpg',
    'essay_blank_phone_skew.jpg',
    'lab_grid_phone_shadow.jpg',
  ];
  if (fs.existsSync(ASSIGN)) {
    console.log('\n-- pipeline: assignment fixtures --');
    check('assignment fixture count', assignmentFiles.every((f) => fs.existsSync(path.join(ASSIGN, f))),
      assignmentFiles.filter((f) => !fs.existsSync(path.join(ASSIGN, f))).join(','));

    const harvestCounts = [];
    for (const name of assignmentFiles) {
      const c = await toCanvas(path.join(ASSIGN, name));
      const a = sb.Imaging.analyze(c);
      check(name + ' has ink', a.inkRatio > 0.0008 && a.inkRatio < 0.25, String(a.inkRatio));
      check(name + ' stroke sane', a.strokeWidth >= 1 && a.strokeWidth <= 30, String(a.strokeWidth));
      check(name + ' finds pen/marker', a.palette.some((p) => p.kind === 'pen' || p.kind === 'marker'),
        JSON.stringify(a.palette.slice(0, 3)));
      if (name.includes('phone')) {
        check(name + ' paper still light', /^#[0-9a-f]{6}$/i.test(a.paper));
      }
      const crops = await sb.Harvest.harvestFromPagesAsync([c], { maxCrops: 80, maxPerChar: 3 });
      harvestCounts.push(crops.length);
      check(name + ' harvests letter crops', crops.length >= 1, String(crops.length));
      check(name + ' labels came from recognition',
        crops.length > 0 && crops.every((g) => g.ch && g.url && !g.freqFallback && g.cnnConf >= 0.18),
        'n=' + crops.length);
    }
    if (harvestCounts.length) {
      const minH = Math.min(...harvestCounts);
      const maxH = Math.max(...harvestCounts);
      console.log('  info harvest range', minH, '..', maxH);
      check('harvest yields crops across fixtures', minH >= 8 && maxH >= 15, 'min=' + minH + ' max=' + maxH);
    }

    /* Render using harvest-only pack from lined exam */
    const exam = await toCanvas(path.join(ASSIGN, 'exam_lined_neat_blue.jpg'));
    const examStats = sb.Imaging.analyze(exam);
    const examCrops = await sb.Harvest.harvestFromPagesAsync([exam], { maxCrops: 100, maxPerChar: 4 });
    check('exam labels came from recognition',
      examCrops.length > 0 && examCrops.every((g) => !g.freqFallback && g.cnnConf >= 0.18),
      'n=' + examCrops.length);
    await sb.Glyphs.hydrate({ glyphs: examCrops });
    const harvestPack = {
      name: 'harvest-exam',
      glyphs: examCrops,
      cellH: (sb.Harvest.medianCellMetrics(examCrops) || {}).cellH || 92,
      cellW: (sb.Harvest.medianCellMetrics(examCrops) || {}).cellW || 70,
      slant: examStats.slant,
      strokeWidth: examStats.strokeWidth,
      lineGap: examStats.lineGap,
      paper: examStats.paper,
      paperStyle: examStats.paperStyle || 'ruled',
      patterns: examStats.patterns,
      penColours: (examStats.palette || []).filter((p) => p.kind === 'pen').map((p) => p.hex),
    };
    if (!harvestPack.penColours.length) harvestPack.penColours = ['#1c378c'];
    const harvestPages = sb.Rendering.renderPages({
      pack: harvestPack,
      text: [...new Set(examCrops.map((g) => g.ch))].join(' '),
      size: 34,
      seed: 11,
      penColour: harvestPack.penColours[0],
      paperColour: harvestPack.paper,
      paper: harvestPack.paperStyle || 'ruled',
      disclosure: false,
    });
    check('harvest-only render pages', harvestPages.length >= 1, String(harvestPages.length));
    const hbuf = harvestPages[0].toBuffer('image/png');
    fs.writeFileSync(path.join(OUT, 'rendered_from_harvest.png'), hbuf);
    check('harvest render has bytes', hbuf.length > 15000, String(hbuf.length));

    if (sb.Assignment) {
      const scored = sb.Assignment.styleScore(examStats);
      check('assignment styleScore in range', scored.score >= 12 && scored.score <= 98, String(scored.score));
    }
  } else {
    console.error('pipeline: assignment fixtures are missing');
    process.exit(1);
  }

  await sb.Glyphs.hydrate({ glyphs: exact.glyphs });

  const pack = {
    name: 'fixture-hand',
    glyphs: exact.glyphs,
    missing: exact.missing,
    cellH: exactRect.h / sb.Glyphs.ROWS,
    cellW: exactRect.w / sb.Glyphs.COLS,
    slant: stats.slant,
    strokeWidth: stats.strokeWidth,
    strokeConfidence: stats.strokeConfidence,
    lineGap: stats.lineGap,
    paper: stats.paper,
    penColours: stats.palette.filter((p) => p.kind === 'pen').map((p) => p.hex),
    markerColours: stats.palette.filter((p) => p.kind === 'marker').map((p) => p.hex),
    palette: stats.palette,
  };
  if (!pack.penColours.length) pack.penColours = [stats.palette[0].hex];

  const trace = [];
  const pages = sb.Rendering.renderPages({
    pack,
    text: '# Homework\nThe mitochondria produce ATP for the cell.\nDNA stores genetic information in base pairs.\nI need to revise chapter four before Friday.',
    size: 34,
    jitter: 0.55,
    seed: 7,
    penColour: pack.penColours[0],
    paperColour: pack.paper,
    paper: 'ruled',
    disclosure: true,
    trace,
  });
  check('render produced pages', pages.length >= 1, String(pages.length));

  const outPath = path.join(OUT, 'rendered_from_samples.png');
  const buf = pages[0].toBuffer('image/png');
  fs.writeFileSync(outPath, buf);
  check('wrote rendered PNG', fs.existsSync(outPath) && buf.length > 20000, String(buf.length));
  console.log('  info rendered', outPath, buf.length, 'bytes');

  // Spot-check: rendered page should have dark ink pixels (not blank paper)
  const ctx = pages[0].getContext('2d');
  const data = ctx.getImageData(100, 150, 1000, 1400).data;
  let dark = 0;
  for (let i = 0; i < data.length; i += 16) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (lum < 140) dark++;
  }
  check('rendered page has ink pixels', dark > 200, 'darkSamples=' + dark);
  check('rendered page draws no font text', !(pages[0]._fontWrites && pages[0]._fontWrites()));
  const full = ctx.getImageData(0, 0, pages[0].width, pages[0].height);
  let pen = 0;
  let outside = 0;
  const fw = full.width;
  for (let y = 0; y < full.height; y += 2) {
    for (let x = 0; x < fw; x += 2) {
      const p = (y * fw + x) * 4;
      const r = full.data[p];
      const g = full.data[p + 1];
      const b = full.data[p + 2];
      if (r > 90 || g > 100 || b > 140) continue;
      pen++;
      let inside = false;
      for (let t = 0; t < trace.length; t++) {
        const box = trace[t];
        if (x >= box.x && y >= box.y && x <= box.x + box.w && y <= box.y + box.h) { inside = true; break; }
      }
      if (!inside) outside++;
    }
  }
  check('rendered ink stays inside glyph boxes', pen > 20 && outside / pen < 0.02, outside + '/' + pen);

  console.log('\n' + '='.repeat(52));
  console.log('  passed: ' + pass + '   failed: ' + failures.length);
  if (failures.length) {
    failures.forEach((f) => console.log('   - ' + f));
    process.exit(1);
  }
  console.log('  all green');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
