(() => {
  'use strict';

  const mount = document.querySelector('[data-academic-page]');
  const target = mount?.dataset.academicPage;
  const endpoint = mount?.dataset.academicApi;
  const academicPages = new Set(['academic-about', 'academic-research', 'academic-publications']);

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function contentUrl(value, workerUrl, media = false) {
    if (typeof value !== 'string' || /[\s\\\x00-\x1f\x7f]/.test(value)) return null;
    try {
      const local = /^\/(?!\/)/.test(value) || value.startsWith('#');
      if (!local && !/^https:\/\//i.test(value)) return null;
      const base = media && value.startsWith('/day-lab/image/') ? workerUrl : location.href;
      const parsed = new URL(value, base);
      if (parsed.username || parsed.password) return null;
      if (parsed.protocol === 'https:' || (local && parsed.origin === location.origin)) return parsed.href;
    } catch { /* Invalid addresses stay plain text. */ }
    return null;
  }

  function renderInline(parent, text, allowLink = true, depth = 0) {
    if (depth >= 4) {
      parent.append(text);
      return;
    }
    const token = /\[([^\[\]\n]+)\]\(((?:[^\s()]|\([^()\s]*\))+)\)|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|`([^`\n]+)`/g;
    let position = 0;
    for (const match of text.matchAll(token)) {
      parent.append(text.slice(position, match.index));
      position = match.index + match[0].length;
      const [, label, href, bold, italic, code] = match;
      if (label) {
        const url = allowLink && contentUrl(href);
        if (url) {
          const link = element('a');
          link.href = url;
          renderInline(link, label, false, depth + 1);
          parent.append(link);
        } else {
          parent.append(match[0]);
        }
      } else if (code) {
        parent.append(element('code', code));
      } else {
        const span = element(bold ? 'strong' : 'em');
        renderInline(span, bold || italic, allowLink, depth + 1);
        parent.append(span);
      }
    }
    parent.append(text.slice(position));
  }

  function headingNode(level, text, anchors) {
    const explicit = text.match(/\s+\{#([a-zA-Z][\w-]*)\}$/);
    const label = explicit ? text.slice(0, -explicit[0].length) : text;
    const node = element('h' + level);
    renderInline(node, label);
    const slug = explicit?.[1] || node.textContent.normalize('NFKC').toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s+/g, '-') || 'section';
    let id = slug;
    for (let counter = 2; anchors.has(id); counter++) id = slug + '-' + counter;
    anchors.add(id);
    node.id = id;
    return node;
  }

  function renderMarkdown(text, anchors) {
    const result = document.createDocumentFragment();
    let paragraph = [];
    let list;
    function endParagraph() {
      if (!paragraph.length) return;
      const node = element('p');
      renderInline(node, paragraph.join(' '));
      result.append(node);
      paragraph = [];
    }
    for (const source of text.split(/\r?\n/)) {
      const line = source.trim();
      const heading = line.match(/^(#{1,6})\s+(.+)$/);
      const item = line.match(/^([-+*]|\d+\.)\s+(.+)$/);
      if (item) {
        endParagraph();
        const tag = /^\d/.test(item[1]) ? 'ol' : 'ul';
        if (list?.localName !== tag) {
          list = element(tag);
          if (tag === 'ol') list.start = Number.parseInt(item[1], 10);
          result.append(list);
        }
        const entry = element('li');
        renderInline(entry, item[2]);
        list.append(entry);
        continue;
      }
      list = null;
      if (heading) {
        endParagraph();
        result.append(headingNode(Math.max(2, heading[1].length), heading[2], anchors));
      } else if (line) {
        paragraph.push(line);
      } else {
        endParagraph();
      }
    }
    endParagraph();
    return result;
  }

  function renderBlock(block, workerUrl, anchors = new Set()) {
    if (!block || typeof block !== 'object') return null;
    const text = typeof block.text === 'string' ? block.text : '';
    if (block.type === 'markdown') return renderMarkdown(text, anchors);
    if (block.type === 'heading') return headingNode(2, text, anchors);
    if (block.type === 'text') return element('p', text, 'academic-text');
    if (block.type === 'video') return window.siteVideo?.render(block) || null;
    if (block.type === 'link') {
      const url = contentUrl(block.url);
      if (!url) return null;
      const link = element('a', text || url);
      link.href = url;
      const paragraph = element('p');
      paragraph.append(link);
      return paragraph;
    }
    if (block.type === 'image') {
      const url = contentUrl(block.url, workerUrl, true);
      if (!url) return null;
      const figure = element('figure', null, 'academic-figure');
      const picture = element('img', null, 'img-fluid');
      picture.src = url;
      picture.alt = typeof block.alt === 'string' ? block.alt : '';
      picture.loading = 'lazy';
      picture.decoding = 'async';
      figure.append(picture);
      if (text) figure.append(element('figcaption', text));
      return figure;
    }
    return null;
  }

  function applyContent(data) {
    const pageTitle = document.querySelector('[data-academic-title]');
    const title = data.title || data.titleZh;
    if (pageTitle && title && pageTitle.textContent.trim() !== title) pageTitle.textContent = title;
    const address = document.querySelector('[data-academic-address]');
    if (address && typeof data.address === 'string') {
      const rows = data.address.split(/\r?\n/).map(row => row.trim()).filter(Boolean);
      address.replaceChildren(...rows.map(row => element('p', row)));
      address.hidden = !rows.length;
    }
    const anchors = new Set();
    const blocks = data.blocks?.length ? data.blocks : data.blocksZh;
    const cover = data.cover && renderBlock({type: 'image', url: data.cover, alt: data.coverAlt}, endpoint, anchors);
    const content = Array.isArray(blocks) ? blocks.map(block => renderBlock(block, endpoint, anchors)) : [];
    mount.replaceChildren(...[cover, ...content].filter(Boolean));
    if (location.hash) {
      try {
        const anchor = document.getElementById(decodeURIComponent(location.hash.slice(1)));
        if (anchor && mount.contains(anchor)) anchor.scrollIntoView();
      } catch { /* Ignore malformed fragment identifiers. */ }
    }
  }

  async function loadContent() {
    if (!endpoint || !academicPages.has(target)) return;
    try {
      const response = await fetch(new URL('/day-lab/content', endpoint), {
        cache: 'no-store', signal: AbortSignal.timeout(6500)
      });
      if (!response.ok) return;
      const {items} = await response.json();
      if (!Array.isArray(items)) return;
      const item = items.find(entry => entry.kind === 'post' && entry.id === target && entry.data?.section === target);
      if (item) applyContent(item.data);
    } catch { /* Keep the built-in academic page available. */ }
  }

  window.siteAcademic = {renderBlock};
  loadContent();
})();
