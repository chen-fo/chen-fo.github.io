(() => {
  'use strict';

  // Background music for the Day Lab pages. The track plays through YouTube's
  // privacy-enhanced embed, which plays in full without a sign-in. The player is
  // created on the first click, so no third-party script or cookie loads on a
  // normal page view. The disc and the video stay in sync both ways: our control
  // drives play/pause, and pausing inside YouTube's own controls updates ours.
  const root = document.querySelector('[data-day-lab-audio]');
  if (!root) return;

  const videoId = root.dataset.audioVideo;
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId || '')) return;

  const storageKey = 'day-lab:music';
  const apiUrl = 'https://www.youtube.com/iframe_api';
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

  let player = null;
  let ready = false;
  let visible = false;
  let playing = false;
  let apiPromise = null;

  function save() {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({visible, playing}));
    } catch { /* The choice lasts for this page. */ }
  }

  function draw() {
    const active = visible && playing;
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(active));
      toggle.setAttribute('aria-label', t(active ? 'Pause background music' : 'Play background music'));
    }
    if (label) label.textContent = active ? t('Now playing') : t('Background music');
    if (close) close.setAttribute('aria-label', t('Close the music player'));
    root.dataset.playing = String(active);
  }

  // Loads the IFrame API once and resolves when it is ready to accept players.
  function loadApi() {
    if (apiPromise) return apiPromise;
    apiPromise = new Promise((resolve, reject) => {
      if (window.YT?.Player) {
        resolve(window.YT);
        return;
      }
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (typeof previous === 'function') previous();
        resolve(window.YT);
      };
      const script = document.createElement('script');
      script.src = apiUrl;
      script.async = true;
      script.addEventListener('error', () => reject(new Error('api failed')));
      document.head.append(script);
    });
    return apiPromise;
  }

  function mount(YT) {
    return new Promise(resolve => {
      const host = document.createElement('div');
      host.className = 'day-lab-audio-frame';
      stage.replaceChildren(host);
      stage.hidden = false;
      player = new YT.Player(host, {
        videoId,
        host: 'https://www.youtube-nocookie.com',
        playerVars: {
          autoplay: 0,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          origin: location.origin
        },
        events: {
          onReady: () => {
            ready = true;
            resolve();
          },
          // Keep our control honest when playback changes from inside the video.
          onStateChange: event => {
            if (event.data === YT.PlayerState.PLAYING) {
              playing = true;
              save();
              draw();
            } else if (event.data === YT.PlayerState.PAUSED || event.data === YT.PlayerState.ENDED) {
              playing = false;
              save();
              draw();
            }
          }
        }
      });
    });
  }

  // A plain iframe, used only if the API cannot load, so the music still plays.
  function mountFallback() {
    const src = new URL('https://www.youtube-nocookie.com/embed/' + videoId);
    src.searchParams.set('autoplay', '1');
    src.searchParams.set('rel', '0');
    src.searchParams.set('modestbranding', '1');
    src.searchParams.set('playsinline', '1');
    const frame = document.createElement('iframe');
    frame.src = src.href;
    frame.title = t('Background music');
    frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
    frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    frame.setAttribute('allowfullscreen', '');
    frame.className = 'day-lab-audio-frame';
    stage.replaceChildren(frame);
    stage.hidden = false;
    playing = true;
  }

  async function show() {
    if (visible) return;
    visible = true;
    draw();
    if (!player && !stage.firstElementChild) {
      try {
        await mount(await loadApi());
      } catch {
        mountFallback();
        save();
        draw();
        return;
      }
    }
    if (player && ready) player.playVideo();
    else if (!player) playing = true;
    playing = true;
    save();
    draw();
  }

  function hide() {
    visible = false;
    if (player && ready) player.pauseVideo();
    stage.hidden = true;
    playing = false;
    save();
    draw();
  }

  function play() {
    if (player && ready) player.playVideo();
    playing = true;
    save();
    draw();
  }

  function pause() {
    if (player && ready) player.pauseVideo();
    playing = false;
    save();
    draw();
  }

  toggle?.addEventListener('click', () => {
    if (!visible) {
      show();
    } else if (playing) {
      pause();
    } else {
      play();
    }
  });
  close?.addEventListener('click', hide);

  stage.hidden = true;
  draw();

  // Reopen for a visitor who left the player open on an earlier page.
  if (remembered?.visible === true) show();

  document.addEventListener('day-lab:language', () => {
    const frame = stage.querySelector('iframe');
    if (frame) frame.title = t('Background music');
    draw();
  });
})();
