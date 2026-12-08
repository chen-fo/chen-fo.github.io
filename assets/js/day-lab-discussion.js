(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const locale = window.dayLabLocale;
  const config = byId('recipe-discussion').dataset;
  const editor = byId('recipe-thread');
  const replyWidget = byId('day-lab-reply-thread');
  const replyFallback = byId('day-lab-reply-fallback');
  const likePanel = byId('recipe-likes');
  const likeWidget = byId('recipe-like-widget');
  const likeFallback = byId('recipe-like-fallback');
  const link = byId('discussion-link');
  const repository = 'https://github.com/' + config.repo;
  const canonical = document.querySelector('link[rel="canonical"]').href;
  const commonTerm = 'Day Lab community';
  const offline = location.protocol === 'file:';
  const counts = new Map();
  const liveCounts = new Map();
  let moduleFailed = false;
  let selected = null;
  let replyParent = null;
  let replyError = false;
  let help = '';
  let linkLabel = 'Find this discussion on GitHub';

  function discussionSearch(term) {
    const url = new URL(repository + '/discussions');
    url.searchParams.set('discussions_q', 'in:title "' + term + '"');
    return url.href;
  }

  function discussionNumber(url) {
    const prefix = repository + '/discussions/';
    if (typeof url !== 'string' || !url.startsWith(prefix)) return null;
    const number = url.slice(prefix.length);
    return /^\d+$/.test(number) ? Number(number) : null;
  }

  function editorLabels() {
    byId('discussion-help').textContent = locale.text(help);
    byId('discussion-help').hidden = !help;
    byId('discussion-fallback').hidden = !help;
    link.textContent = locale.text(linkLabel);
  }

  function showLikes() {
    const count = liveCounts.get(selected) ?? counts.get(selected);
    byId('recipe-like-count').textContent = Number.isSafeInteger(count) ? ' (' + count + ')' : '';
  }

  function replyLabels() {
    replyFallback.hidden = !replyParent || !(offline || moduleFailed || replyError);
    if (replyFallback.hidden) return;
    if (offline) {
      const openSite = document.createElement('a');
      openSite.href = canonical;
      openSite.textContent = locale.text('Open Day Lab on the website to reply.');
      replyFallback.replaceChildren(openSite);
    } else {
      replyFallback.textContent = locale.text('The reply editor could not load. Reload Day Lab to try again.');
    }
  }

  function mount(container, term, reactions) {
    const widget = document.createElement('giscus-widget');
    const attributes = {
      repo: config.repo, repoid: config.repoId, category: config.category, categoryid: config.categoryId,
      mapping: 'specific', strict: '1', term, emitmetadata: '1', inputposition: 'top',
      reactionsenabled: reactions ? '1' : '0', theme: reactions ? config.likeTheme : config.theme,
      lang: locale.language
    };
    for (const [key, value] of Object.entries(attributes)) widget.setAttribute(key, value);
    container.append(widget);
  }

  link.href = discussionSearch(commonTerm);
  if (offline) {
    help = 'Open Day Lab on the website to comment.';
    linkLabel = 'Open Day Lab';
    link.href = canonical;
  } else {
    if (!customElements.get('giscus-widget')) {
      const script = document.createElement('script');
      script.type = 'module';
      script.src = 'https://esm.sh/giscus@1.6.0/es2022/giscus.bundle.mjs';
      script.integrity = 'sha384-2mEvP+Rh7OsGXgQM/MwsVXlupvuLvW35odt0r5MPf2n3LCCHA7R1HR0HEn+/+grg';
      script.crossOrigin = 'anonymous';
      script.addEventListener('error', () => {
        moduleFailed = true;
        help = 'The comment editor could not load. You can open the discussion on GitHub.';
        editorLabels();
        replyLabels();
        likeFallback.hidden = !likePanel.open;
      });
      document.head.append(script);
    }
    mount(editor, commonTerm, false);
  }
  editorLabels();

  document.addEventListener('day-lab:language', () => {
    editorLabels();
    replyLabels();
    for (const container of [editor, likeWidget, replyWidget]) {
      container.firstElementChild?.setAttribute('lang', locale.language);
    }
  });

  document.addEventListener('day-lab:reply-open', event => {
    const parentId = event.detail?.parentId;
    if (typeof parentId !== 'string' || !/^[A-Za-z0-9_+/=-]{1,128}$/.test(parentId)) return;
    if (replyParent === parentId && !replyError) return;
    replyParent = parentId;
    replyError = false;
    replyWidget.replaceChildren();
    if (!offline && !moduleFailed) mount(replyWidget, 'Day Lab replies [' + parentId + ']', false);
    replyLabels();
  });

  document.addEventListener('day-lab:reaction-counts', event => {
    for (const [id, value] of Object.entries(event.detail.counts)) counts.set(id, value);
    showLikes();
  });

  document.addEventListener('day-lab:select', event => {
    const id = event.detail.projectId;
    if (selected === id) return;
    selected = id;
    likePanel.open = false;
    likeWidget.replaceChildren();
    likeFallback.hidden = true;
    showLikes();
  });

  likePanel.addEventListener('toggle', () => {
    if (!likePanel.open || !selected) return;
    const term = 'Day Lab recipe [' + selected + ']';
    if (offline) {
      const url = new URL(canonical);
      url.searchParams.set('recipe', selected);
      likeFallback.href = url.href;
    } else {
      likeFallback.href = discussionSearch(term);
    }
    likeFallback.hidden = !offline && !moduleFailed;
    if (!offline && !moduleFailed && !likeWidget.firstElementChild) mount(likeWidget, term, true);
  });

  function frame(container) {
    return container.firstElementChild?.shadowRoot?.querySelector('iframe');
  }

  function commentCount(discussion) {
    if (Number.isSafeInteger(discussion.totalCommentCount) && Number.isSafeInteger(discussion.totalReplyCount)) {
      return discussion.totalCommentCount + discussion.totalReplyCount;
    }
  }

  window.addEventListener('message', event => {
    if (event.origin !== 'https://giscus.app' || !event.source) return;
    const update = event.data?.giscus;
    if (!update) return;
    // giscus-widget 1.6 listens for every giscus resize on the page. Resize only its sender.
    if (Number.isFinite(update.resizeHeight) && update.resizeHeight >= 0 && Object.keys(update).length === 1) {
      const sender = [editor, replyWidget, likeWidget].map(frame).find(iframe => iframe?.contentWindow === event.source);
      if (sender && update.resizeHeight > 0) sender.style.height = update.resizeHeight + 'px';
      event.stopImmediatePropagation();
      return;
    }
    if (event.source === frame(replyWidget)?.contentWindow && replyParent) {
      const discussion = update.discussion;
      const missing = typeof update.error === 'string' && update.error.includes('Discussion not found');
      if (missing || discussionNumber(discussion?.url)) {
        replyError = false;
        const count = missing ? 0 : commentCount(discussion);
        if (Number.isSafeInteger(count) && count >= 0) {
          document.dispatchEvent(new CustomEvent('day-lab:reply-count', {detail: {parentId: replyParent, count}}));
        }
      } else if (typeof update.error === 'string' && !update.signOut) {
        replyError = true;
      }
      replyLabels();
      return;
    }
    if (event.source === frame(likeWidget)?.contentWindow && selected) {
      const discussion = update.discussion;
      if (update.error?.includes('Discussion not found')) {
        liveCounts.set(selected, 0);
      } else if (typeof update.error === 'string') {
        likeFallback.hidden = false;
      } else if (discussionNumber(discussion?.url)) {
        const total = discussion.reactions?.THUMBS_UP?.count;
        liveCounts.set(selected, Number.isSafeInteger(total) ? total : 0);
        likeFallback.href = discussion.url;
      }
      showLikes();
      return;
    }
    if (event.source !== frame(editor)?.contentWindow) return;
    if (update.signOut || update.viewer || update.discussion) {
      document.dispatchEvent(new CustomEvent('day-lab:viewer', { detail: { login: update.viewer?.login || '' } }));
    }
    const discussion = update.discussion;
    const number = discussionNumber(discussion?.url);
    let count;
    if (typeof update.error === 'string') {
      if (update.error.includes('Discussion not found')) {
        count = 0;
      } else if (!update.signOut) {
        help = 'The comment editor could not load. You can open the discussion on GitHub.';
      }
    } else if (number) {
      help = '';
      link.href = discussion.url;
      linkLabel = 'Open this discussion on GitHub';
      count = commentCount(discussion);
    }
    editorLabels();
    if (Number.isSafeInteger(count) && count >= 0) {
      document.dispatchEvent(new CustomEvent('day-lab:discussion-count', { detail: { number, count } }));
    }
  }, {capture: true});
})();
