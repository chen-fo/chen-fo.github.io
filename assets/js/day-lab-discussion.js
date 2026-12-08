(() => {
  'use strict';

  const panel = document.getElementById('recipe-discussion');
  const thread = document.getElementById('recipe-thread');
  const link = document.getElementById('discussion-link');
  const help = document.getElementById('discussion-help');
  const fallback = document.getElementById('discussion-fallback');
  const findDiscussion = link.textContent;
  const loadError = 'The comment editor could not load. You can open the discussion on GitHub.';
  const config = panel.dataset;
  const repository = 'https://github.com/' + config.repo;
  let projectId = null;
  let componentScript;
  let componentFailed = false;
  let helpMessage = '';
  let linkLabel = findDiscussion;

  function renderLabels() {
    const text = source => window.dayLabLocale?.text(source) ?? source;
    help.textContent = text(helpMessage);
    help.hidden = !helpMessage;
    fallback.hidden = !helpMessage;
    link.textContent = text(linkLabel);
  }

  document.addEventListener('day-lab:language', () => {
    renderLabels();
    thread.firstElementChild?.setAttribute('lang', window.dayLabLocale.language);
  });

  function loadComponent() {
    if (componentScript || customElements.get('giscus-widget')) return;
    componentScript = document.createElement('script');
    componentScript.type = 'module';
    componentScript.src = 'https://esm.sh/giscus@1.6.0/es2022/giscus.bundle.mjs';
    componentScript.integrity = 'sha384-2mEvP+Rh7OsGXgQM/MwsVXlupvuLvW35odt0r5MPf2n3LCCHA7R1HR0HEn+/+grg';
    componentScript.crossOrigin = 'anonymous';
    componentScript.addEventListener('error', () => {
      componentFailed = true;
      helpMessage = loadError;
      renderLabels();
    });
    document.head.append(componentScript);
  }

  document.addEventListener('day-lab:select', event => {
    const nextProjectId = event.detail.projectId;
    if (projectId === nextProjectId) return;
    projectId = nextProjectId;
    thread.replaceChildren();
    panel.hidden = !projectId;
    if (!projectId) return;

    const term = 'Day Lab recipe [' + projectId + ']';
    const search = new URL(repository + '/discussions');
    search.searchParams.set('discussions_q', 'in:title "' + term + '"');
    link.href = search.href;
    linkLabel = findDiscussion;
    helpMessage = componentFailed ? loadError : '';
    if (location.protocol === 'file:') {
      const sitePage = new URL(document.querySelector('link[rel="canonical"]').href);
      sitePage.searchParams.set('recipe', projectId);
      helpMessage = 'Open this recipe on the website to comment.';
      link.href = sitePage.href;
      linkLabel = 'Open this recipe on the website';
    }
    renderLabels();
    if (location.protocol === 'file:' || componentFailed) return;
    loadComponent();
    // A new iframe isolates each recipe, including edits still in flight in the previous one.
    const widget = document.createElement('giscus-widget');
    const attributes = {
      repo: config.repo,
      repoid: config.repoId,
      category: config.category,
      categoryid: config.categoryId,
      mapping: 'specific',
      term,
      strict: '1',
      reactionsenabled: '1',
      emitmetadata: '1',
      inputposition: 'top',
      theme: config.theme,
      lang: window.dayLabLocale?.language ?? 'en',
    };
    for (const [key, value] of Object.entries(attributes)) widget.setAttribute(key, value);
    thread.append(widget);
  });

  window.addEventListener('message', event => {
    if (event.origin !== 'https://giscus.app') return;
    const frame = thread.firstElementChild?.shadowRoot?.querySelector('iframe');
    if (!frame || event.source !== frame.contentWindow) return;
    const update = event.data?.giscus;
    if (update?.signOut) {
      document.dispatchEvent(new CustomEvent('day-lab:viewer', { detail: { login: '' } }));
      return;
    }
    if (typeof update?.error === 'string') {
      if (update.error.includes('Discussion not found')) {
        // An unused recipe has no discussion until a visitor posts or reacts.
        document.dispatchEvent(new CustomEvent('day-lab:discussion-count', {
          detail: { projectId, number: null, count: 0 },
        }));
      } else {
        helpMessage = loadError;
        renderLabels();
      }
      return;
    }
    if (update?.viewer || update?.discussion) {
      const login = typeof update.viewer?.login === 'string' ? update.viewer.login : '';
      document.dispatchEvent(new CustomEvent('day-lab:viewer', { detail: { login } }));
    }
    const discussion = update?.discussion;
    if (!discussion || typeof discussion.url !== 'string') return;
    const path = repository + '/discussions/';
    if (discussion.url.startsWith(path) && /^\d+$/.test(discussion.url.slice(path.length))) {
      helpMessage = '';
      link.href = discussion.url;
      linkLabel = 'Open this discussion on GitHub';
      renderLabels();
      const comments = discussion.totalCommentCount;
      const replies = discussion.totalReplyCount;
      if (Number.isSafeInteger(comments) && comments >= 0 && Number.isSafeInteger(replies) && replies >= 0) {
        document.dispatchEvent(new CustomEvent('day-lab:discussion-count', {
          detail: { projectId, number: Number(discussion.url.slice(path.length)), count: comments + replies },
        }));
      }
    }
  });
})();
