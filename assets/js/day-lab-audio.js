(() => {
  'use strict';

  // Background music for the Day Lab pages. The track plays through YouTube's
  // privacy-enhanced embed, which plays in full without a sign-in. The iframe is
  // only created when a visitor asks for music, so no third-party player or cookie
  // loads on a normal page view, and removing it is what stops playback.
  const root = document.querySelector('[data-day-lab-audio]');
  if (!root) return;

  const videoId = root.dataset.audioVideo;
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId || '')) return;

  const storageKey = 'day-lab:music';
  const locale = window.dayLabLocale;
  const t = key => locale?.text(key) || key;
  const toggle = root.querySelector('[data-audio-toggle]');
  const label = root.querySelector('[data-audio-label]');
  const stage = root.querySelector('[data-audio-stage]');
  const close = root.querySelector('[data-audio-close]');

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
    if (close) close.setAttribute('aria-label', t('Close the music player'));
    root.dataset.playing = String(playing);
  }

  function build() {
    // A fresh element each time, so reopening always starts the track cleanly.
    const player = document.createElement('iframe');
    const src = new URL('https://www.youtube-nocookie.com/embed/' + videoId);
    src.searchParams.set('autoplay', '1');
    src.searchParams.set('rel', '0');
    src.searchParams.set('modestbranding', '1');
    src.searchParams.set('playsinline', '1');
    player.src = src.href;
    player.title = t('Background music');
    player.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
    player.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    player.setAttribute('allowfullscreen', '');
    player.className = 'day-lab-audio-frame';
    return player;
  }

  function open() {
    if (playing) return;
    frame = build();
    stage.replaceChildren(frame);
    stage.hidden = false;
    playing = true;
    draw();
    save();
  }

  function stop() {
    if (!playing) return;
    // Removing the iframe is what actually stops the audio.
    stage.replaceChildren();
    stage.hidden = true;
    frame = null;
    playing = false;
    draw();
    save();
  }

  toggle?.addEventListener('click', () => {
    if (playing) stop();
    else open();
  });
  close?.addEventListener('click', stop);

  stage.hidden = true;

  // A visitor who opened the player on an earlier page keeps it open here.
  if (remembered?.playing === true) open();
  else draw();

  document.addEventListener('day-lab:language', () => {
    if (frame) frame.title = t('Background music');
    draw();
  });
})();
