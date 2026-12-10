(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const panel = byId('day-lab-community');
  const unifiedAuth = panel.hasAttribute('data-unified-auth');
  let catalog = JSON.parse(byId('lab-catalog').textContent);
  let catalogReady = !unifiedAuth;
  const locale = window.dayLabLocale;
  const repository = 'https://github.com/' + panel.dataset.repo;
  const repoPath = new URL(repository).pathname;
  const list = byId('community-comments');
  const dialog = byId('community-recipe');
  const replyDialog = byId('day-lab-reply-dialog');
  const catalogEditor = byId('catalog-editor');
  const replyStorageKey = 'day-lab:reply:' + panel.dataset.repo;
  const pendingReplyCounts = new Map();
  let replyParentId = null;
  let replySyncStarted = false;
  let replyUpdated = false;
  let restoreReplyId = null;
  try { restoreReplyId = sessionStorage.getItem(replyStorageKey); } catch { /* Storage can be disabled. */ }
  let projectId = null;
  let community = {number: null, comments: []};
  let commentsSnapshot = '[]';
  let visibleComments = [];
  const postedComments = new Map();
  let renderedSnapshot = null;
  let renderedLanguage = null;
  let loaded = false;
  let failed = false;
  let pending;
  let lastRequest = 0;
  let nativeCount = null;
  let syncTimer = null;
  let syncAttempt = 0;
  const syncDelays = [1500, 3500, 7000, 12000, 20000, 30000, 45000];
  let openedComment = null;
  let legacyViewer = '';
  let editing = null;
  let editingLanguage = null;
  let savingRecipe = false;
  const owner = panel.dataset.repo.split('/')[0];
  const isManaging = () => catalogReady && (unifiedAuth
    ? window.siteAccount?.viewer?.owner === true
    : legacyViewer === owner.toLowerCase());

  const label = (english, chinese) => locale.language === 'zh-CN' ? chinese : english;

  function element(tag, value, className) {
    const node = document.createElement(tag);
    if (value != null) node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function discussionURL(value) {
    if (typeof value !== 'string') return null;
    try {
      const url = new URL(value);
      const segments = url.pathname.split('/');
      const section = segments.slice(0, -1).join('/');
      if (url.origin === 'https://github.com' && !url.username && !url.password &&
          (section === repoPath + '/discussions' || section === repoPath + '/issues') &&
          /^\d+$/.test(segments.at(-1))) return url.href;
    } catch { /* A removed discussion can have no URL. */ }
    return null;
  }

  function reviewURL() {
    const number = nativeCount?.number ?? community.number;
    if (Number.isSafeInteger(number) && number > 0) return repository + '/discussions/' + number;
    const url = new URL(repository + '/discussions');
    url.searchParams.set('discussions_q', 'in:title "Day Lab community"');
    return url.href;
  }

  function awaitingComments() {
    if (!loaded && !failed) return false;
    if (pendingReplyCounts.size || postedComments.size) return true;
    if (!nativeCount) return false;
    if (nativeCount.count && community.number !== nativeCount.number) return true;
    // Only comments and replies from the shared Discussion count towards its giscus total.
    const discussion = repository + '/discussions/' + nativeCount.number + '#';
    const count = community.comments.filter(comment => comment.url?.startsWith(discussion)).length;
    return nativeCount.count !== count;
  }

  function cancelSync() {
    clearTimeout(syncTimer);
    syncTimer = null;
  }

  function scheduleSync() {
    if (!awaitingComments() || document.hidden) {
      cancelSync();
      return;
    }
    if (pending || syncTimer !== null || syncAttempt >= syncDelays.length) return;
    syncTimer = setTimeout(() => {
      syncTimer = null;
      syncAttempt++;
      refresh(true);
    }, syncDelays[syncAttempt]);
  }

  function openRecipe(comment) {
    openedComment = comment;
    const name = comment.recipe.name;
    const names = new Set(catalog.flatMap(item => [item.name, item.zh?.name].filter(Boolean)).map(nameKey));
    let suggested = name;
    if (names.has(nameKey(suggested))) {
      const match = name.match(/^(.*?) \(([2-9]|[1-9]\d+)\)$/);
      const stem = match ? match[1] : name;
      let suffix = 2;
      do {
        const tail = ' (' + suffix++ + ')';
        suggested = [...stem].slice(0, 100 - tail.length).join('').trimEnd() + tail;
      } while (names.has(nameKey(suggested)));
    }
    byId('community-adopt-name').value = suggested;
    byId('community-adoption-link').replaceChildren();
    renderDialog();
    if (!dialog.open) dialog.showModal();
  }

  function nameKey(value) {
    return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
  }

  function renderDialog() {
    if (!openedComment) return;
    const recipe = openedComment.recipe;
    byId('community-recipe-name').textContent = recipe.emoji + ' ' + recipe.name;
    byId('community-close').textContent = label('Close', '关闭');
    const content = byId('community-recipe-details');
    content.replaceChildren(element('span', locale.category(recipe.kind), 'pill'), element('h3', locale.text('Materials and amounts')));
    for (const [material, amount] of recipe.ingredients) {
      const row = element('div', null, 'ingredient');
      row.append(element('span', material), element('b', amount || locale.text('as needed')));
      content.append(row);
    }
    content.append(element('h3', locale.text('Method')), element('p', recipe.steps));
    if (recipe.tip) content.append(element('h3', locale.text('Notes')), element('p', recipe.tip));
    const collected = catalog.find(project => project.source?.commentId === openedComment.id);
    const adopt = byId('community-adopt');
    adopt.hidden = !isManaging() || Boolean(collected) || postedComments.has(openedComment.id);
    adopt.querySelector('label').textContent = label('Name in the main list', '主列表中的名称');
    adopt.querySelector('button').textContent = label('Collect this recipe', '收录到主列表');
    if (collected) {
      const url = new URL(document.querySelector('link[rel="canonical"]').href);
      url.searchParams.set('recipe', collected.id);
      const link = element('a', label('View in the main list', '在主列表中查看'), 'community-source');
      link.href = url.href;
      content.append(link);
    }
  }

  function replyAuthor(comment) {
    return comment.author ? '@' + comment.author : label('Deleted account', '已注销账号');
  }

  function replyTitle(comment) {
    return label('Reply to ', '回复 ') + replyAuthor(comment);
  }

  function renderReplyDialog(comment) {
    byId('day-lab-reply-title').textContent = replyTitle(comment);
    const body = comment.body && window.dayLabMentions.renderBody(comment.body).textContent;
    const excerpt = (body || [comment.recipe?.emoji, comment.recipe?.name].filter(Boolean).join(' ')).trim().replace(/\s+/gu, ' ');
    // Keep enough of the original comment to identify it on a narrow screen.
    const characters = [...excerpt];
    byId('day-lab-reply-context').textContent = characters.length > 200 ? characters.slice(0, 199).join('') + '…' : excerpt;
    byId('day-lab-reply-close').textContent = label('Close', '关闭');
    let status = '';
    if (pendingReplyCounts.has(comment.id)) {
      status = syncAttempt < syncDelays.length || pending
        ? label('Syncing replies…', '正在同步回复…')
        : label('Replies are taking longer to sync. Close and refresh the comments in a moment.', '回复同步需要一些时间。可以先关闭窗口，稍后刷新留言。');
    } else if (replyUpdated) {
      status = label('Replies updated. Close to view them.', '回复已更新，关闭窗口即可查看。');
    }
    byId('day-lab-reply-status').textContent = status;
  }

  function openReply(comment) {
    replyParentId = comment.id;
    replySyncStarted = false;
    replyUpdated = false;
    // Signing in through the widget can navigate away and return to a fresh page.
    try { sessionStorage.setItem(replyStorageKey, comment.id); } catch { /* The editor still works without persistence. */ }
    renderReplyDialog(comment);
    replyDialog.showModal();
    document.dispatchEvent(new CustomEvent('day-lab:reply-open', {detail: {parentId: comment.id}}));
  }

  function renderComment(comment, parent) {
    const item = element('li');
    item.id = 'day-lab-comment-' + comment.id;
    const meta = element('div', null, 'comment-meta');
    meta.append(element('strong', comment.author || label('Deleted account', '已注销账号')));
    if (parent) {
      const context = element('a', label('to ', '回复 ') + replyAuthor(parent));
      context.href = '#day-lab-comment-' + parent.id;
      meta.append(context);
    }
    const date = new Date(comment.createdAt);
    if (Number.isFinite(date.getTime())) {
      const time = element('time', date.toLocaleDateString(locale.language, {year: 'numeric', month: 'short', day: 'numeric'}));
      time.dateTime = date.toISOString();
      const source = discussionURL(comment.url);
      if (source) {
        const link = element('a');
        link.href = source;
        link.target = '_blank';
        link.rel = 'noopener';
        link.append(time);
        meta.append(link);
      } else meta.append(time);
    }
    if (comment.projectId) {
      const recipeLink = window.dayLabMentions.recipeLink(comment.projectId);
      if (recipeLink) meta.append(recipeLink);
    }
    item.append(meta);
    if (comment.body) {
      const body = element('p', null, 'comment-body');
      body.append(window.dayLabMentions.renderBody(comment.body));
      item.append(body);
    }
    if (comment.recipe) {
      const attachment = element('button', null, 'comment-attachment');
      attachment.dataset.commentId = comment.id;
      attachment.type = 'button';
      attachment.setAttribute('aria-haspopup', 'dialog');
      attachment.setAttribute('aria-controls', dialog.id);
      const icon = element('span', comment.recipe.emoji);
      icon.setAttribute('aria-hidden', 'true');
      attachment.append(icon, element('span', comment.recipe.name));
      attachment.addEventListener('click', () => openRecipe(comment));
      item.append(attachment);
    }
    const reply = element('button', label('Reply', '回复'), 'comment-reply');
    reply.type = 'button';
    reply.dataset.commentId = comment.id;
    reply.setAttribute('aria-label', replyTitle(comment));
    reply.setAttribute('aria-haspopup', 'dialog');
    reply.setAttribute('aria-controls', replyDialog.id);
    reply.addEventListener('click', () => openReply(comment));
    item.append(reply);
    return item;
  }

  function renderThreads(comments) {
    const ids = new Set(comments.map(comment => comment.id));
    const byParent = new Map();
    for (const comment of comments) {
      const parentId = ids.has(comment.parentId) ? comment.parentId : null;
      if (!byParent.has(parentId)) byParent.set(parentId, []);
      byParent.get(parentId).push(comment);
    }
    const fragment = document.createDocumentFragment();
    const groups = [{parent: null, container: fragment}];
    for (const {parent, container} of groups) {
      for (const comment of byParent.get(parent?.id ?? null) || []) {
        const item = renderComment(comment, parent);
        container.append(item);
        if (!byParent.has(comment.id)) continue;
        const replies = element('ol', null, 'comment-replies');
        replies.setAttribute('role', 'list');
        replies.setAttribute('aria-label', label('Replies to ', '回复给 ') + replyAuthor(comment));
        item.append(replies);
        groups.push({parent: comment, container: replies});
      }
    }
    list.replaceChildren(fragment);
  }

  function render() {
    const link = byId('community-source');
    link.href = reviewURL();
    link.textContent = label('View reviews on GitHub', '在 GitHub 上查看评价');
    byId('community-title').textContent = label('Community comments', '公共评论区');
    byId('community-refresh').textContent = label('Refresh comments', '刷新留言');
    const managing = isManaging();
    byId('catalog-tools').hidden = !managing;
    byId('catalog-add').textContent = label('Add recipe', '新增配方');
    byId('catalog-edit').textContent = label('Edit selected recipe', '编辑当前配方');
    if (!managing && catalogEditor.open) catalogEditor.close();
    const comments = visibleComments;
    // Metadata can arrive between pressing a reply button and releasing it.
    if (commentsSnapshot !== renderedSnapshot || locale.language !== renderedLanguage) {
      renderThreads(comments);
      renderedSnapshot = commentsSnapshot;
      renderedLanguage = locale.language;
    }
    let status = '';
    if (!loaded && !failed) status = label('Loading comments…', '正在载入留言…');
    else if (failed) status = label('Could not refresh comments. You can also read them on GitHub.', '暂时无法更新留言，你也可以前往 GitHub 查看。');
    else if (awaitingComments()) {
      status = syncAttempt < syncDelays.length || pending
        ? label('Syncing comments from the discussion…', '正在同步讨论中的留言…')
        : label('Comments are still syncing. Try refreshing the list in a moment.', '留言还在同步，稍后可以刷新列表。');
    }
    else if (!comments.length) status = label('No comments yet.', '还没有留言。');
    byId('community-status').textContent = status;
    if (dialog.open) renderDialog();
    if (replyDialog.open) {
      const parent = comments.find(comment => comment.id === replyParentId);
      if (parent) renderReplyDialog(parent);
      else replyDialog.close();
    } else if (loaded && restoreReplyId) {
      const parent = comments.find(comment => comment.id === restoreReplyId);
      restoreReplyId = null;
      if (parent) openReply(parent);
      else {
        try { sessionStorage.removeItem(replyStorageKey); } catch { /* Storage can be disabled. */ }
      }
    }
  }

  function readCommunity(data) {
    if (data.version !== 1) throw new Error('Unexpected community feed');
    if (Array.isArray(data.community?.comments)) return data.community;
    // An old cached feed can still contain only the per-recipe threads.
    if (!data.threads || typeof data.threads !== 'object') throw new Error('Unexpected community feed');
    const comments = new Map();
    for (const recipe of catalog) {
      const thread = data.threads[recipe.id];
      for (const item of thread?.comments || []) {
        if (!comments.has(item.id)) comments.set(item.id, {...item, projectId: recipe.id});
      }
    }
    const byDate = (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
    return {number: null, comments: [...comments.values()].sort(byDate)};
  }

  async function fetchCommunity(url, headers = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(url, {headers, cache: 'no-cache', credentials: 'omit', signal: controller.signal});
      if (!response.ok) throw new Error('Community feed is unavailable');
      const data = await response.json();
      const result = readCommunity(data);
      const counts = {};
      for (const recipe of catalog) {
        const likes = data.threads?.[recipe.id]?.likes;
        if (Number.isSafeInteger(likes) && likes >= 0) counts[recipe.id] = likes;
      }
      document.dispatchEvent(new CustomEvent('day-lab:reaction-counts', {detail: {counts}}));
      return result;
    } finally {
      clearTimeout(timer);
    }
  }

  function updateVisibleComments() {
    visibleComments = community.comments;
    if (postedComments.size) {
      const now = Date.now();
      const synced = new Set(community.comments.map(comment => comment.id));
      for (const [id, draft] of postedComments) {
        if (synced.has(id) || draft.expires <= now) postedComments.delete(id);
      }
      const posted = [...postedComments.values()].map(entry => entry.comment);
      visibleComments = [...community.comments, ...posted].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    }
    commentsSnapshot = JSON.stringify(visibleComments);
  }

  function settleReplyCount(id, projected) {
    const expectation = pendingReplyCounts.get(id);
    pendingReplyCounts.delete(id);
    if (replyParentId === id && replySyncStarted && expectation && projected !== expectation.from) replyUpdated = true;
  }

  async function refresh(bypassCache = false) {
    if (pending) return pending;
    lastRequest = Date.now();
    byId('community-refresh').disabled = true;
    pending = (async () => {
      try {
        const url = new URL(panel.dataset.feed);
        const api = new URL('https://api.github.com/repos/' + panel.dataset.repo + '/contents/assets/data/day-lab-community.json');
        api.searchParams.set('ref', 'day-lab-community');
        if (bypassCache) {
          api.searchParams.set('refresh', String(lastRequest));
          url.searchParams.set('refresh', String(lastRequest));
        }
        const fetchRaw = () => fetchCommunity(url);
        const fetchAPI = () => fetchCommunity(api, {Accept: 'application/vnd.github.raw+json'});
        // After a post, GitHub's Contents API can already see a commit still missing on the raw-file CDN.
        community = bypassCache ? await fetchAPI().catch(fetchRaw) : await fetchRaw().catch(fetchAPI);
        updateVisibleComments();
        loaded = true;
        failed = false;
        const visibleIds = new Set(community.comments.map(comment => comment.id));
        for (const [id, {from, count}] of pendingReplyCounts) {
          if (!visibleIds.has(id)) {
            pendingReplyCounts.delete(id);
            continue;
          }
          // A single projection can publish several visitors' replies together.
          const projected = community.replyCounts?.[id] ?? 0;
          if (count > from ? projected >= count : projected <= count) settleReplyCount(id, projected);
        }
      } catch {
        failed = true;
      } finally {
        pending = null;
        byId('community-refresh').disabled = false;
        scheduleSync();
        render();
      }
    })();
    return pending;
  }

  function openCatalogEditor(record) {
    if (!isManaging()) return;
    editing = record;
    editingLanguage = locale.language;
    const form = byId('catalog-form');
    form.reset();
    for (const input of form.querySelectorAll('input, textarea')) input.setCustomValidity('');
    const project = record && locale.project(record);
    const categories = [...new Set([...catalog.map(item => item.kind), 'Cooking', 'Home DIY', 'Gardening'])];
    byId('catalog-categories').replaceChildren(...categories.map(kind => {
      const option = element('option');
      option.value = locale.category(kind);
      option.dataset.kind = kind;
      return option;
    }));
    byId('catalog-editor-title').textContent = record ? label('Edit this recipe', '编辑本配方') : label('Add recipe', '新增配方');
    catalogEditor.querySelector('.catalog-owner-note').textContent = label(
      'Publish this recipe to the public Day Lab list.',
      '发布后，访客就能在 Day Lab 主列表里看到这份配方。'
    );
    const labels = {
      name: label('Name', '名称'), emoji: locale.text('Emoji'), category: locale.text('Category'),
      ingredients: locale.text('Materials and amounts'), method: locale.text('Method'), notes: locale.text('Notes')
    };
    for (const [id, text] of Object.entries(labels)) {
      form.querySelector('label[for="catalog-' + id + '"]').textContent = text;
    }
    byId('catalog-material-hint').textContent = locale.text('Enter one item per line. Separate the material and amount with a colon.');
    byId('catalog-name').value = project?.name || '';
    byId('catalog-emoji').value = project?.emoji || '🧪';
    byId('catalog-category').value = project ? locale.category(project.kind) : '';
    byId('catalog-ingredients').value = project?.ingredients.map(row => row.join(': ')).join('\n') || '';
    byId('catalog-method').value = project?.steps || '';
    byId('catalog-notes').value = project?.tip || '';
    byId('catalog-submit').textContent = unifiedAuth ? label('Publish recipe', '发布配方') : label('Continue on GitHub', '前往 GitHub 确认');
    byId('catalog-cancel').textContent = locale.text('Cancel');
    byId('catalog-handoff-link').replaceChildren();
    catalogEditor.showModal();
    byId('catalog-name').focus();
  }

  function fieldError(field, message) {
    field.setCustomValidity(message);
    field.reportValidity();
  }

  function confirmOwnerAction(command, name, result) {
    const summary = {
      add: label('Add a recipe to the Day Lab main list.', '新增一份主配方。'),
      edit: label('Update this recipe in the Day Lab main list.', '更新主列表中的这份配方。'),
      adopt: label('Collect this comment attachment in the Day Lab main list.', '将这份评论附件收录到主列表。')
    };
    // Indented Markdown keeps a submitted name (including @mentions) literal in GitHub.
    const displayName = name.replace(/[\r\n\t]+/g, ' ');
    const body = summary[command.type] + '\n\n    ' + displayName + '\n\n' + window.dayLabHandoff.marker(command);
    window.dayLabHandoff.issue('Day Lab catalog', body, result);
  }

  async function publishRecipe(id, data, form, status) {
    if (savingRecipe) return false;
    savingRecipe = true;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    status.textContent = label('Publishing…', '正在发布…');
    try {
      const {item} = await window.siteAccount.request('/day-lab/admin/content', {
        method: 'PUT', body: {id, kind: 'recipe', data, action: 'publish'}
      });
      if (!item?.data) throw new Error('unavailable');
      status.textContent = '';
      document.dispatchEvent(new CustomEvent('day-lab:recipe-published', {detail: {...item.data, id: item.id}}));
      return true;
    } catch (error) {
      status.textContent = error.message === 'unauthorized'
        ? label('Sign in again to publish.', '请重新登录后发布。')
        : error.message === 'conflict'
          ? label('This item changed or was already collected. Reload the page and try again.', '内容已更新或已被收录。请刷新页面后重试。')
          : label('Could not publish this recipe. Check the fields and try again.', '配方发布失败，请检查填写内容后重试。');
      return false;
    } finally {
      savingRecipe = false;
      submit.disabled = false;
    }
  }

  byId('catalog-form').addEventListener('input', event => event.target.setCustomValidity(''));
  byId('catalog-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!isManaging()) return;
    const ingredientsInput = byId('catalog-ingredients');
    const ingredients = ingredientsInput.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
      const split = line.search(/[:：]/u);
      return split < 0 ? [line, ''] : [line.slice(0, split).trim(), line.slice(split + 1).trim()];
    });
    if (!ingredients.length || ingredients.length > 40 || ingredients.some(([material, amount]) =>
      !material || [...material].length > 100 || [...amount].length > 100)) {
      return fieldError(ingredientsInput, label('Enter 1–40 materials. Each material and amount can use up to 100 characters.', '请填入 1 至 40 种材料，名称和用量各限 100 个字符。'));
    }
    for (const id of ['catalog-name', 'catalog-emoji', 'catalog-category', 'catalog-method']) {
      const field = byId(id);
      if (!field.value.trim()) return fieldError(field, label('Enter a value.', '请填写此项。'));
    }
    const kind = byId('catalog-category').value.trim();
    const selectedOption = [...byId('catalog-categories').options].find(option => option.value === kind);
    const recipe = {
      name: byId('catalog-name').value.trim(), emoji: byId('catalog-emoji').value.trim(),
      kind: selectedOption?.dataset.kind || kind, ingredients,
      steps: byId('catalog-method').value.trim(), tip: byId('catalog-notes').value.trim()
    };
    const status = byId('catalog-handoff-link');
    if (!unifiedAuth) {
      const command = editing ? {type: 'edit', projectId: editing.id, recipe, lang: editingLanguage}
        : {type: 'add', recipe, lang: editingLanguage};
      confirmOwnerAction(command, recipe.name, status);
      return;
    }
    const {kind: recipeKind, emoji, ...translation} = recipe;
    const data = editing && editingLanguage === 'zh-CN'
      ? {...editing, kind: recipeKind, emoji, zh: translation}
      : {...editing, ...recipe};
    if (!editing && editingLanguage === 'zh-CN') data.zh = translation;
    if (await publishRecipe(editing?.id || 'recipe-' + crypto.randomUUID(), data, event.currentTarget, status)) {
      catalogEditor.close();
    }
  });
  byId('community-adopt-name').addEventListener('input', event => event.target.setCustomValidity(''));
  byId('community-adopt').addEventListener('submit', async event => {
    event.preventDefault();
    if (!isManaging() || !openedComment) return;
    const nameField = byId('community-adopt-name');
    const name = nameField.value.trim();
    if (!name) return fieldError(nameField, label('Enter a name.', '请输入配方名称。'));
    const comment = openedComment;
    const status = byId('community-adoption-link');
    if (!unifiedAuth) {
      const command = {type: 'adopt', commentId: comment.id, revision: comment.revision || comment.updatedAt, name};
      confirmOwnerAction(command, name, status);
      return;
    }
    const data = {...comment.recipe, name, source: {commentId: comment.id, author: comment.author, url: comment.url}};
    if (comment.lang === 'zh-CN') {
      const {ingredients, steps, tip} = data;
      data.zh = {name, ingredients, steps, tip};
    }
    await publishRecipe('recipe-' + crypto.randomUUID(), data, event.currentTarget, status);
  });
  byId('catalog-add').addEventListener('click', () => openCatalogEditor(null));
  byId('community-refresh').addEventListener('click', () => refresh(true));
  byId('catalog-edit').addEventListener('click', () => {
    const record = catalog.find(item => item.id === projectId);
    if (record) openCatalogEditor(record);
  });
  byId('catalog-cancel').addEventListener('click', () => catalogEditor.close());
  byId('community-close').addEventListener('click', () => dialog.close());
  byId('day-lab-reply-close').addEventListener('click', () => replyDialog.close());
  replyDialog.addEventListener('close', () => {
    if (replyDialog.open) return;
    const parentId = replyParentId;
    replyParentId = null;
    try { sessionStorage.removeItem(replyStorageKey); } catch { /* Storage can be disabled. */ }
    const trigger = [...list.querySelectorAll('.comment-reply')].find(button => button.dataset.commentId === parentId);
    (trigger || byId('community-refresh')).focus({preventScroll: true});
  });
  dialog.addEventListener('close', () => {
    const trigger = [...list.querySelectorAll('.comment-attachment')].find(el => el.dataset.commentId === openedComment?.id);
    if (trigger) trigger.focus({preventScroll: true});
    openedComment = null;
  });
  if (unifiedAuth) document.addEventListener('site-account:change', render);
  else document.addEventListener('day-lab:viewer', event => {
    legacyViewer = event.detail?.login?.toLowerCase() || '';
    render();
  });
  if (unifiedAuth) document.addEventListener('day-lab:comment-posted', event => {
    const comment = event.detail;
    if (!comment?.id || !comment.createdAt) return;
    postedComments.set(comment.id, {comment, expires: Date.now() + 5 * 60 * 1000});
    updateVisibleComments();
    cancelSync();
    syncAttempt = 0;
    render();
    refresh(true);
  });
  document.addEventListener('day-lab:select', event => {
    projectId = event.detail.projectId;
    byId('catalog-edit').hidden = !projectId;
  });
  document.addEventListener('day-lab:catalog', ({detail: {recipes}}) => {
    catalogReady = true;
    catalog = recipes;
    updateVisibleComments();
    render();
    if (dialog.open) renderDialog();
  });
  document.addEventListener('day-lab:discussion-count', event => {
    const {number, count} = event.detail || {};
    if (!Number.isSafeInteger(count) || count < 0) return;
    if (number === null ? count !== 0 : !Number.isSafeInteger(number) || number <= 0) return;
    if (nativeCount?.number === number && nativeCount.count === count) return;
    nativeCount = {number, count};
    cancelSync();
    syncAttempt = 0;
    scheduleSync();
    render();
  });
  document.addEventListener('day-lab:reply-count', event => {
    const {parentId, count} = event.detail || {};
    if (!Number.isSafeInteger(count) || count < 0 || !community.comments.some(comment => comment.id === parentId)) return;
    const projected = community.replyCounts?.[parentId] ?? 0;
    if (projected === count) {
      if (!pendingReplyCounts.has(parentId)) return;
      settleReplyCount(parentId, projected);
    } else {
      if (pendingReplyCounts.get(parentId)?.count === count) return;
      pendingReplyCounts.set(parentId, {from: projected, count});
      if (replyParentId === parentId) {
        replySyncStarted = true;
        replyUpdated = false;
      }
    }
    cancelSync();
    syncAttempt = 0;
    scheduleSync();
    render();
  });
  document.addEventListener('day-lab:language', render);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastRequest >= 15000) refresh(true);
    scheduleSync();
  });
  render();
  refresh();
})();
