/* Fade every image in once it has finished loading, so pictures never pop or paint in piece by
   piece after the page is already showing.

   It is loaded in each page's <head>, before the images exist. As the browser reads the page, it
   marks every <img> that is not already loaded with .img-wait (invisible, but still taking up its
   space), and when the picture has loaded and been decoded it swaps that for .img-in, which plays a
   short fade (see css/style.css). Images that are already in the cache just appear with the page.

   It never leaves a picture hidden by mistake: errors and a timeout reveal it too, and if this
   file doesn't run at all the images simply show as normal. With "reduce motion" switched on they
   appear without the fade.

   An <img data-own-fade> is held back the same way but is revealed by its own script (the About
   photo is drawn on a canvas by js/halftone-shimmer.js, which calls window.revealImage when it
   falls back to the plain picture). */
(function () {
  'use strict';

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var held = [];

  function reveal(img) {
    if (!img || !img.classList || !img.classList.contains('img-wait')) return;
    var go = function () {
      img.classList.remove('img-wait');
      if (reduce) return;
      img.classList.add('img-in');
      img.addEventListener('animationend', function done(e) {
        // only the fade ends it (a picture can carry other animations too, e.g. a pop-in)
        if (e.animationName !== 'img-fade-in') return;
        img.removeEventListener('animationend', done);
        img.classList.remove('img-in');
      });
    };
    // decode first, so a big picture doesn't stutter during its fade
    if (img.decode && img.complete && img.naturalWidth) img.decode().then(go, go);
    else go();
  }

  function hold(img) {
    if (img.classList.contains('img-wait')) return;
    // already loaded (or failed): it simply shows with the page, except a picture with its own fade,
    // which has to stay hidden until its script reveals it (else it flashes before being replaced)
    if (img.complete && !img.hasAttribute('data-own-fade')) return;
    img.classList.add('img-wait');
    held.push(img);
  }

  // the parser creates the <img> elements one by one: catch each before it can be painted
  if (window.MutationObserver) {
    new MutationObserver(function (records) {
      records.forEach(function (r) {
        Array.prototype.forEach.call(r.addedNodes, function (n) {
          if (n.nodeType !== 1) return;
          if (n.tagName === 'IMG') hold(n);
          else if (n.querySelectorAll) Array.prototype.forEach.call(n.querySelectorAll('img'), hold);
        });
      });
    }).observe(document.documentElement, { childList: true, subtree: true });
  }

  // load / error don't bubble, but they can be caught on the way down
  function onDone(e) {
    var t = e.target;
    if (t && t.tagName === 'IMG' && !t.hasAttribute('data-own-fade')) reveal(t);
  }
  document.addEventListener('load', onDone, true);
  document.addEventListener('error', onDone, true);

  // belt and braces: anything that finished without us hearing about it, and anything still
  // hidden after a long wait, is shown
  document.addEventListener('DOMContentLoaded', function () {
    Array.prototype.forEach.call(document.querySelectorAll('img.img-wait'), function (img) {
      if (img.complete && !img.hasAttribute('data-own-fade')) reveal(img);
    });
  });
  window.setTimeout(function () { held.forEach(reveal); }, 8000);

  window.revealImage = reveal;
})();
