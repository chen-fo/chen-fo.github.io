(() => {
  'use strict';

  const chinese = {
    'Main navigation': '主导航',
    'about': '关于我',
    'blog': '博客',
    'day lab': '生活实验室',
    'Language': '语言',
    'A notebook for recipes and everyday DIY projects. Keep track of materials, quantities, methods and results.': '记录配方和日常手作的材料、用量、做法和试验结果。',
    'A notebook for recipes and everyday DIY. Choose a project, then share how it turned out or attach your own variation in a comment.': '这里记录配方和日常手作。选一个项目，在评论里聊聊效果，也可以附上你改过的配方。',
    'Projects': '项目',
    'Filter projects': '筛选项目',
    'Search projects or materials…': '搜索项目或材料…',
    'Search projects or materials': '搜索项目或材料',
    'Project details': '项目详情',
    'All': '全部',
    'No matching projects.': '没有找到符合条件的项目。',
    'Emoji': '表情符号',
    'Category': '分类',
    'Materials and amounts': '材料与用量',
    'Enter one item per line. Separate the material and amount with a colon.': '每行写一种材料，用冒号隔开材料名称和用量。',
    'as needed': '适量',
    'Method': '做法',
    'Notes': '备注',
    'Cancel': '取消',
    'Copy project': '复制项目',
    'Like this recipe': '给这个配方点赞',
    'Open recipe reactions': '打开配方点赞页',
    'Enter a name for each material.': '请填写每种材料的名称。',
    'Project copied to clipboard.': '项目内容已复制到剪贴板。',
    'Select the text in the project details to copy it manually.': '请选中项目详情中的文字，手动复制。',
    'Contributed by': '配方来自',
    'The site assistant can quote public comments, replies and attached recipes in its answers.': '网站小助手回答问题时可以引用公开留言、回复和留言附带的配方。',
    'Likes and comments': '点赞与留言',
    'Find this discussion on GitHub': '在 GitHub 上查找这条讨论',
    'Open this discussion on GitHub': '在 GitHub 上查看这条讨论',
    'Open this recipe on the website to comment.': '在网站上打开这个配方即可留言。',
    'Open this recipe on the website': '在网站上打开这个配方',
    'Open Day Lab on the website to comment.': '在网站上打开生活实验室即可留言。',
    'Open Day Lab': '打开生活实验室',
    'Open Day Lab on the website to reply.': '在网站上打开生活实验室即可回复。',
    'The reply editor could not load. Reload Day Lab to try again.': '回复框加载失败，请刷新生活实验室页面后重试。',
    'The comment editor could not load. You can open the discussion on GitHub.': '评论框加载失败，你可以前往 GitHub 查看讨论。',
  };

  const categories = {
    Coffee: '咖啡', Tea: '茶', Matcha: '抹茶', Cocoa: '可可', Blends: '创意',
    Cooking: '烹饪', 'Home DIY': '生活手作', Gardening: '园艺',
  };
  const preferenceKey = 'day-lab-language';
  let language = /^zh(-|$)/i.test(navigator.language) ? 'zh-CN' : 'en';
  try {
    const saved = localStorage.getItem(preferenceKey);
    if (saved === 'en' || saved === 'zh-CN') language = saved;
  } catch { /* The language switch also works without browser storage. */ }

  function text(english) {
    return language === 'zh-CN' && Object.hasOwn(chinese, english) ? chinese[english] : english;
  }

  window.dayLabLocale = {
    get language() { return language; },
    text,
    category(kind, lang = language) {
      return lang === 'zh-CN' && Object.hasOwn(categories, kind) ? categories[kind] : kind;
    },
    project(record, lang = language) {
      return lang === 'zh-CN' && record.zh ? { ...record, ...record.zh } : record;
    },
  };

  const buttons = document.querySelectorAll('[data-day-lab-language]');
  const englishTitle = document.title;
  const labels = [];
  for (const attribute of [null, 'aria-label', 'placeholder', 'content']) {
    const selector = attribute ? '[data-i18n-' + attribute + ']' : '[data-i18n]';
    for (const element of document.querySelectorAll(selector)) {
      const english = attribute ? element.getAttribute(attribute) : element.textContent.trim();
      labels.push({ element, attribute, english });
    }
  }

  function updatePage() {
    document.documentElement.lang = language;
    document.title = englishTitle.replace(/^day lab/i, text('day lab'));
    for (const { element, attribute, english } of labels) {
      if (attribute) element.setAttribute(attribute, text(english));
      else element.textContent = text(english);
    }
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.dayLabLanguage === language));
    }
  }

  for (const button of buttons) {
    button.addEventListener('click', () => {
      const selected = button.dataset.dayLabLanguage;
      try { localStorage.setItem(preferenceKey, selected); } catch { /* Keep the choice for this visit. */ }
      if (language === selected) return;
      language = selected;
      updatePage();
      document.dispatchEvent(new CustomEvent('day-lab:language', { detail: { language } }));
    });
  }
  updatePage();
})();
