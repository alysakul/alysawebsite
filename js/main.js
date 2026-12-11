(function () {
  'use strict';

  /* ---------- floating head (hover-to-rotate self portrait) ---------- */

  var HEAD_COLS = 6;
  var HEAD_ROWS = 4;
  var HEAD_FRAME_COUNT = 23;
  var HEAD_INTERVAL = 70;

  Array.prototype.forEach.call(document.querySelectorAll('[data-head]'), function (portrait) {
    var headFrame = 0;
    var headTimer = null;

    function setHeadFrame(i) {
      var col = i % HEAD_COLS;
      var row = Math.floor(i / HEAD_COLS);
      var xPct = (col / (HEAD_COLS - 1)) * 100;
      var yPct = (row / (HEAD_ROWS - 1)) * 100;
      portrait.style.backgroundPosition = xPct + '% ' + yPct + '%';
      /* the white name layer's mask follows the same frame */
      portrait.style.setProperty('--head-pos', xPct + '% ' + yPct + '%');
    }

    portrait.addEventListener('mouseenter', function () {
      if (headTimer) clearInterval(headTimer);
      headTimer = setInterval(function () {
        headFrame = (headFrame + 1) % HEAD_FRAME_COUNT;
        setHeadFrame(headFrame);
      }, HEAD_INTERVAL);
    });

    portrait.addEventListener('mouseleave', function () {
      if (headTimer) {
        clearInterval(headTimer);
        headTimer = null;
      }
      if (portrait.classList.contains('portrait-frame--logo')) {
        headFrame = 0;
        setHeadFrame(headFrame);
      }
    });
  });

  /* ---------- home page: white copy of the name lines up with the real one ---------- */

  var realName = document.querySelector('.hero__name .hero__name-text');
  var inkLayer = document.querySelector('.portrait-frame__ink');

  if (realName && inkLayer) {
    var inkFrame = inkLayer.parentNode;

    var alignInk = function () {
      var n = realName.getBoundingClientRect();
      var f = inkFrame.getBoundingClientRect();
      inkFrame.style.setProperty('--ink-x', (n.left - f.left) + 'px');
      inkFrame.style.setProperty('--ink-y', (n.top - f.top) + 'px');
    };

    alignInk();
    window.addEventListener('resize', alignInk);
    window.addEventListener('load', alignInk);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(alignInk);
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(alignInk);
      ro.observe(realName);
      ro.observe(inkFrame);
    }
  }

  /* ---------- hero video: paused on the title card until clicked ---------- */

  var heroVideos = document.querySelectorAll('[data-hero-video]');
  Array.prototype.forEach.call(heroVideos, function (wrap) {
    var video = wrap.querySelector('video');

    wrap.addEventListener('click', function () {
      if (wrap.classList.contains('is-playing')) return;
      wrap.classList.add('is-playing');
      video.controls = true;
      video.play();
    });

    // when it finishes, go back to the title card
    video.addEventListener('ended', function () {
      wrap.classList.remove('is-playing');
      video.controls = false;
      video.load();
    });
  });

  /* ---------- header takes on the colour of the section under it ---------- */

  var header = document.querySelector('.site-header');
  /* every full-width coloured band on the site; a band whose colour isn't a plain
     background (e.g. a border-image fill) can declare it with --header-tint */
  var tinted = document.querySelectorAll('.tinted-section, .hmw-banner, .doc-hero, .mvp-band');

  if (header && tinted.length) {
    var ticking = false;

    var updateHeaderTint = function () {
      ticking = false;
      /* sample near the bottom edge of the header so the colour switches as soon as a
         band starts to slide under it, rather than once it reaches the header's middle */
      var probe = header.getBoundingClientRect().height - 15;
      var color = '';
      for (var i = 0; i < tinted.length; i++) {
        var r = tinted[i].getBoundingClientRect();
        if (r.top <= probe && r.bottom >= probe) {
          var cs = window.getComputedStyle(tinted[i]);
          color = cs.getPropertyValue('--header-tint').trim() || cs.backgroundColor;
          break;
        }
      }
      header.style.backgroundColor = color;

      /* switch the nav text to light when the band behind it is dark */
      var m = color.match(/\d+(\.\d+)?/g);
      var dark = false;
      if (m && m.length >= 3) {
        dark = (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) < 128;
      }
      header.classList.toggle('is-on-dark', dark);
    };

    var requestUpdate = function () {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateHeaderTint);
      }
    };

    window.addEventListener('scroll', requestUpdate, { passive: true });
    window.addEventListener('resize', requestUpdate);
    updateHeaderTint();
  }

  /* ---------- hamburger dropdown for the nav on mobile (styled in css/style.css) ---------- */

  var siteNav = header && header.querySelector('.site-nav');

  if (siteNav) {
    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'nav-toggle';
    toggle.setAttribute('aria-label', 'Menu');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.innerHTML = '<span class="nav-toggle__bar"></span><span class="nav-toggle__bar"></span><span class="nav-toggle__bar"></span>';

    siteNav.id = siteNav.id || 'site-nav';
    toggle.setAttribute('aria-controls', siteNav.id);
    header.appendChild(toggle);
    header.classList.add('has-menu');

    var setMenu = function (open) {
      header.classList.toggle('menu-open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    };

    toggle.addEventListener('click', function () {
      setMenu(!header.classList.contains('menu-open'));
    });

    document.addEventListener('click', function (e) {
      if (!header.contains(e.target)) setMenu(false);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setMenu(false);
    });

    window.matchMedia('(min-width: 701px)').addEventListener('change', function (e) {
      if (e.matches) setMenu(false);
    });
  }

  /* ---------- nav links: brush strokes paint on hover and lift off in reverse ---------- */

  var BRUSH_FRAMES = 24;
  var BRUSH_MS = 750;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  Array.prototype.forEach.call(document.querySelectorAll('.editorial__nav a, .editorial__contact .contact__email, .page-nav a'), function (link) {
    var progress = 0;   // 0 = unpainted, 1 = fully painted
    var dir = 0;
    var last = 0;
    var raf = 0;

    function render() {
      link.style.setProperty('--brush-frame', Math.round(progress * (BRUSH_FRAMES - 1)));
      // (only used on dark header bands, where the word turns black once it is covered)
      link.classList.toggle('is-painted', progress >= (dir < 0 ? 0.95 : 0.5));
    }

    function tick(now) {
      progress = Math.max(0, Math.min(1, progress + dir * (now - last) / BRUSH_MS));
      last = now;
      render();
      raf = (dir > 0 && progress < 1) || (dir < 0 && progress > 0) ? requestAnimationFrame(tick) : 0;
    }

    function go(d) {
      // the link for the page you're on keeps its orange underline instead
      if (link.classList.contains('is-current')) return;
      dir = d;
      if (reduceMotion) {
        progress = d > 0 ? 1 : 0;
        render();
        return;
      }
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    }

    link.addEventListener('mouseenter', function () { go(1); });
    link.addEventListener('focus', function () { go(1); });
    link.addEventListener('mouseleave', function () { go(-1); });
    link.addEventListener('blur', function () { go(-1); });
  });

  /* ---------- fade transition between pages ---------- */

  document.addEventListener('click', function (e) {
    var link = e.target.closest('a[href]');
    if (!link) return;
    if (link.target === '_blank' || link.hasAttribute('download')) return;

    var href = link.getAttribute('href');
    if (!href || href.charAt(0) === '#' || href.indexOf('mailto:') === 0 ||
        href.indexOf('http://') === 0 || href.indexOf('https://') === 0 ||
        href.indexOf('//') === 0) {
      return;
    }

    e.preventDefault();
    document.body.classList.add('page-fade-out');
    setTimeout(function () {
      window.location.href = href;
    }, 400);
  });

  /* Guard against the back/forward cache restoring a page mid-fade-out
     (class still attached from the click that navigated away from it),
     which would otherwise leave it stuck invisible. */
  window.addEventListener('pageshow', function (e) {
    if (e.persisted) {
      document.body.classList.remove('page-fade-out');
    }
  });
})();
