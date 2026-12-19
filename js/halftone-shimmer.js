/* About page photo: a light shimmer on the halftone portrait, using only the dots that are already
   in the picture. Each halftone dot, on its own slow rhythm, fades toward its surroundings and
   comes back (a light dot dims toward the dark, a dark dot fades toward the light). It never goes
   beyond the picture as it was made: no new dots, no new colours, nothing moves, and a dot always
   returns to exactly how it was drawn.
   Where it shimmers:
   - out in the dissolving edge zone, strongly (dots nearly vanish and return);
   - wherever the halftone has contrast (the face's shaded parts, the textured hair and the
     lighter background), moderately;
   - NOT on solid areas (the shirt, solid hair, plain cheeks): with no contrast a fade there only
     looks like grain, so they stay perfectly still.
   A small "shimmer map" next to the picture (made by scripts/make_about_halftone.py) says which
   spots are which.
   It is drawn with WebGL. The plain <img> stays in the page, hidden, as the fallback: without
   WebGL, or with "reduce motion" switched on, the still picture shows instead.
   The tuning knobs are the constants just below. */
(function () {
  'use strict';

  var figure = document.querySelector('.about-photo--halftone');
  var img = figure && figure.querySelector('img');
  if (!img) return;

  // The plain picture is held invisible by js/img-fade.js (data-own-fade) until it is either replaced
  // by the canvas below or, if that can't happen, shown on its own.
  function showPlain() {
    if (window.revealImage) window.revealImage(img);
    if (window.aboutGo) window.aboutGo();
  }

  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    if (img.complete) showPlain(); else img.addEventListener('load', showPlain);
    return;
  }

  var EDGE_SRC = img.getAttribute('data-edge');
  if (!EDGE_SRC) { showPlain(); return; }

  // The halftone screen of alysa-halftone.png, as measured by scripts/make_about_halftone.py
  // (it prints these): dots sit on a 45-degree grid. If the picture is remade from a different
  // image, copy the new numbers here.
  var DOT_FREQ = 0.133;
  var DOT_U0 = -0.199;
  var DOT_V0 = -0.460;

  var AMOUNT_EDGE = 0.95;    // at the very edge a dot can fade almost all the way out (0..1)
  var AMOUNT_TEXTURE = 0.7;  // where the halftone has contrast, a dot fades this far toward its surroundings
  var SPEED = 1;             // 1 = the natural slow rhythm; higher is quicker
  var EDGE_SPEED = 1.5;      // the border dots shimmer this much quicker than the rest ...
  var EDGE_SHAPE = 1.2;      // ... and each fade lasts longer (2 = brief dips, 1 = a smooth wave, never at rest)
  var FPS = 30;

  var canvas = null, gl = null, prog = null, buf = null, tex = null, edgeTex = null;
  var cssW = 0, cssH = 0;
  var raf = 0, running = false, visible = true;
  var t0 = 0, lastDraw = 0;

  var VS =
    'attribute vec2 a_pos; varying vec2 v_uv;\n' +
    'void main(){ v_uv = vec2(a_pos.x*0.5+0.5, 0.5-a_pos.y*0.5); gl_Position = vec4(a_pos, 0.0, 1.0); }';

  var FS =
    'precision highp float;\n' +
    'varying vec2 v_uv;\n' +
    'uniform sampler2D u_tex, u_edge;\n' +
    'uniform vec2 u_size; uniform vec3 u_grid; uniform vec2 u_amt; uniform float u_t, u_speed, u_edgeSpeed, u_edgeShape;\n' +
    'float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }\n' +
    'void main(){\n' +
    // the picture as it is (premultiplied by its own soft-edge transparency)
    '  vec4 c = texture2D(u_tex, v_uv);\n' +
    '  vec3 navy = vec3(21.0, 13.0, 48.0)/255.0;\n' +
    '  vec3 cream = vec3(240.0, 233.0, 222.0)/255.0;\n' +
    // shimmer map: red = edge zone, green = how much halftone texture, blue = how light around here\n' +
    '  vec3 m = texture2D(u_edge, v_uv).rgb;\n' +
    // light pixel or dark pixel?\n' +
    '  float lum = dot(c.rgb/max(c.a, 0.001), vec3(0.299, 0.587, 0.114));\n' +
    '  float lt = clamp((lum - 0.08)/(0.86 - 0.08), 0.0, 1.0);\n' +
    // which halftone dot is this pixel part of? (light dots are centred on whole cells, dark dots\n' +
    // on the cells in between)\n' +
    '  vec2 px = v_uv*u_size - 0.5;\n' +
    '  vec2 g = vec2(px.x + px.y, px.x - px.y)*u_grid.x - u_grid.yz;\n' +
    '  vec2 id = (lt > 0.5 ? floor(g + 0.5) : floor(g) + 31.7);\n' +
    // each dot dips on its own rhythm and otherwise rests exactly as it was drawn\n' +
    '  float ph = h21(id + 7.1)*6.2832;\n' +
    '  float om = (0.8 + h21(id + 13.7)*2.0)*u_speed;\n' +
    '  float dip = pow(max(sin(u_t*om + ph), 0.0), 2.0);\n' +
    // 1) the dissolving edge: the dot's opacity dips, so it fades out and back. Out here the dips are\n' +
    // wider and a bit quicker than inside, and the zone reaches a little further in, so the border\n' +
    // twinkles more\n' +
    '  float e = smoothstep(0.02, 0.6, m.r);\n' +
    '  float dipE = pow(max(sin(u_t*om*u_edgeSpeed + ph), 0.0), u_edgeShape);\n' +
    '  c *= 1.0 - u_amt.y*e*dipE;\n' +
    // 2) where there is contrast: the minority dots fade toward their surroundings. In a mostly\n' +
    // dark area the few light dots dim toward the dark; in a mostly light area the few dark dots\n' +
    // lighten toward the light. Solid areas (green = 0) are left alone.\n' +
    '  float tex = smoothstep(0.0, 0.6, m.g) * (1.0 - e);\n' +
    '  float darkArea = 1.0 - smoothstep(0.35, 0.6, m.b);\n' +
    '  float lightArea = smoothstep(0.4, 0.65, m.b);\n' +
    '  float k = u_amt.x*tex*dip;\n' +
    '  vec3 toDark = mix(c.rgb, navy*c.a, k*lt*darkArea);\n' +
    '  vec3 toLight = mix(toDark, cream*c.a, k*(1.0 - lt)*lightArea);\n' +
    '  gl_FragColor = vec4(toLight, c.a);\n' +
    '}';

  function compile(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  }

  function makeTexture() {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  function setupGL(edgeImg) {
    canvas = document.createElement('canvas');
    canvas.className = 'about-photo__live';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', img.alt || '');
    gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false }) ||
         canvas.getContext('experimental-webgl', { alpha: true, premultipliedAlpha: true });
    if (!gl) throw new Error('no webgl');

    prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));

    buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    tex = makeTexture();
    edgeTex = makeTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, edgeTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, edgeImg);
    gl.activeTexture(gl.TEXTURE0);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      teardown();
    });
  }

  // size the canvas to the figure, and give the GPU a copy of the picture shrunk (with proper
  // smoothing) to exactly that size, so the dots stay as crisp as the plain <img> would show them
  function layout() {
    cssW = figure.clientWidth;
    cssH = figure.clientHeight;
    if (!cssW || !cssH) return false;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);

    var src = img, sw = img.naturalWidth, sh = img.naturalHeight, c, g;
    while (sw / 2 > canvas.width * 1.2) {
      var nw = Math.floor(sw / 2), nh = Math.floor(sh / 2);
      c = document.createElement('canvas');
      c.width = nw;
      c.height = nh;
      g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, sw, sh, 0, 0, nw, nh);
      src = c; sw = nw; sh = nh;
    }
    c = document.createElement('canvas');
    c.width = canvas.width;
    c.height = canvas.height;
    g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, sw, sh, 0, 0, c.width, c.height);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); // throws if tainted
    return true;
  }

  function render(t) {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    var loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, edgeTex);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_tex'), 0);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_edge'), 1);
    gl.uniform2f(gl.getUniformLocation(prog, 'u_size'), img.naturalWidth, img.naturalHeight);
    gl.uniform3f(gl.getUniformLocation(prog, 'u_grid'), DOT_FREQ, DOT_U0, DOT_V0);
    gl.uniform2f(gl.getUniformLocation(prog, 'u_amt'), AMOUNT_TEXTURE, AMOUNT_EDGE);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_t'), t);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_speed'), SPEED);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_edgeSpeed'), EDGE_SPEED);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_edgeShape'), EDGE_SHAPE);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(loc);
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
    if (running || !visible || document.hidden || !gl) return;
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
    figure.classList.remove('is-live');
    if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
  }

  function init(edgeImg) {
    try {
      setupGL(edgeImg);
      // the class (and the box it gives the figure) has to be on before the size is measured
      figure.classList.add('is-live');
      img.parentNode.insertBefore(canvas, img);
      if (!layout()) throw new Error('no size');
    } catch (e) {
      figure.classList.remove('is-live');
      if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
      canvas = null;
      gl = null;
      showPlain();
      return; // the plain picture stays
    }
    t0 = performance.now();
    render(0);
    start();
    if (window.aboutGo) window.aboutGo(); // the picture is up: now the text can follow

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

  function whenReady() {
    var edgeImg = new Image();
    edgeImg.onload = function () { init(edgeImg); };
    edgeImg.onerror = function () { showPlain(); /* no edge map: leave the still picture */ };
    edgeImg.src = EDGE_SRC;
  }

  if (img.complete && img.naturalWidth) whenReady();
  else img.addEventListener('load', whenReady);
})();
