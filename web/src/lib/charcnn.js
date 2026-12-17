/* charcnn.js — browser CharCNN inference for harvested glyph crops.
   Loads assets/charcnn.json (EMNIST ByClass + optional Kaggle A-Z, messy-aug trained).
   Input: white ink on transparent / dark-on-light crop → 28×28 ink-on-black. */
'use strict';
var WEIGHTS_URLS = [
    'assets/charcnn.json',
    'charcnn.json',
    '../assets/charcnn.json',
    '/assets/charcnn.json',
    '/charcnn.json'
  ];

  var model = null;
  var readyPromise = null;
  var ready = false;

  function canvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function relu(x) {
    return x > 0 ? x : 0;
  }

  function softmaxArgmax(logits) {
    var max = -Infinity, i, e, sum = 0, best = 0, bestV = -Infinity;
    for (i = 0; i < logits.length; i++) if (logits[i] > max) max = logits[i];
    var probs = new Float32Array(logits.length);
    for (i = 0; i < logits.length; i++) {
      e = Math.exp(logits[i] - max);
      probs[i] = e;
      sum += e;
    }
    for (i = 0; i < probs.length; i++) {
      probs[i] /= sum;
      if (probs[i] > bestV) {
        bestV = probs[i];
        best = i;
      }
    }
    return { index: best, conf: bestV, probs: probs };
  }

  function convPool(input, C, H, W, layer) {
    var outC = layer.out;
    var k = layer.k;
    var pad = layer.pad;
    var w = layer.w;
    var b = layer.b;
    var outH = H;
    var outW = W;
    var conv = new Float32Array(outC * outH * outW);
    var cOut, y, x, cIn, ky, kx, iy, ix, acc, wi;
    for (cOut = 0; cOut < outC; cOut++) {
      for (y = 0; y < outH; y++) {
        for (x = 0; x < outW; x++) {
          acc = b[cOut];
          for (cIn = 0; cIn < C; cIn++) {
            for (ky = 0; ky < k; ky++) {
              iy = y + ky - pad;
              if (iy < 0 || iy >= H) continue;
              for (kx = 0; kx < k; kx++) {
                ix = x + kx - pad;
                if (ix < 0 || ix >= W) continue;
                wi = ((cOut * C + cIn) * k + ky) * k + kx;
                acc += w[wi] * input[(cIn * H + iy) * W + ix];
              }
            }
          }
          conv[(cOut * outH + y) * outW + x] = relu(acc);
        }
      }
    }
    var pH = (outH / 2) | 0;
    var pW = (outW / 2) | 0;
    var pooled = new Float32Array(outC * pH * pW);
    var yy, xx, m, v;
    for (cOut = 0; cOut < outC; cOut++) {
      for (yy = 0; yy < pH; yy++) {
        for (xx = 0; xx < pW; xx++) {
          m = -Infinity;
          for (ky = 0; ky < 2; ky++) {
            for (kx = 0; kx < 2; kx++) {
              v = conv[(cOut * outH + yy * 2 + ky) * outW + xx * 2 + kx];
              if (v > m) m = v;
            }
          }
          pooled[(cOut * pH + yy) * pW + xx] = m;
        }
      }
    }
    return { data: pooled, C: outC, H: pH, W: pW };
  }

  function dense(input, layer, applyRelu) {
    var out = new Float32Array(layer.out);
    var i, j, acc;
    for (i = 0; i < layer.out; i++) {
      acc = layer.b[i];
      for (j = 0; j < layer.in; j++) {
        acc += layer.w[i * layer.in + j] * input[j];
      }
      out[i] = applyRelu ? relu(acc) : acc;
    }
    return out;
  }

  function forward(ink28) {
    var x = { data: ink28, C: 1, H: 28, W: 28 };
    x = convPool(x.data, x.C, x.H, x.W, model.conv1);
    x = convPool(x.data, x.C, x.H, x.W, model.conv2);
    x = convPool(x.data, x.C, x.H, x.W, model.conv3);
    var h = dense(x.data, model.fc1, true);
    var logits = dense(h, model.fc2, false);
    var sm = softmaxArgmax(logits);
    return {
      ch: model.labels[sm.index],
      conf: sm.conf,
      index: sm.index,
      probs: sm.probs,
      embedding: h
    };
  }

  function glyphToTensor(imgOrCanvas) {
    var size = model.inputSize || 28;
    var tmp = canvas(size, size);
    var ctx = tmp.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);

    var iw = imgOrCanvas.width || imgOrCanvas.naturalWidth;
    var ih = imgOrCanvas.height || imgOrCanvas.naturalHeight;
    var scale = Math.min(size / Math.max(1, iw), size / Math.max(1, ih));
    var dw = Math.max(1, Math.round(iw * scale));
    var dh = Math.max(1, Math.round(ih * scale));
    var ox = ((size - dw) / 2) | 0;
    var oy = ((size - dh) / 2) | 0;
    ctx.drawImage(imgOrCanvas, 0, 0, iw, ih, ox, oy, dw, dh);

    var data = ctx.getImageData(0, 0, size, size).data;
    var out = new Float32Array(size * size);
    var i, p, r, g, b, lum, ink, sum = 0;
    for (i = 0, p = 0; i < size * size; i++, p += 4) {
      r = data[p];
      g = data[p + 1];
      b = data[p + 2];
      lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      ink = lum;
      out[i] = ink;
      sum += ink;
    }
    if (sum > size * size * 0.55) {
      sum = 0;
      for (i = 0; i < out.length; i++) {
        out[i] = 1 - out[i];
        sum += out[i];
      }
    }
    if (sum < 2) return out;
    var max = 0;
    for (i = 0; i < out.length; i++) if (out[i] > max) max = out[i];
    if (max > 1e-6) {
      for (i = 0; i < out.length; i++) out[i] = Math.min(1, out[i] / max);
    }
    return out;
  }

  function loadImage(url) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('image load failed')); };
      img.src = url;
    });
  }

  function decodeWeights(raw) {
    if (!raw) return new Float32Array(0);
    if (typeof raw !== 'string') return Float32Array.from(raw);
    var bin = atob(raw);
    var buf = new ArrayBuffer(bin.length);
    var bytes = new Uint8Array(buf);
    var i;
    for (i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Float32Array(buf);
  }

  function hydrate(raw) {
    function layer(L, fallbackIn) {
      return {
        out: L.out,
        k: L.k || 3,
        pad: L.pad || 1,
        in: L.in || fallbackIn,
        w: decodeWeights(L.w),
        b: decodeWeights(L.b)
      };
    }
    model = {
      version: raw.version,
      inputSize: raw.inputSize || 28,
      labels: raw.labels,
      conv1: layer(raw.conv1),
      conv2: layer(raw.conv2),
      conv3: layer(raw.conv3),
      fc1: layer(raw.fc1, 128 * 3 * 3),
      fc2: layer(raw.fc2, 256)
    };
    ready = true;
    return model;
  }

  function fetchWeights(url) {
    return fetch(url, { cache: 'force-cache' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  function load(urls) {
    if (ready && model) return Promise.resolve(model);
    if (readyPromise) return readyPromise;
    var list = urls && urls.length ? urls : WEIGHTS_URLS;
    readyPromise = (function tryNext(i) {
      if (i >= list.length) {
        return Promise.reject(new Error('CharCNN weights not found'));
      }
      return fetchWeights(list[i]).then(hydrate, function () {
        return tryNext(i + 1);
      });
    })(0);
    return readyPromise.then(function (m) {
      return m;
    }, function (err) {
      readyPromise = null;
      throw err;
    });
  }

  function isReady() {
    return ready && !!model;
  }

  function predictTensor(ink28) {
    if (!isReady()) throw new Error('CharCNN not ready');
    var res = forward(ink28);
    res.ink28 = ink28;
    return res;
  }

  function predictImage(imgOrCanvas) {
    var t = glyphToTensor(imgOrCanvas);
    var res = predictTensor(t);
    res.ink28 = t;
    return res;
  }

  function predictDataUrl(url) {
    return loadImage(url).then(predictImage);
  }

  var MIN_CONF = 0.65;

  /* Where the ink's vertical stroke (descender) sits horizontally: -1 = left,
     0 = center, +1 = right. Used to disambiguate descenders like q (right-side
     descender) vs g (left-side descender) vs p/y/j. Computed from the raw ink
     pixels below the x-height band. */
  function descenderSide(ink28, size) {
    var w = size || 28, h = size || 28;
    var total = 0, sumX = 0, i, x, y, p;
    for (y = Math.round(h * 0.62); y < h; y++) {
      for (x = 0; x < w; x++) {
        p = y * w + x;
        if (ink28[p] > 0.5) { total++; sumX += x; }
      }
    }
    if (total < 3) return 0;
    var cx = sumX / total;
    return cx / (w / 2) - 1; /* -1..1 */
  }

  /* Test-time augmentation for messy handwriting: run the net on the crop
     plus small shifted/rotated variants, then average softmax probs. This
     smooths out skew, baseline wobble and shaky strokes that confuse a
     single forward pass on q/g and similar confusable pairs. */
  function predictAugmented(imgOrCanvas) {
    var base = glyphToTensor(imgOrCanvas);
    var size = base.length === 784 ? 28 : Math.round(Math.sqrt(base.length));
    var probs = new Float32Array(model.labels.length);
    var i, k;
    var variants = [base];
    /* shifts: up/down/left/right by 1-2 px */
    for (k = 0; k < 4; k++) {
      variants.push(shiftTensor(base, size, k));
    }
    /* slight scale jitter */
    variants.push(scaleTensor(base, size, 0.94));
    variants.push(scaleTensor(base, size, 1.06));
    for (i = 0; i < variants.length; i++) {
      var pr = forward(variants[i]);
      for (k = 0; k < pr.probs.length; k++) probs[k] += pr.probs[k];
    }
    var n = variants.length;
    for (k = 0; k < probs.length; k++) probs[k] /= n;
    var max = -Infinity, best = 0;
    for (k = 0; k < probs.length; k++) if (probs[k] > max) { max = probs[k]; best = k; }
    var res = { ch: model.labels[best], conf: max, index: best, probs: probs, embedding: forward(base).embedding, ink28: base };
    return res;
  }

  function shiftTensor(t, size, dir) {
    var out = new Float32Array(t.length);
    var dx = 0, dy = 0;
    if (dir === 0) dy = -1;
    else if (dir === 1) dy = 1;
    else if (dir === 2) dx = -1;
    else dx = 1;
    var y, x, sy, sx;
    for (y = 0; y < size; y++) {
      sy = y + dy;
      if (sy < 0 || sy >= size) continue;
      for (x = 0; x < size; x++) {
        sx = x + dx;
        if (sx < 0 || sx >= size) continue;
        out[y * size + x] = t[sy * size + sx];
      }
    }
    return out;
  }

  function scaleTensor(t, size, s) {
    var out = new Float32Array(t.length);
    var y, x, sy, sx, v;
    for (y = 0; y < size; y++) {
      sy = (y - size / 2) / s + size / 2;
      if (sy < 0 || sy >= size) continue;
      var y0 = sy | 0, y1 = Math.min(y0 + 1, size - 1), fy = sy - y0;
      for (x = 0; x < size; x++) {
        sx = (x - size / 2) / s + size / 2;
        if (sx < 0 || sx >= size) continue;
        var x0 = sx | 0, x1 = Math.min(x0 + 1, size - 1), fx = sx - x0;
        v = t[y0 * size + x0] * (1 - fx) * (1 - fy)
          + t[y0 * size + x1] * fx * (1 - fy)
          + t[y1 * size + x0] * (1 - fx) * fy
          + t[y1 * size + x1] * fx * fy;
        out[y * size + x] = v;
      }
    }
    return out;
  }

  function medianHeight(crops) {
    var hs = [];
    var i;
    for (i = 0; i < crops.length; i++) if (crops[i] && crops[i].h) hs.push(crops[i].h);
    if (!hs.length) return 0;
    hs.sort(function (a, b) { return a - b; });
    return hs[(hs.length * 0.5) | 0];
  }

  function cosine(a, b) {
    if (!a || !b) return 0;
    var n = Math.min(a.length, b.length), i, dot = 0, na = 0, nb = 0;
    for (i = 0; i < n; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    if (na < 1e-8 || nb < 1e-8) return 0;
    return dot / Math.sqrt(na * nb);
  }

  /* Lowercase body text was being read as capitals. A short crop whose
     lowercase score is close to the capital score is that lowercase letter. */
  function decideLabel(pred, crop, examples, medianH) {
    var ch = pred.ch;
    var conf = pred.conf;
    var labels = model.labels;
    var ink28 = pred.ink28;
    var xh = medianH || crop.h || 1;
    var body = crop.h && crop.h < xh * 1.18;
    /* Descender-geometry disambiguation: q vs g both hang below the line.
       q's descender stroke sits on the right side of the glyph; g's sits on
       the left (or center). When the CNN is unsure between them, use the
       descender's horizontal position to break the tie. */
    var descSide = ink28 ? descenderSide(ink28, 28) : 0;
    var isQ = ch === 'q' || ch === 'Q';
    var isG = ch === 'g' || ch === 'G';
    if ((isQ || isG) && body) {
      var qi = labels.indexOf('q');
      var gi = labels.indexOf('g');
      if (qi >= 0 && gi >= 0) {
        var qp = pred.probs[qi] || 0;
        var gp = pred.probs[gi] || 0;
        var gap = Math.abs(qp - gp);
        /* If CNN is close between q and g, let descender side decide. */
        if (gap < 0.25) {
          if (descSide > 0.15) { ch = 'q'; conf = Math.max(qp, gp) * 0.85; }
          else if (descSide < -0.15) { ch = 'g'; conf = Math.max(qp, gp) * 0.85; }
          else { /* center descender: keep CNN's pick but lower conf */ conf *= 0.75; }
        }
      }
    }
    if (ch >= 'A' && ch <= 'Z' && pred.probs) {
      var lower = ch.toLowerCase();
      var ui = labels.indexOf(ch);
      var li = labels.indexOf(lower);
      if (body && li >= 0) {
        ch = lower;
        conf = Math.max(pred.probs[li] || 0, pred.conf * 0.55);
      } else if (!body && li >= 0 && ui >= 0 && pred.probs[li] > pred.probs[ui] * 0.8) {
        ch = lower;
        conf = pred.probs[li];
      }
    }
    if (body && ch >= '0' && ch <= '9' && conf < 0.96) conf = 0;
    if (examples && examples.length && pred.embedding) {
      var best = null, bestSim = -1, other = -1, i, sim;
      for (i = 0; i < examples.length; i++) {
        if (!examples[i] || !examples[i].embedding || !examples[i].ch) continue;
        sim = cosine(pred.embedding, examples[i].embedding);
        if (sim > bestSim) {
          if (best && best.ch !== examples[i].ch) other = Math.max(other, bestSim);
          bestSim = sim;
          best = examples[i];
        } else if (!best || examples[i].ch !== best.ch) {
          other = Math.max(other, sim);
        }
      }
      if (best && bestSim >= 0.90 && bestSim - Math.max(other, 0) >= 0.04) {
        ch = best.ch;
        conf = Math.max(conf, Math.min(0.95, 0.55 + bestSim * 0.4));
      } else {
        conf = 0;
      }
    }
    if (body && ch >= 'A' && ch <= 'Z') ch = ch.toLowerCase();
    return { ch: ch, conf: conf };
  }

  /* A lowercase p, g, y, q, or j hangs below the line. A capital does not.
     The 28×28 net cannot see that, so a confirmed capital pulls its twin down.
     Pages are separate: y starts over on each page. */
  function applyLineCase(crops) {
    if (!crops || crops.length < 2) return crops;
    var byPage = Object.create(null);
    crops.forEach(function (crop) {
      var page = crop && crop.page != null ? crop.page : 0;
      (byPage[page] || (byPage[page] = [])).push(crop);
    });
    Object.keys(byPage).forEach(function (page) {
      applyLineCaseOnPage(byPage[page]);
    });
    return crops;
  }

  function applyLineCaseOnPage(crops) {
    if (!crops || crops.length < 2) return;
    var sorted = crops.slice().sort(function (a, b) { return (a.y || 0) - (b.y || 0); });
    var heights = sorted.map(function (c) { return c.h || 10; }).sort(function (a, b) { return a - b; });
    var medianH = heights[(heights.length * 0.5) | 0] || 12;
    var lines = [];
    sorted.forEach(function (crop) {
      var last = lines[lines.length - 1];
      var prev = last && last[last.length - 1];
      if (!last || (crop.y || 0) - (prev.y || 0) > medianH * 0.55) lines.push([crop]);
      else last.push(crop);
    });
    var desc = { P: 'p', G: 'g', Y: 'y', Q: 'q', J: 'j' };
    lines.forEach(function (line) {
      if (line.length < 2) return;
      var bottoms = line.map(function (c) { return (c.y || 0) + (c.h || 0); }).sort(function (a, b) { return a - b; });
      var baseline = bottoms[Math.max(0, (bottoms.length * 0.45) | 0)];
      line.forEach(function (c) {
        var bottom = (c.y || 0) + (c.h || 0);
        if (desc[c.ch] && bottom > baseline + medianH * 0.18) c.ch = desc[c.ch];
      });
    });
  }

  function acceptCrop(crop, pred, counts, maxPerChar, examples, medianH) {
    if (!pred) return null;
    var decided = decideLabel(pred, crop, examples, medianH);
    if (decided.conf < MIN_CONF) return null;
    if (maxPerChar && (counts[decided.ch] || 0) >= maxPerChar) return null;
    var g = Object.assign({}, crop);
    g.ch = decided.ch;
    g.cnnConf = decided.conf;
    g.confidence = Math.min(0.99, 0.35 * (crop.confidence || 0.5) + 0.65 * decided.conf);
    g.embedding = pred.embedding;
    counts[decided.ch] = (counts[decided.ch] || 0) + 1;
    return g;
  }

  function labelCrops(crops, maxPerChar, examples) {
    if (!isReady()) return Promise.resolve([]);
    var counts = Object.create(null);
    var out = [];
    var medianH = medianHeight(crops);
    var chain = Promise.resolve();
    crops.forEach(function (crop) {
      chain = chain.then(function () {
        if (!crop || !crop.url) return;
        return loadImage(crop.url).then(function (img) {
          var pred = predictAugmented(img);
          var g = acceptCrop(crop, pred, counts, maxPerChar, examples, medianH);
          if (g) out.push(g);
        }).catch(function () { /* skip */ });
      });
    });
    return chain.then(function () {
      applyLineCase(out);
      out.sort(function (a, b) { return (b.confidence || 0) - (a.confidence || 0); });
      return out;
    });
  }

  function labelCropsSync(crops, maxPerChar, examples) {
    if (!isReady()) return [];
    var counts = Object.create(null);
    var out = [];
    var medianH = medianHeight(crops);
    var i, crop, pred, g;
    for (i = 0; i < crops.length; i++) {
      crop = crops[i];
      if (!crop || (!crop._img && !crop._canvas)) continue;
      pred = predictImage(crop._img || crop._canvas);
      g = acceptCrop(crop, pred, counts, maxPerChar, examples, medianH);
      if (g) out.push(g);
    }
    applyLineCase(out);
    return out;
  }

  const CharCNN = {
    load: load,
    isReady: isReady,
    predictImage: predictImage,
    predictDataUrl: predictDataUrl,
    predictTensor: predictTensor,
    decideLabel: decideLabel,
    labelCrops: labelCrops,
    labelCropsSync: labelCropsSync,
    glyphToTensor: glyphToTensor,
    WEIGHTS_URLS: WEIGHTS_URLS
  };

export { CharCNN };
export default CharCNN;
