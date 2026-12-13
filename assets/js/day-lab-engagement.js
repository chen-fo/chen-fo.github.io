(() => {
  'use strict';

  // Page views, post likes and post comments for Day Lab. The visitor id is a
  // random UUID kept in this browser; the Worker turns it into a salted hash and
  // never stores an address or user agent.
  const visitorKey = 'day-lab:visitor-id:v1';
  const viewKey = 'day-lab:viewed:v1';
  const nameKey = 'day-lab:comment-name:v1';
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const engagedSections = new Set(['places', 'writing']);
  const locale = window.dayLabLocale;
  const t = key => locale?.text(key) || key;
  const views = document.querySelector('[data-day-lab-views]');
  const endpoint = views?.dataset.statsApi?.trim().replace(/\/+$/, '');
  if (!endpoint) return;

  function stored(name) {
    try { return window.localStorage.getItem(name); } catch { return null; }
  }

  function remember(name, value) {
    try { window.localStorage.setItem(name, value); } catch { /* The page still works without storage. */ }
  }

  function visitorId() {
    const saved = stored(visitorKey);
    if (uuidPattern.test(saved || '')) return saved;
    const created = window.crypto?.randomUUID?.();
    if (!created) return null;
    remember(visitorKey, created);
    return created;
  }

  // The path without query or hash, so "?recipe=x" and a "#post-y" jump share one row.
  function currentPath() {
    return location.pathname.replace(/\/+$/, '') || '/';
  }

  function today() {
    return new Date().toISOString().slice(0, 10);
  }

  function viewedToday() {
    try {
      const seen = JSON.parse(stored(viewKey) || '{}');
      return seen?.day === today() ? new Set(seen.paths || []) : new Set();
    } catch {
      return new Set();
    }
  }

  function markViewed(path) {
    const paths = viewedToday();
    paths.add(path);
    remember(viewKey, JSON.stringify({day: today(), paths: [...paths]}));
  }

  async function call(path, {method = 'GET', body, signal} = {}) {
    const response = await fetch(endpoint + path, {
      method,
      signal,
      cache: 'no-store',
      headers: body ? {'Content-Type': 'application/json'} : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.error || 'request failed');
    return payload;
  }

  // One view per page per browser per day, so a reload does not inflate the count.
  // The Worker also drops a repeat visitor id server-side.
  async function countView() {
    const path = currentPath();
    if (viewedToday().has(path)) return;
    const id = visitorId();
    try {
      await call('/stats/view', {method: 'POST', body: {path, visitor: id ?? undefined}});
      markViewed(path);
    } catch { /* A missed view is not worth retrying. */ }
  }

  const number = new Intl.NumberFormat(locale?.language === 'zh-CN' ? 'zh-CN' : 'en');

  function drawViews(totals) {
    if (!views || !Number.isSafeInteger(totals?.views)) return;
    const total = number.format(totals.views);
    const daily = Number.isSafeInteger(totals.today) ? number.format(totals.today) : null;
    const en = views.querySelector('[data-day-lab-views-en]');
    const zh = views.querySelector('[data-day-lab-views-zh]');
    if (en) en.textContent = daily ? `${total} visits · ${daily} today` : `${total} visits`;
    if (zh) zh.textContent = daily ? `累计 ${total} 次访问 · 今天 ${daily} 次` : `累计 ${total} 次访问`;
    views.hidden = false;
  }

  async function loadTotals() {
    const connection = new AbortController();
    const timer = setTimeout(() => connection.abort(), 7000);
    try {
      drawViews(await call('/stats/totals', {signal: connection.signal}));
    } catch { /* The counter simply stays hidden. */ } finally {
      clearTimeout(timer);
    }
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function button(label, className = 'btn') {
    const node = element('button', className, label);
    node.type = 'button';
    return node;
  }

  function query(section, id) {
    return '?section=' + encodeURIComponent(section) + '&postId=' + encodeURIComponent(id);
  }

  function dateLabel(seconds) {
    if (!Number.isSafeInteger(seconds) || seconds <= 0) return '';
    try {
      return new Intl.DateTimeFormat(locale?.language === 'zh-CN' ? 'zh-CN' : 'en', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric'
      }).format(seconds * 1000);
    } catch {
      return '';
    }
  }

  // Likes and comments are one block under each post. Nothing is fetched until the
  // post is opened, so a long Daily page stays cheap to load.
  function post({id, section}) {
    // Recipes keep their own GitHub-backed reactions, so this UI stays on the
    // sections the Worker accepts.
    if (!engagedSections.has(section)) return null;
    const wrapper = element('section', 'day-lab-engagement');
    wrapper.dataset.postId = id;
    let loaded = false;
    let busy = false;
    let state = {likes: 0, liked: false, comments: []};

    const toolbar = element('div', 'day-lab-engagement-toolbar');
    const like = button('', 'day-lab-like');
    like.setAttribute('aria-pressed', 'false');
    const likeCount = element('span', 'day-lab-like-count');
    like.append(element('span', 'day-lab-like-icon', '👍'), likeCount);
    toolbar.append(like);
    // A plain count, not a toggle: the thread below is always open.
    const summary = element('span', 'day-lab-comment-count');
    toolbar.append(summary);
    wrapper.append(toolbar);

    const thread = element('div', 'day-lab-thread');
    const list = element('ol', 'day-lab-comment-list');
    const form = element('form', 'day-lab-comment-form');
    const name = element('input', 'day-lab-comment-name');
    name.type = 'text';
    name.maxLength = 40;
    name.autocomplete = 'nickname';
    name.required = true;
    name.placeholder = t('Your name');
    name.setAttribute('aria-label', t('Your name'));
    name.value = stored(nameKey) || '';
    const body = element('textarea', 'day-lab-comment-body');
    body.rows = 3;
    body.maxLength = 2000;
    body.required = true;
    body.placeholder = t('Write a comment');
    body.setAttribute('aria-label', t('Write a comment'));
    const submit = button(t('Post comment'), 'btn primary');
    submit.type = 'submit';
    const status = element('p', 'hint day-lab-comment-status');
    status.setAttribute('role', 'status');
    form.append(name, body, submit, status);
    thread.append(list, form);
    wrapper.append(thread);

    function draw() {
      likeCount.textContent = state.likes ? ' ' + number.format(state.likes) : '';
      like.setAttribute('aria-pressed', String(state.liked));
      like.setAttribute('aria-label', t(state.liked ? 'Unlike' : 'Like this post'));
      const total = state.comments.length;
      summary.textContent = total
        ? (locale?.language === 'zh-CN' ? `${total} 条留言` : `${total} ${total === 1 ? 'comment' : 'comments'}`)
        : '';
      summary.hidden = !total;
      list.replaceChildren(...state.comments.map(comment => {
        const item = element('li', 'day-lab-comment');
        item.append(element('strong', 'day-lab-comment-author', comment.author),
          element('time', 'day-lab-comment-date', dateLabel(comment.createdAt)),
          element('p', 'day-lab-comment-text', comment.body));
        return item;
      }));
    }

    async function load() {
      if (loaded) return true;
      loaded = true;
      try {
        const visitor = visitorId();
        Object.assign(state, await call('/day-lab/post/comments' + query(section, id) +
          (visitor ? '&visitor=' + encodeURIComponent(visitor) : '')));
      } catch {
        loaded = false;
        return false;
      }
      draw();
      return true;
    }

    like.addEventListener('click', async () => {
      if (busy) return;
      const visitor = visitorId();
      if (!visitor) return;
      busy = true;
      like.disabled = true;
      try {
        const result = await call('/day-lab/post/likes' + query(section, id) + '&visitor=' + encodeURIComponent(visitor), {
          method: 'POST', body: {liked: !state.liked}
        });
        state.likes = result.likes;
        state.liked = result.liked;
        draw();
      } catch { /* The previous state stays visible. */ } finally {
        busy = false;
        like.disabled = false;
      }
    });

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const visitor = visitorId();
      if (!visitor || busy) return;
      const typed = body.value.trim();
      const signature = name.value.trim();
      if (!typed) {
        status.textContent = t('Write a comment first.');
        return;
      }
      if (!signature) {
        status.textContent = t('Add a name for your comment.');
        name.focus({preventScroll: true});
        return;
      }
      busy = true;
      submit.disabled = true;
      status.textContent = t('Posting…');
      try {
        // Make sure earlier comments are on screen before adding this one, so the
        // thread reads in order rather than showing only the newest entry.
        await load();
        const result = await call('/day-lab/post/comments' + query(section, id) + '&visitor=' + encodeURIComponent(visitor), {
          method: 'POST', body: {body: typed, name: signature}
        });
        state.comments.push(result.comment);
        state.likes = result.likes ?? state.likes;
        body.value = '';
        if (signature) remember(nameKey, signature);
        status.textContent = t('Comment posted.');
        draw();
      } catch (error) {
        status.textContent = error.message === 'too_many'
          ? t('You have posted several comments just now. Try again later.')
          : t('Could not post. Your draft is still here.');
      } finally {
        busy = false;
        submit.disabled = false;
      }
    });

    // Opening the post is the signal to fetch. The wrapper is built before it is
    // inserted into the page, so `closest('details')` is still null at this point;
    // the renderer calls `start` once the post is in the document, and that is
    // where the owner is looked up.
    function start() {
      const owner = wrapper.closest('details');
      if (!owner) return;
      owner.addEventListener('toggle', () => { if (owner.open) load(); });
      if (!owner.open) return;
      if (typeof IntersectionObserver !== 'function') {
        load();
        return;
      }
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer.disconnect();
        load();
      }, {rootMargin: '200px'});
      observer.observe(wrapper);
    }

    wrapper.start = start;
    draw();
    return wrapper;
  }

  window.dayLabEngagement = {post};
  document.addEventListener('day-lab:language', () => {
    for (const wrapper of document.querySelectorAll('.day-lab-engagement')) {
      const like = wrapper.querySelector('.day-lab-like');
      const pressed = like.getAttribute('aria-pressed') === 'true';
      like.setAttribute('aria-label', t(pressed ? 'Unlike' : 'Like this post'));
      const submit = wrapper.querySelector('.day-lab-comment-form .btn.primary');
      if (submit) submit.textContent = t('Post comment');
      const name = wrapper.querySelector('.day-lab-comment-name');
      if (name) {
        name.placeholder = t('Your name');
        name.setAttribute('aria-label', t('Your name'));
      }
      const body = wrapper.querySelector('.day-lab-comment-body');
      if (body) {
        body.placeholder = t('Write a comment');
        body.setAttribute('aria-label', t('Write a comment'));
      }
    }
  });

  countView();
  loadTotals();
})();
