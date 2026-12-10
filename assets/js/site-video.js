(() => {
  'use strict';

  const youtubeHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
  const youtubeEmbedHosts = new Set(['youtube-nocookie.com', 'www.youtube-nocookie.com']);
  const bilibiliHosts = new Set(['bilibili.com', 'www.bilibili.com', 'm.bilibili.com']);
  const youtubeId = /^[A-Za-z0-9_-]{11}$/;
  const bilibiliId = /^BV[A-Za-z0-9]{10}$/;
  const bilibiliAid = /^[1-9][0-9]{0,19}$/;

  function youtube(url) {
    let id;
    if (url.hostname === 'youtu.be') {
      id = url.pathname.match(/^\/([^/]+)\/?$/)?.[1];
    } else if (youtubeHosts.has(url.hostname) && /^\/watch\/?$/.test(url.pathname)) {
      id = url.searchParams.get('v');
    } else if (youtubeHosts.has(url.hostname)) {
      id = url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)\/?$/)?.[1];
    } else if (youtubeEmbedHosts.has(url.hostname)) {
      id = url.pathname.match(/^\/embed\/([^/]+)\/?$/)?.[1];
    }
    if (!youtubeId.test(id || '')) return null;
    return {
      platform: 'YouTube',
      watch: 'https://www.youtube.com/watch?v=' + id,
      embed: 'https://www.youtube-nocookie.com/embed/' + id
    };
  }

  function bilibili(url) {
    let bvid;
    let aid;
    if (bilibiliHosts.has(url.hostname)) {
      const id = url.pathname.match(/^\/video\/([^/]+)\/?$/)?.[1] || '';
      if (bilibiliId.test(id)) bvid = id;
      if (id.startsWith('av') && bilibiliAid.test(id.slice(2))) aid = id.slice(2);
    } else if (url.hostname === 'player.bilibili.com' && url.pathname === '/player.html') {
      bvid = url.searchParams.get('bvid');
      aid = url.searchParams.get('aid');
    }
    const embed = new URL('https://player.bilibili.com/player.html');
    let id;
    if (bilibiliId.test(bvid || '')) {
      id = bvid;
      embed.searchParams.set('bvid', bvid);
    } else if (bilibiliAid.test(aid || '')) {
      id = 'av' + aid;
      embed.searchParams.set('aid', aid);
    } else {
      return null;
    }
    embed.searchParams.set('autoplay', '0');
    const watch = new URL('/video/' + id + '/', 'https://www.bilibili.com');
    const part = url.searchParams.get('p');
    if (/^[1-9][0-9]{0,4}$/.test(part || '')) {
      watch.searchParams.set('p', part);
      embed.searchParams.set('p', part);
    }
    return {platform: 'Bilibili', watch: watch.href, embed: embed.href};
  }

  function parse(input) {
    if (typeof input !== 'string') return null;
    const value = input.trim();
    if (!/^https:\/\/[^\s\\]+$/i.test(value)) return null;
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
      return youtube(url) || bilibili(url);
    } catch {
      return null;
    }
  }

  function render(block, {language = document.documentElement.lang} = {}) {
    const video = parse(block.url);
    if (!video) return null;
    const zh = language.toLowerCase().startsWith('zh');
    const platform = zh && video.platform === 'Bilibili' ? 'B 站' : video.platform;
    const playback = zh ? '加载 ' + platform + ' 播放器' : 'Load ' + platform + ' player';
    const title = block.alt || block.text || video.platform;
    const figure = document.createElement('figure');
    figure.className = 'site-video';
    const frame = document.createElement('div');
    frame.className = 'site-video-frame';
    const load = document.createElement('button');
    load.type = 'button';
    load.className = 'site-video-load';
    load.textContent = playback;
    if (block.alt || block.text) load.setAttribute('aria-label', playback + ' · ' + title);
    load.addEventListener('click', () => {
      const player = document.createElement('iframe');
      player.src = video.embed;
      player.title = title;
      player.referrerPolicy = 'strict-origin-when-cross-origin';
      player.allow = 'fullscreen; picture-in-picture; encrypted-media';
      player.allowFullscreen = true;
      frame.replaceChildren(player);
      player.focus();
    });
    frame.append(load);
    figure.append(frame);
    if (block.text) {
      const caption = document.createElement('figcaption');
      caption.textContent = block.text;
      figure.append(caption);
    }
    const original = document.createElement('a');
    original.className = 'site-video-source';
    original.href = video.watch;
    original.target = '_blank';
    original.rel = 'noopener';
    original.textContent = zh ? '在 ' + platform + ' 观看' : 'Watch on ' + platform;
    figure.append(original);
    return figure;
  }

  const siteVideo = Object.freeze({parse, render});
  if (typeof module === 'object' && module.exports) module.exports = siteVideo;
  else window.siteVideo = siteVideo;
})();
