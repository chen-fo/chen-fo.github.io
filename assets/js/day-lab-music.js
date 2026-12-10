(() => {
  'use strict';

  const playlistContainer = document.querySelector('[data-day-lab-playlists]');
  let activePlaylist = null;
  let activeTrack = null;
  let hoverTimer;
  let pointTimer;
  let pointed = null;

  function select(playlist, track = null) {
    clearTimeout(hoverTimer);
    if (playlist === activePlaylist && track === activeTrack) return;
    activeTrack?.removeAttribute('data-sprout-current');
    activePlaylist?.removeAttribute('data-sprout-current');
    activePlaylist = playlist;
    activeTrack = track;
    playlist?.setAttribute('data-sprout-current', '');
    track?.setAttribute('data-sprout-current', '');
    document.dispatchEvent(new CustomEvent('sprout:reading', {detail: {
      kind: track ? 'track' : playlist ? 'playlist' : 'page',
      playlistId: playlist?.dataset.playlistId, trackId: track?.dataset.trackId
    }}));
  }

  function highlight(track) {
    clearTimeout(pointTimer);
    pointed?.classList.remove('sprout-point');
    pointed = track;
    track.classList.add('sprout-point');
    pointTimer = setTimeout(() => track.classList.remove('sprout-point'), 2200);
  }

  function locate(id, focus = false) {
    const target = document.getElementById(id);
    const playlist = target?.closest('details[data-playlist-id]');
    if (!playlist || !(target === playlist || target.hasAttribute('data-track-id'))) return;
    playlist.open = true;
    const track = target === playlist ? null : target;
    select(playlist, track);
    if (track) highlight(track);
    if (focus) (track || playlist.querySelector('summary')).focus({preventScroll: true});
    target.scrollIntoView({block: 'nearest'});
  }

  function bindPlaylists() {
    const playlists = [...playlistContainer.querySelectorAll('details[data-playlist-id]')];
    for (const playlist of playlists) {
      playlist.addEventListener('toggle', () => {
        if (!playlist.isConnected) return;
        if (playlist.open && playlist !== activePlaylist) select(playlist);
        if (!playlist.open && playlist === activePlaylist) select(playlists.find(p => p.open) || null);
      });
      for (const track of playlist.querySelectorAll('[data-track-id]')) {
        track.addEventListener('pointerenter', event => {
          if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
          clearTimeout(hoverTimer);
          hoverTimer = setTimeout(() => { if (playlist.open) select(playlist, track); }, 240);
        });
        track.addEventListener('pointerleave', () => clearTimeout(hoverTimer));
        track.addEventListener('focusin', () => select(playlist, track));
        track.addEventListener('click', event => {
          select(playlist, track);
          if (event.target.closest('.track-ask')) document.dispatchEvent(new Event('sprout:ask'));
        });
      }
    }
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function label(container, english, chinese, englishUrl, chineseUrl) {
    for (const [language, text, target] of [
      ['en', english || chinese, englishUrl || chineseUrl],
      ['zh-CN', chinese || english, chineseUrl || englishUrl]
    ]) {
      const href = window.dayLabContentUrl(target);
      const node = element(href ? 'a' : 'span', '', text);
      node.lang = language;
      if (href) node.href = href;
      container.append(node);
    }
  }

  function createTrack(track) {
    const row = element('li');
    row.id = 'track-' + track.id;
    row.dataset.trackId = track.id;
    row.tabIndex = -1;
    const href = window.dayLabContentUrl(track.url);
    const song = element(href ? 'a' : 'span', '', track.title);
    if (href) song.href = href;
    row.append(song);
    if (track.artist || track.zh?.artist) {
      const singer = element('span', 'playlist-copy muted', ' · ');
      label(singer, track.artist, track.zh?.artist, track.artist_url, track.zh?.artist_url);
      row.append(singer);
    }
    if (document.getElementById('site-assistant')) {
      const ask = element('button', 'track-ask playlist-copy');
      ask.type = 'button';
      ask.hidden = true;
      label(ask, 'Ask Sprout', '问小芽');
      row.append(ask);
    }
    return row;
  }

  function createPlaylist({id, data}, open) {
    const playlist = element('details', 'playlist');
    playlist.id = 'playlist-' + id;
    playlist.dataset.playlistId = id;
    playlist.open = open;

    const heading = element('summary');
    const src = window.dayLabContentUrl(data.cover);
    if (src) {
      const cover = element('img', 'playlist-artwork');
      cover.src = src;
      cover.alt = data.coverAlt || '';
      cover.width = 112;
      cover.height = 112;
      cover.loading = 'lazy';
      heading.append(cover);
    } else {
      const placeholder = element('span', 'playlist-placeholder', '♪');
      placeholder.setAttribute('aria-hidden', 'true');
      heading.append(placeholder);
    }
    const title = element('strong', 'playlist-copy');
    label(title, data.title, data.zh?.title);
    const doodles = window.playlistDoodles?.render(data.doodles, {imageUrl: window.dayLabContentUrl}) ??
      element('span', 'playlist-doodles');
    doodles.setAttribute('aria-hidden', 'true');
    heading.append(title, doodles);

    const body = element('div', 'playlist-content');
    if (data.description || data.zh?.description) {
      const intro = element('p', 'playlist-copy playlist-intro');
      label(intro, data.description, data.zh?.description);
      body.append(intro);
    }
    const tracks = element('ol', 'music-tracks');
    for (const track of data.tracks || []) tracks.append(createTrack(track));
    body.append(tracks);
    playlist.append(heading, body);
    return playlist;
  }

  function replacePlaylists({items}) {
    const open = new Set([...playlistContainer.querySelectorAll('details[open]')].map(playlist => playlist.dataset.playlistId));
    const activePlaylistId = activePlaylist?.id;
    const activeTrackId = activeTrack?.id;
    const hadFocus = playlistContainer.contains(document.activeElement);
    const focusedControl = document.activeElement?.tagName;
    const records = items.filter(item => item.kind === 'playlist').sort((a, b) => (a.data.order ?? 0) - (b.data.order ?? 0));
    playlistContainer.replaceChildren(...records.map(item => createPlaylist(item, open.has(item.id))));
    playlistContainer.closest('section').hidden = records.length === 0;
    bindPlaylists();
    showAskButtons();

    const playlist = document.getElementById(activePlaylistId);
    const track = document.getElementById(activeTrackId);
    select(playlist, playlist?.contains(track) ? track : null);
    if (hadFocus) {
      const control = focusedControl === 'BUTTON' ? '.track-ask' : 'a';
      (track?.querySelector(control) || playlist?.querySelector('summary'))?.focus({preventScroll: true});
    }
    locate(location.hash.slice(1));
    document.dispatchEvent(new Event('day-lab:playlists'));
  }

  function showAskButtons() {
    if (document.querySelector('#site-assistant:not([hidden])')) {
      for (const button of document.querySelectorAll('.track-ask')) button.hidden = false;
    }
  }
  bindPlaylists();
  document.addEventListener('site-account:ready', showAskButtons);
  showAskButtons();
  document.addEventListener('sprout:point', ({detail}) => {
    if (detail.navigate) locate(detail.id, true);
    else {
      const track = document.getElementById(detail.id);
      if (track?.hasAttribute('data-track-id') && activePlaylist?.open && activePlaylist.contains(track)) highlight(track);
    }
  });
  window.addEventListener('hashchange', () => locate(location.hash.slice(1)));
  locate(location.hash.slice(1));
  window.dayLabPublishedContent?.then(content => {
    if (content) replacePlaylists(content);
  });
})();
