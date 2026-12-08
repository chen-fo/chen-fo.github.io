(() => {
  'use strict';

  const chinese = {
    'Main navigation': '主导航',
    'about': '关于我',
    'blog': '博客',
    'day lab': '生活实验室',
    'Language': '语言',
    'A notebook for recipes and everyday DIY projects. Keep track of materials, quantities, methods and results.': '记录配方和日常手作的材料、用量、做法和试验结果。',
    'A notebook for recipes and everyday DIY. Pick a project, try a different amount or method, and record how it turns out.': '这里记录配方和日常手作。选一个项目，换个用量或做法，记下这次试验的结果。',
    '+ Add project': '+ 新建项目',
    'Add project': '新建项目',
    'Projects': '项目',
    'Filter projects': '筛选项目',
    'Search projects or materials…': '搜索项目或材料…',
    'Search projects or materials': '搜索项目或材料',
    'Project details': '项目详情',
    'All': '全部',
    'No matching projects.': '没有找到符合条件的项目。',
    'Projects and trials you save here stay in this browser.': '你添加的项目和试验记录会保存在当前浏览器中。',
    'Project name': '项目名称',
    'Emoji': '表情符号',
    'Category': '分类',
    'Choose or enter a category': '选择或输入分类',
    'Materials and amounts': '材料与用量',
    'Enter one item per line. Separate the material and amount with a colon.': '每行写一种材料，用冒号隔开材料名称和用量。',
    'Milk: 150 ml': '牛奶：150 毫升',
    'as needed': '适量',
    'Method': '做法',
    'Notes': '备注',
    'Cancel': '取消',
    'Record trial': '记录试验',
    'Copy project': '复制项目',
    'Delete project': '删除项目',
    'Save project': '保存项目',
    'Trial history': '试验记录',
    'Trial {number}': '第 {number} 次试验',
    'Results': '试验结果',
    'Results (optional)': '试验结果（选填）',
    'Save trial': '保存试验记录',
    'Enter a project name.': '请输入项目名称。',
    'Enter a category.': '请输入分类。',
    'Enter the steps for this project.': '请填写这个项目的制作步骤。',
    'Enter a name for each material.': '请填写每种材料的名称。',
    'Project saved.': '项目已保存。',
    'Trial saved.': '试验记录已保存。',
    'Project copied to clipboard.': '项目内容已复制到剪贴板。',
    'Select the text in the project details to copy it manually.': '请选中项目详情中的文字，手动复制。',
    'Delete “{name}” and its trials from this browser?': '要从当前浏览器删除“{name}”和它的所有试验记录吗？',
    'Project deleted.': '项目已删除。',
    'This project has been removed.': '这个项目已被删除。',
    'Could not load saved projects on this device.': '无法读取此设备上保存的项目。',
    'Changes will last only until you close or reload this tab.': '关闭或刷新此标签页后，更改会丢失。',
    'Could not save on this device. Changes will last only until you close or reload this tab.': '无法保存到此设备。关闭或刷新此标签页后，更改会丢失。',
    'Could not load the changes from another tab.': '无法读取其他标签页中的更改。',
    'Likes and comments': '点赞与留言',
    'Sign in with GitHub to give this recipe a 👍 or leave a comment.': '登录 GitHub 后，可以给这个配方点个赞 👍，也可以分享自己的做法或感想。',
    'Find this discussion on GitHub': '在 GitHub 上查找这条讨论',
    'Open this discussion on GitHub': '在 GitHub 上查看这条讨论',
    'Likes and comments are available on the website.': '打开网站即可点赞和留言。',
    'Open this recipe on the website': '在网站上打开这个配方',
    'The embedded discussion could not load. You can look for this recipe’s thread on GitHub.': '留言区加载失败。你可以前往 GitHub 查看这个配方的讨论。',
    'The embedded discussion is unavailable. You can look for this recipe’s thread on GitHub.': '留言区暂时不可用。你可以前往 GitHub 查看这个配方的讨论。',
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
