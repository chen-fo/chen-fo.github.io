(() => {
  'use strict';

  // Background music for the Day Lab pages, played through YouTube's
  // privacy-enhanced embed. Only the audio is used: the video frame is clipped to
  // the player's own control strip, so the transport controls stay reachable while
  // the picture is hidden. The player is created on the first click, and the
  // position is remembered across Day Lab pages so the track carries on instead of
  // restarting.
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
  // The point the track should resume from, carried between pages.
  let resumeAt = Number.isFinite(remembered?.at) ? remembered.at : 0;
  let clock = null;

  function save(extra = {}) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({
        visible, playing, at: resumeAt, ...extra
      }));
    } catch { /* The choice lasts for this page. */ }
  }

  // Track the position locally so a page change can resume close to where it left
  // off, even though the player itself is torn down with the page.
  function startClock() {
    stopClock();
    const startedAt = Date.now();
    const from = player && ready ? player.getCurrentTime() : resumeAt;
    clock = setInterval(() => {
      resumeAt = from + (Date.now() - startedAt) / 1000;
      save();
    }, 1000);
  }

  function stopClock() {
    if (clock) clearInterval(clock);
    clock = null;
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
          controls: 1,
          disablekb: 1,
          origin: location.origin
        },
        events: {
          onReady: () => {
            ready = true;
            if (resumeAt > 1) player.seekTo(resumeAt, true);
            resolve();
          },
          onStateChange: event => {
            if (event.data === YT.PlayerState.PLAYING) {
              playing = true;
              startClock();
            } else if (event.data === YT.PlayerState.PAUSED) {
              playing = false;
              resumeAt = player?.getCurrentTime?.() ?? resumeAt;
              stopClock();
            } else if (event.data === YT.PlayerState.ENDED) {
              playing = false;
              resumeAt = 0;
              stopClock();
            }
            save();
            draw();
          }
        }
      });
    });
  }

  // A plain iframe, used only if the API cannot load, so the music still plays.
  function mountFallback() {
    const src = new URL('https://www.youtube-nocookie.com/embed/' + videoId);
    src.searchParams.set('autoplay', '1');
    src.searchParams.set('start', String(Math.floor(resumeAt)));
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
    playing = true;
    startClock();
    save();
    draw();
  }

  function hide() {
    visible = false;
    if (player && ready) {
      resumeAt = player.getCurrentTime?.() ?? resumeAt;
      player.pauseVideo();
    }
    stopClock();
    stage.hidden = true;
    playing = false;
    save();
    draw();
  }

  function play() {
    if (player && ready) player.playVideo();
    playing = true;
    startClock();
    save();
    draw();
  }

  function pause() {
    if (player && ready) {
      resumeAt = player.getCurrentTime?.() ?? resumeAt;
      player.pauseVideo();
    }
    stopClock();
    playing = false;
    save();
    draw();
  }

  toggle?.addEventListener('click', () => {
    if (!visible) show();
    else if (playing) pause();
    else play();
  });
  close?.addEventListener('click', hide);

  // Leaving the page pauses the local player but keeps the position, so the next
  // Day Lab page can pick the track up where it stopped.
  window.addEventListener('pagehide', () => {
    if (player && ready && playing) {
      resumeAt = player.getCurrentTime?.() ?? resumeAt;
      save();
    }
  });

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
