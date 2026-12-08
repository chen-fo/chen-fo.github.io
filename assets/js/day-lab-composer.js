(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const composer = byId('day-lab-compose');
  const form = byId('day-lab-comment-form');
  const field = name => byId('comment-' + name);
  const attachment = field('attachment');
  const attach = field('attach');
  const template = field('template');
  const category = field('category');
  const status = field('status');
  const locale = window.dayLabLocale;
  const translate = (english, chinese) => locale.language === 'zh-CN' ? chinese : english;
  const labels = [...composer.querySelectorAll('[data-comment-zh]')].map(node => [node, node.textContent]);
  const publicRecipes = JSON.parse(byId('lab-catalog').textContent);
  const categories = [...new Set([...publicRecipes.map(recipe => recipe.kind), 'Coffee', 'Tea', 'Matcha', 'Cocoa', 'Blends', 'Cooking', 'Home DIY', 'Gardening'])];
  const fields = ['review', 'template', 'name', 'emoji', 'category', 'materials', 'steps', 'notes'];
  const drafts = new Map();
  let projectId = null;

  function marker(data) {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    const base64 = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
    return '<!-- day-lab:v1 ' + base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + ' -->';
  }

  // GitHub authenticates the author and asks them to confirm before anything is public.
  function issue(title, body, hostElement) {
    const url = new URL(composer.dataset.issuesUrl);
    url.searchParams.set('title', title);
    url.searchParams.set('body', body);
    hostElement.replaceChildren();
    const link = document.createElement('a');
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = translate('Open GitHub to confirm', '打开 GitHub 确认发表');
    if (url.href.length <= 7000) {
      link.href = url.href;
      hostElement.append(link);
      link.click();
      return;
    }
    url.searchParams.delete('body');
    link.href = url.href;
    const instructions = document.createElement('p');
    instructions.textContent = translate('This draft is too long for a link. Copy the full text, then paste it into the description on GitHub.',
      '草稿较长。请复制下方完整内容，然后粘贴到 GitHub 的正文框中。');
    const raw = document.createElement('textarea');
    raw.value = body;
    raw.readOnly = true;
    raw.rows = 3;
    raw.setAttribute('aria-label', translate('Full draft to paste into GitHub', '粘贴到 GitHub 的完整草稿'));
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'btn';
    copy.textContent = translate('Copy full text', '复制完整内容');
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(body);
        copy.textContent = translate('Copied', '已复制');
      } catch {
        raw.focus();
        raw.select();
        instructions.textContent = translate('Copy the selected text, then paste it into the description on GitHub.',
          '请复制已选中的文字，然后粘贴到 GitHub 的正文框中。');
      }
    });
    hostElement.append(instructions, raw, copy, document.createTextNode(' '), link);
  }

  window.dayLabHandoff = { marker, issue };

  function translateForm() {
    for (const [node, english] of labels) node.textContent = translate(english, node.dataset.commentZh);
    const selected = template.value;
    const kind = category.value;
    template.replaceChildren(new Option(translate('Start from scratch', '从头填写'), ''),
      ...publicRecipes.map(recipe => new Option(recipe.emoji + ' ' + locale.project(recipe).name, recipe.id)));
    category.replaceChildren(new Option(translate('Choose a category', '请选择分类'), ''),
      ...categories.map(value => new Option(locale.category(value), value)));
    template.value = selected;
    category.value = kind;
  }

  function showAttachment() {
    attachment.hidden = attachment.disabled = !attach.checked;
  }

  function loadTemplate() {
    const record = publicRecipes.find(recipe => recipe.id === template.value);
    const recipe = record && locale.project(record);
    field('name').value = recipe?.name || '';
    field('emoji').value = recipe?.emoji || '🧪';
    category.value = record?.kind || '';
    field('materials').value = recipe?.ingredients.map(row => row.join(translate(': ', '：'))).join('\n') || '';
    field('steps').value = recipe?.steps || '';
    field('notes').value = recipe?.tip || '';
    for (const input of attachment.querySelectorAll('input, textarea, select')) input.setCustomValidity('');
  }

  function selectProject(event) {
    const next = event.detail.projectId;
    if (next === projectId) return;
    if (projectId && (composer.open || field('review').value || attach.checked || field('name').value)) {
      drafts.set(projectId, { open: composer.open, attached: attach.checked,
        values: fields.map(name => field(name).value) });
    } else drafts.delete(projectId);
    projectId = next;
    form.reset();
    const draft = drafts.get(next);
    if (draft) fields.forEach((name, index) => { field(name).value = draft.values[index]; });
    composer.open = Boolean(draft?.open);
    attach.checked = Boolean(draft?.attached);
    showAttachment();
    for (const input of form.querySelectorAll('input, textarea, select')) input.setCustomValidity('');
    status.textContent = '';
  }

  function invalid(name, english, chinese) {
    const input = field(name);
    input.setCustomValidity(translate(english, chinese));
    input.reportValidity();
    return null;
  }

  function readAttachment() {
    const name = field('name').value.trim();
    if (!name) return invalid('name', 'Enter a recipe name.', '请填写配方名称。');
    if (!category.value) return invalid('category', 'Choose a category.', '请选择分类。');
    const ingredients = field('materials').value.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
      const separator = line.search(/[:：]/);
      return separator < 0 ? [line, ''] : [line.slice(0, separator).trim(), line.slice(separator + 1).trim()];
    });
    if (!ingredients.length || ingredients.some(([material]) => !material)) {
      return invalid('materials', 'Enter a name for each material.', '请填写每种材料的名称。');
    }
    if (ingredients.length > 40 || ingredients.some(pair => pair.some(value => [...value].length > 100))) {
      return invalid('materials', 'Use up to 40 materials, with up to 100 characters per name or amount.',
        '最多可填写 40 种材料，每个名称和用量最多 100 个字符。');
    }
    const steps = field('steps').value.trim();
    if (!steps) return invalid('steps', 'Enter the method.', '请填写做法。');
    return { name, emoji: field('emoji').value.trim() || '🧪', kind: category.value,
      ingredients, steps, tip: field('notes').value.trim() };
  }

  translateForm();
  showAttachment();
  attach.addEventListener('change', showAttachment);
  template.addEventListener('change', loadTemplate);
  form.addEventListener('input', event => {
    event.target.setCustomValidity('');
    status.textContent = '';
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!projectId) return;
    const review = field('review').value.trim();
    if (!review) return invalid('review', 'Write a review first.', '请先写下评价。');
    if (/<!--\s*day-lab:/i.test(review)) {
      return invalid('review', 'Remove the reserved Day Lab marker from your review.', '请删除评价中的 Day Lab 保留标记。');
    }
    let body = review;
    if (attach.checked) {
      const recipe = readAttachment();
      if (!recipe) return;
      body += '\n\n' + marker({ type: 'attachment', lang: locale.language, recipe });
    }
    issue('Day Lab review [' + projectId + ']', body, status);
  });
  document.addEventListener('day-lab:select', selectProject);
  document.addEventListener('day-lab:language', translateForm);
})();
