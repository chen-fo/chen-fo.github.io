(() => {
  'use strict';

  const playlists = [...document.querySelectorAll('details[data-playlist-id]')];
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

  for (const playlist of playlists) {
    playlist.addEventListener('toggle', () => {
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

  function showAskButtons() {
    if (document.querySelector('#site-assistant:not([hidden])')) {
      for (const button of document.querySelectorAll('.track-ask')) button.hidden = false;
    }
  }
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
})();
