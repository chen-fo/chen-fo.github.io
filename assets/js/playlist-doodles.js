(() => {
  'use strict';

  const slots = [
    {id: 'upper-left', name: 'Upper left', nameZh: '左上'},
    {id: 'upper-middle', name: 'Upper middle', nameZh: '中上'},
    {id: 'upper-right', name: 'Upper right', nameZh: '右上'},
    {id: 'lower-left', name: 'Lower left', nameZh: '左下'},
    {id: 'lower-right', name: 'Lower right', nameZh: '右下'}
  ];

  const icons = [
    ['headphones', 'Headphones', '耳机', '🎧'],
    ['note', 'Music notes', '音符', '🎶'],
    ['record', 'Vinyl record', '黑胶唱片', '💿'],
    ['radio', 'Radio', '收音机', '📻'],
    ['piano', 'Piano', '钢琴', '🎹'],
    ['film', 'Film strip', '胶片', '🎞️'],
    ['star', 'Star', '星星', '✦'],
    ['moon', 'Moon', '月亮', '🌙'],
    ['cloud', 'Cloud', '云朵', '☁️'],
    ['planet', 'Ringed planet', '带环行星', '🪐'],
    ['comet', 'Comet', '彗星', '☄️'],
    ['leaf', 'Sprig', '绿叶', '🌿'],
    ['daisy', 'Flower', '小花', '🌼'],
    ['mushroom', 'Mushroom', '蘑菇', '🍄'],
    ['cat', 'Cat', '猫咪', '🐈'],
    ['books', 'Books', '书本', '📚'],
    ['flask', 'Experiment', '实验', '🧪'],
    ['coffee', 'Coffee', '咖啡', '☕'],
    ['matcha', 'Matcha', '抹茶', '🍵'],
    ['cherry', 'Cherries', '樱桃', '🍒'],
    ['lantern', 'Lantern', '灯笼', '🏮'],
    ['train', 'Metro', '地铁', '🚇'],
    ['dragon', 'Dragon', '小龙', '🐉']
  ].map(([id, name, nameZh, emoji]) => ({id: 'catalog-' + id, name, nameZh, emoji}));
  icons.push({
    id: 'catalog-tongji', name: 'Tongji University emblem', nameZh: '同济大学校徽',
    url: '/assets/img/playlists/tongji-emblem.png'
  });

  function safeImageUrl(value) {
    try {
      const url = new URL(value, location.href);
      if (url.protocol === 'https:' || url.protocol === 'blob:' ||
          (url.protocol === 'http:' && url.origin === location.origin)) return url.href;
    } catch { /* Ignore malformed image URLs. */ }
    return '';
  }

  function render(doodles, {imageUrl = value => value} = {}) {
    const stage = document.createElement('span');
    stage.className = 'playlist-doodles';
    stage.setAttribute('aria-hidden', 'true');
    if (!doodles || typeof doodles !== 'object') return stage;

    stage.classList.add('playlist-doodles--custom');
    for (const {id} of slots) {
      const icon = doodles[id];
      if (!icon) continue;
      const sticker = document.createElement('span');
      sticker.className = 'playlist-doodle-sticker';
      sticker.dataset.slot = id;
      if (typeof icon.emoji === 'string' && icon.emoji) {
        const symbol = document.createElement('span');
        symbol.className = 'playlist-doodle-symbol';
        symbol.textContent = icon.emoji;
        sticker.append(symbol);
      } else if (typeof icon.url === 'string' && icon.url) {
        const resolved = imageUrl(icon.url);
        const src = resolved && safeImageUrl(resolved);
        if (!src) continue;
        const image = document.createElement('img');
        image.src = src;
        image.alt = '';
        image.loading = 'lazy';
        image.decoding = 'async';
        sticker.append(image);
      } else continue;
      stage.append(sticker);
    }
    return stage;
  }

  window.playlistDoodles = {slots, icons, render};
})();
