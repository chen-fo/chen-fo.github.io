(() => {
  'use strict';
  const sprout = document.getElementById('site-assistant');
  if (!sprout) return;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const music = sprout.dataset.sproutScene === 'music';

  function showSleeve(playlist) {
    const image = playlist?.querySelector('.playlist-artwork');
    if (image?.src) {
      sprout.style.setProperty('--sprout-sleeve', 'url(' + JSON.stringify(image.src) + ')');
    } else {
      sprout.style.removeProperty('--sprout-sleeve');
    }
  }

  if (music) {
    const playlist = document.querySelector('details.playlist[open][data-sprout-current]') || document.querySelector('details.playlist[open]');
    if (playlist) {
      sprout.dataset.reading = playlist.querySelector('[data-track-id][data-sprout-current]') ? 'track' : 'playlist';
      showSleeve(playlist);
    }
  }

  document.addEventListener('sprout:reading', event => {
    const {kind, playlistId} = event.detail || {};
    if (!['page', 'playlist', 'track', 'recipe'].includes(kind)) return;
    sprout.dataset.reading = kind;
    if (music) showSleeve(playlistId ? document.getElementById('playlist-' + playlistId) : null);
    if (reducedMotion.matches || kind === 'page') return;

    const figure = sprout.querySelector('.site-assistant-launch:not([hidden]) .sprout-figure, .site-assistant-panel:not([hidden]) .sprout-figure');
    const moving = kind === 'track' ? figure : figure?.querySelector('.sprout-prop');
    if (!moving?.animate) return;
    const gesture = kind === 'playlist' ? {transform: 'perspective(80px) rotateY(-55deg) rotate(7deg)'}
      : kind === 'recipe' ? {translate: '0 -4px', rotate: '-12deg'}
      : {translate: '0 2px', rotate: '6deg'};
    moving.animate([{}, gesture, {}], {duration: 480, easing: 'ease-in-out'});
  });
})();
