(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const catalog = JSON.parse(byId('lab-catalog').textContent);
  const records = new Map(catalog.map(recipe => [recipe.id, recipe]));
  const locale = window.dayLabLocale;
  const canonical = new URL(document.querySelector('link[rel="canonical"]').href);
  const aliases = new Map();
  for (const recipe of catalog) {
    for (const name of [recipe.name, recipe.zh?.name]) {
      if (name) aliases.set(name.toLowerCase(), recipe.id);
    }
  }

  function recipeLink(id, text) {
    const record = records.get(id);
    if (!record) return null;
    const link = document.createElement('a');
    const url = new URL(canonical);
    url.searchParams.set('recipe', id);
    link.href = url.href;
    link.textContent = text || '@' + locale.project(record).name;
    link.addEventListener('click', event => {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      document.dispatchEvent(new CustomEvent('day-lab:open-recipe', { detail: { projectId: id } }));
    });
    return link;
  }

  const escapeRegex = name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const names = [...aliases.keys()].sort((a, b) => b.length - a.length).map(escapeRegex).join('|');
  // Consume existing Markdown links, inline code and URLs whole. Only our own recipe
  // URLs become clickable; other review content stays text as before.
  const markdownLink = /\[(?<label>(?:\\.|[^\\[\]\n])*)\]\((?<url>[^\s)]+)\)/;
  const tokens = new RegExp(markdownLink.source + '|`[^`\n]*`|https?://[^\\s<>]+|[@＠](?<name>' +
    (names || '(?!)') + ')(?![a-z0-9_\\-])', 'giu');

  function renderBody(bodyText) {
    const fragment = document.createDocumentFragment();
    let end = 0;
    for (const match of bodyText.matchAll(tokens)) {
      const {name, url, label} = match.groups;
      let link = null;
      if (url && label.startsWith('@')) {
        try {
          const target = new URL(url);
          if (target.origin === canonical.origin && target.pathname === canonical.pathname) {
            link = recipeLink(target.searchParams.get('recipe'));
          }
        } catch { /* Preserve unrelated Markdown as written. */ }
      } else if (name && !/[a-z0-9_%+@-]/i.test(bodyText.charAt(match.index - 1))) {
        link = recipeLink(aliases.get(name.toLowerCase()), match[0]);
      }
      if (!link) continue;
      fragment.append(bodyText.slice(end, match.index), link);
      end = match.index + match[0].length;
    }
    fragment.append(bodyText.slice(end));
    return fragment;
  }

  window.dayLabMentions = { renderBody, recipeLink };

  const picker = byId('mention-picker');
  const search = byId('mention-search');
  const options = byId('mention-options');
  const manual = byId('mention-manual');
  const transfer = byId('mention-transfer');
  const status = byId('mention-status');
  const labels = [...picker.querySelectorAll('[data-mention-zh]')].map(el => [el, el.textContent]);
  const localized = (en, zh) => locale.language === 'zh-CN' ? zh : en;
  let copiedRecipe = null;

  function showStatus() {
    if (!copiedRecipe) { status.textContent = ''; return; }
    const name = '@' + locale.project(copiedRecipe).name;
    status.textContent = localized(name + ' copied. Paste it into your comment.', '已复制 ' + name + '，可以粘贴到评论里。');
  }

  async function copyMention(record) {
    const link = recipeLink(record.id);
    const markdownLabel = link.textContent.replace(/[\\[\]]/g, '\\$&');
    const markdown = '[' + markdownLabel + '](' + link.href + ')';
    manual.hidden = true;
    copiedRecipe = null;
    showStatus();
    try {
      await navigator.clipboard.writeText(markdown);
    } catch {
      manual.hidden = false;
      transfer.value = markdown;
      transfer.focus();
      transfer.select();
      return;
    }
    copiedRecipe = record;
    showStatus();
    picker.open = false;
    picker.querySelector('summary').focus({preventScroll: true});
  }

  function renderOptions() {
    const query = search.value.trim().replace(/^[@＠]\s*/, '').toLowerCase();
    const choices = catalog.filter(recipe => [recipe.name, recipe.zh?.name].some(name => name?.toLowerCase().includes(query)));
    options.replaceChildren(...choices.map(recipe => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.textContent = recipe.emoji + ' ' + locale.project(recipe).name;
      button.addEventListener('click', () => copyMention(recipe));
      return button;
    }));
    if (!choices.length) options.textContent = localized('No matching recipes.', '没有找到符合条件的配方。');
  }

  function translate() {
    for (const [el, en] of labels) el.textContent = localized(en, el.dataset.mentionZh);
    renderOptions();
    showStatus();
  }
  search.addEventListener('input', renderOptions);
  document.addEventListener('day-lab:language', translate);
  translate();
})();
