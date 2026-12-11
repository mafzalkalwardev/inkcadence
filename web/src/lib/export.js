/* export.js — pages to PNG, ZIP, PDF or print, with Disclosure inside.
   Callers pass pages. They cannot skip the AI-assisted note in file metadata. */
'use strict';

var SOFTWARE = 'Inkcadence';
var DISCLOSURE = 'AI-assisted handwriting';
var DISCLOSURE_FOOTER = 'written with AI assistance';
var A4_W = 595.28;
var A4_H = 841.89;

function crc32(bytes) {
  if (!crc32.table) {
    var table = new Uint32Array(256);
    var n, k, c;
    for (n = 0; n < 256; n++) {
      c = n;
      for (k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    crc32.table = table;
  }
  var crc = 0xffffffff;
  var i;
  for (i = 0; i < bytes.length; i++) crc = crc32.table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function u32le(n) {
  return new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
}

function u16le(n) {
  return new Uint8Array([n & 255, (n >>> 8) & 255]);
}

function concatBytes(list) {
  var total = 0;
  var i;
  for (i = 0; i < list.length; i++) total += list[i].length;
  var out = new Uint8Array(total);
  var pos = 0;
  for (i = 0; i < list.length; i++) {
    out.set(list[i], pos);
    pos += list[i].length;
  }
  return out;
}

function decodeDataUrl(url) {
  var b64 = String(url).split(',')[1] || '';
  var bin = atob(b64);
  var arr = new Uint8Array(bin.length);
  var i;
  for (i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

function pngTextChunk(keyword, text) {
  var encoder = new TextEncoder();
  var data = encoder.encode(keyword + '\0' + text);
  var type = encoder.encode('tEXt');
  var len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, data.length);
  var crc = u32le(crc32(concatBytes([type, data])));
  crc = new Uint8Array([crc[3], crc[2], crc[1], crc[0]]);
  return concatBytes([len, type, data, crc]);
}

/* PNG tEXt is always written, even when the visible footer is off. */
function pngWithDisclosure(pngBytes) {
  var iend = -1;
  var i;
  for (i = 8; i < pngBytes.length - 4; i++) {
    if (pngBytes[i] === 73 && pngBytes[i + 1] === 69 && pngBytes[i + 2] === 78 && pngBytes[i + 3] === 68) {
      iend = i - 4;
      break;
    }
  }
  if (iend < 0) throw new Error('This PNG has no end marker.');
  return concatBytes([
    pngBytes.slice(0, iend),
    pngTextChunk('Software', SOFTWARE),
    pngTextChunk('Comment', DISCLOSURE),
    pngBytes.slice(iend)
  ]);
}

function canvasToPng(canvas) {
  return pngWithDisclosure(decodeDataUrl(canvas.toDataURL('image/png')));
}

function readPngText(bytes) {
  var out = {};
  var i = 8;
  var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  while (i + 8 <= bytes.length) {
    var len = view.getUint32(i);
    var type = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
    if (type === 'tEXt') {
      var raw = bytes.slice(i + 8, i + 8 + len);
      var zero = raw.indexOf(0);
      var key = new TextDecoder().decode(raw.slice(0, zero));
      out[key] = new TextDecoder().decode(raw.slice(zero + 1));
    }
    if (type === 'IEND') break;
    i += 12 + len;
  }
  return out;
}

function zipStore(files) {
  var encoder = new TextEncoder();
  var locals = [];
  var centrals = [];
  var offset = 0;
  files.forEach(function (file) {
    var name = encoder.encode(file.name);
    var data = file.bytes;
    var crc = crc32(data);
    var local = concatBytes([
      new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
      u16le(20), u16le(0), u16le(0), u16le(0), u16le(0),
      u32le(crc), u32le(data.length), u32le(data.length),
      u16le(name.length), u16le(0),
      name, data
    ]);
    var central = concatBytes([
      new Uint8Array([0x50, 0x4b, 0x01, 0x02]),
      u16le(20), u16le(20), u16le(0), u16le(0), u16le(0), u16le(0),
      u32le(crc), u32le(data.length), u32le(data.length),
      u16le(name.length), u16le(0), u16le(0), u16le(0), u16le(0),
      u32le(0), u32le(offset),
      name
    ]);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  });
  var centralBytes = concatBytes(centrals);
  var end = concatBytes([
    new Uint8Array([0x50, 0x4b, 0x05, 0x06]),
    u16le(0), u16le(0), u16le(files.length), u16le(files.length),
    u32le(centralBytes.length), u32le(offset), u16le(0)
  ]);
  return concatBytes(locals.concat([centralBytes, end]));
}

function canvasToJpegBytes(canvas, quality) {
  var dataUrl = canvas.toDataURL('image/jpeg', quality == null ? 0.92 : quality);
  return decodeDataUrl(dataUrl);
}

/* One PDF writer. Handwriting pages always get Disclosure in /Info.
   Letter sheets pass disclose:false — they are blank fill-in pages, not AI output. */
function pdfFromJpegImages(images, opts) {
  opts = opts || {};
  var disclose = opts.disclose !== false;
  var encoder = new TextEncoder();
  var parts = [];
  var offsets = [];
  var objCount = 0;

  function add(str) {
    var u8 = typeof str === 'string' ? encoder.encode(str) : str;
    parts.push(u8);
    return u8.length;
  }

  function beginObj() {
    offsets[++objCount] = parts.reduce(function (n, p) { return n + p.length; }, 0);
    add(objCount + ' 0 obj\n');
  }

  function endObj() { add('\nendobj\n'); }

  add('%PDF-1.4\n');
  beginObj(); add('<< /Type /Catalog /Pages 2 0 R >>'); endObj();

  var kids = [];
  var pageObjs = [];
  var i;
  for (i = 0; i < images.length; i++) {
    var contentId = 3 + i * 3;
    var pageId = contentId + 1;
    var imgId = contentId + 2;
    kids.push(pageId + ' 0 R');
    pageObjs.push({
      contentId: contentId,
      pageId: pageId,
      imgId: imgId,
      bytes: images[i].jpeg,
      width: images[i].width,
      height: images[i].height
    });
  }

  beginObj();
  add('<< /Type /Pages /Count ' + images.length + ' /Kids [' + kids.join(' ') + '] >>');
  endObj();

  pageObjs.forEach(function (po) {
    var stream = 'q\n' + A4_W + ' 0 0 ' + A4_H + ' 0 0 cm\n/Im' + po.imgId + ' Do\nQ\n';
    beginObj();
    add('<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream');
    endObj();

    beginObj();
    add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + A4_W + ' ' + A4_H + '] ' +
      '/CropBox [0 0 ' + A4_W + ' ' + A4_H + '] ' +
      '/Contents ' + po.contentId + ' 0 R /Resources << /XObject << /Im' + po.imgId +
      ' ' + po.imgId + ' 0 R >> >> >>');
    endObj();

    beginObj();
    add('<< /Type /XObject /Subtype /Image /Width ' + po.width + ' /Height ' + po.height +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
      po.bytes.length + ' >>\nstream\n');
    add(po.bytes);
    add('\nendstream');
    endObj();
  });

  beginObj();
  if (disclose) {
    add('<< /Producer (' + SOFTWARE + ') /Subject (' + DISCLOSURE + ') >>');
  } else {
    add('<< /Producer (' + SOFTWARE + ') >>');
  }
  endObj();
  var infoId = objCount;

  var xrefStart = parts.reduce(function (n, p) { return n + p.length; }, 0);
  add('xref\n0 ' + (objCount + 1) + '\n');
  add('0000000000 65535 f \n');
  var o;
  for (o = 1; o <= objCount; o++) {
    var off = String(offsets[o] || 0);
    while (off.length < 10) off = '0' + off;
    add(off + ' 00000 n \n');
  }
  add('trailer\n<< /Size ' + (objCount + 1) + ' /Root 1 0 R /Info ' + infoId + ' 0 R >>\nstartxref\n' + xrefStart + '\n%%EOF');

  var total = parts.reduce(function (n, p) { return n + p.length; }, 0);
  var out = new Uint8Array(total);
  var pos = 0;
  parts.forEach(function (p) { out.set(p, pos); pos += p.length; });
  return out;
}

function pagesToPdfBlob(pages) {
  var images = pages.map(function (c) {
    return {
      width: c.width,
      height: c.height,
      jpeg: canvasToJpegBytes(c, 0.92)
    };
  });
  var bytes = pdfFromJpegImages(images, { disclose: true });
  return new Blob([bytes], { type: 'application/pdf' });
}

function pdfFromJpegs(images) {
  return pdfFromJpegImages(images, { disclose: false });
}

function printDocument(pages, title) {
  var imgs = pages.map(function (c) {
    return '<img src="' + c.toDataURL('image/jpeg', 0.92) + '">';
  }).join('');
  var safeTitle = String(title || SOFTWARE).replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
  });
  return '<!doctype html><html><head><title>' + safeTitle + '</title><meta name="generator" content="' + SOFTWARE + '">' +
    '<meta name="description" content="' + DISCLOSURE + '"><style>' +
    '@page{size:A4;margin:0}body{margin:0;background:#fff}' +
    'img{display:block;width:210mm;height:297mm;page-break-after:always}' +
    '</style></head><body>' + imgs + '</body></html>';
}

function downloadBytes(bytes, filename, type) {
  var blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: type || 'application/octet-stream' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
}

function downloadPdf(pages, filename) {
  downloadBytes(pagesToPdfBlob(pages), filename || 'inkcadence.pdf', 'application/pdf');
}

function downloadPngZip(pages, baseName) {
  var base = (baseName || 'page').replace(/[^\w\-]+/g, '_').slice(0, 40) || 'page';
  var files = pages.map(function (c, i) {
    return { name: base + '_p' + (i + 1) + '.png', bytes: canvasToPng(c) };
  });
  downloadBytes(zipStore(files), base + '.zip', 'application/zip');
}

function openPrint(pages, title) {
  var w = window.open('', '_blank');
  if (!w) return false;
  w.document.write(printDocument(pages, title || 'Print'));
  w.document.close();
  setTimeout(function () { w.focus(); w.print(); }, 400);
  return true;
}

const Export = {
  SOFTWARE: SOFTWARE,
  DISCLOSURE: DISCLOSURE,
  DISCLOSURE_FOOTER: DISCLOSURE_FOOTER,
  canvasToPng: canvasToPng,
  pngWithDisclosure: pngWithDisclosure,
  readPngText: readPngText,
  zipStore: zipStore,
  pagesToPdfBlob: pagesToPdfBlob,
  pdfFromJpegs: pdfFromJpegs,
  pdfFromJpegImages: pdfFromJpegImages,
  printDocument: printDocument,
  openPrint: openPrint,
  downloadBytes: downloadBytes,
  downloadPdf: downloadPdf,
  downloadPngZip: downloadPngZip
};

export { Export };
export default Export;
