(() => {
  'use strict';

  // Background music for the Day Lab pages, played through Spotify's official
  // embed. The iframe is only created when the visitor asks for music, so the
  // page does not load a third-party player (or its cookies) on every visit.
  const root = document.querySelector('[data-day-lab-audio]');
  if (!root) return;

  const embed = root.dataset.audioEmbed;
  if (!embed) return;

  const storageKey = 'day-lab:music';
  const locale = window.dayLabLocale;
  const t = key => locale?.text(key) || key;
  const toggle = root.querySelector('[data-audio-toggle]');
  const label = root.querySelector('[data-audio-label]');
  const stage = root.querySelector('[data-audio-stage]');

  let remembered = null;
  try {
    remembered = JSON.parse(window.localStorage.getItem(storageKey) || 'null');
  } catch { /* The control still works without storage. */ }

  let playing = false;
  let frame = null;

  function save() {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({playing}));
    } catch { /* The choice lasts for this page. */ }
  }

  function draw() {
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(playing));
      toggle.setAttribute('aria-label', t(playing ? 'Hide the music player' : 'Play background music'));
    }
    if (label) label.textContent = playing ? t('Now playing') : t('Background music');
    root.dataset.playing = String(playing);
  }

  function open() {
    if (playing) return;
    if (!frame) {
      frame = document.createElement('iframe');
      frame.src = embed;
      frame.title = t('Background music');
      frame.loading = 'lazy';
      frame.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
      frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      frame.className = 'day-lab-audio-frame';
    }
    stage.replaceChildren(frame);
    stage.hidden = false;
    playing = true;
    draw();
    save();
  }

  function close() {
    if (!playing) return;
    // Removing the frame is what actually stops playback.
    stage.replaceChildren();
    stage.hidden = true;
    playing = false;
    draw();
    save();
  }

  toggle?.addEventListener('click', () => {
    if (playing) close();
    else open();
  });

  const closeButton = root.querySelector('[data-audio-close]');
  closeButton?.addEventListener('click', close);

  stage.hidden = true;

  // A visitor who hid the player on a previous page keeps it hidden.
  if (remembered?.playing === true) open();
  else draw();

  document.addEventListener('day-lab:language', () => {
    if (frame) frame.title = t('Background music');
    draw();
  });
})();
