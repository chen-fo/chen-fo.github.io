// Only the published site supplies passages, titles and destinations.
export const dayLabHomePath = '/day-lab/';
export const dayLabRecipesPath = '/day-lab/recipes/';

export function canonicalDayLabPage(pagePath, recipeId) {
  if (pagePath === '/day-lab/recipes') return dayLabRecipesPath;
  if (pagePath === '/day-lab/places/' || pagePath === '/day-lab/places') return dayLabHomePath;
  if (pagePath === dayLabHomePath || pagePath === '/day-lab') {
    return recipeId ? dayLabRecipesPath : dayLabHomePath;
  }
  return pagePath;
}

function localURL(origin, path, anchor) {
  if (typeof path !== 'string' || !path.startsWith('/')) return null;
  const url = new URL(path, origin);
  if (url.origin !== origin || url.username || url.password) return null;
  if (anchor) url.hash = anchor;
  return url.href;
}

const stopWords = new Set('a an and are as at be by can could did do does for from has have how i in is it me my of on or please show that the there these this those to was what which who why with you your tell site fanke'.split(' '));
const topicNames = [
  [/站主|陈凡可|fanke/i, 'about'], [/研究|research/i, 'research'], [/研究方向|研究兴趣/, 'interests'], [/论文|发表|文章名|publications?|papers?/i, 'publications'],
  [/实习|internships?/i, 'internships intern'], [/教育|博士|导师|同济/, 'phd tongji advisor'],
  [/机器人|机械臂|真机|robot/i, 'robot manipulation'], [/测试|实验视频|trials?/i, 'trials tests'],
  [/强化学习|多智能体/, 'reinforcement learning multi-agent'], [/博客|博文|blog/i, 'blog'],
  [/歌单|歌手|曲目|音乐/, 'playlist music'], [/日常|足迹|餐馆|餐厅|旅行|旅游|打卡/, 'daily places travel restaurant'],
  [/小说|创作|故事/, 'writing stories'], [/配方|手作/, 'recipes'], [/联系方式|邮箱/, 'contact'],
];
function tokens(query) {
  const words = query.toLowerCase().match(/[a-z0-9][a-z0-9'-]+|\p{Script=Han}+/gu) || [];
  const terms = new Set();
  for (const word of words) {
    if (/\p{Script=Han}/u.test(word)) {
      for (let i = 1; i < word.length; i++) terms.add(word.slice(i - 1, i + 1));
    } else if (!stopWords.has(word)) terms.add(word);
  }
  for (const [pattern, expansion] of topicNames) {
    if (pattern.test(query)) for (const word of expansion.split(' ')) terms.add(word);
  }
  return [...terms].slice(0, 100);
}

// Keep short source quotes readable when a section also contains contact links or other paragraphs.
export function sourceExcerpts(matches, question) {
  if (!matches?.[0]?.score) return [];
  const threshold = matches[0].score * 0.7;
  const words = tokens(question);
  const result = [];
  for (const match of matches) {
    if (match.score < threshold || result.some(s => s.url === match.url)) continue;
    const lines = match.text.split(/\n+/).filter(Boolean);
    const relevant = lines.filter(line => words.some(w => line.toLowerCase().includes(w)));
    const excerpt = (relevant.length ? relevant : lines).slice(0, 3).join('\n');
    result.push({title: match.heading || match.title, url: match.url, text: excerpt});
    if (result.length === 2) break;
  }
  return result;
}

export function searchLibrary(library, origin, question, pagePath, structured = []) {
  const terms = tokens(question);
  const ranked = [];
  const add = (heading, text, url, title, path) => {
    if (!url || !text) return;
    const headingTerms = [heading, title].join(' ').toLowerCase();
    const headingHits = terms.filter(t => headingTerms.includes(t)).length;
    // Search the entire passage; keep the window around its strongest evidence.
    let best;
    for (let i = 0; i < text.length; i += 640) {
      const excerpt = text.slice(i, i + 920);
      const lower = excerpt.toLowerCase();
      const hits = terms.filter(t => lower.includes(t)).length;
      const score = headingHits * 3 + hits * 2;
      if (!best || score > best.score) best = {score, text: excerpt.trim()};
      if (i + 920 >= text.length) break;
    }
    const score = best.score;
    if (score || path === pagePath) ranked.push({title, heading, url, text: best.text, score, current: path === pagePath});
  };
  for (const doc of library?.documents || []) {
    for (const section of doc.sections) {
      add(section.heading, section.text, localURL(origin, doc.path, section.anchor), doc.title, doc.path);
    }
  }
  for (const row of structured) add(row.title, row.text, row.url, row.title, '');
  return ranked.sort((a, b) => b.score - a.score || Number(b.current) - Number(a.current)).slice(0, 5);
}

function link(label, url) {
  return '[' + label.replace(/[\[\]\n]/g, ' ') + '](' + url + ')';
}

function trackURL(origin, list, track) {
  return localURL(origin, list.path, track ? 'track-' + track.id : 'playlist-' + list.id);
}

function entryLanguage(question, fallback) {
  if (/用(?:英语|英文)|\bin English\b/iu.test(question)) return 'en';
  if (/用中文|\bin Chinese\b/iu.test(question)) return 'zh-CN';
  if (/\p{Script=Han}/u.test(question)) return 'zh-CN';
  return /[a-z]{2}/iu.test(question) ? 'en' : fallback;
}

function trackPosition(question, length) {
  const ordinals = ['一','二','三','四','五','六','七','八','九','十'];
  const english = ['first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth'];
  if (/最后一首|\blast (?:track|song|one)\b/iu.test(question)) return length;
  const number = question.match(/第\s*([0-9]+|[一二三四五六七八九十])\s*首|\b(?:track|song)\s*#?\s*(\d+)\b|\b(\d+)(?:st|nd|rd|th)\s+(?:song|track|one)\b/iu);
  if (number) {
    const raw = number[1] || number[2] || number[3];
    return /^\d+$/.test(raw) ? Number(raw) : ordinals.indexOf(raw) + 1;
  }
  const ordinal = question.toLowerCase().match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+(?:song|track|one)\b/u);
  return ordinal ? english.indexOf(ordinal[1]) + 1 : null;
}

const viewing = /^(?:你在看什么|我们在看什么|我(?:现在|刚才)?在看(?:什么|哪.*)|我(?:当前|现在)看的是.*|现在是哪个页面|what (?:am i|are you|are we) (?:reading|looking at)|what(?:’s|'s| is) (?:open|selected))[呀啊呢\s?？。!.！]*$/iu;
const playlistContents = /^(?:(?:这张?|这个)?歌单(?:里|里面|中)?(?:都有|有|收录了|包含)?(?:哪些|什么|哪几首)歌|(?:which|what) (?:songs|tracks) are (?:on|in) (?:this|the) playlist|list (?:the )?(?:songs|tracks))[\s?？。!.！]*$/iu;
const playlistDescription = /^(?:(?:这张?|这个)?歌单(?:的)?简介(?:是什么|怎么写的)?|(?:show me |what is )?(?:the |this )?playlist description)[\s?？。!.！]*$/iu;
const ordinalQuestion = /^(?:(?:那|那么)?\s*第\s*[\d一二三四五六七八九十]+\s*首(?:歌)?|(?:what about )?(?:the )?(?:first|second|third|fourth|fifth|last) (?:one|song|track))[呢啊呀\s?？。!.！]*$/iu;
const creditQuestion = /谁唱|谁演唱|歌手是谁|谁的歌|\bwho (?:sings?|sang|performs?|performed)\b|\bwho(?:’s|'s| is) (?:the (?:singer|artist)|this by)\b/iu;
const activity = /^(?:小芽[，, ]*)?(?:你(?:现在|刚才)?在(?:干什么|做什么|忙什么)|what are you (?:doing|up to))[呀啊呢\s?？。!.！]*$/iu;
const currentCredit = /^(?:(?:请问)?(?:这首歌?|这支曲子|它|这首歌的歌手)?(?:是)?(?:谁(?:唱|演唱)的?|谁的歌)|(?:这首歌的?)?歌手是谁|who (?:sings?|sang|performs?|performed) (?:this(?: song| track)?|it)|who(?:’s|'s| is) (?:the (?:singer|artist)|this by))[呀啊呢\s?？。!.！]*$/iu;
const recipeIngredients = /^(?:(?:这(?:[份个款](?:配方|饮品)?))?(?:需要|要用|要|用)?(?:些什么|什么|哪些)?(?:材料|原料|食材|用料)(?:有哪些|是什么|呢)?|(?:what (?:ingredients|materials)(?: do i need| are (?:in (?:it|this)|needed))?|what goes into this recipe|(?:show me |list )?(?:the )?ingredients))[\s?？。!.！]*$/iu;
const recipeSteps = /^(?:这(?:[个份款](?:配方)?)?怎么做|怎么做|做法(?:是什么|呢)?|how (?:do i|to) make (?:this|it)|what are the steps)[\s?？。!.！]*$/iu;

function playlistAnswer(question, list, selected, origin, zh) {
  const localized = item => zh ? {...item, ...item.zh} : item;
  const listLink = link(localized(list).title, trackURL(origin, list));
  const trackLink = track => link(track.title, trackURL(origin, list, track));
  if (viewing.test(question)) {
    if (selected) return zh ? '你指到的是 ' + trackLink(selected) + '。' : 'You’ve picked out ' + trackLink(selected) + '.';
    return zh ? '我正和你一起翻' + listLink + '。' : 'I’ve got the track list open for ' + listLink + '.';
  }
  if (playlistDescription.test(question)) return localized(list).description + '\n' + listLink;
  if (playlistContents.test(question)) {
    const songs = list.tracks.slice(0, 12).map((track, i) => (i + 1) + '. ' + trackLink(track) + ' — ' + localized(track).artist);
    if (songs.length < list.tracks.length) songs.push(listLink);
    return songs.join('\n');
  }
  const position = trackPosition(question, list.tracks.length);
  const named = list.tracks.find(t => question.toLowerCase().includes(t.title.toLowerCase()));
  if (!ordinalQuestion.test(question) && !currentCredit.test(question) &&
      !((position !== null || named) && creditQuestion.test(question) && question.length < 80)) return '';
  const track = position === null ? named || selected : list.tracks[position - 1];
  if (track) {
    const artist = localized(track).artist;
    if (!artist) return '';
    return zh ? trackLink(track) + ' 是' + artist + '唱的。' : trackLink(track) + ' is by ' + artist + '.';
  }
  if (position !== null) return zh ? '这张歌单目前有 ' + list.tracks.length + ' 首。' : 'There are ' + list.tracks.length + ' tracks on this playlist.';
  return zh ? '你指的是哪一首？点那一行的「问小芽」就好。' : 'Which track do you mean? Use “Ask Sprout” next to its title.';
}

function recipeAnswer(question, recipe, origin, zh) {
  const item = zh ? {...recipe, ...recipe.zh} : recipe;
  const citation = link(item.name, recipeURL(origin, recipe.id));
  if (viewing.test(question) || /^(?:这是哪个配方|(?:这|当前)(?:个|份)?配方叫什么|which recipe (?:is this|am i looking at))[\s?？。!.！]*$/iu.test(question)) {
    return zh ? '摊开的是' + citation + '这份配方。' : 'We’ve got the recipe for ' + citation + ' open.';
  }
  if (recipeIngredients.test(question)) {
    const ingredients = item.ingredients.map(row => row.filter(Boolean).join(' ')).join(zh ? '、' : ', ');
    return zh ? citation + '用到' + ingredients + '。' : citation + ' calls for ' + ingredients + '.';
  }
  if (/(?:多少|几[克勺杯块份]|how much|how many)/iu.test(question) && question.length <= 55 &&
      !/改|替换|翻倍|换成|instead|double|substitute/iu.test(question)) {
    const lower = question.toLowerCase();
    const words = lower.match(/[a-z]+|[\p{Script=Han}]+/gu) || [];
    const matched = item.ingredients.filter(([name]) => {
      const label = name.toLowerCase();
      if (lower.includes(label)) return true;
      if (!zh) return words.some(word => word.length > 2 && label.split(/\W+/u).includes(word));
      return ['水', '奶', '糖', '茶', '粉', '冰', '盐', '油'].some(word => lower.includes(word) && label.includes(word));
    });
    if (matched.length) return citation + '\n' + matched.map(row => row.filter(Boolean).join(' ')).join(zh ? '、' : ', ');
  }
  if (recipeSteps.test(question)) return citation + '\n' + item.steps;
  return '';
}

export function readingContext({library, recipes, origin, pagePath, playlistId, trackId, recipeId, question, language}) {
  const pageURL = localURL(origin, pagePath);
  const doc = library?.documents.find(d => localURL(origin, d.path) === pageURL);
  const list = library?.playlists.find(p => p.path === pagePath && p.id === playlistId);
  const selected = list?.tracks.find(t => t.id === trackId);
  const recipe = pagePath === dayLabRecipesPath && recipes.find(r => r.id === recipeId);
  const zh = entryLanguage(question, language) === 'zh-CN';
  const blocks = [];
  let answer = '';
  if (doc) {
    const url = localURL(origin, doc.path);
    blocks.push('Open page: ' + doc.title + ' ' + url);
    if (viewing.test(question)) answer = zh ? '这会儿翻到的是 ' + link(doc.title, url) + '。' : 'We’re on ' + link(doc.title, url) + '.';
  }
  if (pagePath === dayLabHomePath && viewing.test(question)) {
    const daily = link(zh ? '日常' : 'Daily', pageURL);
    answer = zh ? '现在打开的是生活实验室的' + daily + '。' : 'We’re on the Day Lab’s ' + daily + ' page.';
  }
  if (list) {
    const localized = zh ? {...list, ...list.zh} : list;
    const tracks = list.tracks.map((t, i) => (i + 1) + '. ' + t.title + ' — ' + (zh && t.zh?.artist || t.artist || '') + ' ' + trackURL(origin, list, t));
    blocks.push('Open playlist: ' + localized.title + '\n' + localized.description + '\n' + tracks.join('\n').slice(0, 4800));
    if (selected) blocks.push('Focused song (not playback): ' + selected.title + ' — ' + selected.artist + ' ' +
      trackURL(origin, list, selected) + '\n' + trackDestinations(selected, zh));
    answer = playlistAnswer(question, list, selected, origin, zh);
  }
  if (recipe) answer = recipeAnswer(question, recipe, origin, zh);
  if (activity.test(question)) {
    if (list) answer = zh ? '戴着耳机，陪你翻' + link(list.zh?.title || list.title, trackURL(origin, list)) + '的曲目表。'
      : 'Headphones on. I’m looking through ' + link(list.title, trackURL(origin, list)) + ' with you.';
    else if (recipe) answer = (zh ? '我端着杯子，正看' : 'Cup in hand, I’m reading ') +
      link((zh && recipe.zh?.name) || recipe.name, recipeURL(origin, recipe.id)) + (zh ? '的用料。' : '.');
    else if (pagePath === '/research/') answer = zh ? '我正摊着实验记录本，陪你看这一页的机器人研究。' : 'I’ve got my notebook out for the robotics research on this page.';
    else if (pagePath === dayLabHomePath) answer = zh ? '我把相机带来了。这一页是凡可记日常的地方。' : 'I brought my camera. This is where Fanke keeps his daily notes.';
    else if (pagePath?.startsWith('/blog/') || pagePath === '/day-lab/writing/') answer = zh ? '我在页边翻书。你读到哪里，我就陪到哪里。' : 'I’ve got my book open here in the margin.';
    else answer = zh ? '我从页边探个头，看看你翻到了哪儿。' : 'Just peeking out from the edge of the page.';
  }
  return {answer, text: blocks.join('\n'), zh};
}

function trackDestinations(track, zh) {
  const artist = zh ? track.zh?.artist_url || track.artist_url : track.artist_url;
  return [track.url && 'Listen: ' + track.url, artist && 'Artist biography: ' + artist].filter(Boolean).join('\n');
}

function recipeURL(origin, id) {
  return localURL(origin, dayLabRecipesPath + '?recipe=' + encodeURIComponent(id));
}

export function libraryRows(library, recipes, origin, language) {
  const rows = [];
  for (const recipe of recipes) {
    const versions = [recipe, recipe.zh].filter(Boolean);
    if (language === 'zh-CN') versions.reverse();
    rows.push({
      title: versions.map(r => r.name).join(' / '),
      url: recipeURL(origin, recipe.id),
      text: versions.map(r => [r.name, (r.ingredients || []).map(row => row.join(' ')).join(' · '), r.steps, r.tip]
        .filter(Boolean).join('\n')).join('\n')
    });
  }
  for (const list of library?.playlists || []) {
    rows.push({
      title: [list.title, list.zh?.title].filter(Boolean).join(' / '),
      url: trackURL(origin, list),
      text: [list.description, list.zh?.description, ...list.tracks.map((t, i) =>
        (i + 1) + '. ' + t.title + ' — ' + t.artist + (t.zh?.artist ? ' / ' + t.zh.artist : ''))].filter(Boolean).join('\n')
    });
    for (const track of list.tracks) {
      rows.push({
        title: track.title, url: trackURL(origin, list, track),
        text: [track.title, track.artist, track.zh?.artist, list.title, list.zh?.title, trackDestinations(track, language === 'zh-CN')].filter(Boolean).join(' · ')
      });
    }
  }
  return rows;
}
