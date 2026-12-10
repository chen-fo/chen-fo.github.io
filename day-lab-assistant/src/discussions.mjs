import {dayLabRecipesPath} from './site-library.mjs';

const owner = 'chen-fo';
const name = 'chen-fo.github.io';
const repository = owner + '/' + name;
const repositoryId = 'R_kgDOUGub1g';
const categoryId = 'DIC_kwDOUGub1s4DM8m1';
const repositoryPath = '/repos/' + repository;
const publicSite = 'https://chen-fo.github.io';
const catalogURL = publicSite + '/assets/data/site-assistant.json';
const communityURL = 'https://raw.githubusercontent.com/' + repository + '/day-lab-community/assets/data/day-lab-community.json';
const discussionURL = /^https:\/\/github\.com\/chen-fo\/chen-fo\.github\.io\/discussions\/[1-9]\d*$/;
const commentURL = /^https:\/\/github\.com\/chen-fo\/chen-fo\.github\.io\/discussions\/[1-9]\d*#discussioncomment-[1-9]\d*$/;
const projectPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,100}$/;
const nodePattern = /^[A-Za-z0-9_+/=-]{1,128}$/;
const githubLoginPattern = /^[a-z0-9][a-z0-9-]{0,38}$/i;
const commonTitle = 'Day Lab community';
const projectTitle = id => 'Day Lab recipe [' + id + ']';
const responseTitle = id => 'Day Lab replies [' + id + ']';
const encoder = new TextEncoder();
const reactionFields = 'reactions(content:THUMBS_UP){totalCount viewerHasReacted}';
const discussionFields = 'id number title url locked closed ' + reactionFields;
const parentDiscussionFields = 'title repository{id} category{id} locked closed';
const parentIssueFields = 'title repository{id} locked state';
const cachedInstallations = new Map();
const publicReactions = new Map();
const publicReactionTTL = 30000;
let cachedRecipes;
let reactionOrder = 0;

export class DiscussionError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

const invalid = () => new DiscussionError('invalid', 400);
const missing = () => new DiscussionError('not_found', 404);
const blocked = () => new DiscussionError('discussion_access', 403);
const unavailable = () => new DiscussionError('unavailable', 503);

async function githubRequest(path, token, payload, {user = false, signal = AbortSignal.timeout(6500)} = {}) {
  const response = await fetch('https://api.github.com' + path, {
    method: payload ? 'POST' : 'GET',
    redirect: 'manual',
    signal,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      'User-Agent': 'chen-fo-site-assistant',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    ...(payload ? {body: JSON.stringify(payload)} : {}),
  }).catch(() => { throw unavailable(); });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || Array.isArray(data.errors)) {
    if (user) {
      if (response.status === 401) throw new DiscussionError('unauthorized', 401);
      if (response.status === 403 && response.headers.get('x-ratelimit-remaining') !== '0' ||
          data?.errors?.some(error => ['FORBIDDEN', 'UNAUTHORIZED'].includes(error.type))) throw blocked();
    }
    throw unavailable();
  }
  return data;
}

async function graphql(token, query, variables, options = {user: true}) {
  const {data} = await githubRequest('/graphql', token, {query, variables}, options);
  if (!data) throw unavailable();
  return data;
}

async function publicJSON(url, maxBytes) {
  try {
    const response = await fetch(url, {redirect: 'manual', signal: AbortSignal.timeout(5000)});
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBytes) throw unavailable();
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let json = '';
    while (true) {
      const {done, value} = await reader.read();
      if (done) return JSON.parse(json + decoder.decode());
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw unavailable();
      }
      json += decoder.decode(value, {stream: true});
    }
  } catch {
    throw unavailable();
  }
}

async function knownRecipe(env, projectId) {
  if (typeof projectId !== 'string' || !projectPattern.test(projectId)) throw invalid();
  const published = await env.DB.prepare(`SELECT
    EXISTS(SELECT 1 FROM day_lab_content) AS initialized,
    EXISTS(SELECT 1 FROM day_lab_content WHERE kind = 'recipe' AND id = ? AND live IS NOT NULL) AS known`)
    .bind(projectId).first().catch(() => null);
  if (published?.initialized) {
    if (!published.known) throw missing();
    return;
  }
  if (!cachedRecipes || cachedRecipes.expires < Date.now()) {
    const data = await publicJSON(catalogURL, 1024 * 1024);
    if (!Array.isArray(data?.recipes)) throw unavailable();
    cachedRecipes = {ids: new Set(data.recipes.map(recipe => recipe?.id)), expires: Date.now() + 120000};
  }
  if (!cachedRecipes.ids.has(projectId)) throw missing();
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

function asn1(type, value) {
  const size = value.byteLength;
  const length = size < 128 ? [size] : size < 256 ? [0x81, size] : [0x82, size >>> 8, size & 255];
  return Uint8Array.of(type, ...length, ...value);
}

async function signInstallationJWT(clientId, privateKey) {
  const match = privateKey?.trim().match(/^-----BEGIN (RSA PRIVATE KEY|PRIVATE KEY)-----\s+([A-Za-z0-9+/=\s]+?)\s+-----END \1-----$/u);
  if (!clientId || !match || match[2].length > 8192) throw unavailable();
  try {
    const der = Uint8Array.from(atob(match[2].replace(/\s+/gu, '')), char => char.charCodeAt(0));
    // GitHub downloads a PKCS#1 PEM. Web Crypto accepts that key in a PKCS#8 envelope.
    const pkcs8 = match[1] === 'PRIVATE KEY' ? der : asn1(0x30, Uint8Array.of(
      0x02, 0x01, 0x00,
      0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
      ...asn1(0x04, der),
    ));
    const key = await crypto.subtle.importKey('pkcs8', pkcs8, {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['sign']);
    const now = Math.floor(Date.now() / 1000);
    const header = base64url(encoder.encode(JSON.stringify({alg: 'RS256', typ: 'JWT'})));
    const claims = base64url(encoder.encode(JSON.stringify({iss: clientId, iat: now - 30, exp: now + 480})));
    const message = header + '.' + claims;
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(message));
    return message + '.' + base64url(new Uint8Array(signature));
  } catch {
    throw unavailable();
  }
}

async function installationToken(env, permission = 'write') {
  const clientId = env.GITHUB_APP_CLIENT_ID;
  const cachedInstallation = cachedInstallations.get(permission);
  if (cachedInstallation && cachedInstallation.clientId === clientId && cachedInstallation.expires > Date.now() + 60000) {
    return cachedInstallation.token;
  }
  const jwt = await signInstallationJWT(clientId, env.GITHUB_APP_PRIVATE_KEY);
  const installed = await githubRequest(repositoryPath + '/installation', jwt);
  if (!Number.isSafeInteger(installed.id) || installed.id <= 0 || installed.account?.login?.toLowerCase() !== owner ||
      installed.permissions?.discussions !== 'write') throw unavailable();
  const scoped = await githubRequest('/app/installations/' + installed.id + '/access_tokens', jwt, {
    repositories: [name], permissions: {discussions: permission},
  });
  const expires = Date.parse(scoped.expires_at);
  if (typeof scoped.token !== 'string' || !scoped.token || !(expires > Date.now()) ||
      scoped.permissions?.discussions !== permission) throw unavailable();
  if (Array.isArray(scoped.repositories) && (scoped.repositories.length !== 1 ||
      scoped.repositories[0]?.full_name?.toLowerCase() !== repository)) throw unavailable();
  cachedInstallations.set(permission, {clientId, token: scoped.token, expires});
  return scoped.token;
}

function validThread(thread) {
  return typeof thread?.id === 'string' && nodePattern.test(thread.id) && Number.isSafeInteger(thread.number) &&
    thread.number > 0 && discussionURL.test(thread.url ?? '') && thread.url.endsWith('/' + thread.number);
}

async function findDiscussion(token, title, {user = true} = {}) {
  const look = `
    query FindDayLabDiscussion($owner:String!,$name:String!,$category:ID!,$cursor:String) {
      repository(owner:$owner,name:$name) {
        id
        discussions(categoryId:$category,first:100,after:$cursor,orderBy:{field:CREATED_AT,direction:ASC}) {
          nodes {${discussionFields}}
          pageInfo {hasNextPage endCursor}
        }
      }
    }`;
  let cursor = null;
  let oldest = null;
  const signal = AbortSignal.timeout(8000);
  for (let page = 0; page < 10; page++) {
    const data = await graphql(token, look, {owner, name, category: categoryId, cursor}, {user, signal});
    const connection = data.repository?.discussions;
    if (data.repository?.id !== repositoryId || !Array.isArray(connection?.nodes) || !connection.pageInfo) throw unavailable();
    for (const thread of connection.nodes) {
      if (thread?.title === title) {
        if (!validThread(thread)) throw unavailable();
        if (!oldest || thread.number < oldest.number) oldest = thread;
      }
    }
    if (!connection.pageInfo.hasNextPage) return oldest;
    const next = connection.pageInfo.endCursor;
    if (typeof next !== 'string' || !next || next === cursor) throw unavailable();
    cursor = next;
  }
  throw unavailable();
}

async function discussionBody(title) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-1', encoder.encode(title)));
  const marker = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return '[Day Lab](' + publicSite + dayLabRecipesPath + ')\n\n<!-- sha1: ' + marker + ' -->';
}

async function ensureDiscussion(env, userToken, title) {
  const existing = await findDiscussion(userToken, title);
  if (existing) return existing;
  const now = Math.floor(Date.now() / 1000);
  const lease = crypto.randomUUID();
  const created = await env.DB.prepare(`
    INSERT INTO day_lab_discussion_creation (title, owner, expires_at) VALUES (?1, ?2, ?3)
    ON CONFLICT(title) DO UPDATE SET owner=excluded.owner, expires_at=excluded.expires_at
    WHERE day_lab_discussion_creation.expires_at <= ?4
    RETURNING owner
  `).bind(title, lease, now + 45, now).first();
  if (!created) throw new DiscussionError('discussion_pending', 409);
  let creationInFlight = false;
  try {
    const alreadyCreated = await findDiscussion(userToken, title);
    if (alreadyCreated) return alreadyCreated;
    const token = await installationToken(env);
    const body = await discussionBody(title);
    creationInFlight = true;
    const result = await graphql(token, `
      mutation CreateDayLabDiscussion($input:CreateDiscussionInput!) {
        createDiscussion(input:$input) {discussion {${discussionFields}}}
      }`, {input: {repositoryId, categoryId, title, body}}, {user: false});
    const thread = result.createDiscussion?.discussion;
    if (!validThread(thread) || thread.title !== title) throw unavailable();
    creationInFlight = false;
    return thread;
  } finally {
    // If GitHub's response was lost, let the lease expire before creating another thread.
    if (!creationInFlight) {
      await env.DB.prepare('DELETE FROM day_lab_discussion_creation WHERE title = ? AND owner = ?')
        .bind(title, lease).run().catch(() => {});
    }
  }
}

function reactionState(reaction, url) {
  if (!Number.isSafeInteger(reaction?.totalCount) || reaction.totalCount < 0 ||
      typeof reaction.viewerHasReacted !== 'boolean') throw unavailable();
  return {liked: reaction.viewerHasReacted, count: reaction.totalCount, url};
}

function rememberPublicReaction(projectId, state, order) {
  // A public lookup started before a signed-in update can finish afterward.
  const existing = publicReactions.get(projectId);
  if (existing?.order > order) return existing.state;
  const publicState = {...state, liked: false};
  publicReactions.set(projectId, {state: publicState, order, expires: Date.now() + publicReactionTTL});
  return publicState;
}

async function publicReaction(env, projectId, title, order) {
  const cached = publicReactions.get(projectId);
  if (cached?.expires > Date.now()) return cached.state;
  const token = await installationToken(env, 'read');
  const thread = await findDiscussion(token, title, {user: false});
  const current = thread ? reactionState(thread.reactions, thread.url) : {liked: false, count: 0};
  return rememberPublicReaction(projectId, current, order);
}

export async function discussionReaction(env, userToken, projectId, liked) {
  if (liked !== undefined && typeof liked !== 'boolean') throw invalid();
  if (!userToken && liked !== undefined) throw new DiscussionError('unauthorized', 401);
  const order = ++reactionOrder;
  await knownRecipe(env, projectId);
  const title = projectTitle(projectId);
  if (!userToken) return publicReaction(env, projectId, title, order);
  const thread = liked === true ? await ensureDiscussion(env, userToken, title) : await findDiscussion(userToken, title);
  if (!thread) return rememberPublicReaction(projectId, {liked: false, count: 0}, order);
  // The first lookup on a newly created thread was made as the app, which starts with no reactions.
  const current = reactionState(thread.reactions, thread.url);
  if (liked === undefined || current.liked === liked) {
    rememberPublicReaction(projectId, current, order);
    return current;
  }
  const operation = liked ? 'AddDayLabReaction' : 'RemoveDayLabReaction';
  const mutation = liked ? 'addReaction' : 'removeReaction';
  const input = {
    subjectId: thread.id,
    content: 'THUMBS_UP',
  };
  const data = await graphql(userToken, `
    mutation ${operation}($input:${liked ? 'AddReactionInput' : 'RemoveReactionInput'}!) {
      ${mutation}(input:$input) {subject {${reactionFields}}}
    }`, {input});
  const changed = reactionState(data[mutation]?.subject?.reactions, thread.url);
  rememberPublicReaction(projectId, changed, ++reactionOrder);
  return changed;
}

function parentChain(feed, parentId) {
  if (feed?.version !== 1 || !Array.isArray(feed.community?.comments)) throw unavailable();
  const visible = new Map(feed.community.comments.map(row => [row?.id, row]));
  const chain = [];
  const seen = new Set();
  for (let id = parentId; id; id = visible.get(id)?.parentId) {
    const row = visible.get(id);
    if (!row || seen.has(id) || chain.length === 32) throw missing();
    seen.add(id);
    chain.push(row);
  }
  return chain;
}

async function verifyReplyParent(userToken, parentId) {
  const feed = await publicJSON(communityURL, 2 * 1024 * 1024);
  const chain = parentChain(feed, parentId);
  const {nodes} = await graphql(userToken, `
    query VerifyDayLabReplyParent($ids:[ID!]!) {
      nodes(ids:$ids) {
        __typename
        ... on DiscussionComment {
          id url isMinimized deletedAt author {login} discussion {${parentDiscussionFields}}
        }
        ... on Issue {
          id url author {login} ${parentIssueFields}
        }
        ... on IssueComment {
          id url isMinimized author {login} issue {${parentIssueFields}}
        }
      }
    }`, {ids: chain.map(row => row.id)});
  if (!Array.isArray(nodes) || nodes.length !== chain.length) throw unavailable();
  for (const [index, node] of nodes.entries()) {
    const record = chain[index];
    if (!node || node.id !== record.id || node.url !== record.url || node.isMinimized || node.deletedAt) throw missing();
    if (node.__typename === 'DiscussionComment') {
      const subject = node.discussion;
      if (subject?.repository?.id !== repositoryId || subject.category?.id !== categoryId ||
          !commentURL.test(node.url)) throw missing();
      if (subject.locked || subject.closed) throw blocked();
    } else {
      const issue = node.__typename === 'Issue' ? node : node.__typename === 'IssueComment' ? node.issue : null;
      if (issue?.repository?.id !== repositoryId || issue.state !== 'OPEN' ||
          !/^Day Lab review \[[A-Za-z0-9][A-Za-z0-9_-]{0,100}\]$/u.test(issue.title)) throw missing();
      if (issue.locked) throw blocked();
    }
  }
  return nodes[0].author?.login;
}

function mentionReplyAuthor(body, author, sender) {
  if (!githubLoginPattern.test(author ?? '')) return body;
  const login = author.toLowerCase();
  if (login === 'ghost' || login === sender?.toLowerCase()) return body;

  // Honor a mention already in the opening line of ordinary prose.
  const opening = /^ {0,3}[^ \t\n<~][^\n]*/u.exec(body)?.[0] || '';
  const prose = opening.replace(/`[^`]*(?:`|$)/g, ' ');
  const mentions = prose.matchAll(/(?:^|[\s(])@([a-z0-9-]+)(?=$|[\s.,:;!?，。；：！？、)])/giu);
  if ([...mentions].some(match => match[1].toLowerCase() === login)) return body;

  // Keep the generated mention outside any Markdown entered by the visitor.
  return '@' + author + '\n\n' + body;
}

export async function postDiscussionComment(env, userToken, {body, parentId} = {}, sender) {
  if (typeof body !== 'string' || body.length > 16384 || !body.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(body) ||
      (parentId !== undefined && (typeof parentId !== 'string' || !nodePattern.test(parentId)))) throw invalid();
  if (parentId) body = mentionReplyAuthor(body, await verifyReplyParent(userToken, parentId), sender);
  const thread = await ensureDiscussion(env, userToken, parentId ? responseTitle(parentId) : commonTitle);
  if (thread.locked || thread.closed) throw blocked();
  const data = await graphql(userToken, `
    mutation AddDayLabComment($input:AddDiscussionCommentInput!) {
      addDiscussionComment(input:$input) {comment {id url body author {login} createdAt updatedAt}}
    }`, {input: {discussionId: thread.id, body}});
  const comment = data.addDiscussionComment?.comment;
  if (typeof comment?.id !== 'string' || !nodePattern.test(comment.id) || typeof comment.body !== 'string' ||
      !commentURL.test(comment.url ?? '') || !comment.url.startsWith(thread.url + '#') ||
      typeof comment.author?.login !== 'string' || typeof comment.createdAt !== 'string' ||
      typeof comment.updatedAt !== 'string') throw unavailable();
  return {comment: {
    id: comment.id, url: comment.url, body: comment.body, author: comment.author.login,
    createdAt: comment.createdAt, updatedAt: comment.updatedAt, ...(parentId ? {parentId} : {}),
  }};
}
