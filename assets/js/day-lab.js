(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const catalog = JSON.parse(byId('lab-catalog').textContent);
  const publicIds = new Set(catalog.map(project => project.id));
  const storageKey = 'day-lab-v3';
  const previousKey = 'day-lab-v2';
  const legacyKey = 'dorm-drink-menu-v1';
  const suggestedKinds = Array.from(byId('kindOptions').options, option => option.value);
  const linkedRecipe = new URL(location.href).searchParams.get('recipe');
  let filter = null;
  let selectedId = publicIds.has(linkedRecipe) ? linkedRecipe : null;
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
    if (!categories.includes(filter)) filter = null;

    byId('filters').replaceChildren(
      activeFilter(null, 'All'),
      ...categories.map(kind => activeFilter(kind, kind))
    );
    const options = new Set([...categories, ...suggestedKinds]);
    byId('kindOptions').replaceChildren(...Array.from(options, kind => {
      const option = element('option');
      option.value = kind;
      return option;
    }));

    const query = byId('search').value.trim().toLowerCase();
    const visible = projects.filter(project => {
      if (filter !== null && project.kind !== filter) return false;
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
      tiles.append(element('p', 'No matching projects.', 'muted'));
      byId('detail').replaceChildren();
    }
    const projectId = publicIds.has(selectedId) ? selectedId : null;
    const url = new URL(location.href);
    if (url.searchParams.get('recipe') !== projectId && /^https?:$/.test(url.protocol)) {
      if (projectId) url.searchParams.set('recipe', projectId);
      else url.searchParams.delete('recipe');
      history.replaceState(history.state, '', url);
    }
    document.dispatchEvent(new CustomEvent('day-lab:select', { detail: { projectId } }));
  }

  function materialRows(ingredients) {
    return ingredients.map(([name, amount]) => {
      const row = element('div', null, 'ingredient');
      row.append(element('span', name), element('b', amount || 'as needed'));
      return row;
    });
  }

  function dateLabel(value) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    return new Date(value).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function renderDetail(project) {
    const detail = byId('detail');
    const header = element('div', null, 'cardheader');
    header.append(element('h2', project.emoji + ' ' + project.name), element('span', project.kind, 'pill'));
    detail.replaceChildren(header, element('h3', 'Materials and amounts'), ...materialRows(project.ingredients),
      element('div', null, 'divider'), element('h3', 'Method'), element('p', project.steps, 'steps'));
    if (project.tip) detail.append(element('p', '💡 ' + project.tip, 'muted trial-note'));

    const actions = element('div', null, 'buttons');
    actions.append(button('Record trial', () => openEditor(project), 'btn primary'),
      button('Copy project', () => copyProject(project)));
    if (!publicIds.has(project.id)) actions.append(button('Delete project', () => deleteProject(project)));
    detail.append(actions);

    const trials = trialHistory(project);
    if (trials.length) {
      detail.append(element('div', null, 'divider'), element('h3', 'Trial history'));
      for (let index = trials.length - 1; index >= 0; index--) {
        const trial = trials[index];
        const entry = element('details', null, 'trial');
        entry.append(element('summary', dateLabel(trial.date) + ' · Trial ' + (index + 1)),
          element('h4', 'Materials and amounts'), ...materialRows(trial.ingredients),
          element('h4', 'Method'), element('p', trial.steps, 'steps'));
        if (trial.tip) entry.append(element('h4', 'Results'), element('p', trial.tip, 'trial-note'));
        detail.append(entry);
      }
    }
  }

  async function copyProject(project) {
    const content = [project.name, ...project.ingredients.map(row => row.join(': ')), project.steps, project.tip];
    try {
      await navigator.clipboard.writeText(content.filter(Boolean).join('\n'));
      notify('Project copied to clipboard.');
    } catch {
      notify('Select the text in the project details to copy it manually.');
    }
  }

  function deleteProject(project) {
    if (publicIds.has(project.id) || !confirm('Delete “' + project.name + '” and its trials from this browser?')) return;
    state.custom = state.custom.filter(item => item.id !== project.id);
    state.trials = state.trials.filter(trial => trial.projectId !== project.id);
    save('Project deleted.');
    render();
  }

  const form = byId('recipeForm');
  const dialog = byId('editor');
  function openEditor(project = null) {
    form.reset();
    for (const field of form.querySelectorAll('input, textarea')) field.setCustomValidity('');
    trialProjectId = project ? project.id : null;
    byId('editorTitle').textContent = project ? 'Record trial' : 'Add project';
    byId('tipLabel').textContent = project ? 'Results (optional)' : 'Notes';
    byId('recipeName').readOnly = Boolean(project);
    byId('recipeEmoji').readOnly = Boolean(project);
    byId('recipeKind').readOnly = Boolean(project);
    byId('recipeName').value = project ? project.name : '';
    byId('recipeEmoji').value = project ? project.emoji : '🧰';
    byId('recipeKind').value = project ? project.kind : '';
    if (project) {
      const history = trialHistory(project);
      const previous = history[history.length - 1] || project;
      byId('recipeIngredients').value = previous.ingredients.map(row => row.join(': ')).join('\n');
      byId('recipeSteps').value = previous.steps;
    }
    form.querySelector('[type="submit"]').textContent = project ? 'Save trial' : 'Save project';
    dialog.showModal();
    byId(project ? 'recipeIngredients' : 'recipeName').focus();
  }

  function parseIngredients(value) {
    return value.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
      const separator = line.search(/[:：]/);
      if (separator === -1) return [line, 'as needed'];
      return [line.slice(0, separator).trim(), line.slice(separator + 1).trim() || 'as needed'];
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
      const kind = byId('recipeKind').value.trim();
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

  byId('search').addEventListener('input', render);
  byId('newRecipe').addEventListener('click', () => openEditor());
  byId('close').addEventListener('click', () => dialog.close());
  render();
})();
