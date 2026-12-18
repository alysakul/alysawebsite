/* Projects page: on a card the pointer is over, the logo square leans toward the pointer, as if the
   pointer were a magnet. The edge nearest the pointer comes forward, the far edge goes back, and the
   square drifts a little toward the pointer too. It eases back flat when the pointer leaves.

   The motion itself is plain CSS (see .project-card__thumb img in css/style.css, which reads the
   --tilt-x, --tilt-y, --pull-x and --pull-y variables this file sets on the card), so the transition
   smoothing lives there. Only for devices with a real hover pointer, and not with reduced motion. */
(function () {
  'use strict';

  if (!window.matchMedia) return;
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  var MAX_TILT = 14;   // degrees, when the pointer is at the far edge of the card
  var MAX_PULL = 4;    // percent of the logo's own size the square drifts toward the pointer

  function clamp(n) { return Math.max(-1, Math.min(1, n)); }

  Array.prototype.forEach.call(document.querySelectorAll('.project-card'), function (card) {
    var thumb = card.querySelector('.project-card__thumb--framed');
    if (!thumb || !thumb.querySelector('img')) return;

    function reset() {
      card.style.removeProperty('--tilt-x');
      card.style.removeProperty('--tilt-y');
      card.style.removeProperty('--pull-x');
      card.style.removeProperty('--pull-y');
    }

    card.addEventListener('pointermove', function (e) {
      // measured from the (never transformed) panel's centre, in units of half the card's size
      var t = thumb.getBoundingClientRect();
      var c = card.getBoundingClientRect();
      var nx = clamp((e.clientX - (t.left + t.width / 2)) / (c.width / 2));
      var ny = clamp((e.clientY - (t.top + t.height / 2)) / (c.height / 2));
      // CSS rotates positive Y / negative X toward "away", so both are flipped to bring the near edge forward
      card.style.setProperty('--tilt-y', (-nx * MAX_TILT).toFixed(2) + 'deg');
      card.style.setProperty('--tilt-x', (ny * MAX_TILT).toFixed(2) + 'deg');
      card.style.setProperty('--pull-x', (nx * MAX_PULL).toFixed(2) + '%');
      card.style.setProperty('--pull-y', (ny * MAX_PULL).toFixed(2) + '%');
    });

    card.addEventListener('pointerleave', reset);
  });
})();
