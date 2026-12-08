(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const locale = window.dayLabLocale;
  const t = key => locale.text(key);
  const catalog = JSON.parse(byId('lab-catalog').textContent);
  const publicIds = new Set(catalog.map(project => project.id));
  const storageKey = 'day-lab-v3';
  const previousKey = 'day-lab-v2';
  const legacyKey = 'dorm-drink-menu-v1';
  const suggestedKinds = Array.from(byId('kindOptions').options, option => option.dataset.kind || option.value);
  const linkedRecipe = new URL(location.href).searchParams.get('recipe');
  let filter = null;
  let selectedId = publicIds.has(linkedRecipe) ? linkedRecipe : null;
  let trialProjectId = null;
  let noticeTimer;
  let noticeKey = '';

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
    noticeKey = message;
    notice.textContent = t(message);
    notice.hidden = false;
    noticeTimer = setTimeout(() => {
      notice.textContent = '';
      notice.hidden = true;
      noticeKey = '';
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
    if (!data || !Array.isArray(data.custom)) {
      throw new Error('Invalid project list');
    }
    const ids = new Set(publicIds);
    const custom = data.custom.map(project => {
      if (!hasInstructions(project) || !nonempty(project.name) || !nonempty(project.kind) ||
          !nonempty(project.id) || !/^user-[\w-]+$/.test(project.id) || ids.has(project.id) ||
          (project.emoji != null && typeof project.emoji !== 'string')) {
        throw new Error('Invalid project details or duplicate ID');
      }
      ids.add(project.id);
      const { id, name, emoji, kind, ingredients, steps, tip } = project;
      return { id, name, emoji: emoji || '🧰', kind, ingredients, steps, tip: tip || '' };
    });
    const trials = legacy ? [] : data.trials;
    if (!Array.isArray(trials) || !trials.every(trial =>
      hasInstructions(trial) && nonempty(trial.projectId) &&
      nonempty(trial.date) && Number.isFinite(Date.parse(trial.date)))) {
      throw new Error('Invalid trial history');
    }
    return { custom, trials };
  }

  let state = { custom: [], trials: [] };
  let storageReadable = true;
  try {
    const current = localStorage.getItem(storageKey) ?? localStorage.getItem(previousKey);
    const legacy = current ? null : localStorage.getItem(legacyKey);
    if (current) state = readState(JSON.parse(current));
    if (legacy) state = readState(JSON.parse(legacy), true);
  } catch {
    storageReadable = false;
    notify('Could not load saved projects on this device.');
  }

  function save(message) {
    if (!storageReadable) return notify('Changes will last only until you close or reload this tab.');
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      notify(message);
    } catch {
      notify('Could not save on this device. Changes will last only until you close or reload this tab.');
    }
  }

  function allProjects() {
    return [...catalog, ...state.custom];
  }

  function canonicalKind(value) {
    return suggestedKinds.find(kind => value === kind || value === locale.category(kind, 'zh-CN')) || value;
  }

  function matchesQuery(project, query) {
    if (!query) return true;
    const kind = canonicalKind(project.kind);
    const terms = [kind, locale.category(kind, 'zh-CN'), project.name, ...project.ingredients.flat()];
    if (publicIds.has(project.id)) {
      const chinese = locale.project(project, 'zh-CN');
      terms.push(chinese.name, ...chinese.ingredients.flat());
    }
    return terms.join(' ').toLowerCase().includes(query);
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
    const categories = [...new Set(projects.map(project => canonicalKind(project.kind)))];
    if (!categories.includes(filter)) filter = null;

    byId('filters').replaceChildren(
      activeFilter(null, t('All')),
      ...categories.map(kind => activeFilter(kind, locale.category(kind)))
    );
    const options = new Set([...categories, ...suggestedKinds]);
    byId('kindOptions').replaceChildren(...Array.from(options, kind => {
      const option = element('option');
      option.dataset.kind = kind;
      option.value = locale.category(kind);
      return option;
    }));

    const query = byId('search').value.trim().toLowerCase();
    const visible = projects.filter(project =>
      (filter === null || canonicalKind(project.kind) === filter) && matchesQuery(project, query));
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
      item.append(icon, element('span', locale.project(project).name, 'name'));
      item.classList.toggle('selected', project.id === selectedId);
      item.setAttribute('aria-pressed', String(project.id === selectedId));
      return item;
    }));
    byId('detail').hidden = !selected;
    if (selected) {
      renderDetail(selected);
    } else {
      tiles.append(element('p', t('No matching projects.'), 'muted'));
      byId('detail').replaceChildren();
    }
    const projectId = publicIds.has(selectedId) ? selectedId : null;
    const url = new URL(location.href);
    if (url.searchParams.get('recipe') !== projectId && /^https?:$/.test(url.protocol)) {
      if (projectId) url.searchParams.set('recipe', projectId);
      else url.searchParams.delete('recipe');
      history.replaceState(history.state, '', url);
    }
    document.dispatchEvent(new CustomEvent('day-lab:select', { detail: { projectId, lang: locale.language } }));
  }

  function materialRows(ingredients) {
    return ingredients.map(([name, amount]) => {
      const row = element('div', null, 'ingredient');
      row.append(element('span', name), element('b', amount || t('as needed')));
      return row;
    });
  }

  function dateLabel(value) {
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
    const date = new Date(dateOnly ? value + 'T00:00:00' : value);
    return date.toLocaleDateString(locale.language, { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function renderDetail(project) {
    const display = locale.project(project);
    const detail = byId('detail');
    const header = element('div', null, 'cardheader');
    header.append(element('h2', project.emoji + ' ' + display.name), element('span', locale.category(canonicalKind(project.kind)), 'pill'));
    detail.replaceChildren(header, element('h3', t('Materials and amounts')), ...materialRows(display.ingredients),
      element('div', null, 'divider'), element('h3', t('Method')), element('p', display.steps, 'steps'));
    if (display.tip) detail.append(element('p', '💡 ' + display.tip, 'muted trial-note'));

    const actions = element('div', null, 'buttons');
    actions.append(button(t('Record trial'), () => openEditor(project), 'btn primary'),
      button(t('Copy project'), () => copyProject(display)));
    if (!publicIds.has(project.id)) actions.append(button(t('Delete project'), () => deleteProject(project)));
    detail.append(actions);

    const trials = trialHistory(project);
    if (trials.length) {
      detail.append(element('div', null, 'divider'), element('h3', t('Trial history')));
      for (let index = trials.length - 1; index >= 0; index--) {
        const trial = trials[index];
        const entry = element('details', null, 'trial');
        const title = t('Trial {number}').replace('{number}', String(index + 1));
        entry.append(element('summary', dateLabel(trial.date) + ' · ' + title),
          element('h4', t('Materials and amounts')), ...materialRows(trial.ingredients),
          element('h4', t('Method')), element('p', trial.steps, 'steps'));
        if (trial.tip) entry.append(element('h4', t('Results')), element('p', trial.tip, 'trial-note'));
        detail.append(entry);
      }
    }
  }

  async function copyProject(project) {
    const separator = locale.language === 'zh-CN' ? '：' : ': ';
    const ingredients = project.ingredients.map(([name, amount]) => name + separator + (amount || t('as needed')));
    const content = [project.name, ...ingredients, project.steps, project.tip];
    try {
      await navigator.clipboard.writeText(content.filter(Boolean).join('\n'));
      notify('Project copied to clipboard.');
    } catch {
      notify('Select the text in the project details to copy it manually.');
    }
  }

  function deleteProject(project) {
    if (publicIds.has(project.id) || !confirm(t('Delete “{name}” and its trials from this browser?').replace('{name}', () => project.name))) return;
    state.custom = state.custom.filter(item => item.id !== project.id);
    state.trials = state.trials.filter(trial => trial.projectId !== project.id);
    save('Project deleted.');
    render();
  }

  const form = byId('recipeForm');
  const dialog = byId('editor');

  function renderEditorLabels(project) {
    byId('editorTitle').textContent = t(project ? 'Record trial' : 'Add project');
    byId('tipLabel').textContent = t(project ? 'Results (optional)' : 'Notes');
    form.querySelector('[type="submit"]').textContent = t(project ? 'Save trial' : 'Save project');
    if (project) {
      byId('recipeName').value = locale.project(project).name;
      byId('recipeKind').value = locale.category(canonicalKind(project.kind));
    }
  }

  function openEditor(project = null) {
    form.reset();
    for (const field of form.querySelectorAll('input, textarea')) field.setCustomValidity('');
    trialProjectId = project ? project.id : null;
    renderEditorLabels(project);
    byId('recipeName').readOnly = Boolean(project);
    byId('recipeEmoji').readOnly = Boolean(project);
    byId('recipeKind').readOnly = Boolean(project);
    byId('recipeEmoji').value = project ? project.emoji : '🧰';
    if (project) {
      const history = trialHistory(project);
      const previous = history[history.length - 1] || locale.project(project);
      byId('recipeIngredients').value = previous.ingredients.map(row => row.join(': ')).join('\n');
      byId('recipeSteps').value = previous.steps;
    }
    dialog.showModal();
    byId(project ? 'recipeIngredients' : 'recipeName').focus();
  }

  function parseIngredients(value) {
    return value.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
      const separator = line.search(/[:：]/);
      if (separator === -1) return [line, ''];
      return [line.slice(0, separator).trim(), line.slice(separator + 1).trim()];
    });
  }

  function showFieldError(id, message) {
    const field = byId(id);
    field.setCustomValidity(t(message));
    field.reportValidity();
  }

  form.addEventListener('input', event => event.target.setCustomValidity(''));
  const requiredMessages = {
    recipeName: 'Enter a project name.',
    recipeKind: 'Enter a category.',
    recipeIngredients: 'Enter a name for each material.',
    recipeSteps: 'Enter the steps for this project.',
  };
  form.addEventListener('invalid', event => {
    const field = event.target;
    if (field.validity.valueMissing && requiredMessages[field.id]) {
      field.setCustomValidity(t(requiredMessages[field.id]));
    }
  }, true);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const ingredients = parseIngredients(byId('recipeIngredients').value);
    const steps = byId('recipeSteps').value.trim();
    const tip = byId('recipeTip').value.trim();
    if (!steps) return showFieldError('recipeSteps', 'Enter the steps for this project.');
    if (!hasInstructions({ ingredients, steps, tip })) return showFieldError('recipeIngredients', 'Enter a name for each material.');
    if (trialProjectId) {
      if (!allProjects().some(project => project.id === trialProjectId)) {
        dialog.close();
        return notify('This project has been removed.');
      }
      state.trials.push({ projectId: trialProjectId, date: new Date().toISOString(), ingredients, steps, tip });
      selectedId = trialProjectId;
      save('Trial saved.');
    } else {
      const name = byId('recipeName').value.trim();
      const kind = canonicalKind(byId('recipeKind').value.trim());
      if (!name) return showFieldError('recipeName', 'Enter a project name.');
      if (!kind) return showFieldError('recipeKind', 'Enter a category.');
      const id = 'user-' + crypto.getRandomValues(new Uint32Array(4)).join('-');
      const emoji = byId('recipeEmoji').value.trim() || '🧰';
      state.custom.push({ id, name, kind, emoji, ingredients, steps, tip });
      selectedId = id;
      filter = null;
      byId('search').value = '';
      save('Project saved.');
    }
    dialog.close();
    render();
  });

  window.addEventListener('storage', event => {
    if (event.key !== storageKey) return;
    try {
      state = event.newValue ? readState(JSON.parse(event.newValue)) : { custom: [], trials: [] };
      storageReadable = true;
      render();
    } catch {
      notify('Could not load the changes from another tab.');
    }
  });

  document.addEventListener('day-lab:language', () => {
    const openedTrials = Array.from(byId('detail').querySelectorAll('details'), entry => entry.open);
    render();
    byId('detail').querySelectorAll('details').forEach((entry, index) => {
      entry.open = Boolean(openedTrials[index]);
    });
    if (dialog.open) {
      renderEditorLabels(allProjects().find(project => project.id === trialProjectId));
      for (const field of form.querySelectorAll('input, textarea')) field.setCustomValidity('');
    }
    if (noticeKey) byId('notice').textContent = t(noticeKey);
  });

  byId('search').addEventListener('input', render);
  byId('newRecipe').addEventListener('click', () => openEditor());
  byId('close').addEventListener('click', () => dialog.close());
  render();
})();
