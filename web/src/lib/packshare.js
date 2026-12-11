/* packshare.js — encode/decode .inkpack hand shares.
   Imported packs are untrusted: decodeShare is the only entry for foreign input. */
'use strict';
function stripPhotos(pack) {
    var p = JSON.parse(JSON.stringify(pack, function (k, v) {
      if (k === '_img' || k === '__id' || k === 'thumbs') return undefined;
      if (typeof v === 'function') return undefined;
      return v;
    }));
    if (p.stats) p.stats.thumbs = [];
    return p;
  }

  function toSharePayload(pack) {
    var clean = stripPhotos(pack);
    return {
      format: 'inkcadence-pack-v1',
      exportedAt: Date.now(),
      pack: clean
    };
  }

  function encodeShare(pack) {
    var json = JSON.stringify(toSharePayload(pack));
    /* Lightweight obfuscation (not cryptography) — enough to discourage casual photo leaks. */
    var b64 = btoa(unescape(encodeURIComponent(json)));
    return 'INK1.' + b64;
  }

  /* Imported packs are untrusted: the UI renders these fields into HTML, and every
     github.io project shares one origin. Keep only values of the expected shape. */
  var HEX_COLOUR = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  var GLYPH_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/;
  function finiteOrUndef(v) { var n = Number(v); return v != null && isFinite(n) ? n : undefined; }
  function shortText(v, max) { return typeof v === 'string' ? v.slice(0, max) : undefined; }
  function isChar(v) { return typeof v === 'string' && v.length >= 1 && v.length <= 2; }

  function sanitizeImported(data) {
    data.name = shortText(data.name, 120) || 'Imported hand';
    data.baseStyleName = shortText(data.baseStyleName, 120);
    data.headingStyle = shortText(data.headingStyle, 120);
    data.penColours = Array.isArray(data.penColours)
      ? data.penColours.filter(function (c) { return typeof c === 'string' && HEX_COLOUR.test(c); })
      : [];
    var penKind = { pen: 1, marker: 1, pencil: 1 };
    var penRole = { body: 1, heading: 1 };
    data.pens = Array.isArray(data.pens) ? data.pens.filter(function (p) {
      return p && typeof p === 'object' && typeof p.hex === 'string' && HEX_COLOUR.test(p.hex) && penKind[p.kind] && penRole[p.role];
    }).map(function (p) {
      return {
        hex: p.hex,
        kind: p.kind,
        role: p.role,
        width: finiteOrUndef(p.width),
        share: finiteOrUndef(p.share)
      };
    }) : [];
    if (data.heading && typeof data.heading === 'object' && typeof data.heading.pen === 'string' && HEX_COLOUR.test(data.heading.pen)) {
      data.heading = {
        pen: data.heading.pen,
        scale: finiteOrUndef(data.heading.scale),
        underline: !!data.heading.underline,
        case: shortText(data.heading.case, 16)
      };
    } else {
      data.heading = null;
    }
    if (data.style && typeof data.style === 'object') {
      var style = {};
      ['slant', 'xHeight', 'letterGap', 'wordGap', 'lineSpacing', 'baselineWobble',
        'letterGapEm', 'wordGapEm', 'lineSpacingEm', 'baselineWobbleEm'].forEach(function (k) {
        style[k] = finiteOrUndef(data.style[k]);
      });
      data.style = style;
    } else {
      data.style = null;
    }
    data.examples = Array.isArray(data.examples) ? data.examples.filter(function (ex) {
      return ex && isChar(ex.ch) && Array.isArray(ex.embedding) && ex.embedding.length > 8 && ex.embedding.length <= 1024
        && ex.embedding.every(function (n) { return typeof n === 'number' && isFinite(n); });
    }).slice(0, 400).map(function (ex) {
      return { ch: ex.ch, embedding: ex.embedding.slice(0, 1024) };
    }) : [];
    data.missing = Array.isArray(data.missing) ? data.missing.filter(isChar) : [];
    data.glyphs = Array.isArray(data.glyphs)
      ? data.glyphs.filter(function (g) {
        return g && typeof g === 'object' && typeof g.url === 'string' && GLYPH_URL.test(g.url) && isChar(g.ch);
      })
      : [];
    data.harvestedCount = finiteOrUndef(data.harvestedCount);
    data.styleScore = finiteOrUndef(data.styleScore);
    data.slant = finiteOrUndef(data.slant);
    data.strokeWidth = finiteOrUndef(data.strokeWidth);
    data.cellH = finiteOrUndef(data.cellH);
    data.cellW = finiteOrUndef(data.cellW);
    data.tracking = finiteOrUndef(data.tracking);
    data.defaultJitter = finiteOrUndef(data.defaultJitter);
    data.defaultSize = finiteOrUndef(data.defaultSize);
    if (data.stats && typeof data.stats === 'object' && !Array.isArray(data.stats)) {
      ['strokeWidth', 'slant', 'pages'].forEach(function (k) {
        if (k in data.stats) data.stats[k] = finiteOrUndef(data.stats[k]);
      });
    } else {
      data.stats = {};
    }
  }

  function decodeShare(text) {
    var s = String(text || '').trim();
    if (s.indexOf('INK1.') === 0) s = s.slice(5);
    var json;
    try {
      json = decodeURIComponent(escape(atob(s)));
    } catch (e1) {
      try { json = s; } catch (e2) { throw new Error('Invalid share payload'); }
    }
    var data = typeof json === 'string' ? JSON.parse(json) : json;
    if (data && data.pack) data = data.pack;
    if (data && data.format && data.pack) data = data.pack;
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid pack file');
    sanitizeImported(data);
    data.id = 'pk_import_' + Date.now().toString(36);
    data.created = Date.now();
    data.builtin = false;
    if (data.stats) data.stats.thumbs = [];
    return data;
  }

  function downloadText(filename, text) {
    var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
  }

  function exportPackFile(pack) {
    var name = (pack.name || 'style').replace(/[^\w\-]+/g, '_').slice(0, 40);
    downloadText(name + '.inkpack', encodeShare(pack));
  }

  function readFileAsText(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result || '')); };
      fr.onerror = function () { reject(new Error('Could not read file')); };
      fr.readAsText(file);
    });
  }

  const PackShare = {
    encodeShare: encodeShare,
    decodeShare: decodeShare,
    exportPackFile: exportPackFile,
    readFileAsText: readFileAsText,
    stripPhotos: stripPhotos
  };

export { PackShare };
export default PackShare;
