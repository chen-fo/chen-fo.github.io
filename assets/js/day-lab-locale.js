(() => {
  'use strict';

  const chinese = {
    'About': '关于我',
    'Day Lab': '生活实验室',
    'Day Lab sections': '生活实验室栏目',
    'Recipes & DIY': '配方与手作',
    'Daily': '日常',
    'Places': '足迹',
    'Writing': '我的创作',
    'Books & Music': '书与音乐',
    'Playlists': '歌单',
    'Language': '语言',
    'Recipes and everyday DIY projects, with materials, quantities and methods.': '记录配方和日常手作的材料、用量与做法。',
    'Choose a project to see its materials and steps, or share your own version in the comments.': '选择一个项目查看材料和做法，也可以在评论里分享你自己的版本。',
    'Restaurant visits and travel notes.': '探店与旅行记录。',
    'Original novels and short stories.': '原创小说与短篇故事。',
    'Book recommendations and music to share.': '书籍推荐与音乐分享。',
    'No restaurant or travel notes yet.': '还没有探店或旅行记录。',
    'No daily posts yet.': '还没有发布日常帖子。',
    'No stories or novel chapters published yet.': '暂时还没有发布小说或短篇故事。',
    'No book or music recommendations yet.': '暂时还没有分享书籍或音乐。',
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
    'Recipe published.': '配方已发布。',
    'Like this recipe': '给这个配方点赞',
    'Open recipe reactions': '打开配方点赞页',
    'Sign in with GitHub': '用 GitHub 登录',
    'Write a public comment': '写一条公开留言',
    'Write a public reply': '写一条公开回复',
    'Post comment': '发表留言',
    'Post reply': '发表回复',
    'Remove attachment': '移除附件',
    'Like': '点赞',
    'Unlike': '取消点赞',
    'Write a comment or attach a recipe.': '请写一条留言或附上配方。',
    'Write a reply.': '请输入回复内容。',
    'Posting…': '正在发表…',
    'Comment posted.': '留言已发表。',
    'Reply posted.': '回复已发表。',
    'Could not start sign-in. Try again.': '暂时无法发起登录，请再试一次。',
    'Sign in with GitHub to continue.': '请用 GitHub 登录后继续。',
    'GitHub did not allow this action in Day Lab.': 'GitHub 未允许在生活实验室执行此操作。',
    'The discussion is getting ready. Try again in a moment.': '讨论正在准备，请稍后重试。',
    'Could not post. Your draft is still here.': '发表失败，草稿已保留。',
    'The comment and attachment are too long. Shorten either one and try again.': '留言和附件合在一起太长，请缩短后重试。',
    'Could not update likes. Try again.': '暂时无法更新点赞，请重试。',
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
    'Like this post': '给这篇帖子点赞',
    'Unlike': '取消点赞',
    'Leave a comment': '留言',
    'Post comment': '发表留言',
    'Your name': '你的名字',
    'Write a comment': '写一条留言',
    'Write a comment first.': '请先写一条留言。',
    'Add a name for your comment.': '请填写你的名字。',
    'Posting…': '正在发表…',
    'Comment posted.': '留言已发表。',
    'Could not post. Your draft is still here.': '发表失败，草稿已保留。',
    'You have posted several comments just now. Try again later.': '你刚刚发表了好几条留言，请稍后再试。',
    'Background music': '背景音乐',
    'Now playing': '正在播放',
    'Play background music': '播放背景音乐',
    'Hide the music player': '收起播放器',
    'Close the music player': '关闭播放器',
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
    document.title = englishTitle.split(' | ').map(text).join(' | ');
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
