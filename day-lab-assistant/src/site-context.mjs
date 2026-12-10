import {canonicalDayLabPage, dayLabHomePath, dayLabRecipesPath, libraryRows, readingContext, searchLibrary} from './site-library.mjs';
import {loadCommunityContext} from './community-context.mjs';
import {readPublishedContent} from './content.mjs';

const cacheLifetime = 5 * 60 * 1000;
const academicPaths = new Map([
  ['academic-about', '/'],
  ['academic-research', '/research/'],
  ['academic-publications', '/publications/']
]);
const dayLabPaths = new Map([
  ['recipes', dayLabRecipesPath], ['places', dayLabHomePath],
  ['writing', '/day-lab/writing/'], ['books-music', '/day-lab/books-music/']
]);
let cachedSource;

async function publicContent(origin) {
  if (cachedSource?.origin === origin && cachedSource.expires > Date.now()) return cachedSource.data;
  const url = new URL('/assets/data/site-assistant.json', origin);
  const response = await fetch(url, {redirect: 'manual', signal: AbortSignal.timeout(3000)});
  if (!response.ok) throw new Error('Site context is unavailable');
  const data = await response.json();
  if (!data || typeof data.about !== 'string' || !Array.isArray(data.posts) || !Array.isArray(data.recipes)) {
    throw new Error('Unexpected site context');
  }
  // Older deployments do not advertise the library. The source URL is fixed here.
  if (data.library === '/assets/data/site-library.json') {
    const libraryResponse = await fetch(new URL('/assets/data/site-library.json', origin), {
      redirect: 'manual', signal: AbortSignal.timeout(4000)
    }).catch(() => null);
    const library = libraryResponse?.ok ? await libraryResponse.json().catch(() => null) : null;
    if (Array.isArray(library?.documents) && Array.isArray(library.playlists)) data.publicLibrary = library;
  }
  const lifetime = data.publicLibrary ? cacheLifetime : 15000;
  cachedSource = {origin, expires: Date.now() + lifetime, data};
  return data;
}

function recipeText(recipe, origin, chinese) {
  const details = chinese ? {...recipe, ...recipe.zh} : recipe;
  const alternate = chinese ? recipe.name : recipe.zh?.name;
  const url = new URL(dayLabRecipesPath, origin);
  url.searchParams.set('recipe', recipe.id);
  const ingredients = details.ingredients.map(([name, amount]) => [name, amount].filter(Boolean).join(' ')).join(' · ');
  return [
    details.name + (alternate && alternate !== details.name ? ' / ' + alternate : ''),
    url.href, ingredients, details.steps, details.tip
  ].filter(Boolean).join('\n').slice(0, 1200);
}

function academicLibraryDocument(path, data) {
  const title = data.title || data.titleZh;
  const blocks = data.blocks?.length ? data.blocks : data.blocksZh;
  const sections = [];
  let heading = title;
  for (const block of blocks || []) {
    const text = [block.text, block.alt].filter(Boolean).join('\n');
    if (block.type === 'heading') heading = block.text || title;
    else if (text) sections.push({heading, text});
  }
  if (data.address) sections.push({heading: 'Address', text: data.address});
  return {path, title, sections};
}

export async function loadSiteContext(env, {pagePath, recipeId, playlistId, trackId, language, questions = []} = {}) {
  const {origin} = new URL(env.SITE_ORIGIN);
  pagePath = canonicalDayLabPage(pagePath, recipeId);
  const nav = [
    'About, research, publications, and internships: ' + origin + '/',
    'Blog: ' + origin + '/blog/',
    'Day Lab daily notes: ' + origin + dayLabHomePath,
    'Day Lab recipe notebook: ' + origin + dayLabRecipesPath,
  ];
  const [source, published] = await Promise.all([
    publicContent(origin).catch(() => null),
    readPublishedContent(env.DB).catch(() => null)
  ]);
  const items = published?.items.length ? published.items : null;
  const recipes = items
    ? items.filter(item => item.kind === 'recipe').map(item => ({...item.data, id: item.id}))
    : (source?.recipes || []).filter(recipe => typeof recipe?.id === 'string' &&
      typeof recipe.name === 'string' && Array.isArray(recipe.ingredients));
  const community = await loadCommunityContext({questions, recipeId, recipes});
  if (!source && !items) {
    return {site: [...nav, 'Detailed public site content is temporarily unavailable.'].join('\n'), community};
  }

  const question = questions.at(-1) || '';
  const academic = new Map((items || []).filter(item => item.kind === 'post' &&
    item.id === item.data.section && academicPaths.has(item.id))
    .map(({id, data}) => [academicPaths.get(id), academicLibraryDocument(academicPaths.get(id), data)]));
  const library = items ? {
    documents: [
      ...(source?.publicLibrary?.documents || []).filter(doc => !academic.has(doc.path)),
      ...academic.values()
    ],
    playlists: items.filter(item => item.kind === 'playlist').map(({id, data}) => ({
      ...data, id, path: '/day-lab/books-music/'
    }))
  } : source.publicLibrary;
  const sitePosts = source?.posts || [];
  const page = sitePosts.find(post => post.path === pagePath);
  const posts = sitePosts.filter(post => typeof post.path === 'string' && /^\/blog\//.test(post.path));
  const blog = posts.map(post => post.title + ' — ' + origin + post.path).join('\n').slice(0, 1400);
  const selected = pagePath === dayLabRecipesPath && recipes.find(recipe => recipe.id === recipeId);
  const reading = readingContext({library, recipes, origin, pagePath, recipeId, playlistId, trackId, language, question});
  const rows = libraryRows(library, recipes, origin, reading.zh ? 'zh-CN' : 'en');
  for (const {id, kind, data} of items || []) {
    if (kind !== 'post' || academicPaths.has(id)) continue;
    const blocks = reading.zh ? data.blocksZh?.length ? data.blocksZh : data.blocks :
      data.blocks?.length ? data.blocks : data.blocksZh;
    const path = dayLabPaths.get(data.section) || '/day-lab/section/?id=' + encodeURIComponent(data.section);
    rows.push({
      title: (reading.zh ? data.titleZh : data.title) || data.title || data.titleZh,
      text: (blocks || []).map(block => block.text || block.alt).filter(Boolean).join('\n'),
      url: new URL(path + '#post-' + id, origin).href
    });
  }
  const matches = library ? searchLibrary(library, origin, question, pagePath, rows) : [];
  const chinese = language === 'zh-CN';
  const selectedText = selected ? 'Selected recipe\n' + recipeText(selected, origin, chinese) : '';
  const otherRecipes = library ? '' : recipes.filter(recipe => recipe !== selected)
    .map(recipe => recipeText(recipe, origin, chinese)).join('\n\n').slice(0, 5400);

  const site = [
    nav.join('\n'),
    reading.text,
    ...matches.map(m => [m.title, m.heading !== m.title ? m.heading : '', m.url, m.text].filter(Boolean).join('\n')),
    page ? ['Current blog article', page.title, page.excerpt].join('\n') : '',
    selectedText,
    source && ['About ' + source.name,
      academic.has('/') ? academic.get('/').sections.map(section => section.text).join('\n').slice(0, 3800)
        : [source.about.slice(0, 3800), source.address].filter(Boolean).join('\n'),
      source.zhihu, source.linkedin,
      'Contact links are on the About page.']
      .filter(Boolean).join('\n'),
    blog ? 'Recent blog posts\n' + blog : '',
    otherRecipes ? 'Day Lab recipes\n' + otherRecipes : '',
  ].filter(Boolean).join('\n\n');
  return {site, community, reading, matches};
}
