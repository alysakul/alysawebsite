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

    function startHead() {
      if (headTimer) return;
      portrait.classList.add('is-active');
      headTimer = setInterval(function () {
        headFrame = (headFrame + 1) % HEAD_FRAME_COUNT;
        setHeadFrame(headFrame);
      }, HEAD_INTERVAL);
    }

    function stopHead() {
      portrait.classList.remove('is-active');
      if (headTimer) {
        clearInterval(headTimer);
        headTimer = null;
      }
      if (portrait.classList.contains('portrait-frame--logo')) {
        headFrame = 0;
        setHeadFrame(headFrame);
      }
    }

    /* Pointer events, so a mouse and a finger each do the right thing:
       - mouse: it runs while the pointer is over the head (hover);
       - touch / pen: it runs only while the finger is down on the head, and stops the moment it
         lifts (or the browser cancels the touch). A phone fakes mouseenter on a tap and never
         sends the matching mouseleave, which is why it used to start and never stop. */
    portrait.addEventListener('pointerenter', function (e) {
      if (e.pointerType === 'mouse') startHead();
    });
    portrait.addEventListener('pointerleave', stopHead);
    portrait.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse') startHead();
    });
    ['pointerup', 'pointercancel'].forEach(function (type) {
      portrait.addEventListener(type, function (e) {
        if (e.pointerType !== 'mouse') stopHead();
      });
    });
    // a long press on a phone would otherwise open a menu / select things and cancel the touch
    portrait.addEventListener('contextmenu', function (e) {
      if (portrait.classList.contains('is-active')) e.preventDefault();
    });
    // if the page goes to the background mid-touch, don't leave it running
    window.addEventListener('blur', stopHead);
  });

  /* ---------- hover pill: place it by its two edges; the leading edge moves first ---------- */

  // x / w: where the pill should be inside its container (cw wide); css/style.css runs the edge
  // facing the direction of travel on a short clock and the back edge on a later, longer one
  function movePill(pill, x, w, cw, top, h, snap) {
    var prev = pill._left;
    pill.classList.remove('go-left', 'go-right');
    if (snap) {
      pill.classList.add('is-snap');
    } else if (prev !== undefined && x !== prev) {
      pill.classList.add(x > prev ? 'go-right' : 'go-left');
    }
    pill.style.left = x + 'px';
    pill.style.right = (cw - (x + w)) + 'px';
    pill.style.top = top + 'px';
    pill.style.height = h + 'px';
    pill._left = x;
    if (snap) {
      void pill.offsetWidth; // apply the jump before transitions come back
      pill.classList.remove('is-snap');
    }
  }

  /* ---------- home page: show the head only once its big sprite is fully loaded ---------- */

  Array.prototype.forEach.call(document.querySelectorAll('.portrait-frame.is-loading'), function (frame) {
    var reveal = function () { frame.classList.remove('is-loading'); };
    var img = new Image();
    img.src = frame.getAttribute('data-sprite');
    if (img.decode) {
      img.decode().then(reveal, reveal);
    } else {
      img.onload = img.onerror = reveal;
    }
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

    // the nav is drawn the same way as the name: the real links are invisible click targets,
    // a black copy sits behind the head and a white copy inside the head's shape (see index.html)
    var realNav = document.querySelector('.editorial__side .editorial__nav');
    var navBack = document.querySelector('.editorial__portrait-col > .editorial__nav--copy');
    var navInk = inkLayer.querySelector('.editorial__nav--copy');
    var navBackBox = navBack ? navBack.parentNode : null;

    var alignNav = function () {
      if (!realNav || !navBack || !navInk) return;
      var n = realNav.getBoundingClientRect();
      var f = inkFrame.getBoundingClientRect();
      var c = navBackBox.getBoundingClientRect();
      inkFrame.style.setProperty('--nav-x', (n.left - f.left) + 'px');
      inkFrame.style.setProperty('--nav-y', (n.top - f.top) + 'px');
      navBackBox.style.setProperty('--nav-x', (n.left - c.left) + 'px');
      navBackBox.style.setProperty('--nav-y', (n.top - c.top) + 'px');
      navBackBox.style.setProperty('--nav-w', n.width + 'px');
      inkFrame.style.setProperty('--nav-w', n.width + 'px');
      document.documentElement.classList.add('nav-layered');
    };

    var alignAll = function () { alignInk(); alignNav(); layoutTrack(); placePill(true); };

    // ---- hover pill: a yellow pill that fades in near the nav, glides to the nearest word, and
    //      fades out on leave ----
    var track = realNav ? realNav.querySelector('.nav-track') : null;
    var pill = track ? track.querySelector('.nav-pill') : null;
    var navLinks = realNav ? Array.prototype.slice.call(realNav.querySelectorAll('a[href]')) : [];
    var pillTarget = null;
    var pillOn = false;
    var pillPadX = 0;
    var pillInset = 0;

    // the pill's box wraps the whole nav (the pill sticks out a little past its word); it is
    // positioned inside the nav
    function layoutTrack() {
      if (!track || !realNav || !navLinks.length) return;
      var fs = parseFloat(getComputedStyle(navLinks[0]).fontSize) || 28;
      pillPadX = fs * 0.55;
      pillInset = fs * 0.26;
      track.style.fontSize = fs + 'px';
      track.style.left = (-(pillPadX + pillInset)) + 'px';
      track.style.top = (-pillInset) + 'px';
      track.style.width = (realNav.offsetWidth + 2 * (pillPadX + pillInset)) + 'px';
      track.style.height = (realNav.offsetHeight + 2 * pillInset) + 'px';
    }

    function placePill(snap) {
      if (!pill || !pillTarget) return;
      layoutTrack();
      movePill(pill, pillTarget.offsetLeft + pillInset, pillTarget.offsetWidth + 2 * pillPadX,
               track.offsetWidth, pillInset, pillTarget.offsetHeight, snap);
    }

    function nearestLink(x) {
      var best = null, bestD = Infinity;
      navLinks.forEach(function (a) {
        var r = a.getBoundingClientRect();
        var dist = x < r.left ? r.left - x : (x > r.right ? x - r.right : 0);
        if (dist < bestD) { bestD = dist; best = a; }
      });
      return best;
    }

    function pillTo(link) {
      if (!link || !pill) return;
      var first = !pillOn;
      pillTarget = link;
      placePill(first);
      pillOn = true;
      track.classList.add('is-on');
      realNav.classList.add('is-pill-on');
    }

    function pillOff() {
      if (!pill) return;
      pillOn = false;
      track.classList.remove('is-on');
      realNav.classList.remove('is-pill-on');
    }

    if (realNav && pill) {
      realNav.addEventListener('mouseenter', function (e) { pillTo(nearestLink(e.clientX)); });
      realNav.addEventListener('mousemove', function (e) {
        var l = nearestLink(e.clientX);
        if (l !== pillTarget || !pillOn) pillTo(l);
      });
      realNav.addEventListener('mouseleave', pillOff);
      realNav.addEventListener('focusin', function (e) {
        if (e.target.matches && e.target.matches(':focus-visible')) pillTo(e.target);
      });
      realNav.addEventListener('focusout', function () {
        if (!realNav.matches(':hover')) pillOff();
      });
    }

    alignAll();
    window.addEventListener('resize', alignAll);
    window.addEventListener('load', alignAll);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(alignAll);
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(alignAll);
      ro.observe(realName);
      ro.observe(inkFrame);
      if (realNav) ro.observe(realNav);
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

  /* ---------- subpage nav: a white pill glides to the nearest word near the pointer ---------- */

  var pageNav = document.querySelector('.page-nav');

  if (pageNav && window.matchMedia && window.matchMedia('(hover: hover)').matches) {
    var pnPill = document.createElement('span');
    pnPill.className = 'nav-pill';
    pnPill.setAttribute('aria-hidden', 'true');

    var pnLinks = Array.prototype.slice.call(pageNav.querySelectorAll('a[href]'));
    var pnCurrent = pageNav.querySelector('a.is-current');
    var pnOn = false;
    var pnTarget = null;
    var pnSel = null;
    var pnShadow = null;

    // With a selected option, its pill and the hover pill share one layer run through an SVG goo
    // filter (see css/style.css): where they meet their edges open into each other and the white
    // and orange blend. The hover pill rests on the selected pill and slides out of it; coming
    // back, it slides in and slowly turns orange. Without a selected option it is the plain pill.
    if (pnCurrent) {
      if (!document.getElementById('nav-goo')) {
        var gooSvg = document.createElement('div');
        gooSvg.innerHTML =
          '<svg class="nav-goo-svg" width="0" height="0" aria-hidden="true" focusable="false">' +
          '<filter id="nav-goo" x="-30%" y="-250%" width="160%" height="600%" color-interpolation-filters="sRGB">' +
          '<feGaussianBlur in="SourceGraphic" stdDeviation="4.5"/>' +
          '<feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10.5"/>' +
          '</filter></svg>';
        document.body.appendChild(gooSvg.firstChild);
      }
      var goo = document.createElement('span');
      goo.className = 'nav-goo';
      goo.setAttribute('aria-hidden', 'true');
      pnSel = document.createElement('span');
      pnSel.className = 'nav-sel';
      goo.appendChild(pnSel);
      goo.appendChild(pnPill);
      pageNav.insertBefore(goo, pageNav.firstChild);
      // the hover pill's black shadow can't go through the goo filter (it would turn solid), so a
      // see-through copy of the pill sits under the layer and carries just the shadow
      pnShadow = document.createElement('span');
      pnShadow.className = 'nav-pill-shadow';
      pnShadow.setAttribute('aria-hidden', 'true');
      pageNav.insertBefore(pnShadow, pageNav.firstChild);
      pageNav.classList.add('has-goo');
    } else {
      pageNav.insertBefore(pnPill, pageNav.firstChild);
    }

    var pnPad = function (link) {
      return (parseFloat(getComputedStyle(link).fontSize) || 22) * 0.5;
    };

    var pnPlace = function (link, snap) {
      var padX = pnPad(link);
      pnTarget = link;
      // the word under the hover pill (not the selected one) is marked, so it can stay black on a dark band
      pnLinks.forEach(function (l) { l.classList.toggle('is-hover', l === link && l !== pnCurrent); });
      movePill(pnPill, link.offsetLeft - padX, link.offsetWidth + 2 * padX,
               pageNav.offsetWidth, link.offsetTop, link.offsetHeight, snap);
      if (pnShadow) {
        movePill(pnShadow, link.offsetLeft - padX, link.offsetWidth + 2 * padX,
                 pageNav.offsetWidth, link.offsetTop, link.offsetHeight, snap);
      }
    };

    // resting on the selected option the pill is orange and shadowless; elsewhere white with a shadow
    var pnOver = function (on) {
      pnPill.classList.toggle('is-over-current', on);
      if (pnShadow) pnShadow.classList.toggle('is-over-current', on);
    };

    // lay the selected pill and the resting hover pill out (again, after fonts or resizes)
    var pnLayout = function () {
      if (!pnSel) return;
      var padX = pnPad(pnCurrent);
      pnSel.style.left = (pnCurrent.offsetLeft - padX) + 'px';
      pnSel.style.width = (pnCurrent.offsetWidth + 2 * padX) + 'px';
      pnSel.style.top = pnCurrent.offsetTop + 'px';
      pnSel.style.height = pnCurrent.offsetHeight + 'px';
      pnPlace(pnTarget || pnCurrent, true);
    };

    if (pnSel) {
      pnOver(true);
      pnLayout();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(pnLayout);
      if (window.ResizeObserver) new ResizeObserver(pnLayout).observe(pageNav);
      else window.addEventListener('resize', pnLayout);
    }

    var pnOff = function () {
      pnOn = false;
      if (pnSel) {
        // glide back home and melt into the selected pill
        pnOver(true);
        pnPlace(pnCurrent, false);
      } else {
        pnPill.classList.remove('is-on');
      }
    };

    var pnTo = function (link) {
      if (!link) return;
      if (!pnOn) {
        if (!pnSel) {
          // no selected option: the pill just appears on the word the pointer is on
          pnPill.classList.remove('is-over-current');
          pnPlace(link, true);
          pnOn = true;
          pnPill.classList.add('is-on');
          void pnPill.offsetWidth;
        }
        pnOn = true;
      }
      if (pnSel) pnOver(link === pnCurrent);
      pnPlace(link, false);
    };

    var pnNearest = function (x) {
      var best = null, bestD = Infinity;
      pnLinks.forEach(function (a) {
        var r = a.getBoundingClientRect();
        var dist = x < r.left ? r.left - x : (x > r.right ? x - r.right : 0);
        if (dist < bestD) { bestD = dist; best = a; }
      });
      return best;
    };

    // clicking another page's word: the selected pill glides over to it (and the white hover pill
    // melts into orange there) while the page content fades out below; the header itself stays
    pageNav.addEventListener('click', function (e) {
      var link = e.target.closest ? e.target.closest('a[href]') : null;
      if (!link || link === pnCurrent || !pnSel || !pnCurrent) return;
      pnCurrent.classList.remove('is-current');
      pnCurrent.removeAttribute('aria-current');
      link.classList.add('is-current');
      link.setAttribute('aria-current', 'page');
      pnCurrent = link;
      pnTarget = link;
      pnSel.classList.add('is-gliding');
      pnLayout();
      pnOver(true);
    });

    pageNav.addEventListener('mouseenter', function (e) { pnTo(pnNearest(e.clientX)); });
    pageNav.addEventListener('mousemove', function (e) { pnTo(pnNearest(e.clientX)); });
    pageNav.addEventListener('mouseleave', pnOff);
    pageNav.addEventListener('focusin', function (e) {
      if (e.target.matches && e.target.matches(':focus-visible')) pnTo(e.target);
    });
    pageNav.addEventListener('focusout', function () {
      if (!pageNav.matches(':hover')) pnOff();
    });
  }

  /* ---------- fade transition between pages ---------- */

  /* warm up the next page: when the pointer (or a finger) reaches a link to another page of the site,
     ask the browser to fetch that page in the background, so it is ready by the time the old
     content has faded out */
  var prefetched = {};
  function prefetch(e) {
    var link = e.target.closest ? e.target.closest('a[href]') : null;
    if (!link) return;
    var href = link.getAttribute('href');
    if (!href || href.charAt(0) === '#' || /^(mailto:|tel:|https?:|\/\/)/.test(href)) return;
    if (prefetched[link.href]) return;
    prefetched[link.href] = true;
    var hint = document.createElement('link');
    hint.rel = 'prefetch';
    hint.href = link.href;
    document.head.appendChild(hint);
  }
  document.addEventListener('pointerover', prefetch, { passive: true });
  document.addEventListener('touchstart', prefetch, { passive: true });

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
    // a page change that ends on the home page has no persistent header to keep, so it fades whole
    if (/(^|\/)index\.html?$/.test(href.split(/[?#]/)[0])) document.body.classList.add('page-fade-all');
    document.body.classList.add('page-fade-out');
    // when the nav's pill is gliding to the new word, wait for it to arrive before leaving
    var gliding = !!document.querySelector('.nav-sel.is-gliding');
    setTimeout(function () {
      window.location.href = href;
    }, gliding ? 560 : 400);
  });

  /* Guard against the back/forward cache restoring a page mid-fade-out
     (class still attached from the click that navigated away from it),
     which would otherwise leave it stuck invisible. */
  window.addEventListener('pageshow', function (e) {
    if (e.persisted) {
      document.body.classList.remove('page-fade-out', 'page-fade-all');
    }
  });
})();
