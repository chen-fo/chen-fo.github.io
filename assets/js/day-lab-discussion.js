(() => {
  'use strict';

  const panel = document.getElementById('recipe-discussion');
  const thread = document.getElementById('recipe-thread');
  const link = document.getElementById('discussion-link');
  const help = document.getElementById('discussion-help');
  const prompt = help.textContent;
  const config = panel.dataset;
  const repository = 'https://github.com/' + config.repo;
  let projectId = null;
  let componentScript;
  let componentFailed = false;

  function loadComponent() {
    if (componentScript || customElements.get('giscus-widget')) return;
    componentScript = document.createElement('script');
    componentScript.type = 'module';
    componentScript.src = 'https://esm.sh/giscus@1.6.0/es2022/giscus.bundle.mjs';
    componentScript.integrity = 'sha384-2mEvP+Rh7OsGXgQM/MwsVXlupvuLvW35odt0r5MPf2n3LCCHA7R1HR0HEn+/+grg';
    componentScript.crossOrigin = 'anonymous';
    componentScript.addEventListener('error', () => {
      componentFailed = true;
      help.textContent = 'The embedded discussion could not load. You can look for this recipe’s thread on GitHub.';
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
    link.textContent = 'Find this discussion on GitHub';
    if (location.protocol === 'file:') {
      const sitePage = new URL(document.querySelector('link[rel="canonical"]').href);
      sitePage.searchParams.set('recipe', projectId);
      help.textContent = 'Likes and comments are available on the website.';
      link.href = sitePage.href;
      link.textContent = 'Open this recipe on the website';
      return;
    }
    if (componentFailed) return;
    help.textContent = prompt;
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
      theme: 'light',
      lang: 'en',
    };
    for (const [key, value] of Object.entries(attributes)) widget.setAttribute(key, value);
    thread.append(widget);
  });

  window.addEventListener('message', event => {
    if (event.origin !== 'https://giscus.app') return;
    const frame = thread.firstElementChild?.shadowRoot?.querySelector('iframe');
    if (!frame || event.source !== frame.contentWindow) return;
    const update = event.data?.giscus;
    if (typeof update?.error === 'string' && !update.error.includes('Discussion not found')) {
      help.textContent = 'The embedded discussion is unavailable. You can look for this recipe’s thread on GitHub.';
      return;
    }
    const discussion = update?.discussion;
    if (!discussion || typeof discussion.url !== 'string') return;
    const path = repository + '/discussions/';
    if (discussion.url.startsWith(path) && /^\d+$/.test(discussion.url.slice(path.length))) {
      help.textContent = prompt;
      link.href = discussion.url;
      link.textContent = 'Open this discussion on GitHub';
    }
  });
})();
