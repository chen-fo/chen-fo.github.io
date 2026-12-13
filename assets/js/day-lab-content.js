(() => {
  'use strict';

  const navigation = document.querySelector('[data-day-lab-nav]');
  const endpoint = navigation?.dataset.contentApi;
  const posts = document.querySelector('[data-day-lab-posts]');
  const empty = document.querySelector('[data-day-lab-empty]');
  const customTitle = document.getElementById('day-lab-section-title');
  const idPattern = /^[a-z0-9][a-z0-9_-]{0,99}$/i;
  const requestedSection = new URLSearchParams(location.search).get('id');
  const currentSection = customTitle ? requestedSection : navigation?.querySelector('[aria-current="page"]')?.dataset.sectionId;
  const contentSection = posts?.dataset.dayLabPosts || currentSection;
  const dateFormat = {timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric'};
  const postDateFormats = {
    en: new Intl.DateTimeFormat('en', dateFormat),
    'zh-CN': new Intl.DateTimeFormat('zh-CN', dateFormat)
  };
  const datetimeFormat = new Intl.DateTimeFormat('en', {...dateFormat, month: '2-digit', day: '2-digit'});
  const defaults = new Map(Array.from(navigation?.querySelectorAll('[data-section-id]') || [], (link, index) =>
    [link.dataset.sectionId, {title: link.dataset.sectionTitle, href: link.href, order: index + 1, builtin: true}]));
  let published;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function url(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      const base = value.startsWith('/day-lab/image/') && endpoint ? endpoint : location.href;
      const candidate = new URL(value, base);
      if (candidate.protocol === 'https:' || candidate.origin === location.origin && candidate.protocol === 'http:') {
        return candidate.href;
      }
    } catch { /* Malformed URL */ }
    return '';
  }

  async function load(section) {
    if (!endpoint || !idPattern.test(section || '')) return null;
    const request = new URL('/day-lab/content', endpoint);
    request.searchParams.set('section', section);
    for (const timeout of [7000, 14000]) {
      const connection = new AbortController();
      const timer = setTimeout(() => connection.abort(), timeout);
      try {
        const response = await fetch(request, {
          cache: 'no-store', signal: connection.signal
        });
        if (!response.ok) {
          if (response.status < 500 && response.status !== 408 && response.status !== 429) return null;
          continue;
        }
        const body = await response.json();
        if (Array.isArray(body?.items)) {
          return {items: body.items.filter(item => idPattern.test(item?.id || '') && typeof item.data === 'object' && item.data)};
        }
      } catch {
        // A timeout or incomplete response may recover on the second connection.
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  }

  window.dayLabContentUrl = url;
  window.dayLabPublishedContent = load(contentSection);

  function bilingual(node, english, chinese) {
    const en = element('span', '', english);
    const zh = element('span', '', chinese);
    en.lang = 'en';
    zh.lang = 'zh-CN';
    node.replaceChildren(en, zh);
  }

  let feedback;
  let feedbackText;
  if (posts && endpoint && idPattern.test(contentSection || '')) {
    feedback = element('div', 'section-empty');
    feedbackText = element('p', 'day-lab-bilingual');
    feedbackText.setAttribute('role', 'status');
    bilingual(feedbackText, 'Loading content…', '正在加载内容…');
    feedback.append(feedbackText);
    posts.before(feedback);
  }

  function showLoadFailure() {
    if (!feedback) {
      if (customTitle) document.querySelector('[data-day-lab-missing]').hidden = false;
      return;
    }
    bilingual(feedbackText, 'Content could not load. Please try again.', '内容暂时未能加载，请重试。');
    const retry = element('button', 'btn day-lab-bilingual');
    retry.type = 'button';
    bilingual(retry, 'Reload', '重新加载');
    retry.addEventListener('click', () => location.reload());
    feedback.append(retry);
  }

  function title(data, fallback = '') {
    return window.dayLabLocale?.language === 'zh-CN'
      ? data.titleZh || data.title || fallback
      : data.title || data.titleZh || fallback;
  }

  function customHref(id) {
    const target = new URL(navigation.dataset.customSection, location.href);
    target.searchParams.set('id', id);
    return target.href;
  }

  function sections() {
    const available = new Map(defaults);
    for (const {id, data} of published.items.filter(item => item.kind === 'section')) {
      const builtin = defaults.get(id);
      available.set(id, {
        title: data.title || builtin?.title,
        titleZh: data.titleZh,
        order: data.order ?? builtin?.order ?? 1000,
        href: builtin?.href || customHref(id)
      });
    }
    return available;
  }

  function syncEmpty() {
    if (!empty || customTitle?.hidden) return;
    empty.hidden = Boolean(posts?.firstElementChild || document.querySelector('[data-day-lab-playlists] .playlist'));
  }

  function sectionTitle(section, id) {
    if (section.builtin) return window.dayLabLocale?.text(section.title) || section.title;
    return title(section, id);
  }

  function fillNavigation(available) {
    const links = [...available].sort((a, b) => a[1].order - b[1].order).map(([id, section]) => {
      const link = element('a', '', sectionTitle(section, id));
      link.href = section.href;
      if (id === currentSection) link.setAttribute('aria-current', 'page');
      return link;
    });
    navigation.replaceChildren(...links);
  }

  function image(src, alt, className) {
    const source = url(src);
    if (!source) return null;
    const picture = element('img', className);
    picture.src = source;
    picture.alt = alt || '';
    picture.loading = 'lazy';
    picture.decoding = 'async';
    return picture;
  }

  function figure(src, alt, caption) {
    const picture = image(src, alt);
    if (!picture) return null;
    const frame = element('figure', 'day-lab-figure');
    frame.append(picture);
    if (caption) frame.append(element('figcaption', 'muted', caption));
    return frame;
  }

  // The shared gallery under a post body. The grid follows the picture count the
  // way a photo feed does: one wide, two side by side, then rows of three up to
  // nine. Captions sit under the grid in the order the pictures appear.
  function gallery(entries) {
    const pictures = (entries || []).filter(entry => url(entry.url));
    if (!pictures.length) return null;
    const block = element('div', 'day-lab-gallery');
    block.dataset.count = String(Math.min(pictures.length, 9));
    const grid = element('div', 'day-lab-gallery-grid');
    const captions = [];
    for (const entry of pictures.slice(0, 9)) {
      const picture = image(entry.url);
      picture.alt = entry.alt || '';
      grid.append(picture);
      if (entry.text) captions.push(entry.text);
    }
    block.append(grid);
    if (captions.length) {
      const list = element('div', 'day-lab-gallery-captions');
      for (const caption of captions) list.append(element('p', 'muted', caption));
      block.append(list);
    }
    return block;
  }

  function renderBlock(block) {
    if (block.type === 'heading') return element('h3', '', block.text);
    if (block.type === 'text') return element('p', 'day-lab-post-text', block.text);
    if (block.type === 'image') return figure(block.url, block.alt, block.text);
    if (block.type === 'video') {
      return window.siteVideo?.render(block, {language: window.dayLabLocale?.language}) || null;
    }
    if (block.type === 'link') {
      const href = url(block.url);
      if (!href) return null;
      const link = element('a', '', block.text || href);
      link.href = href;
      const line = element('p');
      line.append(link);
      return line;
    }
    return null;
  }

  function postDate(updatedAt) {
    if (!Number.isSafeInteger(updatedAt) || updatedAt <= 0 || !Number.isFinite(new Date(updatedAt).getTime())) return null;
    const chinese = window.dayLabLocale?.language === 'zh-CN';
    const locale = chinese ? 'zh-CN' : 'en';
    const date = postDateFormats[locale].format(updatedAt);
    const time = element('time', 'day-lab-post-date', chinese ? '更新于 ' + date : 'Updated ' + date);
    const parts = Object.fromEntries(datetimeFormat.formatToParts(updatedAt).map(part => [part.type, part.value]));
    time.dateTime = [parts.year, parts.month, parts.day].join('-');
    return time;
  }

  function renderPost({id, data, updatedAt}, open) {
    const article = element('details', 'card day-lab-post');
    article.id = 'post-' + id;
    article.open = open;
    const header = element('summary');
    const cover = image(data.cover, data.coverAlt, 'day-lab-post-cover');
    if (cover) header.append(cover);
    const name = element('span', 'day-lab-post-title', title(data, id));
    const date = posts.dataset.dayLabPosts === 'places' ? postDate(updatedAt) : null;
    if (date) {
      const caption = element('span', 'day-lab-post-caption');
      caption.append(name, date);
      header.append(caption);
    } else {
      header.append(name);
    }
    article.append(header);

    const primary = window.dayLabLocale?.language === 'zh-CN' ? data.blocksZh : data.blocks;
    const alternate = window.dayLabLocale?.language === 'zh-CN' ? data.blocks : data.blocksZh;
    const content = element('div', 'day-lab-post-body');
    for (const block of primary?.length ? primary : alternate || []) {
      const node = renderBlock(block);
      if (node) content.append(node);
    }
    article.append(content);
    // The gallery is shared by both languages and always sits below the body.
    const pictures = gallery(data.images);
    if (pictures) article.append(pictures);
    const engagement = window.dayLabEngagement && posts.dataset.dayLabPosts
      ? window.dayLabEngagement.post({id, section: posts.dataset.dayLabPosts})
      : null;
    if (engagement) article.append(engagement);
    return article;
  }

  async function locatePost() {
    const hash = location.hash;
    const id = hash.slice(1);
    if (!id.startsWith('post-') || !idPattern.test(id.slice(5))) return;
    const post = document.getElementById(id);
    if (!post && contentSection === 'places' && published) {
      const recipePage = defaults.get('recipes')?.href;
      const recipes = recipePage ? await load('recipes') : null;
      if (location.hash === hash && recipes?.items.some(item =>
        item.kind === 'post' && item.data.section === 'recipes' && id === 'post-' + item.id)) {
        const target = new URL(recipePage);
        target.search = location.search;
        target.hash = hash;
        location.replace(target.href);
      }
      return;
    }
    if (!post?.matches('details.day-lab-post')) return;
    post.open = true;
    post.scrollIntoView({block: 'start'});
  }

  function draw() {
    if (!published || !navigation) return;
    const available = sections();
    fillNavigation(available);
    if (customTitle) {
      const current = available.get(currentSection);
      document.querySelector('[data-day-lab-missing]').hidden = Boolean(current);
      customTitle.hidden = !current;
      if (!current) return;
      customTitle.textContent = sectionTitle(current, currentSection);
      document.title = customTitle.textContent + ' | ' + document.title.split(' | ').slice(1).join(' | ');
    }
    if (!posts) return;
    const open = new Map([...posts.querySelectorAll('.day-lab-post')].map(post => [post.id, post.open]));
    const entries = published.items
      .filter(item => item.kind === 'post' && item.data.section === contentSection)
      .sort((a, b) => (a.data.order ?? 0) - (b.data.order ?? 0));
    posts.replaceChildren(...entries.map(entry => renderPost(entry, open.get('post-' + entry.id) ?? (contentSection === 'places'))));
    // The comment engine needs the posts in the document before it can watch them.
    for (const engagement of posts.querySelectorAll('.day-lab-engagement')) engagement.start?.();
    syncEmpty();
  }

  document.addEventListener('day-lab:playlists', syncEmpty);
  document.addEventListener('day-lab:language', draw);
  window.addEventListener('hashchange', locatePost);
  window.dayLabPublishedContent.then(content => {
    published = content;
    if (published) {
      feedback?.remove();
      draw();
      locatePost();
    } else showLoadFailure();
  });
})();
