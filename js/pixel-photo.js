/* About page photo: the picture is redrawn as a crisp dithered dot matrix, in the photo's own
   colours: a fine, regular grid of round dots on black, each dot snapped to a few colour steps by an
   ordered (Bayer) dither, like an old low-colour screen. The grid is held steady so the face and
   body stay clear; only a very faint flicker runs through the dither pattern.
   It is drawn with WebGL. The original <img> stays in the page, hidden, as the fallback: if WebGL or
   the canvas can't be used the plain photo shows. The tuning knobs are the constants just below. */
(function () {
  'use strict';

  var figure = document.querySelector('.about-photo');
  var img = figure && figure.querySelector('img');
  if (!img) return;

  var CELL = 2;            // dot spacing in CSS px
  var MAX_CELLS = 400;     // dots across, at most (keeps big screens fast)
  // the part of the photo shown: a tall crop around her, trimmed to just above her head so her
  // face and body are as big (and so as clear) as the box allows. It is as wide as the box needs,
  // centred on her sideways, and holds its bottom edge.
  var SUBJECT_CX = 0.455;   // her centre, across the photo (0..1)
  var CROP_TOP = 0.385;    // the crop starts here, down the photo (0..1) ...
  var CROP_BOTTOM = 0.93;  // ... and ends here
  var LEVELS = 4;          // colour steps per channel: fewer = flatter and more posterised
  var DITHER = 1.0;        // strength of the ordered-dither pattern (1 = classic)
  var CONTRAST = 1.35;     // extra punch so faces and clothes separate clearly
  var SATURATION = 1.45;
  var GAMMA = 0.8;         // below 1 brightens the midtones (the night photo is dark)
  var LOCAL = 1.0;         // local contrast: how much each area is pulled away from its surroundings
  var LIFT = 0.45;          // how far dark areas (her face and jacket) are lifted toward mid-grey
  var SHARPEN = 0.9;       // edge sharpening before the dots are made
  var DOT = 0.86;          // dot size as a share of the grid spacing (the gaps stay black)
  var MERGE_BIG = 4;       // dots merge into solid blocks of 4x4 where the photo is uniform ...
  var MERGE_SMALL = 2;     // ... or 2x2 where it is nearly so
  var TOL_BIG = 13;        // how much the dots in a block may differ (0..255) to be merged: lower = fewer merges
  var TOL_SMALL = 11;
  var MERGED_DIM = 0.68;   // merged blocks have no black gaps, so they are dimmed to match the dotted areas
  var FLAT_GROW = 1.45;    // merged dots swell so no black gaps are left inside a block
  var SHIMMER = 0.1;       // how much the dither flickers (0 = perfectly still)
  var FPS = 12;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

  var canvas = null;
  var gl = null;
  var progDots = null;
  var dotBuf = null;
  var dotCount = 0;
  var cssW = 0, cssH = 0;
  var crop = { x: 0, y: 0, w: 1, h: 1 }; // in source pixels
  var cellPx = 1;

  var raf = 0, running = false, visible = true;
  var t0 = 0, lastDraw = 0;

  /* ---------- helpers ---------- */

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // local tone mapping + unsharp mask on the shrunk photo: dark areas are lifted and each area is
  // pushed away from its surroundings, so the face, jacket and hands separate clearly instead of
  // melting into the dark, and edges survive the dithering
  function enhance(px, n, m) {
    var N = n * m, lum = new Float32Array(N), tmp = new Float32Array(N), mean = new Float32Array(N);
    var k, i, j, q;
    for (k = 0; k < N; k++) lum[k] = 0.299 * px[k * 4] + 0.587 * px[k * 4 + 1] + 0.114 * px[k * 4 + 2];
    var R = Math.max(4, Math.round(n / 7));
    // box blur, horizontal then vertical, with running sums
    for (j = 0; j < m; j++) {
      var sum = 0, cnt = 0;
      for (i = 0; i < Math.min(n, R); i++) { sum += lum[j * n + i]; cnt++; }
      for (i = 0; i < n; i++) {
        if (i + R < n) { sum += lum[j * n + i + R]; cnt++; }
        if (i - R - 1 >= 0) { sum -= lum[j * n + i - R - 1]; cnt--; }
        tmp[j * n + i] = sum / cnt;
      }
    }
    for (i = 0; i < n; i++) {
      var s2 = 0, c2 = 0;
      for (j = 0; j < Math.min(m, R); j++) { s2 += tmp[j * n + i]; c2++; }
      for (j = 0; j < m; j++) {
        if (j + R < m) { s2 += tmp[(j + R) * n + i]; c2++; }
        if (j - R - 1 >= 0) { s2 -= tmp[(j - R - 1) * n + i]; c2--; }
        mean[j * n + i] = s2 / c2;
      }
    }
    var out = new Uint8ClampedArray(px.length);
    for (j = 0; j < m; j++) {
      for (i = 0; i < n; i++) {
        k = (j * n + i) * 4;
        var l = (j * n + Math.max(0, i - 1)) * 4, r = (j * n + Math.min(n - 1, i + 1)) * 4;
        var u = (Math.max(0, j - 1) * n + i) * 4, d = (Math.min(m - 1, j + 1) * n + i) * 4;
        var kk = j * n + i;
        var shift = (118 - mean[kk]) * LIFT + (lum[kk] - mean[kk]) * LOCAL;
        for (q = 0; q < 3; q++) {
          var blur = (px[l + q] + px[r + q] + px[u + q] + px[d + q]) / 4;
          out[k + q] = px[k + q] + shift + (px[k + q] - blur) * SHARPEN;
        }
        out[k + 3] = 255;
      }
    }
    return out;
  }

  // Merge neighbouring dots into solid blocks wherever the photo is genuinely uniform (cheeks,
  // forehead, a plain patch of jacket). Only blocks whose dots are all close in colour are merged,
  // so nothing is ever blurred across an edge: eyes, mouth, hands and outlines keep their own dots.
  // Judged on the untouched photo (raw); the merged colour is the average of the enhanced dots.
  // Returns per-dot colour (0..255) and a 0/1 "merged" flag.
  function mergeBlocks(raw, px, n, m) {
    var col = new Float32Array(n * m * 3), flat = new Float32Array(n * m);
    var k, i, j, q;
    for (k = 0; k < n * m; k++) {
      for (q = 0; q < 3; q++) col[k * 3 + q] = px[k * 4 + q];
    }
    var sizes = [MERGE_BIG, MERGE_SMALL], tol = [TOL_BIG, TOL_SMALL];
    for (var si = 0; si < sizes.length; si++) {
      var S = sizes[si];
      for (var by = 0; by + S <= m; by += S) {
        for (var bx = 0; bx + S <= n; bx += S) {
          if (flat[by * n + bx]) continue; // already part of a bigger block
          var mean = [0, 0, 0], emean = [0, 0, 0], cnt = S * S;
          for (j = by; j < by + S; j++) for (i = bx; i < bx + S; i++) {
            k = (j * n + i) * 4;
            for (q = 0; q < 3; q++) { mean[q] += raw[k + q]; emean[q] += px[k + q]; }
          }
          for (q = 0; q < 3; q++) { mean[q] /= cnt; emean[q] /= cnt; }
          var dev = 0;
          for (j = by; j < by + S; j++) for (i = bx; i < bx + S; i++) {
            k = (j * n + i) * 4;
            for (q = 0; q < 3; q++) dev = Math.max(dev, Math.abs(raw[k + q] - mean[q]));
          }
          if (dev > tol[si]) continue;
          for (j = by; j < by + S; j++) for (i = bx; i < bx + S; i++) {
            flat[j * n + i] = 1;
            for (q = 0; q < 3; q++) col[(j * n + i) * 3 + q] = emean[q];
          }
        }
      }
    }
    return { col: col, flat: flat };
  }

  // a photo pixel's colour (0..1 per channel) with a little extra contrast and saturation
  function punch(r, g, b) {
    var l = 0.299 * r + 0.587 * g + 0.114 * b;
    return [r, g, b].map(function (v) {
      v = l + (v - l) * SATURATION;
      v = 255 * Math.pow(Math.max(0, Math.min(255, v)) / 255, GAMMA);
      v = (v - 128) * CONTRAST + 128;
      return Math.max(0, Math.min(255, v)) / 255;
    });
  }

  // one colour per dot: the photo's crop shrunk to one pixel per dot (in halves, so it is a true
  // average)
  function samplePhoto(n, m) {
    var sw = crop.w, sh = crop.h;
    var src = img, sxx = crop.x, syy = crop.y, c, g;
    while (sw / 2 > n * 1.5) {
      var nw = Math.floor(sw / 2), nh = Math.floor(sh / 2);
      c = document.createElement('canvas');
      c.width = nw;
      c.height = nh;
      g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, sxx, syy, sw, sh, 0, 0, nw, nh);
      src = c;
      sxx = 0;
      syy = 0;
      sw = nw;
      sh = nh;
    }
    c = document.createElement('canvas');
    c.width = n;
    c.height = m;
    g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, sxx, syy, sw, sh, 0, 0, n, m);
    return g.getImageData(0, 0, n, m).data;
  }

  /* ---------- shaders ---------- */

  var VS_DOTS =
    'precision highp float;\n' +
    'attribute vec2 a_pos; attribute vec3 a_col; attribute vec2 a_rnd; attribute float a_thr; attribute float a_flat;\n' +
    'uniform float u_t, u_pointPx, u_levels, u_dither, u_shimmer, u_grow, u_dim;\n' +
    'varying vec3 v_col;\n' +
    'void main(){\n' +
    // ordered dither: snap each channel to a few steps, the fixed Bayer pattern deciding which way
    // the in-between values go; a faint per-dot flicker nudges the pattern
    '  float s = sin(u_t*a_rnd.y + a_rnd.x);\n' +
    '  float fl = a_flat;\n' +
    '  float L = u_levels - 1.0;\n' +
    '  vec3 c = floor(clamp(a_col*L + 0.5 + (a_thr - 0.5)*u_dither + s*u_shimmer, 0.0, L + 0.999)) / L;\n' +
    // smooth areas drop the dither and take the plain colour: one clean tone, no speckle
    '  v_col = clamp(mix(c, a_col * u_dim, fl), 0.0, 1.0);\n' +
    '  gl_PointSize = u_pointPx * mix(1.0, u_grow, fl);\n' +
    '  gl_Position = vec4(a_pos.x, -a_pos.y, 0.0, 1.0);\n' +
    '}';

  var FS_DOTS =
    'precision mediump float;\n' +
    'varying vec3 v_col;\n' +
    'void main(){\n' +
    '  float r = length(gl_PointCoord - 0.5);\n' +
    '  float m = 1.0 - smoothstep(0.38, 0.5, r);\n' +
    '  gl_FragColor = vec4(v_col*m, m);\n' +
    '}';

  function compile(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  }

  function program(vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  /* ---------- setup ---------- */

  function setupGL() {
    canvas = document.createElement('canvas');
    canvas.className = 'about-photo__pixels';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', img.alt || '');
    gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false }) ||
         canvas.getContext('experimental-webgl', { alpha: true, premultipliedAlpha: true });
    if (!gl) throw new Error('no webgl');

    progDots = program(VS_DOTS, FS_DOTS);

    dotBuf = gl.createBuffer();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      teardown();
    });
  }

  function layout() {
    cssW = figure.clientWidth;
    cssH = figure.clientHeight;
    if (!cssW || !cssH) return false;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);

    // the crop, matched to the box's shape
    var W = img.naturalWidth, H = img.naturalHeight;
    var ch = (CROP_BOTTOM - CROP_TOP) * H;
    var cw = ch * (cssW / cssH);
    if (cw > W) { cw = W; ch = cw * (cssH / cssW); }
    crop.w = cw;
    crop.h = ch;
    crop.x = Math.max(0, Math.min(W - cw, SUBJECT_CX * W - cw / 2));
    crop.y = Math.max(0, CROP_BOTTOM * H - ch);

    var n = Math.min(MAX_CELLS, Math.max(16, Math.round(cssW / CELL)));
    var m = Math.max(16, Math.round(n * cssH / cssW));
    var raw = samplePhoto(n, m);
    var px = enhance(raw, n, m);
    var mb = mergeBlocks(raw, px, n, m);
    var rand = rng(20240917);
    var data = [];
    for (var j = 0; j < m; j++) {
      for (var i = 0; i < n; i++) {
        var nx = ((i + 0.5) / n) * 2 - 1;
        var ny = ((j + 0.5) / m) * 2 - 1;
        var ph = rand() * 6.2832, om = 0.8 + rand() * 1.6;
        var k = (j * n + i) * 4;
        var f = mb.flat[j * n + i];
        var c = punch(mb.col[(j * n + i) * 3], mb.col[(j * n + i) * 3 + 1], mb.col[(j * n + i) * 3 + 2]);
        var thr = (BAYER[(j & 3) * 4 + (i & 3)] + 0.5) / 16;
        data.push(nx, ny, c[0], c[1], c[2], ph, om, thr, f);
      }
    }
    dotCount = data.length / 9;
    gl.bindBuffer(gl.ARRAY_BUFFER, dotBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    cellPx = (canvas.width / n) * DOT;
    return true;
  }

  function render(t) {
    gl.clearColor(0, 0, 0, 1); // black behind the dots, like the gaps on a dot-matrix screen
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!dotCount) return;
    gl.useProgram(progDots);
    gl.bindBuffer(gl.ARRAY_BUFFER, dotBuf);
    var stride = 9 * 4;
    var aPos = gl.getAttribLocation(progDots, 'a_pos');
    var aCol = gl.getAttribLocation(progDots, 'a_col');
    var aRnd = gl.getAttribLocation(progDots, 'a_rnd');
    var aThr = gl.getAttribLocation(progDots, 'a_thr');
    var aFlat = gl.getAttribLocation(progDots, 'a_flat');
    gl.enableVertexAttribArray(aPos);
    gl.enableVertexAttribArray(aCol);
    gl.enableVertexAttribArray(aRnd);
    gl.enableVertexAttribArray(aThr);
    gl.enableVertexAttribArray(aFlat);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, stride, 0);
    gl.vertexAttribPointer(aCol, 3, gl.FLOAT, false, stride, 8);
    gl.vertexAttribPointer(aRnd, 2, gl.FLOAT, false, stride, 20);
    gl.vertexAttribPointer(aThr, 1, gl.FLOAT, false, stride, 28);
    gl.vertexAttribPointer(aFlat, 1, gl.FLOAT, false, stride, 32);
    gl.uniform1f(gl.getUniformLocation(progDots, 'u_t'), t);
    gl.uniform1f(gl.getUniformLocation(progDots, 'u_pointPx'), cellPx);
    gl.uniform1f(gl.getUniformLocation(progDots, 'u_levels'), LEVELS);
    gl.uniform1f(gl.getUniformLocation(progDots, 'u_dither'), DITHER);
    gl.uniform1f(gl.getUniformLocation(progDots, 'u_shimmer'), SHIMMER);
    gl.uniform1f(gl.getUniformLocation(progDots, 'u_grow'), FLAT_GROW);
    gl.uniform1f(gl.getUniformLocation(progDots, 'u_dim'), MERGED_DIM);
    gl.drawArrays(gl.POINTS, 0, dotCount);
    gl.disableVertexAttribArray(aPos);
    gl.disableVertexAttribArray(aCol);
    gl.disableVertexAttribArray(aRnd);
    gl.disableVertexAttribArray(aThr);
    gl.disableVertexAttribArray(aFlat);
  }

  /* ---------- animation loop ---------- */

  function frame(ms) {
    raf = 0;
    if (!running) return;
    if (ms - lastDraw >= 1000 / FPS) {
      lastDraw = ms;
      render((ms - t0) / 1000);
    }
    raf = requestAnimationFrame(frame);
  }

  function start() {
    if (reduceMotion || running || !visible || document.hidden || !gl) return;
    running = true;
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function teardown() {
    stop();
    gl = null;
    figure.classList.remove('about-photo--pixels');
    if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
  }

  function init() {
    try {
      setupGL();
      // the class (and the box it gives the figure) has to be on before the size is measured
      figure.classList.add('about-photo--pixels');
      img.parentNode.insertBefore(canvas, img);
      if (!layout()) throw new Error('no size');
    } catch (e) {
      figure.classList.remove('about-photo--pixels');
      if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
      canvas = null;
      gl = null;
      return; // the plain photo stays
    }
    t0 = performance.now();
    render(reduceMotion ? 0 : 0.001);
    start();

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        visible = entries[0].isIntersecting;
        if (visible) start(); else stop();
      }).observe(figure);
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop(); else start();
    });
    var resizeTimer = 0;
    var onResize = function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (!gl) return;
        if (figure.clientWidth === cssW && figure.clientHeight === cssH) return;
        layout();
        render((performance.now() - t0) / 1000);
      }, 150);
    };
    if (window.ResizeObserver) new ResizeObserver(onResize).observe(figure);
    else window.addEventListener('resize', onResize);
  }

  if (img.complete && img.naturalWidth) init();
  else img.addEventListener('load', init);
})();
