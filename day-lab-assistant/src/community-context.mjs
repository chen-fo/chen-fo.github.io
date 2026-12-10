import {dayLabRecipesPath} from './site-library.mjs';

const feedUrl = 'https://raw.githubusercontent.com/chen-fo/chen-fo.github.io/day-lab-community/assets/data/day-lab-community.json';
const dayLab = 'https://chen-fo.github.io' + dayLabRecipesPath;
const sourcePattern = /^https:\/\/github\.com\/chen-fo\/chen-fo\.github\.io\/(?:discussions\/[1-9]\d*(?:#discussioncomment-[1-9]\d*)?|issues\/[1-9]\d*(?:#issuecomment-[1-9]\d*)?)$/;
const maxFeedBytes = 2 * 1024 * 1024;
const cacheLifetime = 120000;
let cachedFeed;

const communityQuestion = /\b(?:comment(?:s|ed|ing)?|repl(?:y|ies|ied)|reviews?|reviewers?|feedback|commenters?|discussions?|attachments?|attached|submissions?|community|variations?)\b|\b(?:anyone|anybody|others?|people|users?|visitors?)\s+(?:(?:ever|else|has|have)\s+)*(?:say|said|think|thought|try|tried|rate|recommend|post|suggest|share|mention|use|used|swap|substitute)|\bwho\s+(?:said|mentioned)|评论|留言|回复|评价|反馈|讨论|投稿|附件|附.{0,4}配方|试做|有人.{0,12}(?:试|做|说|提|用|改|换|写|发|分享|推荐)|分享.{0,8}配方|大家.{0,12}(?:说|试|做|聊|觉得|看|推荐)|谁.{0,10}(?:说|提)|用户.{0,8}(?:说|提|附|分享)/iu;
const followup = /\b(?:that|those|these|this|they|their|them|it|more|another|else|which one|how much|how many|how so|why)\b|那|这|他|她|它|还有|具体|详细|多少|怎么做|为什么|原文|哪个|然后|说了什么|用量|哪条|哪一/u;
const authorFollowup = /^(?:who(?:\s+(?:said|wrote|posted|commented|replied))?|(?:是)?谁(?:[说写发][的了]?)?)[\s.!?。！？]*$/iu;
const otherTopics = /\b(?:publications?|papers?|internships?|research|universit\w*|academic|contact|signin|login|portfolio|site owner|fanke(?: chen)?|chen fanke|chen-fo)\b|论文|文章|实习|研究|主页|学校|大学|联系|登录|教育|站主|陈凡可/u;
const browseComments = /(?:评论区|留言区|评论|留言).{0,6}(?:聊了?什么|在[说聊讲]|说了什么|有哪些|有什么|有几条|都[有说]|都有谁)|(?:总结|概括|汇总|概览|列出|看看|浏览|读一下).{0,12}(?:评论|留言)|(?:最新|最近).{0,6}(?:评论|留言|回复)|(?:谁|有没有人).{0,6}(?:留了言|发了评论)|\b(?:latest|recent|newest)\s+(?:public\s+)?(?:comments|replies|reviews)\b/iu;
const newest = /\b(?:recent|latest|newest|last)\b|最新|最近|刚发|最后/u;
const commonTerms = new Set('a an what which where when who how why any anyone anybody has have does did do was were been are is the and for not can you me tell show read see about on in of to or at from say says said there this that those these it its they their with below under more else comments comment replies replied reply response responses review reviews feedback public latest recent newest last most community discussion discussions commenter commenters saying number source link links linkback section area list give summarize summary written publicly site day lab recipe recipes some all please new anything someone posted posts post people others users visitors try tried write wrote suggestion suggestions'.split(' '));
const chineseFillers = /评论区|公共|公开|最近|最新|最新的|刚发|下面|有没有|有什么|说了什么|讲了什么|哪些|有没有人|有人|大家|看看|帮我|什么|这个|那个|这条|那条|这个配方|这款|的评论|评论|留言|回复|评价|反馈|讨论|说过|怎么说|附上|附的|试过|用过|分享|变体|配方|能否|可以|是否|一个|几个|多少条|还有|原文|用户|附带|附件|具体|做法/gu;
const splitCommentVerb = /留(?:下了?|过|了)?(?:些?什么|哪些|[几哪][条句])?言/gu;
const commentAccessPhrase = /(?:你\s*)?(?:(?:能(?:够|不能)?|能否|可以|可不可以)\s*)?(?:看[到见]|读到|读取|访问|查到)(?=\s*(?:公开|公共)?(?:评论|留言|回复))/gu;

function lookupQuery(questions) {
  // Keep colloquial variants such as “留了什么言” in the same intent as “留言”.
  const recent = questions.filter(q => typeof q === 'string' && q.trim()).slice(-3)
    .map(q => q.trim().toLowerCase().replace(splitCommentVerb, '留言'));
  const last = recent.pop() || '';
  const direct = communityQuestion.test(last) || sourceUrls(last).size > 0;
  const refersBack = q => q.length <= 180 && !otherTopics.test(q) &&
    (followup.test(q) || authorFollowup.test(q) || (communityQuestion.test(q) && !termsOf(q).length));
  if (refersBack(last)) {
    for (const earlier of recent.reverse()) {
      if (communityQuestion.test(earlier)) return last + ' ' + earlier;
      if (!refersBack(earlier)) break;
    }
  }
  return direct ? last : '';
}

function excerpt(value, length) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/gu, ' ')
    .replace(/\[([^\]\n]{1,200})\]\(https?:\/\/[^\s)]+\)/giu, '$1')
    .replace(/https?:\/\/[^\s<>)]+/giu, '').replace(/\s+/gu, ' ').trim();
  return text.length <= length ? text : text.slice(0, length - 1) + '…';
}

function attachedRecipe(raw) {
  if (!raw || !Array.isArray(raw.ingredients)) return undefined;
  const name = excerpt(raw.name, 100);
  if (!name) return undefined;
  const materials = raw.ingredients.slice(0, 12).filter(row => Array.isArray(row) && typeof row[0] === 'string')
    .map(([label, amount]) => [excerpt(label, 80), excerpt(amount, 64)].filter(Boolean).join(' '));
  if (raw.ingredients.length > 12) materials.push('…');
  return {name, category: excerpt(raw.kind, 60), materials, steps: excerpt(raw.steps, 650), tip: excerpt(raw.tip, 260)};
}

async function readFeed() {
  if (cachedFeed && Date.now() < cachedFeed.expires) return cachedFeed;
  const response = await fetch(feedUrl, {redirect: 'manual', signal: AbortSignal.timeout(3500)});
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxFeedBytes) {
    throw new Error('Public comments unavailable');
  }
  // Bound the decoded size even when the server omits Content-Length or compresses the feed.
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, json = '';
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxFeedBytes) {
      await reader.cancel();
      throw new Error('Public comments feed too large');
    }
    json += decoder.decode(value, {stream: true});
  }
  const feed = JSON.parse(json + decoder.decode());
  if (feed?.version !== 1 || !Array.isArray(feed.community?.comments)) throw new Error('Unexpected comments feed');
  const comments = new Map();
  for (const row of feed.community.comments) {
    if (typeof row?.id !== 'string' || !/^[\w+/=-]{1,128}$/.test(row.id) || comments.has(row.id) ||
        row.isMinimized || row.deletedAt) continue;
    const body = excerpt(row.body, 1600);
    const recipe = attachedRecipe(row.recipe);
    if (!body && !recipe) continue;
    const source = typeof row.url === 'string' && sourcePattern.test(row.url) ? row.url : dayLab + '#day-lab-comment-' + encodeURIComponent(row.id);
    const date = typeof row.createdAt === 'string' && Number.isFinite(Date.parse(row.createdAt)) ? new Date(row.createdAt).toISOString() : undefined;
    const linkedProjects = typeof row.body === 'string' ? [...row.body.matchAll(/https:\/\/chen-fo\.github\.io\/day-lab\/(?:recipes\/)?\?recipe=([\w-]{1,100})(?=[)\s&#]|$)/gu)].map(match => match[1]) : [];
    if (typeof row.projectId === 'string') linkedProjects.push(row.projectId);
    comments.set(row.id, {author: excerpt(row.author, 64), date, source, body, recipe, parentId: row.parentId, linkedProjects});
  }
  const fetchedAt = new Date().toISOString();
  cachedFeed = {comments, fetchedAt, expires: Date.now() + cacheLifetime};
  return cachedFeed;
}

function sourceUrls(query) {
  return new Set((query.match(/https:\/\/github\.com\/[\w./#-]+/gu) || []).filter(url => sourcePattern.test(url)));
}

function termsOf(query) {
  const terms = new Set();
  const keywords = query.replace(commentAccessPhrase, ' ').replace(chineseFillers, ' ');
  for (const [part] of keywords.matchAll(/[a-z\d][a-z\d'-]+|\p{Script=Han}+/gu)) {
    if (/^[a-z\d]/u.test(part)) {
      if (!commonTerms.has(part)) terms.add(part);
    } else {
      for (let i = 0; i + 1 < part.length; i++) terms.add(part.slice(i, i + 2));
    }
    if (terms.size >= 60) break;
  }
  return [...terms].slice(0, 60);
}

function namedProjects(text, aliases) {
  const ids = new Set();
  for (const [name, id] of aliases) {
    if (text.includes(name)) {
      ids.add(id);
      // Match “Matcha Latte” as one recipe; a separate mention of “Latte” can still match.
      text = text.replaceAll(name, ' ');
    }
  }
  return ids;
}

function rankComments(comments, query, recipeId, recipes) {
  const aliases = recipes.filter(r => typeof r?.id === 'string')
    .flatMap(r => [r.name, r.zh?.name].filter(name => typeof name === 'string' && name)
      .map(name => [name.toLowerCase(), r.id])).sort((a, b) => b[0].length - a[0].length);
  const focus = namedProjects(query, aliases);
  if (!focus.size && recipeId && /\b(?:this|that|current|selected|it)\b|这|那|当前|该/u.test(query)) focus.add(recipeId);
  const cited = sourceUrls(query);
  const terms = termsOf(query.replace(/https?:\/\/[^\s)]+/gu, ''));
  const browse = browseComments.test(query) && !/\b(?:about|regarding|mentioning)\s+\S|关于|提到|提及/iu.test(query);
  const recentFirst = newest.test(query);
  const ranked = [];
  for (const c of comments.values()) {
    // Replies from separate Discussions can still belong to a recipe mentioned by an ancestor.
    const chain = [c];
    let parentId = c.parentId;
    while (parentId && chain.length < 40) {
      const parent = comments.get(parentId);
      if (!parent || chain.includes(parent)) break;
      chain.push(parent);
      parentId = parent.parentId;
    }
    if (parentId) continue;
    const projectIds = new Set(chain.flatMap(entry => entry.linkedProjects));
    const ownText = [c.author, c.body, c.recipe?.name, c.recipe?.materials.join(' '), c.recipe?.steps, c.recipe?.tip].join(' ').toLowerCase();
    const ancestorText = chain.slice(1).map(entry => [entry.body, entry.recipe?.name].join(' ')).join(' ').toLowerCase();
    for (const id of namedProjects(ownText + ' ' + ancestorText, aliases)) projectIds.add(id);
    if (cited.size && !chain.some(entry => cited.has(entry.source))) continue;
    if (!cited.size && focus.size && ![...focus].some(id => projectIds.has(id))) continue;
    let score = 0;
    const names = aliases.filter(([, id]) => projectIds.has(id)).map(([name]) => name).join(' ');
    for (const term of terms) score += ownText.includes(term) ? 3 : ancestorText.includes(term) || names.includes(term) ? 1 : 0;
    if (c.recipe && /附|投稿|改法|变体|attached|attachment|variation|submission/u.test(query)) score += 8;
    if (c.parentId && /回复|repl(?:y|ies|ied)/u.test(query)) score += 5;
    if (cited.has(c.source)) score += 40;
    if (c.parentId && cited.has(chain[1]?.source) && /回复|repl(?:y|ies|ied)/u.test(query)) score += 50;
    if (terms.length && !score && !focus.size && !cited.size && !browse) continue;
    ranked.push({c, parent: chain[1], projectIds, score});
  }
  return ranked.sort((a, b) => {
    const byDate = (b.c.date || '').localeCompare(a.c.date || '');
    return recentFirst ? byDate || b.score - a.score : b.score - a.score || byDate;
  });
}

export async function loadCommunityContext({questions = [], recipeId, recipes = []} = {}) {
  const query = lookupQuery(questions);
  if (!query) return null;
  let snapshot;
  try {
    snapshot = await readFeed();
  } catch {
    return {status: 'unavailable', entries: []};
  }
  const {comments, fetchedAt} = snapshot;
  const ranked = rankComments(comments, query, recipeId, recipes);
  const entries = [];
  let size = 0;
  for (const {c, parent, projectIds} of ranked) {
    const entry = {source: c.source, author: c.author, date: c.date, body: excerpt(c.body, 650), recipe: c.recipe};
    const projects = recipes.filter(r => projectIds.has(r?.id)).slice(0, 4).map(r => ({id: r.id, name: excerpt(r.name, 100), zh: excerpt(r.zh?.name, 100)}));
    if (projects.length) entry.projects = projects;
    if (parent) entry.replyTo = {source: parent.source, author: parent.author, body: excerpt(parent.body, 220), attachedRecipe: parent.recipe?.name};
    const length = JSON.stringify(entry).length;
    if (size + length > 7200) break;
    entries.push(entry);
    size += length;
    if (entries.length === 6) break;
  }
  return {status: 'available', fetchedAt, total: comments.size, matched: ranked.length, partial: entries.length < comments.size, entries};
}
