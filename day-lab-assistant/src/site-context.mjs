import {loadCommunityContext} from './community-context.mjs';

const cacheLifetime = 5 * 60 * 1000;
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
  cachedSource = {origin, expires: Date.now() + cacheLifetime, data};
  return data;
}

function recipeText(recipe, origin, chinese) {
  const details = chinese ? {...recipe, ...recipe.zh} : recipe;
  const alternate = chinese ? recipe.name : recipe.zh?.name;
  const url = new URL('/day-lab/', origin);
  url.searchParams.set('recipe', recipe.id);
  const ingredients = details.ingredients.map(([name, amount]) => [name, amount].filter(Boolean).join(' ')).join(' · ');
  return [
    details.name + (alternate && alternate !== details.name ? ' / ' + alternate : ''),
    url.href, ingredients, details.steps, details.tip
  ].filter(Boolean).join('\n').slice(0, 1200);
}

export async function loadSiteContext(env, {pagePath, recipeId, language, questions} = {}) {
  const {origin} = new URL(env.SITE_ORIGIN);
  const nav = [
    'About, research, publications, and internships: ' + origin + '/',
    'Blog: ' + origin + '/blog/',
    'Day Lab recipe notebook: ' + origin + '/day-lab/',
  ];
  const source = await publicContent(origin).catch(() => null);
  const community = await loadCommunityContext({questions, recipeId, recipes: source?.recipes});
  if (!source) {
    return {site: [...nav, 'Detailed public site content is temporarily unavailable.'].join('\n'), community};
  }

  const page = source.posts.find(post => post.path === pagePath);
  const posts = source.posts.filter(post => typeof post.path === 'string' && /^\/blog\//.test(post.path));
  const blog = posts.map(post => post.title + ' — ' + origin + post.path).join('\n').slice(0, 1400);
  const recipes = source.recipes
    .filter(recipe => typeof recipe?.id === 'string' && typeof recipe.name === 'string' && Array.isArray(recipe.ingredients));
  const selected = recipes.find(recipe => recipe.id === recipeId);
  const chinese = language === 'zh-CN';
  const selectedText = selected ? 'Selected recipe\n' + recipeText(selected, origin, chinese) : '';
  const otherRecipes = recipes.filter(recipe => recipe !== selected)
    .map(recipe => recipeText(recipe, origin, chinese)).join('\n\n').slice(0, 5400);

  const site = [
    nav.join('\n'),
    page ? ['Current blog article', page.title, page.excerpt].join('\n') : '',
    selectedText,
    ['About ' + source.name, source.about.slice(0, 3800), source.address, source.zhihu, source.linkedin,
      'Contact links are on the About page.']
      .filter(Boolean).join('\n'),
    blog ? 'Recent blog posts\n' + blog : '',
    otherRecipes ? 'Day Lab recipes\n' + otherRecipes : '',
  ].filter(Boolean).join('\n\n');
  return {site, community};
}
