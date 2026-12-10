import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import worker from '../src/worker.mjs';

const origin = 'https://chen-fo.github.io';
const workerOrigin = 'https://assistant.example';
const modelUrl = 'https://model.example/chat';
const buildUrl = origin + '/assets/data/site-assistant.json';
const githubApi = 'https://api.github.com';
const repo = 'chen-fo/chen-fo.github.io';
const repoId = 'R_kgDOUGub1g';
const categoryId = 'DIC_kwDOUGub1s4DM8m1';
const discussionPage = 'https://github.com/' + repo + '/discussions/1';
const publicFeed = 'https://raw.githubusercontent.com/' + repo + '/day-lab-community/assets/data/day-lab-community.json';
const visibleParent = {
  id: 'DC_visible', body: 'I tried this recipe.', url: discussionPage + '#discussioncomment-1', author: 'old-thread-author'
};
const visibleReply = {
  id: 'DC_nested', body: 'How did it go?', url: discussionPage.replace('/1', '/3') + '#discussioncomment-2',
  parentId: visibleParent.id, author: 'old-direct-author'
};
const threads = [
  {id: 'D_community', number: 1, url: discussionPage, title: 'Day Lab community'},
  {id: 'D_black_coffee', number: 2, url: discussionPage.replace('/1', '/2'), title: 'Day Lab recipe [base-0]'},
  {id: 'D_reply', number: 3, url: discussionPage.replace('/1', '/3'), title: 'Day Lab replies [' + visibleParent.id + ']'},
  {id: 'D_nested_reply', number: 4, url: discussionPage.replace('/1', '/4'), title: 'Day Lab replies [' + visibleReply.id + ']'}
];
const appSettings = {
  SITE_DISCUSSIONS_ENABLED: 'true',
  GITHUB_APP_CLIENT_ID: 'app-client-id',
  GITHUB_APP_CLIENT_SECRET: 'app-client-secret',
  GITHUB_APP_PRIVATE_KEY: 'mock-private-key-not-needed-for-existing-threads'
};
const catalog = {
  name: 'Fanke',
  about: 'Public Day Lab.',
  recipes: [{id: 'base-0', name: 'Black Coffee', ingredients: [], steps: 'Mix.'}],
  posts: []
};
const digest = value => createHash('sha256').update(value).digest('base64url');

function d1(t) {
  const database = new DatabaseSync(':memory:');
  database.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  t.after(() => database.close());
  return {
    prepare(sql) {
      const statement = database.prepare(sql);
      return {
        all: async () => ({results: statement.all()}),
        bind(...values) {
          const parameters = sql.includes('?1')
            ? [Object.fromEntries(values.map((value, index) => ['?' + (index + 1), value]))]
            : values;
          return {
            first: async () => statement.get(...parameters) ?? null,
            run: async () => statement.run(...parameters),
            all: async () => ({results: statement.all(...parameters)})
          };
        }
      };
    },
    batch: async statements => Promise.all(statements.map(statement => statement.run()))
  };
}

function fixture(t, {settings, github, model}) {
  const env = {
    SITE_ORIGIN: origin, OWNER_GITHUB_ID: '1', SESSION_SECRET: 'site-session-secret-test-fixture',
    GITHUB_CLIENT_ID: 'old-client-id', GITHUB_CLIENT_SECRET: 'old-client-secret',
    HIGHLAND_CHAT_URL: modelUrl, HIGHLAND_MODEL: 'test-only', HIGHLAND_API_KEY: 'model-test-key',
    DB: d1(t), ...settings
  };
  const userToken = 'ghu_test-fixture-user-access-token';
  const loggedInUser = {id: 42, login: 'recipe-visitor'};
  const calls = [];
  let authorization;
  t.mock.method(globalThis, 'fetch', async (input, options = {}) => {
    const url = new URL(input);
    const headers = new Headers(options.headers);
    calls.push({url, headers, options});
    if (url.href === 'https://github.com/login/oauth/access_token') {
      const clientId = authorization.searchParams.get('client_id');
      assert.equal(options.body.get('client_id'), clientId);
      assert.equal(options.body.get('redirect_uri'), workerOrigin + '/auth/github/callback');
      assert.equal(digest(options.body.get('code_verifier')), authorization.searchParams.get('code_challenge'));
      assert.equal(options.body.get('repository_id'), clientId === appSettings.GITHUB_APP_CLIENT_ID ? '1349229526' : null);
      return Response.json({access_token: userToken, expires_in: 8 * 3600});
    }
    if (url.href === githubApi + '/user') {
      assert.equal(headers.get('authorization'), 'Bearer ' + userToken);
      return Response.json(loggedInUser);
    }
    if (url.href === buildUrl) return Response.json(catalog);
    if (url.href === modelUrl) {
      assert.equal(headers.get('authorization'), 'Bearer model-test-key');
      assert.ok(!options.body.includes(userToken));
      return model ? model() : Response.json({choices: [{message: {content: 'Chat is working.'}}]});
    }
    if (github) return github(url, options, headers, userToken);
    assert.fail('Unexpected request: ' + url.href);
  });

  function request(path, {token, data, siteOrigin = origin, method = data ? 'POST' : 'GET', body, mime} = {}) {
    const headers = new Headers(siteOrigin ? {Origin: siteOrigin} : {});
    if (token) headers.set('Authorization', 'Bearer ' + token);
    if (data) headers.set('Content-Type', 'application/json');
    if (mime) headers.set('Content-Type', mime);
    return worker.fetch(new Request(workerOrigin + path, {
      method, headers, body: data ? JSON.stringify(data) : body
    }), env);
  }

  async function login(query = '') {
    const verifier = randomBytes(32).toString('base64url');
    const start = await request('/auth/github?challenge=' + digest(verifier) + query);
    assert.equal(start.status, 302);
    authorization = new URL(start.headers.get('location'));
    assert.equal(authorization.origin, 'https://github.com');
    const clientId = authorization.searchParams.get('client_id');
    assert.equal(authorization.searchParams.get('scope'), clientId === appSettings.GITHUB_APP_CLIENT_ID ? 'offline_access' : null);
    const callback = await request('/auth/github/callback?' + new URLSearchParams({
      state: authorization.searchParams.get('state'), code: 'github-authorization-code'
    }));
    assert.equal(callback.status, 302);
    const location = new URL(callback.headers.get('location'));
    assert.equal(location.origin, origin);
    assert.ok(!decodeURIComponent(location.hash).includes(userToken));
    const code = new URLSearchParams(location.hash.slice(1)).get('day-lab-assistant-auth');
    assert.ok(code, location.hash);
    assert.ok(!Buffer.from(code.split('.')[0], 'base64url').toString().includes(userToken));
    const wrongProof = await request('/auth/exchange', {data: {code, verifier: randomBytes(32).toString('base64url')}});
    assert.equal(wrongProof.status, 401);
    const result = await request('/auth/exchange', {data: {code, verifier}});
    const session = await result.json();
    assert.equal(result.status, 200, JSON.stringify(session));
    assert.equal(session.viewer.login, loggedInUser.login);
    assert.equal(session.viewer.owner, String(loggedInUser.id) === env.OWNER_GITHUB_ID);
    assert.ok(!JSON.stringify(session).includes(userToken));
    assert.ok(!Buffer.from(session.token.split('.')[0], 'base64url').toString().includes(userToken));
    const replay = await request('/auth/exchange', {data: {code, verifier}});
    assert.equal(replay.status, 401);
    return {session, clientId};
  }

  function chat(token) {
    return request('/chat', {token, data: {
      language: 'en', pagePath: '/', messages: [{role: 'user', content: 'What is here?'}]
    }});
  }

  return {login, request, chat, calls, env};
}

test('legacy login still works while shared sign-in is unconfigured', async t => {
  const {login, chat, request, calls} = fixture(t, {});
  const {session, clientId} = await login();
  assert.equal(clientId, 'old-client-id');
  assert.equal(session.viewer.community ?? false, false);
  const response = await chat(session.token);
  assert.equal(response.status, 200);
  assert.equal(session.limit, null);
  assert.equal(session.remaining, null);
  const restored = await (await request('/session', {token: session.token})).json();
  assert.equal(restored.limit, null);
  assert.equal(restored.remaining, null);
  assert.deepEqual(await response.json(), {answer: 'Chat is working.', remaining: null, limit: null});
  const comment = await request('/day-lab/comment', {token: session.token, data: {body: 'Example.'}});
  assert.ok(comment.status >= 400);
  assert.ok(calls.every(call => call.url.href !== githubApi + '/graphql'));
});

test('bare greetings and identity questions introduce Sprout in the visitor’s language', async t => {
  const {request, calls} = fixture(t, {settings: appSettings});
  const greeting = {language: 'en', messages: [{role: 'user', content: '你好！'}]};
  const chinese = await request('/chat', {data: greeting});
  assert.equal(chinese.status, 200);
  const chineseReply = await chinese.json();
  assert.equal(chineseReply.answer, '嗨，我是小芽 🌱');
  assert.equal(chineseReply.remaining, null);

  const english = await request('/chat', {data: {
    language: 'zh-CN', messages: [{role: 'user', content: 'Hello!'}]
  }});
  assert.equal(english.status, 200);
  assert.equal((await english.json()).answer, 'Hi, I’m Sprout 🌱');

  const identity = await request('/chat', {data: {
    language: 'zh-CN', messages: [{role: 'user', content: '你是谁？'}]
  }});
  assert.equal(identity.status, 200);
  const identityReply = await identity.json();
  assert.match(identityReply.answer, /小芽/);
  assert.match(identityReply.answer, /机器人/);
  assert.equal(calls.length, 0);
});

test('guest and signed-in visitors stay unlimited unless an owner sets an allowance', async t => {
  const {login, chat, env, calls} = fixture(t, {
    settings: {...appSettings, VISITOR_FOUR_HOUR_LIMIT: '50', SITE_VISITOR_DAILY_LIMIT: '1'}
  });
  const {session} = await login();
  const dbAccess = t.mock.method(env.DB, 'prepare');
  for (const token of [undefined, session.token]) {
    const replies = await Promise.all(Array.from({length: 51}, () => chat(token)));
    for (const reply of replies) {
      assert.equal(reply.status, 200);
      assert.deepEqual(await reply.json(), {answer: 'Chat is working.', remaining: null, limit: null});
    }
  }
  assert.equal(calls.filter(call => call.url.href === modelUrl).length, 102);
  assert.ok(dbAccess.mock.calls.every(call => !/visitor_usage|visitor_chat_requests/.test(call.arguments[0])));
  const {results} = await env.DB.prepare('SELECT id, calls, remaining FROM sprout_api_usage ORDER BY id').all();
  assert.deepEqual(results.map(row => ({...row})), [
    {id: 'github:42', calls: 51, remaining: null},
    {id: 'guest:legacy', calls: 51, remaining: null}
  ]);
});

test('only the owner can see and update Sprout call counts, with atomic per-visitor allowances', async t => {
  let failModel = false;
  const {login, request, env, calls} = fixture(t, {
    settings: {...appSettings, OWNER_GITHUB_ID: '42'},
    model: () => failModel ? Response.json({}, {status: 502}) :
      Response.json({choices: [{message: {content: 'Sample response.'}}]})
  });
  const {session: {token}} = await login();
  const path = '/admin/sprout-usage';
  const ownerList = async () => (await (await request(path, {token})).json());
  const change = (id, remaining, bearer = token) => request(path, {
    token: bearer, method: 'PUT', data: {id, remaining}
  });
  const ask = (guestId, bearer, content = 'Explain one research result.') => request('/chat', {
    token: bearer, data: {language: 'en', pagePath: '/', guestId, messages: [{role: 'user', content}]}
  });
  const guest = crypto.randomUUID();
  const anotherGuest = crypto.randomUUID();

  assert.equal((await request(path)).status, 401);
  assert.equal((await change('github:42', 5, '')).status, 401);
  env.OWNER_GITHUB_ID = '1';
  assert.equal((await request(path, {token})).status, 403);
  assert.equal((await change('github:42', 5)).status, 403);
  env.OWNER_GITHUB_ID = '42';
  assert.deepEqual(await ownerList(), {total: 0, users: [], next: null});
  assert.equal((await ask(guest, undefined, 'Hi')).status, 200);
  assert.equal((await ownerList()).total, 0);
  assert.equal((await ask('invented id')).status, 400);
  assert.equal((await ask(guest)).status, 200);
  assert.equal((await ask(anotherGuest, token)).status, 200);
  failModel = true;
  assert.equal((await ask(anotherGuest)).status, 503);
  failModel = false;

  let dashboard = await ownerList();
  assert.equal(dashboard.total, 3);
  assert.equal(dashboard.users.length, 3);
  const account = dashboard.users.find(user => user.accountType === 'github');
  const guestRows = dashboard.users.filter(user => user.accountType === 'guest');
  assert.deepEqual(account, {accountType: 'github', id: 'github:42', label: 'recipe-visitor', calls: 1, remaining: null});
  assert.ok(guestRows.every(user => /^guest:[\w-]{43}$/.test(user.id) && user.label.length === 8));
  assert.ok(!JSON.stringify(dashboard).includes(guest));
  assert.ok(!JSON.stringify(dashboard).includes(anotherGuest));
  assert.ok(!JSON.stringify(dashboard).includes('Explain one research result.'));
  const hashedGuest = (await env.DB.prepare('SELECT id FROM sprout_api_usage WHERE id LIKE ? ORDER BY id')
    .bind('guest:%').all()).results;
  assert.equal(hashedGuest.length, 2);

  // Both visitors receive a finite allowance. Parallel requests using one ID share one allowance.
  for (const {id} of guestRows) assert.equal((await change(id, 1)).status, 200);
  assert.equal((await change(account.id, -1)).status, 400);
  assert.equal((await change('github:999', 1)).status, 404);
  const responses = await Promise.all([ask(guest), ask(guest.toUpperCase()), ask(guest)]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 429, 429]);
  const denied = responses.find(response => response.status === 429);
  assert.deepEqual(await denied.json(), {error: 'usage_limit', remaining: 0, limit: null});
  assert.equal((await responses.find(response => response.status === 200).json()).remaining, 0);
  assert.equal((await ask(anotherGuest)).status, 200);
  dashboard = await ownerList();
  assert.equal(dashboard.total, 5);
  assert.ok(dashboard.users.filter(user => user.accountType === 'guest').every(user => user.calls === 2 && user.remaining === 0));

  assert.equal((await change(account.id, 0)).status, 200);
  assert.equal((await ask(guest, token)).status, 429);
  assert.equal((await ask(guest, token, 'Hi')).status, 200);
  assert.equal((await change(account.id, null)).status, 200);
  assert.equal((await ask(guest, token)).status, 200);
  assert.equal((await ownerList()).total, 6);
  assert.equal(calls.filter(call => call.url.href === modelUrl).length, 6);
});

test('guest chat reports provider quota, busy and service errors', async t => {
  const statuses = [402, 429, 500];
  const {chat} = fixture(t, {
    model: () => Response.json({error: {message: 'Test error'}}, {status: statuses.shift()})
  });
  for (const error of ['provider_quota', 'provider_busy', 'unavailable']) {
    const response = await chat();
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {error, remaining: null, limit: null});
  }
});

test('compound greetings and personal response preferences still reach the model', async t => {
  const {login, request, calls} = fixture(t, {settings: appSettings});
  const {session: {token}} = await login();
  for (const [content, preferences] of [
    ['你好，Day Lab 有哪些配方？', undefined],
    ['你好', '请用正式语气，不用表情。']
  ]) {
    const response = await request('/chat', {token, data: {
      language: 'zh-CN', messages: [{role: 'user', content}], preferences
    }});
    assert.equal(response.status, 200);
    assert.equal((await response.json()).answer, 'Chat is working.');
  }
  const requests = calls.filter(call => call.url.href === modelUrl);
  assert.equal(requests.length, 2);
  assert.match(requests[1].options.body, /请用正式语气，不用表情。/);
});

test('a session issued before enabling shared sign-in can chat but cannot write a comment', async t => {
  const {login, chat, request, calls, env} = fixture(t, {
    settings: {...appSettings, SITE_DISCUSSIONS_ENABLED: 'false'}
  });
  const {session: {token}} = await login();
  env.SITE_DISCUSSIONS_ENABLED = 'true';
  assert.equal((await chat(token)).status, 200);
  const comment = await request('/day-lab/comment', {token, data: {body: 'Old sign-in.'}});
  assert.ok(comment.status >= 400);
  assert.ok(calls.every(call => call.url.href !== githubApi + '/graphql'));
});

test('preview lets testers opt into shared sign-in while normal visitors use the original login', async t => {
  const {login} = fixture(t, {settings: {...appSettings, SITE_DISCUSSIONS_ENABLED: 'preview'}});
  assert.equal((await login()).clientId, 'old-client-id');
  const {session, clientId} = await login('&community=1');
  assert.equal(clientId, appSettings.GITHUB_APP_CLIENT_ID);
  assert.equal(session.viewer.community, true);
});

test('an expired shared session must be removed to use the guest model allowance', async t => {
  const {login, request, chat} = fixture(t, {settings: appSettings});
  const {session: {token}} = await login();
  const later = Date.now() + 9 * 60 * 60 * 1000;
  t.mock.method(Date, 'now', () => later);
  assert.equal((await request('/session', {token})).status, 401);
  assert.equal((await request('/day-lab/comment', {token, data: {body: 'Expired session.'}})).status, 401);
  assert.equal((await chat(token)).status, 401);
  assert.equal((await chat()).status, 200);
});

function existingThreads(t, {wrongParentRepository = false, directAuthor = 'direct-author'} = {}) {
  const mutations = [];
  let liked = false;
  const context = fixture(t, {
    settings: appSettings,
    github(url, options, headers, userToken) {
      if (url.href === publicFeed) return Response.json({version: 1, community: {comments: [visibleParent, visibleReply]}});
      assert.equal(url.href, githubApi + '/graphql');
      assert.equal(headers.get('authorization'), 'Bearer ' + userToken);
      const {query, variables} = JSON.parse(options.body);
      const operation = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
      const reactions = () => ({totalCount: liked ? 3 : 2, viewerHasReacted: liked});
      let result;
      if (operation === 'FindDayLabDiscussion') {
        assert.equal(variables.owner + '/' + variables.name, repo);
        assert.equal(variables.category, categoryId);
        result = {
          repository: {
            id: repoId,
            discussions: {
              nodes: threads.map(thread => ({...thread, closed: false, locked: false, reactions: reactions()})),
              pageInfo: {hasNextPage: false, endCursor: null}
            }
          }
        };
      } else if (operation === 'VerifyDayLabReplyParent') {
        const parents = new Map([
          [visibleParent.id, [visibleParent, 'thread-author', threads[0]]],
          [visibleReply.id, [visibleReply, directAuthor, threads[2]]]
        ]);
        result = {
          nodes: variables.ids.map(id => {
            const [comment, login, discussion] = parents.get(id);
            return {
              __typename: 'DiscussionComment', ...comment, author: login === null ? null : {login},
              isMinimized: false, deletedAt: null,
              discussion: {
                ...discussion, closed: false, locked: false,
                repository: {id: wrongParentRepository ? 'R_somewhere_else' : repoId},
                category: {id: categoryId}
              }
            };
          })
        };
      } else {
        mutations.push({operation, variables});
        if (operation === 'AddDayLabComment') {
          const {discussionId, body} = variables.input ?? variables;
          const thread = threads.find(item => item.id === discussionId);
          assert.ok(thread);
          result = {addDiscussionComment: {comment: {
            id: 'DC_posted', url: thread.url + '#discussioncomment-3',
            body, author: {login: 'recipe-visitor'},
            createdAt: '2026-12-05T01:23:45Z', updatedAt: '2026-12-05T01:23:45Z'
          }}};
        } else if (operation === 'AddDayLabReaction' || operation === 'RemoveDayLabReaction') {
          liked = operation === 'AddDayLabReaction';
          result = {[liked ? 'addReaction' : 'removeReaction']: {subject: {reactions: reactions()}}};
        } else {
          assert.fail('Unexpected operation: ' + operation);
        }
      }
      return Response.json({data: result});
    }
  });
  return {mutations, ...context};
}

test('one GitHub App sign-in lets a regular visitor chat, comment, reply, and like', async t => {
  const {login, chat, request, mutations, env} = existingThreads(t);
  const {session, clientId} = await login();
  const {token} = session;
  assert.equal(clientId, appSettings.GITHUB_APP_CLIENT_ID);
  assert.equal(session.viewer.community, true);
  const stored = await env.DB.prepare('SELECT encrypted_token FROM github_sessions WHERE github_id = ?').bind('42').first();
  assert.match(stored.encrypted_token, /^[\w-]{16}\.[\w-]+$/);
  assert.ok(!stored.encrypted_token.includes('ghu_'));
  assert.equal((await chat(token)).status, 200);

  const comment = await request('/day-lab/comment', {token, data: {body: 'My public comment.'}});
  assert.ok(comment.ok, await comment.clone().text());
  assert.equal((await comment.json()).comment.author, 'recipe-visitor');
  const reply = await request('/day-lab/comment', {token, data: {body: 'My reply.', parentId: visibleParent.id}});
  assert.ok(reply.ok, await reply.clone().text());
  assert.equal((await reply.json()).comment.parentId, visibleParent.id);

  for (const [data, expected] of [
    [undefined, {liked: false, count: 2}], [{recipeId: 'base-0', liked: true}, {liked: true, count: 3}],
    [{recipeId: 'base-0', liked: false}, {liked: false, count: 2}]
  ]) {
    const response = await request('/day-lab/reaction' + (data ? '' : '?recipeId=base-0'), {token, data});
    assert.equal(response.status, 200, await response.clone().text());
    assert.deepEqual(await response.json(), {...expected, url: threads[1].url});
  }

  const [top, child, like, unlike] = mutations.map(event => ({
    operation: event.operation, args: event.variables.input ?? event.variables
  }));
  assert.equal(top.operation, 'AddDayLabComment');
  assert.equal(top.args.discussionId, threads[0].id);
  assert.equal(top.args.replyToId ?? null, null);
  assert.equal(top.args.body, 'My public comment.');
  assert.equal(child.operation, 'AddDayLabComment');
  assert.equal(child.args.discussionId, threads[2].id);
  assert.match(child.args.body, /@thread-author\b/);
  assert.ok(child.args.body.includes('My reply.'));
  assert.ok(!child.args.body.includes('@old-thread-author'));
  assert.equal(like.operation, 'AddDayLabReaction');
  assert.equal(unlike.operation, 'RemoveDayLabReaction');
  for (const reaction of [like, unlike]) assert.equal(reaction.args.subjectId ?? reaction.args.id, threads[1].id);

  const logout = await request('/auth/logout', {token, method: 'POST'});
  assert.ok(logout.ok);
  assert.equal((await request('/day-lab/comment', {token, data: {body: 'After logout'}})).status, 401);
  assert.equal((await chat(token)).status, 401);
  assert.equal((await chat()).status, 200);
  assert.equal(mutations.length, 4);
});

test('nested replies notify the direct author without duplicating an existing mention', async t => {
  const {login, request, mutations} = existingThreads(t);
  const {session: {token}} = await login();
  for (const body of ['It went well.', 'Thanks, @DIRECT-AUTHOR!']) {
    const response = await request('/day-lab/comment', {token, data: {
      body, parentId: visibleReply.id, author: 'request-author'
    }});
    assert.ok(response.ok, await response.clone().text());
    const posted = (await response.json()).comment;
    assert.equal(posted.parentId, visibleReply.id);
    const input = mutations.at(-1).variables.input;
    assert.equal(input.discussionId, threads[3].id);
    assert.equal(posted.body, input.body);
    assert.equal(input.body.match(/@direct-author\b/gi)?.length, 1);
    assert.ok(input.body.includes(body));
    for (const wrongTarget of ['@thread-author', '@old-direct-author', '@request-author']) {
      assert.ok(!input.body.includes(wrongTarget));
    }
  }
});

test('a reply to yourself or an unavailable account posts without an automatic mention', async t => {
  for (const directAuthor of ['Recipe-Visitor', 'ghost', null]) {
    await t.test(directAuthor || 'deleted author', async nested => {
      const {login, request, mutations} = existingThreads(nested, {directAuthor});
      const {session: {token}} = await login();
      const body = 'A follow-up.';
      const response = await request('/day-lab/comment', {token, data: {body, parentId: visibleReply.id}});
      assert.ok(response.ok, await response.clone().text());
      assert.equal(mutations.at(-1).variables.input.body, body);
    });
  }
});

test('unauthorized visitors, wrong origins, and targets outside the public feed cannot write', async t => {
  const {login, request, mutations} = existingThreads(t, {wrongParentRepository: true});
  const {session: {token}} = await login();
  const attempts = [
    ['/session', {}],
    ['/day-lab/comment', {data: {body: 'No token.'}}],
    ['/day-lab/reaction', {data: {recipeId: 'base-0', liked: true}}],
    ['/chat', {siteOrigin: 'https://third-party.example', data: {
      language: 'en', messages: [{role: 'user', content: 'Hello!'}]
    }}],
    ['/day-lab/comment', {token, siteOrigin: 'https://third-party.example', data: {body: 'Cross-origin attempt.'}}],
    ['/day-lab/comment', {token, data: {body: 'Unknown target.', parentId: 'DC_not_in_feed'}}],
    ['/day-lab/comment', {token, data: {body: 'Wrong repository.', parentId: visibleParent.id}}],
    ['/day-lab/reaction', {token, data: {recipeId: 'not-in-catalog', liked: true}}]
  ];
  for (const [path, init] of attempts) {
    const response = await request(path, init);
    assert.ok(response.status >= 400, path + ' ' + JSON.stringify(init.data));
  }
  assert.deepEqual(mutations, []);
});

test('caller-selected repositories and discussion IDs cannot choose the comment destination', async t => {
  const {login, request, mutations} = existingThreads(t);
  const {session: {token}} = await login();
  const result = await request('/day-lab/comment', {token, data: {
    body: 'An ordinary public comment.', repo: 'outside/repo', discussionId: 'D_foreign'
  }});
  if (result.ok) {
    assert.equal(mutations.length, 1);
    assert.equal((mutations[0].variables.input ?? mutations[0].variables).discussionId, threads[0].id);
  } else {
    assert.equal(mutations.length, 0);
  }
});

test('Day Lab publishing uses the signed owner identity and keeps draft changes private', async t => {
  const {login, request, env} = fixture(t, {settings: {...appSettings, OWNER_GITHUB_ID: '42'}});
  const {session: {token}} = await login();
  const admin = '/day-lab/admin/content';
  const publicPath = '/day-lab/content';
  const {headers} = await request(admin, {method: 'OPTIONS'});
  assert.match(headers.get('access-control-allow-methods'), /\bPUT\b/);
  const change = (action, title, signed = token) => request(admin, {
    token: signed, method: 'PUT',
    data: {id: 'walking-notes', kind: 'post', action, data: {
      section: 'places', title, blocks: [{type: 'text', text: 'A walk by the river.'}]
    }}
  });
  assert.equal((await request(admin)).status, 401);
  assert.equal((await change('publish', 'Forbidden', '')).status, 401);
  env.OWNER_GITHUB_ID = '1';
  assert.equal((await request(admin, {token})).status, 403);
  assert.equal((await change('publish', 'Forbidden')).status, 403);
  env.OWNER_GITHUB_ID = '42';
  const published = async () => (await (await request(publicPath, {siteOrigin: null})).json()).items;
  assert.equal((await change('draft', 'First draft')).status, 200);
  assert.deepEqual(await published(), []);
  const [draft] = (await (await request(admin, {token})).json()).items;
  assert.equal(draft.data.title, 'First draft');
  assert.equal(draft.hasDraft, true);
  assert.equal((await change('publish', 'River walk')).status, 200);
  assert.equal((await change('draft', 'New title')).status, 200);
  assert.equal((await published())[0].data.title, 'River walk');
  const reverted = (await (await change('discard')).json()).item;
  assert.equal(reverted.data.title, 'River walk');
  assert.equal(reverted.hasDraft, false);
  const unpublished = (await (await change('unpublish')).json()).item;
  assert.equal(unpublished.data.title, 'River walk');
  assert.equal(unpublished.published, false);
  assert.deepEqual(await published(), []);
  assert.deepEqual(await (await change('discard')).json(), {item: null});
});

test('only daily posts expose their last publication time and draft updates leave it intact', async t => {
  const {login, request, env} = fixture(t, {settings: {OWNER_GITHUB_ID: '42'}});
  const {session: {token}} = await login();
  let now = Date.now();
  const originalTime = now - 1000;
  t.mock.method(Date, 'now', () => now);
  const put = (id, section, action) => request('/day-lab/admin/content', {
    token, method: 'PUT', data: {id, kind: 'post', action, data: {section, title: id}}
  });
  const publicPosts = async () => (await (await request('/day-lab/content')).json()).items;
  const old = JSON.stringify({section: 'places', title: 'Earlier post'});
  await env.DB.prepare(`INSERT INTO day_lab_content (kind, id, live, draft, updated_at)
    VALUES ('post', 'older-daily', ?, NULL, ?), ('post', 'older-with-draft', ?, ?, ?)`)
    .bind(old, originalTime, old, old, now).run();
  assert.equal((await put('daily-post', 'places', 'publish')).status, 200);
  assert.equal((await put('writing-post', 'writing', 'publish')).status, 200);
  const firstPublishedAt = now;
  now += 1000;
  assert.equal((await put('daily-post', 'places', 'draft')).status, 200);
  assert.equal((await put('older-daily', 'places', 'draft')).status, 200);
  assert.equal((await put('older-with-draft', 'places', 'discard')).status, 200);
  let publicById = new Map((await publicPosts()).map(post => [post.id, post]));
  assert.equal(publicById.get('daily-post').updatedAt, firstPublishedAt);
  assert.equal(publicById.get('older-daily').updatedAt, originalTime);
  assert.equal(publicById.get('older-with-draft').updatedAt, undefined);
  assert.equal(publicById.get('writing-post').updatedAt, undefined);
  now += 1000;
  assert.equal((await put('daily-post', 'places', 'publish')).status, 200);
  publicById = new Map((await publicPosts()).map(post => [post.id, post]));
  assert.equal(publicById.get('daily-post').updatedAt, now);
});

test('public section requests include navigation and published content for just that section', async t => {
  const {request, env} = fixture(t, {});
  const rows = [
    ['section', 'places', {title: 'Daily'}],
    ['section', 'books-music', {title: 'Books & Music'}],
    ['post', 'daily', {section: 'places', title: 'Daily note'}],
    ['post', 'book-note', {section: 'books-music', title: 'Book note'}],
    ['post', 'recipe-note', {section: 'recipes', title: 'Recipe note'}],
    ['post', 'writing', {section: 'writing', title: 'A story'}],
    ['playlist', 'songs', {title: 'Songs'}],
    ['recipe', 'coffee', {name: 'Coffee'}]
  ];
  const insert = env.DB.prepare('INSERT INTO day_lab_content (kind, id, live, draft) VALUES (?, ?, ?, ?)');
  await env.DB.batch(rows.map(([kind, id, data]) => insert.bind(kind, id, JSON.stringify(data), null)));
  await insert.bind('post', 'private', null, JSON.stringify({section: 'places', title: 'Unpublished'})).run();
  const ids = async section => {
    const url = '/day-lab/content' + (section ? '?section=' + section : '');
    const response = await request(url, {siteOrigin: null});
    assert.equal(response.status, 200);
    return (await response.json()).items.map(item => item.id).sort();
  };
  assert.deepEqual(await ids('places'), ['books-music', 'daily', 'places']);
  assert.deepEqual(await ids('books-music'), ['book-note', 'books-music', 'places', 'songs']);
  assert.deepEqual(await ids('recipes'), ['books-music', 'coffee', 'places', 'recipe-note']);
  assert.deepEqual(await ids('empty-section'), ['books-music', 'places']);
  assert.deepEqual(await ids(''), rows.map(([, id]) => id).sort());
  assert.equal((await request('/day-lab/content?section=bad%20id')).status, 400);
});

test('video blocks publish canonical YouTube and Bilibili URLs while drafts stay private', async t => {
  const {login, request} = fixture(t, {settings: {OWNER_GITHUB_ID: '42'}});
  const {session: {token}} = await login();
  const write = (action, urls) => request('/day-lab/admin/content', {token, method: 'PUT', data: {
    id: 'movie', kind: 'post', action, data: {
      section: 'places', title: 'Travel video',
      blocks: urls.map(url => ({type: 'video', url, alt: 'Footage', text: 'Recorded on location.'}))
    }
  }});
  assert.equal((await write('draft', [''])).status, 200);
  assert.deepEqual((await (await request('/day-lab/content')).json()).items, []);
  const urls = ['https://youtu.be/UkWd0azv3fQ?si=example', 'https://www.bilibili.com/video/BV1B7411m7LV/?p=2'];
  assert.equal((await write('publish', urls)).status, 200);
  const [post] = (await (await request('/day-lab/content')).json()).items;
  assert.deepEqual(post.data.blocks.map(block => block.url), [
    'https://www.youtube.com/watch?v=UkWd0azv3fQ', urls[1]
  ]);
  for (const url of ['', 'https://youtu.be.example/UkWd0azv3fQ', 'https://b23.tv/short', 'https://www.youtube.com:444/watch?v=UkWd0azv3fQ']) {
    assert.equal((await write('publish', [url])).status, 400);
  }
});

test('academic page records retain editable text and keep their fixed page identifiers', async t => {
  const {login, request} = fixture(t, {settings: {OWNER_GITHUB_ID: '42'}});
  const {session: {token}} = await login();
  const write = (id, section, kind = 'post', action = 'publish') => request('/day-lab/admin/content', {
    token, method: 'PUT', data: {id, kind, action, data: {
      section, title: 'About', address: 'Tongji University\nShanghai, China',
      blocks: [{type: 'markdown', text: '## Research\n\nAbout **robotics**.'}]
    }}
  });
  assert.equal((await write('other-page', 'academic-about')).status, 400);
  assert.equal((await write('academic-about', 'places')).status, 400);
  assert.equal((await write('academic-about', 'academic-about', 'section')).status, 400);
  assert.equal((await write('normal', 'places')).status, 400);
  assert.equal((await write('academic-about', 'academic-about', 'post', 'draft')).status, 200);
  assert.deepEqual((await (await request('/day-lab/content')).json()).items, []);
  const publish = await write('academic-about', 'academic-about');
  assert.equal(publish.status, 200);
  const [about] = (await (await request('/day-lab/content')).json()).items;
  assert.equal(about.data.address, 'Tongji University\nShanghai, China');
  assert.equal(about.data.blocks[0].text, '## Research\n\nAbout **robotics**.');
});

test('uploaded photos require the owner to upload or preview and are public only when used as published images', async t => {
  const {login, request} = fixture(t, {settings: {OWNER_GITHUB_ID: '42'}});
  const {session: {token}} = await login();
  const body = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  const image = '/day-lab/admin/image';
  assert.equal((await request(image, {method: 'POST', mime: 'image/gif', body})).status, 401);
  assert.equal((await request(image, {token, method: 'POST', mime: 'image/gif', body: 'Not an image'})).status, 415);
  assert.equal((await request(image, {token, method: 'POST', mime: 'image/svg+xml', body: '<svg />'})).status, 415);
  const upload = await request(image, {token, method: 'POST', mime: 'image/gif', body});
  assert.equal(upload.status, 201);
  const {url} = await upload.json();
  const preview = url.replace('/day-lab/image/', '/day-lab/admin/image/');
  assert.equal((await request(url, {siteOrigin: null})).status, 404);
  assert.equal((await request(preview)).status, 401);
  assert.deepEqual(Buffer.from(await (await request(preview, {token})).arrayBuffer()), body);

  const save = (action, block) => request('/day-lab/admin/content', {
    token, method: 'PUT',
    data: {id: 'photo-note', kind: 'post', action, data: {
      section: 'places', titleZh: '散步', blocksZh: [block]
    }}
  });
  assert.equal((await save('publish', {type: 'text', text: url})).status, 200);
  assert.equal((await request(url, {siteOrigin: null})).status, 404);
  assert.equal((await save('draft', {type: 'image', url, alt: 'A photo'})).status, 200);
  assert.equal((await request(url, {siteOrigin: null})).status, 404);
  assert.equal((await save('publish', {type: 'image', url, alt: 'A photo'})).status, 200);
  const published = await request(url, {siteOrigin: null});
  assert.equal(published.status, 200);
  assert.equal(published.headers.get('content-type'), 'image/gif');
  assert.deepEqual(Buffer.from(await published.arrayBuffer()), body);
  assert.equal((await save('unpublish')).status, 200);
  assert.equal((await request(url, {siteOrigin: null})).status, 404);
});

test('the icon library is private and identical saves reuse one item', async t => {
  const {login, request, env} = fixture(t, {});
  const {session: {token}} = await login();
  const path = '/day-lab/admin/icons';
  const original = {name: 'Science', nameZh: '科学', emoji: '🧑‍🔬'};
  const save = data => request(path, {token, data});
  assert.equal((await request(path)).status, 401);
  assert.equal((await request(path, {token})).status, 403);
  assert.equal((await save(original)).status, 403);
  env.OWNER_GITHUB_ID = '42';
  assert.deepEqual(await (await request(path, {token})).json(), {icons: []});
  const first = await save(original);
  assert.equal(first.status, 201);
  const {icon} = await first.json();
  assert.deepEqual(icon, {id: icon.id, ...original});
  assert.deepEqual(await (await save(original)).json(), {icon});
  assert.deepEqual(await (await request(path, {token})).json(), {icons: [icon]});
  assert.equal((await save({...original, url: '/assets/img/star.svg'})).status, 400);
  assert.equal((await save({...original, emoji: '⭐🌙'})).status, 400);
  assert.equal((await save({name: 'Remote', url: 'https://outside.example/icon.png'})).status, 400);
  const published = await request('/day-lab/content?section=books-music');
  assert.equal(published.status, 200);
  assert.deepEqual(await published.json(), {items: []});
});

test('playlist doodle drafts preserve the default art and only published image selections expose uploads', async t => {
  const {login, request} = fixture(t, {settings: {OWNER_GITHUB_ID: '42'}});
  const {session: {token}} = await login();
  const bytes = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  const upload = await request('/day-lab/admin/image', {token, method: 'POST', mime: 'image/gif', body: bytes});
  assert.equal(upload.status, 201);
  const {url} = await upload.json();
  const badge = {name: 'Badge', url};
  const settings = {'upper-left': badge, 'lower-right': {name: 'Note', emoji: '♫'}};
  const save = (action, data) => request('/day-lab/admin/content', {
    token, method: 'PUT', data: {id: 'doodle-playlist', kind: 'playlist', action, data: {title: 'Mix', ...data}}
  });
  const playlist = async () => (await (await request('/day-lab/content?section=books-music')).json()).items[0];
  assert.equal((await request('/day-lab/admin/icons', {token, data: badge})).status, 201);
  assert.equal((await request(url, {siteOrigin: null})).status, 404);
  assert.equal((await save('publish')).status, 200);
  assert.equal(Object.hasOwn((await playlist()).data, 'doodles'), false);
  assert.equal((await save('draft', {doodles: {center: badge}})).status, 400);
  assert.equal((await save('draft', {doodles: settings})).status, 200);
  assert.equal(Object.hasOwn((await playlist()).data, 'doodles'), false);
  assert.equal((await request(url, {siteOrigin: null})).status, 404);
  assert.equal((await save('publish', {doodles: settings})).status, 200);
  assert.deepEqual((await playlist()).data.doodles, settings);
  const published = await request(url, {siteOrigin: null});
  assert.equal(published.status, 200);
  assert.deepEqual(Buffer.from(await published.arrayBuffer()), bytes);
  assert.equal((await save('publish', {doodles: {}})).status, 200);
  assert.deepEqual((await playlist()).data.doodles, {});
  assert.equal((await request(url, {siteOrigin: null})).status, 404);
});

test('published recipes add a duplicate-name suffix and reject a second adoption', async t => {
  const {login, request} = fixture(t, {settings: {OWNER_GITHUB_ID: '42'}});
  const {session: {token}} = await login();
  const recipe = (id, commentId) => request('/day-lab/admin/content', {
    token, method: 'PUT', data: {
      id, kind: 'recipe', action: 'publish', data: {
        name: 'Coffee', kind: 'Coffee', emoji: '☕', ingredients: [['Coffee', '15 g']], steps: 'Brew.',
        source: {commentId}
      }
    }
  });
  assert.equal((await recipe('recipe-one', 'DC_first')).status, 200);
  const second = await recipe('recipe-two', 'DC_second');
  assert.equal(second.status, 200);
  assert.equal((await second.json()).item.data.name, 'Coffee (2)');
  assert.equal((await recipe('recipe-three', 'DC_first')).status, 409);
  const concurrent = await Promise.all([recipe('recipe-four', 'DC_four'), recipe('recipe-five', 'DC_five')]);
  assert.ok(concurrent.every(response => response.status === 200));
  const names = await Promise.all(concurrent.map(async response => (await response.json()).item.data.name));
  assert.deepEqual(names.sort(), ['Coffee (3)', 'Coffee (4)']);
});
