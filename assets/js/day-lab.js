(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const locale = window.dayLabLocale;
  const t = key => locale.text(key);
  let catalog = JSON.parse(byId('lab-catalog').textContent);
  const linkedRecipe = new URL(location.href).searchParams.get('recipe');
  let awaitingLinkedRecipe = Boolean(linkedRecipe && !catalog.some(project => project.id === linkedRecipe));
  let filter = null;
  let selectedId = linkedRecipe;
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

  function matchesQuery(project, query) {
    if (!query) return true;
    const kind = project.kind;
    const terms = [kind, locale.category(kind, 'zh-CN'), project.name, ...project.ingredients.flat()];
    const chinese = locale.project(project, 'zh-CN');
    terms.push(chinese.name, ...chinese.ingredients.flat());
    return terms.join(' ').toLowerCase().includes(query);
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
    const categories = [...new Set(catalog.map(project => project.kind))];
    if (!categories.includes(filter)) filter = null;

    byId('filters').replaceChildren(
      activeFilter(null, t('All')),
      ...categories.map(kind => activeFilter(kind, locale.category(kind)))
    );
    const query = byId('search').value.trim().toLowerCase();
    const visible = catalog.filter(project =>
      (filter === null || project.kind === filter) && matchesQuery(project, query));
    const selected = visible.find(project => project.id === selectedId) || visible[0];
    selectedId = selected ? selected.id : null;
    const tiles = byId('tiles');
    tiles.replaceChildren(...visible.map(project => {
      const item = button('', () => {
        awaitingLinkedRecipe = false;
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
    byId('detail').dataset.recipeId = selectedId || '';
    if (selected) {
      renderDetail(selected);
    } else {
      tiles.append(element('p', t('No matching projects.'), 'muted'));
      byId('recipe-body').replaceChildren();
    }
    const projectId = selectedId;
    const url = new URL(location.href);
    if (!awaitingLinkedRecipe && url.searchParams.get('recipe') !== projectId && /^https?:$/.test(url.protocol)) {
      if (projectId) url.searchParams.set('recipe', projectId);
      else url.searchParams.delete('recipe');
      history.replaceState(history.state, '', url);
    }
    document.dispatchEvent(new CustomEvent('day-lab:select', { detail: { projectId, lang: locale.language } }));
    document.dispatchEvent(new CustomEvent('sprout:reading', {
      detail: projectId ? {kind: 'recipe', recipeId: projectId} : {kind: 'page'}
    }));
  }

  function materialRows(ingredients) {
    return ingredients.map(([name, amount]) => {
      const row = element('div', null, 'ingredient');
      row.append(element('span', name), element('b', amount || t('as needed')));
      return row;
    });
  }

  function renderDetail(project) {
    const display = locale.project(project);
    const detail = byId('recipe-body');
    const header = element('div', null, 'cardheader');
    header.append(element('h2', project.emoji + ' ' + display.name), element('span', locale.category(project.kind), 'pill'));
    detail.replaceChildren(header, element('h3', t('Materials and amounts')), ...materialRows(display.ingredients),
      element('div', null, 'divider'), element('h3', t('Method')), element('p', display.steps, 'steps'));
    if (display.tip) detail.append(element('p', '💡 ' + display.tip, 'muted trial-note'));

    const actions = element('div', null, 'buttons');
    actions.append(button(t('Copy project'), () => copyProject(display)));
    detail.append(actions);
    if (project.source && typeof project.source.author === 'string') {
      const credit = element('p', null, 'muted');
      credit.append(t('Contributed by') + ' ');
      const author = element('a', '@' + project.source.author);
      if (/^https:\/\/github\.com\/chen-fo\/chen-fo\.github\.io\/(?:issues|discussions)\/\d+(?:#[\w-]+)?$/.test(project.source.url)) {
        author.href = project.source.url;
      }
      credit.append(author);
      detail.append(credit);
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

  document.addEventListener('day-lab:language', () => {
    render();
    if (noticeKey) byId('notice').textContent = t(noticeKey);
  });
  document.addEventListener('day-lab:open-recipe', event => {
    const id = event.detail?.projectId;
    const project = catalog.find(item => item.id === id);
    if (!project) return;
    awaitingLinkedRecipe = false;
    if (filter !== null && filter !== project.kind) filter = null;
    const search = byId('search');
    if (!matchesQuery(project, search.value.trim().toLowerCase())) search.value = '';
    selectedId = id;
    render();
    const detail = byId('detail');
    detail.focus({ preventScroll: true });
    detail.scrollIntoView({ block: 'start' });
  });
  function updateCatalog(recipes) {
    catalog = recipes;
    document.dispatchEvent(new CustomEvent('day-lab:catalog', {detail: {recipes}}));
    render();
  }

  document.addEventListener('day-lab:recipe-published', ({detail: recipe}) => {
    if (!recipe?.id) return;
    awaitingLinkedRecipe = false;
    selectedId = recipe.id;
    filter = null;
    byId('search').value = '';
    const updated = catalog.some(item => item.id === recipe.id)
      ? catalog.map(item => item.id === recipe.id ? recipe : item)
      : [...catalog, recipe];
    updateCatalog(updated);
    notify('Recipe published.');
  });

  byId('search').addEventListener('input', render);
  render();
  window.dayLabPublishedContent?.then(content => {
    if (awaitingLinkedRecipe) selectedId = linkedRecipe;
    awaitingLinkedRecipe = false;
    if (content) {
      updateCatalog(content.items.filter(item => item.kind === 'recipe').map(item => ({...item.data, id: item.id})));
    } else {
      render();
    }
  });
})();
