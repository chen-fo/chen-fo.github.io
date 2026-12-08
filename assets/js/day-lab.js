(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const catalog = JSON.parse(byId('lab-catalog').textContent);
  const publicIds = new Set(catalog.map(project => project.id));
  const storageKey = 'day-lab-v2';
  const legacyKey = 'dorm-drink-menu-v1';
  const favoritesFilter = Symbol('favorites');
  const suggestedKinds = Array.from(byId('kindOptions').options, option => option.value);
  let filter = null;
  let selectedId = null;
  let trialProjectId = null;
  let noticeTimer;

  function element(tag, value, className) {
    const el = document.createElement(tag);
    if (value != null) el.textContent = value;
    if (className) el.className = className;
    return el;
  }

  function button(label, action, className = 'btn') {
    const el = element('button', label, className);
    el.type = 'button';
    el.addEventListener('click', action);
    return el;
  }

  function notify(message) {
    const notice = byId('notice');
    clearTimeout(noticeTimer);
    notice.textContent = message;
    notice.hidden = false;
    noticeTimer = setTimeout(() => {
      notice.textContent = '';
      notice.hidden = true;
    }, 4500);
  }

  const nonempty = value => typeof value === 'string' && value.trim().length > 0;

  function hasInstructions(item) {
    return item && nonempty(item.steps) &&
      (item.tip == null || typeof item.tip === 'string') &&
      Array.isArray(item.ingredients) && item.ingredients.length > 0 &&
      item.ingredients.every(pair => Array.isArray(pair) && pair.length === 2 &&
        nonempty(pair[0]) && typeof pair[1] === 'string');
  }

  function readState(data, legacy = false) {
    if (!data || !Array.isArray(data.custom) || !Array.isArray(data.favorites)) {
      throw new Error('缺少项目或收藏列表');
    }
    const ids = new Set(publicIds);
    const custom = data.custom.map(project => {
      if (!hasInstructions(project) || !nonempty(project.name) || !nonempty(project.kind) ||
          !nonempty(project.id) || !/^user-[\w-]+$/.test(project.id) || ids.has(project.id) ||
          (project.emoji != null && typeof project.emoji !== 'string')) {
        throw new Error('个人项目的材料、名称或标识不正确');
      }
      ids.add(project.id);
      const { id, name, emoji, kind, ingredients, steps, tip } = project;
      return { id, name, emoji: emoji || '🧰', kind, ingredients, steps, tip: tip || '' };
    });
    if (!data.favorites.every(nonempty)) throw new Error('收藏格式不正确');
    const trials = legacy ? [] : data.trials;
    if (!Array.isArray(trials) || !trials.every(trial =>
      hasInstructions(trial) && nonempty(trial.projectId) &&
      nonempty(trial.date) && Number.isFinite(Date.parse(trial.date)))) {
      throw new Error('试验记录格式不正确');
    }
    return { custom, favorites: [...new Set(data.favorites)], trials };
  }

  let state = { custom: [], favorites: [], trials: [] };
  try {
    const current = localStorage.getItem(storageKey);
    const legacy = current ? null : localStorage.getItem(legacyKey);
    if (current) state = readState(JSON.parse(current));
    if (legacy) {
      state = readState(JSON.parse(legacy), true);
      localStorage.setItem(storageKey, JSON.stringify(state));
    }
  } catch {
    notify('无法读取浏览器记录，可导入之前的 JSON 备份。');
  }

  function save(message) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      notify(message);
    } catch {
      notify('更改已暂存于本页；请在离开前导出备份。');
    }
  }

  function allProjects() {
    return [...catalog, ...state.custom];
  }

  function trialHistory(project) {
    const personal = state.trials.filter(trial => trial.projectId === project.id);
    return [...(project.trials || []), ...personal].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  }

  function activeFilter(value, label) {
    const item = button(label, () => {
      filter = value;
      render();
      byId('filters').querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
    });
    item.classList.toggle('active', filter === value);
    item.setAttribute('aria-pressed', String(filter === value));
    return item;
  }

  function render() {
    const projects = allProjects();
    const categories = [...new Set(projects.map(project => project.kind))];
    if (typeof filter === 'string' && !categories.includes(filter)) filter = null;

    byId('filters').replaceChildren(
      activeFilter(null, '全部'),
      ...categories.map(kind => activeFilter(kind, kind)),
      activeFilter(favoritesFilter, '★ 收藏')
    );
    const options = new Set([...categories, ...suggestedKinds]);
    byId('kindOptions').replaceChildren(...Array.from(options, kind => {
      const option = element('option');
      option.value = kind;
      return option;
    }));

    const query = byId('search').value.trim().toLowerCase();
    const visible = projects.filter(project => {
      if (filter === favoritesFilter && !state.favorites.includes(project.id)) return false;
      if (typeof filter === 'string' && project.kind !== filter) return false;
      const terms = [project.name, project.kind, ...project.ingredients.flat()];
      return terms.join(' ').toLowerCase().includes(query);
    });
    const selected = visible.find(project => project.id === selectedId) || visible[0];
    selectedId = selected ? selected.id : null;
    const tiles = byId('tiles');
    tiles.replaceChildren(...visible.map(project => {
      const item = button('', () => {
        selectedId = project.id;
        render();
        const detail = byId('detail');
        detail.focus({ preventScroll: true });
        if (detail.getBoundingClientRect().top > window.innerHeight - 100) {
          detail.scrollIntoView({ block: 'start' });
        }
      }, 'tile');
      const icon = element('span', project.emoji, 'emoji');
      icon.setAttribute('aria-hidden', 'true');
      item.append(icon, element('span', project.name, 'name'));
      item.classList.toggle('selected', project.id === selectedId);
      item.setAttribute('aria-pressed', String(project.id === selectedId));
      return item;
    }));
    byId('detail').hidden = !selected;
    if (selected) {
      renderDetail(selected);
    } else {
      const message = filter === favoritesFilter && !query ? '还没有收藏的项目。' : '没有找到符合条件的项目。';
      tiles.append(element('p', message, 'muted'));
      byId('detail').replaceChildren();
    }
  }

  function materialRows(ingredients) {
    return ingredients.map(([name, amount]) => {
      const row = element('div', null, 'ingredient');
      row.append(element('span', name), element('b', amount || '适量'));
      return row;
    });
  }

  function dateLabel(value) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    return new Date(value).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function renderDetail(project) {
    const detail = byId('detail');
    const header = element('div', null, 'cardheader');
    header.append(element('h2', project.emoji + ' ' + project.name), element('span', project.kind, 'pill'));
    detail.replaceChildren(header, element('h3', '材料与用量'), ...materialRows(project.ingredients),
      element('div', null, 'divider'), element('h3', '制作方法'), element('p', project.steps, 'steps'));
    if (project.tip) detail.append(element('p', '💡 ' + project.tip, 'muted trial-note'));

    const actions = element('div', null, 'buttons');
    const favorite = state.favorites.includes(project.id);
    const star = button(favorite ? '★ 已收藏' : '☆ 收藏', () => {
      state.favorites = favorite ? state.favorites.filter(id => id !== project.id) : [...state.favorites, project.id];
      save(favorite ? '已取消收藏' : '已收藏');
      render();
    });
    star.setAttribute('aria-pressed', String(favorite));
    actions.append(button('记录试验', () => openEditor(project), 'btn primary'), star,
      button('复制项目', () => copyProject(project)));
    if (!publicIds.has(project.id)) actions.append(button('删除项目', () => deleteProject(project)));
    detail.append(actions);

    const trials = trialHistory(project);
    if (trials.length) {
      detail.append(element('div', null, 'divider'), element('h3', '试验记录'));
      for (let index = trials.length - 1; index >= 0; index--) {
        const trial = trials[index];
        const entry = element('details', null, 'trial');
        entry.append(element('summary', dateLabel(trial.date) + ' · 第 ' + (index + 1) + ' 次试验'),
          element('h4', '材料与用量'), ...materialRows(trial.ingredients),
          element('h4', '制作方法'), element('p', trial.steps, 'steps'));
        if (trial.tip) entry.append(element('h4', '试验结果'), element('p', trial.tip, 'trial-note'));
        detail.append(entry);
      }
    }
  }

  async function copyProject(project) {
    const content = [project.name, ...project.ingredients.map(row => row.join('：')), project.steps, project.tip];
    try {
      await navigator.clipboard.writeText(content.filter(Boolean).join('\n'));
      notify('项目内容已复制');
    } catch {
      notify('浏览器未允许复制，可在详情中选择文字复制。');
    }
  }

  function deleteProject(project) {
    if (publicIds.has(project.id) || !confirm('删除「' + project.name + '」和它在此浏览器中的试验记录？')) return;
    state.custom = state.custom.filter(item => item.id !== project.id);
    state.favorites = state.favorites.filter(id => id !== project.id);
    state.trials = state.trials.filter(trial => trial.projectId !== project.id);
    save('项目已删除');
    render();
  }

  const form = byId('recipeForm');
  const dialog = byId('editor');
  function openEditor(project = null) {
    form.reset();
    for (const field of form.querySelectorAll('input, textarea')) field.setCustomValidity('');
    trialProjectId = project ? project.id : null;
    byId('editorTitle').textContent = project ? '记录试验' : '添加项目';
    byId('tipLabel').textContent = project ? '试验结果（可选）' : '备注';
    byId('recipeName').readOnly = Boolean(project);
    byId('recipeEmoji').readOnly = Boolean(project);
    byId('recipeKind').readOnly = Boolean(project);
    byId('recipeName').value = project ? project.name : '';
    byId('recipeEmoji').value = project ? project.emoji : '🧰';
    byId('recipeKind').value = project ? project.kind : '';
    if (project) {
      const history = trialHistory(project);
      const previous = history[history.length - 1] || project;
      byId('recipeIngredients').value = previous.ingredients.map(row => row.join('：')).join('\n');
      byId('recipeSteps').value = previous.steps;
    }
    form.querySelector('[type="submit"]').textContent = project ? '保存试验' : '保存项目';
    dialog.showModal();
    byId(project ? 'recipeIngredients' : 'recipeName').focus();
  }

  function parseIngredients(value) {
    return value.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
      const separator = line.search(/[:：]/);
      if (separator === -1) return [line, '适量'];
      return [line.slice(0, separator).trim(), line.slice(separator + 1).trim() || '适量'];
    });
  }

  function showFieldError(id, message) {
    const field = byId(id);
    field.setCustomValidity(message);
    field.reportValidity();
  }

  form.addEventListener('input', event => event.target.setCustomValidity(''));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const ingredients = parseIngredients(byId('recipeIngredients').value);
    const steps = byId('recipeSteps').value.trim();
    const tip = byId('recipeTip').value.trim();
    if (!steps) return showFieldError('recipeSteps', '请填写制作方法。');
    if (!hasInstructions({ ingredients, steps, tip })) return showFieldError('recipeIngredients', '请填写材料名称。');
    if (trialProjectId) {
      if (!allProjects().some(project => project.id === trialProjectId)) {
        dialog.close();
        return notify('这个项目已被移除。');
      }
      state.trials.push({ projectId: trialProjectId, date: new Date().toISOString(), ingredients, steps, tip });
      selectedId = trialProjectId;
      save('试验记录已保存');
    } else {
      const name = byId('recipeName').value.trim();
      const kind = byId('recipeKind').value.trim();
      if (!name) return showFieldError('recipeName', '请填写项目名称。');
      if (!kind) return showFieldError('recipeKind', '请填写项目类别。');
      const id = 'user-' + crypto.getRandomValues(new Uint32Array(4)).join('-');
      const emoji = byId('recipeEmoji').value.trim() || '🧰';
      state.custom.push({ id, name, kind, emoji, ingredients, steps, tip });
      selectedId = id;
      filter = null;
      byId('search').value = '';
      save('项目已保存');
    }
    dialog.close();
    render();
  });

  function exportBackup() {
    const data = { format: 'day-lab', version: 2, ...state };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = element('a');
    link.href = url;
    link.download = 'day-lab-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importBackup(event) {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const legacy = data && data.format === 'dorm-drink-menu' && data.version === 1;
      if (!legacy && !(data && data.format === 'day-lab' && data.version === 2)) {
        throw new Error('请选择 day lab 或旧版饮品菜单导出的备份');
      }
      const restored = readState(data, legacy);
      if (!confirm('用备份替换当前浏览器中的个人项目、试验记录和收藏？')) return;
      state = restored;
      selectedId = null;
      filter = null;
      byId('search').value = '';
      save('备份已导入');
      render();
    } catch (error) {
      notify('无法导入：' + error.message);
    } finally {
      event.target.value = '';
    }
  }

  window.addEventListener('storage', event => {
    if (event.key !== storageKey) return;
    try {
      state = event.newValue ? readState(JSON.parse(event.newValue)) : { custom: [], favorites: [], trials: [] };
      render();
    } catch {
      notify('另一个页面的更改无法读取。');
    }
  });

  byId('search').addEventListener('input', render);
  byId('newRecipe').addEventListener('click', () => openEditor());
  byId('close').addEventListener('click', () => dialog.close());
  byId('export').addEventListener('click', exportBackup);
  byId('import').addEventListener('click', () => byId('file').click());
  byId('file').addEventListener('change', importBackup);
  render();
})();
