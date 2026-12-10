(() => {
  'use strict';

  const base = '/day-lab/admin/';
  const kinds = {
    post: ['Posts', '帖子'],
    playlist: ['Playlists', '歌单'],
    section: ['Sections', '分栏']
  };
  const newLabels = {
    post: ['New post', '新建帖子'],
    playlist: ['New playlist', '新建歌单'],
    section: ['New section', '新建分栏']
  };
  const blockTypes = {
    text: ['Paragraph', '正文'],
    heading: ['Heading', '小标题'],
    image: ['Image', '图片'],
    link: ['Link', '链接']
  };
  const byId = name => document.getElementById('day-lab-admin-' + name);
  const tabs = byId('tabs');
  const library = byId('library');
  const editor = byId('editor');
  const status = byId('status');
  const dialog = byId('preview');
  const preview = byId('preview-content');
  const signIn = byId('sign-in');
  const workspace = byId('workspace');
  const workerUrl = document.getElementById('site-assistant')?.dataset.api;
  const chinese = () => window.dayLabLocale?.language === 'zh-CN';
  const text = (en, zh) => chinese() ? zh : en;
  const tr = label => text(...label);

  let account, ready, loaded, busy, dirty, current, message, messageError;
  let items = [];
  let kind = 'post';
  let previewVersion = 0;
  const previewUrls = new Set();

  function node(tag, value, className) {
    const element = document.createElement(tag);
    if (value != null) element.textContent = value;
    if (className) element.className = className;
    return element;
  }

  function button(label, action, className = 'btn') {
    const control = node('button', label, className);
    control.type = 'button';
    control.addEventListener('click', action);
    return control;
  }

  function setStatus(label, error = false) {
    message = label;
    messageError = error;
    renderStatus();
  }

  function renderStatus() {
    status.textContent = message ? tr(message) : '';
    status.toggleAttribute('data-error', Boolean(messageError));
  }

  function errorLabel(error) {
    const labels = {
      invalid: ['Check that the titles, links, and required text are complete.', '请检查标题、链接和必填文字是否完整。'],
      unauthorized: ['Your session expired. Sign in with GitHub again.', '登录已过期，请重新用 GitHub 登录。'],
      forbidden: ['Only the site owner can manage content.', '只有站主可以管理内容。'],
      conflict: ['This item was changed elsewhere. Review the latest version and try again.', '此内容在别处已修改，请查看最新版本再试。'],
      too_large: ['This file or draft is too large.', '文件或草稿超过大小限制。'],
      unsupported_image: ['Use a JPG, PNG, WebP, or GIF image.', '请使用 JPG、PNG、WebP 或 GIF 图片。']
    };
    return labels[error?.message] || ['Could not save the change. Try again.', '暂时无法完成操作，请重试。'];
  }

  function title(item) {
    const {data} = item;
    const other = item.kind === 'playlist' ? data.zh?.title : data.titleZh;
    return (chinese() ? other || data.title : data.title || other) || text('Untitled', '无标题');
  }

  function savedItem() {
    return current && items.find(item => item.kind === current.kind && item.id === current.id);
  }

  function confirmLeave() {
    return !dirty || window.confirm(text('Leave without saving these changes?', '要离开并放弃未保存的修改吗？'));
  }

  function select(item, nextKind = kind) {
    if (busy || !confirmLeave()) return false;
    dirty = false;
    kind = nextKind;
    current = item ? structuredClone(item) : null;
    setStatus(null);
    render();
    return true;
  }

  function newItem() {
    const order = Math.max(0, ...items.filter(item => item.kind === kind).map(item => Number(item.data.order) || 0)) + 1;
    const section = items.find(item => item.kind === 'section' && item.id === 'places')?.id || 'places';
    const data = {
      post: {section, blocks: [{type: 'text', text: ''}], blocksZh: [], order},
      playlist: {tracks: [], zh: {}, order},
      section: {order}
    };
    if (select({id: crypto.randomUUID(), kind, data: data[kind]})) editor.querySelector('input')?.focus();
  }

  function changed() {
    dirty = true;
    setStatus(null);
  }

  function field(label, object, key, options = {}) {
    const labelElement = node('label', null, 'admin-field');
    const name = node('span', tr(label));
    const control = document.createElement(options.rows ? 'textarea' : options.choices ? 'select' : 'input');
    if (options.rows) control.rows = options.rows;
    if (options.type) control.type = options.type;
    if (options.type === 'number') {
      control.min = '0';
      control.max = '100000';
    }
    if (options.maxLength) control.maxLength = options.maxLength;
    if (options.choices) {
      for (const [value, name] of options.choices) {
        const choice = node('option', name);
        choice.value = value;
        control.append(choice);
      }
    }
    control.value = object[key] ?? '';
    control.addEventListener('input', () => {
      object[key] = options.type === 'number' ? control.valueAsNumber || 0 : control.value;
      changed();
    });
    labelElement.append(name, control);
    return labelElement;
  }

  function columns(...fields) {
    const group = node('div', null, 'admin-fields');
    group.append(...fields);
    return group;
  }

  function translations(data, key, chineseKey, labels, maxLength) {
    return columns(field(labels[0], data, key, {maxLength}), field(labels[1], data, chineseKey, {maxLength}));
  }

  function titleFields(data) {
    return translations(data, 'title', 'titleZh', [
      ['Title (English)', '英文标题'], ['Title (Chinese)', '中文标题']
    ], 180);
  }

  function orderField(data) {
    return field(['Display order', '显示顺序'], data, 'order', {type: 'number'});
  }

  function imageField(object, key, label, captionKey, captionLabel) {
    const group = node('div', null, 'admin-assets');
    const imageUrl = field(label, object, key, {maxLength: 1600});
    const uploadLabel = node('label', null, 'admin-upload');
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp,image/gif';
    uploadLabel.append(node('span', text('Upload image · up to 3 MB', '上传图片 · 最大 3 MB')), input);
    group.append(imageUrl, uploadLabel, field(captionLabel, object, captionKey, {maxLength: 500}));
    input.addEventListener('change', async () => {
      const [file] = input.files;
      if (!file || busy || !account?.viewer?.owner) return;
      if (file.size > 3 * 1024 * 1024) {
        setStatus(errorLabel({message: 'too_large'}), true);
        input.value = '';
        return;
      }
      const item = current;
      lock(true);
      setStatus(['Uploading image…', '正在上传图片…']);
      try {
        const response = await account.requestRaw(base + 'image', {method: 'POST', body: file});
        const result = await response.json();
        if (!response.ok) throw new Error(result?.error || 'unavailable');
        if (!/^\/day-lab\/image\/[a-zA-Z0-9._-]+$/.test(result?.url || '')) throw new Error('unavailable');
        if (item === current) {
          object[key] = result.url;
          changed();
          const urlField = imageUrl.querySelector('input');
          if (urlField.isConnected) urlField.value = result.url;
          else render();
          setStatus(['Image ready. Save the draft or publish to keep it with this item.', '图片已上传。保存草稿或发布后，图片会随内容保留。']);
        }
      } catch (error) {
        if (item === current) setStatus(errorLabel(error), true);
      } finally {
        input.value = '';
        lock(false);
      }
    });
    return group;
  }

  function sortableRow(list, index, label) {
    const row = node('div', null, 'admin-repeat');
    const controls = node('div', null, 'admin-block-controls');
    const position = index + 1;
    controls.append(node('strong', label + ' ' + position));
    function changePosition(to) {
      const section = [...editor.querySelectorAll('.admin-part')].indexOf(row.closest('.admin-part'));
      const [item] = list.splice(index, 1);
      if (to !== null) list.splice(to, 0, item);
      changed();
      renderEditor();
      const rows = editor.querySelectorAll('.admin-part')[section]?.querySelectorAll('.admin-repeat');
      rows?.[Math.min(to ?? index, rows.length - 1)]?.querySelector('input, textarea')?.focus();
    }
    const up = button('↑', () => changePosition(index - 1));
    const down = button('↓', () => changePosition(index + 1));
    up.disabled = index === 0;
    down.disabled = index === list.length - 1;
    up.setAttribute('aria-label', text('Move up', '上移') + ' · ' + label + ' ' + position);
    down.setAttribute('aria-label', text('Move down', '下移') + ' · ' + label + ' ' + position);
    const remove = button(text('Remove', '删除'), () => changePosition(null));
    remove.setAttribute('aria-label', text('Remove', '删除') + ' · ' + label + ' ' + position);
    controls.append(up, down, remove);
    row.append(controls);
    return row;
  }

  function postBlocks(data, key, label) {
    const panel = node('section', null, 'admin-part');
    panel.append(node('h3', tr(label)));
    const blocks = data[key] ??= [];
    blocks.forEach((block, index) => {
      const row = sortableRow(blocks, index, tr(blockTypes[block.type]));
      if (block.type === 'heading') row.append(field(['Heading', '小标题'], block, 'text', {maxLength: 180}));
      if (block.type === 'text') row.append(field(['Paragraph', '正文'], block, 'text', {rows: 5, maxLength: 16000}));
      if (block.type === 'link') row.append(columns(field(['Link label', '链接文字'], block, 'text', {maxLength: 300}),
        field(['Link address', '链接地址'], block, 'url', {maxLength: 1600})));
      if (block.type === 'image') row.append(
        imageField(block, 'url', ['Image address', '图片地址'], 'alt', ['Image description', '图片替代文字']),
        field(['Visible caption', '图片下方说明'], block, 'text', {maxLength: 500})
      );
      panel.append(row);
    });
    const actions = node('div', null, 'admin-actions');
    for (const [type, label] of Object.entries(blockTypes)) {
      const add = button('+ ' + tr(label), () => {
        blocks.push({type});
        changed();
        renderEditor();
        const panelIndex = key === 'blocks' ? 0 : 1;
        const field = [...editor.querySelectorAll('.admin-part')][panelIndex]?.querySelectorAll('.admin-repeat');
        field?.[field.length - 1]?.querySelector('input, textarea')?.focus();
      });
      add.disabled = blocks.length >= 120;
      actions.append(add);
    }
    panel.append(actions);
    return panel;
  }

  function postFields(data) {
    const sectionChoices = items.filter(item => item.kind === 'section')
      .sort((a, b) => (a.data.order || 0) - (b.data.order || 0))
      .map(item => [item.id, title(item)]);
    if (!sectionChoices.some(([id]) => data.section === id)) sectionChoices.push([data.section, data.section]);
    return [
      titleFields(data),
      columns(field(['Section', '分栏'], data, 'section', {choices: sectionChoices}), orderField(data)),
      imageField(data, 'cover', ['Cover image address', '封面图片地址'], 'coverAlt', ['Cover description', '封面说明']),
      postBlocks(data, 'blocks', ['English body', '英文正文']),
      postBlocks(data, 'blocksZh', ['Chinese body', '中文正文'])
    ];
  }

  function playlistFields(data) {
    const zh = data.zh ??= {};
    const tracks = data.tracks ??= [];
    const panel = node('section', null, 'admin-part');
    panel.append(node('h3', text('Tracks', '曲目')));
    tracks.forEach((track, index) => {
      const other = track.zh ??= {};
      const row = sortableRow(tracks, index, text('Track', '曲目'));
      row.append(
        columns(field(['Song name', '歌名'], track, 'title', {maxLength: 180}), field(['Song link', '歌曲链接'], track, 'url', {maxLength: 1600})),
        columns(field(['Artist (English)', '歌手英文名'], track, 'artist', {maxLength: 180}),
          field(['Artist link (English)', '歌手英文链接'], track, 'artist_url', {maxLength: 1600})),
        columns(field(['Artist (Chinese)', '歌手中文名'], other, 'artist', {maxLength: 180}),
          field(['Artist link (Chinese)', '歌手中文链接'], other, 'artist_url', {maxLength: 1600}))
      );
      panel.append(row);
    });
    const add = button(text('Add track', '添加曲目'), () => {
      tracks.push({id: crypto.randomUUID()});
      changed();
      renderEditor();
      [...editor.querySelectorAll('.admin-repeat')].at(-1)?.querySelector('input')?.focus();
    });
    add.disabled = tracks.length >= 100;
    panel.append(add);
    return [
      columns(field(['Title (English)', '英文标题'], data, 'title', {maxLength: 180}),
        field(['Title (Chinese)', '中文标题'], zh, 'title', {maxLength: 180})),
      columns(field(['Description (English)', '英文简介'], data, 'description', {rows: 4, maxLength: 5000}),
        field(['Description (Chinese)', '中文简介'], zh, 'description', {rows: 4, maxLength: 5000})),
      orderField(data),
      imageField(data, 'cover', ['Cover image address', '封面图片地址'], 'coverAlt', ['Cover description', '封面说明']),
      panel
    ];
  }

  function renderLibrary() {
    const create = button(tr(newLabels[kind]), newItem, 'btn primary');
    create.disabled = Boolean(busy);
    const list = node('ul', null, 'admin-list');
    const entries = items.filter(item => item.kind === kind).sort((a, b) => (a.data.order || 0) - (b.data.order || 0));
    for (const item of entries) {
      const row = node('li');
      const control = button(title(item), () => select(item), 'btn admin-item');
      const state = item.published
        ? item.hasDraft ? text('Published · draft changes', '已发布 · 有草稿修改') : text('Published', '已发布')
        : text('Draft', '草稿');
      control.append(node('small', state));
      control.setAttribute('aria-pressed', String(current?.id === item.id));
      control.disabled = Boolean(busy);
      row.append(control);
      list.append(row);
    }
    library.replaceChildren(create, entries.length ? list : node('p', text('Nothing here yet.', '暂时没有内容。'), 'muted'));
  }

  function renderEditor() {
    if (!current) {
      editor.replaceChildren(node('p', text('Open an item or create a new one.', '打开一条内容，或新建一条。'), 'muted'));
      return;
    }
    const {data, kind} = current;
    const existing = savedItem();
    const fields = node('fieldset');
    fields.disabled = Boolean(busy);
    if (kind === 'post') fields.append(...postFields(data));
    if (kind === 'playlist') fields.append(...playlistFields(data));
    if (kind === 'section') fields.append(titleFields(data), orderField(data));

    const actions = node('div', null, 'admin-actions admin-form-actions');
    actions.append(
      button(text('Preview', '预览'), openPreview),
      button(text('Save draft', '保存草稿'), () => save('draft')),
      button(text('Publish', '发布'), () => save('publish'), 'btn primary')
    );
    if (existing?.published) {
      actions.append(button(text('Unpublish', '下架'), () => save('unpublish'), 'btn admin-danger'));
    }
    if (existing?.hasDraft) {
      actions.append(button(text('Discard draft', '丢弃草稿'), () => save('discard'), 'btn admin-danger'));
    }
    fields.append(actions);
    editor.replaceChildren(node('h3', existing ? title(current) : tr(newLabels[kind])), fields);
  }

  function render() {
    byId('title').textContent = text('Manage Day Lab', '内容管理');
    byId('recipes').textContent = text('Manage recipes', '管理配方');
    byId('preview-title').textContent = text('Preview', '预览');
    byId('close-preview').textContent = text('Close', '关闭');
    signIn.textContent = text('Sign in with GitHub', '用 GitHub 登录');
    const own = Boolean(ready && account?.viewer?.owner);
    const shown = own && loaded;
    byId('owner').textContent = shown ? '@' + account.viewer.login : '';
    workspace.hidden = !shown;
    signIn.hidden = !(ready && account && !account.viewer);
    if (shown) {
      tabs.replaceChildren(...Object.entries(kinds).map(([key, label]) => {
        const tab = button(tr(label), () => select(null, key));
        tab.setAttribute('aria-pressed', String(key === kind));
        tab.disabled = Boolean(busy);
        return tab;
      }));
      renderLibrary();
      renderEditor();
    } else {
      tabs.replaceChildren();
      library.replaceChildren();
      editor.replaceChildren();
    }
    renderStatus();
  }

  function lock(active) {
    busy = active;
    const fields = editor.querySelector('fieldset');
    if (fields) fields.disabled = active;
    for (const control of [...tabs.querySelectorAll('button'), ...library.querySelectorAll('button')]) {
      control.disabled = active;
    }
  }

  function prepared() {
    const data = structuredClone(current.data);
    if (current.kind === 'post') {
      for (const key of ['blocks', 'blocksZh']) {
        data[key] = data[key].filter(block => block.url?.trim() || block.text?.trim() || block.alt?.trim());
      }
    }
    if (current.kind === 'playlist') {
      data.tracks = data.tracks.filter(track => track.title?.trim() || track.url?.trim() ||
        track.artist?.trim() || track.artist_url?.trim() || track.zh?.artist?.trim() || track.zh?.artist_url?.trim());
    }
    return data;
  }

  async function save(action) {
    if (!current || busy || !account?.viewer?.owner) return;
    if ((action === 'draft' || action === 'publish') && !editor.reportValidity()) return;
    if ((action === 'unpublish' || action === 'discard') && !confirmLeave()) return;
    if (action === 'unpublish' && !window.confirm(text('Unpublish this item?', '要下架这条内容吗？'))) return;
    if (action === 'discard' && !window.confirm(text('Discard this draft?', '要丢弃这份草稿吗？'))) return;
    const item = current;
    const {id, kind} = item;
    const data = prepared();
    if (action === 'publish' && !(data.title?.trim() || data.titleZh?.trim() || data.zh?.title?.trim())) {
      setStatus(['Enter a title in at least one language.', '请至少填写一种语言的标题。'], true);
      editor.querySelector('input')?.focus();
      return;
    }
    lock(true);
    setStatus(['Saving…', '正在保存…']);
    try {
      const result = await account.request(base + 'content', {method: 'PUT', body: {id, kind, data, action}});
      if (item !== current || !account.viewer?.owner) return;
      if (!Object.hasOwn(result, 'item')) throw new Error('unavailable');
      items = items.filter(row => row.id !== id || row.kind !== kind);
      if (result.item) items.push(result.item);
      dirty = false;
      current = result.item ? structuredClone(result.item) : null;
      const labels = {
        draft: ['Draft saved.', '草稿已保存。'],
        publish: ['Published to Day Lab.', '已发布到生活实验室。'],
        unpublish: ['Unpublished. The draft is still available here.', '已下架。你仍可在这里修改草稿。'],
        discard: ['Draft discarded.', '草稿已丢弃。']
      };
      setStatus(labels[action]);
      render();
      if (!current) library.querySelector('button')?.focus();
    } catch (error) {
      if (item === current) setStatus(errorLabel(error), true);
    } finally {
      lock(false);
    }
  }

  function safeUrl(value, image = false) {
    if (!value) return null;
    try {
      const root = image && value.startsWith('/day-lab/image/') ? workerUrl : location.origin;
      const url = new URL(value, root);
      return url.protocol === 'https:' || url.origin === location.origin ? url : null;
    } catch {
      return null;
    }
  }

  function addPreviewImage(parent, value, alt, caption) {
    const url = safeUrl(value, true);
    if (!url) return;
    const image = node('img');
    image.alt = alt || '';
    const figure = node('figure');
    figure.append(image);
    if (caption) figure.append(node('figcaption', caption));
    parent.append(figure);
    if (value.startsWith('/day-lab/image/')) {
      const version = previewVersion;
      account.requestRaw(value.replace('/day-lab/', base)).then(response => {
        if (!response.ok) throw new Error('unavailable');
        return response.blob();
      }).then(blob => {
        if (previewVersion !== version || !dialog.open) return;
        const src = URL.createObjectURL(blob);
        previewUrls.add(src);
        image.src = src;
      }).catch(() => {
        if (image.isConnected) figure.append(node('p', text('Image unavailable.', '暂时无法加载图片。'), 'muted'));
      });
    } else {
      image.src = url.href;
    }
  }

  function openPreview() {
    if (!current) return;
    const data = prepared();
    preview.replaceChildren(node('h3', title(current)));
    addPreviewImage(preview, data.cover, data.coverAlt);
    if (current.kind === 'post') {
      const preferred = chinese() ? data.blocksZh : data.blocks;
      const blocks = preferred.length ? preferred : chinese() ? data.blocks : data.blocksZh;
      for (const block of blocks) {
        if (block.type === 'text') preview.append(node('p', block.text));
        if (block.type === 'heading') preview.append(node('h4', block.text));
        if (block.type === 'image') addPreviewImage(preview, block.url, block.alt, block.text);
        if (block.type === 'link') {
          const url = safeUrl(block.url);
          if (!url) continue;
          const link = node('a', block.text || url.hostname);
          link.href = url.href;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          const paragraph = node('p');
          paragraph.append(link);
          preview.append(paragraph);
        }
      }
    }
    if (current.kind === 'playlist') {
      const description = chinese() ? data.zh?.description || data.description : data.description || data.zh?.description;
      if (description) preview.append(node('p', description));
      const tracks = node('ol');
      for (const track of data.tracks) {
        const artist = chinese() ? track.zh?.artist || track.artist : track.artist || track.zh?.artist;
        tracks.append(node('li', [track.title, artist].filter(Boolean).join(' · ')));
      }
      preview.append(tracks);
    }
    dialog.showModal();
  }

  byId('close-preview').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    previewVersion++;
    for (const url of previewUrls) URL.revokeObjectURL(url);
    previewUrls.clear();
    preview.replaceChildren();
  });
  editor.addEventListener('submit', event => event.preventDefault());
  window.addEventListener('beforeunload', event => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });

  async function updateAccount() {
    if (!ready) return;
    if (!account.viewer?.owner) {
      loaded = false;
      current = null;
      dirty = false;
      items = [];
      if (dialog.open) dialog.close();
      if (account.viewer) setStatus(errorLabel({message: 'forbidden'}), true);
      else setStatus(['Sign in with the site owner’s GitHub account.', '请用站主的 GitHub 账号登录。']);
      render();
      return;
    }
    if (loaded || busy) return;
    lock(true);
    setStatus(['Loading Day Lab…', '正在加载生活实验室…']);
    try {
      const result = await account.request(base + 'content');
      if (!account.viewer?.owner) return;
      if (!Array.isArray(result.items)) throw new Error('unavailable');
      items = result.items;
      loaded = true;
      setStatus(null);
      render();
    } catch {
      if (account.viewer?.owner) {
        setStatus(['Could not load the editor. Reload this page to retry.', '后台暂时无法加载，请刷新页面重试。'], true);
      }
    } finally {
      lock(false);
    }
  }

  async function connect(value) {
    account = value;
    await account.ready;
    ready = true;
    await updateAccount();
  }

  signIn.addEventListener('click', async () => {
    signIn.disabled = true;
    try {
      const started = await account.login({returnHash: '#content-manager'});
      if (!started) setStatus(['Could not start GitHub sign-in. Try again.', '无法打开 GitHub 登录，请重试。'], true);
    } finally {
      signIn.disabled = false;
    }
  });
  document.addEventListener('day-lab:language', render);
  document.addEventListener('site-account:change', updateAccount);
  setStatus(['Checking GitHub sign-in…', '正在检查 GitHub 登录状态…']);
  render();
  if (window.siteAccount) connect(window.siteAccount);
  else if (workerUrl) document.addEventListener('site-account:ready', event => connect(event.detail.account), {once: true});
  else setStatus(['GitHub sign-in is unavailable.', 'GitHub 登录暂时不可用。'], true);
})();
