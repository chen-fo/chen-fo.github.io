import assert from 'node:assert/strict';
import {createHash, createHmac, randomBytes} from 'node:crypto';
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

  function request(path, {token, data, siteOrigin = origin, method = data ? 'POST' : 'GET'} = {}) {
    const headers = new Headers({Origin: siteOrigin});
    if (token) headers.set('Authorization', 'Bearer ' + token);
    if (data) headers.set('Content-Type', 'application/json');
    return worker.fetch(new Request(workerOrigin + path, {
      method, headers, body: data ? JSON.stringify(data) : undefined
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
    assert.equal(session.viewer.owner, false);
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

  function tokenFor(id) {
    const identity = {id, login: 'test-visitor-' + id, exp: Math.floor(Date.now() / 1000) + 8 * 3600};
    const payload = Buffer.from(JSON.stringify(identity)).toString('base64url');
    const signature = createHmac('sha256', env.SESSION_SECRET).update('session.' + payload).digest('base64url');
    return payload + '.' + signature;
  }

  return {login, request, chat, calls, env, tokenFor};
}

test('legacy login still works while shared sign-in is unconfigured', async t => {
  const {login, chat, request, calls} = fixture(t, {});
  const {session, clientId} = await login();
  assert.equal(clientId, 'old-client-id');
  assert.equal(session.viewer.community ?? false, false);
  const response = await chat(session.token);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).remaining, 49);
  const comment = await request('/day-lab/comment', {token: session.token, data: {body: 'Example.'}});
  assert.ok(comment.status >= 400);
  assert.ok(calls.every(call => call.url.href !== githubApi + '/graphql'));
});

test('bare greetings and identity questions introduce Sprout in the visitor’s language', async t => {
  const {login, request, calls} = fixture(t, {settings: appSettings});
  const greeting = {language: 'en', messages: [{role: 'user', content: '你好！'}]};
  assert.equal((await request('/chat', {data: greeting})).status, 401);
  const {session: {token}} = await login();
  const before = calls.length;

  const chinese = await request('/chat', {token, data: greeting});
  assert.equal(chinese.status, 200);
  const chineseReply = await chinese.json();
  assert.equal(chineseReply.answer, '嗨，我是小芽 🌱');
  assert.equal(chineseReply.remaining, 49);

  const english = await request('/chat', {token, data: {
    language: 'zh-CN', messages: [{role: 'user', content: 'Hello!'}]
  }});
  assert.equal(english.status, 200);
  assert.equal((await english.json()).answer, 'Hi, I’m Sprout 🌱');

  const identity = await request('/chat', {token, data: {
    language: 'zh-CN', messages: [{role: 'user', content: '你是谁？'}]
  }});
  assert.equal(identity.status, 200);
  const identityReply = await identity.json();
  assert.match(identityReply.answer, /小芽/);
  assert.match(identityReply.answer, /机器人/);
  assert.equal(identityReply.remaining, 47);
  assert.equal(calls.length, before);
});

function sendGreeting(request, token) {
  return request('/chat', {token, data: {
    language: 'en', messages: [{role: 'user', content: 'Hello!'}]
  }});
}

test('concurrent requests enforce the 50-message quota for each visitor', async t => {
  const {request, tokenFor} = fixture(t, {});
  const visitor = tokenFor('42');
  const attempts = await Promise.all(Array.from({length: 60}, () => sendGreeting(request, visitor)));
  assert.equal(attempts.filter(response => response.status === 200).length, 50);
  assert.equal(attempts.filter(response => response.status === 429).length, 10);
  const blocked = await attempts.find(response => response.status === 429).json();
  assert.equal(blocked.error, 'visitor_limit');
  assert.equal(blocked.limit, 50);
  assert.equal(blocked.remaining, 0);

  const other = await sendGreeting(request, tokenFor('43'));
  assert.equal(other.status, 200);
  assert.equal((await other.json()).remaining, 49);
  const owner = await sendGreeting(request, tokenFor('1'));
  assert.equal(owner.status, 200);
  const ownerReply = await owner.json();
  assert.equal(ownerReply.limit, null);
  assert.equal(ownerReply.remaining, null);
});

test('used slots expire individually after four hours even across Shanghai midnight', async t => {
  const hour = 60 * 60 * 1000;
  const start = Date.parse('2026-12-08T15:20:00Z');
  let now = start;
  t.mock.method(Date, 'now', () => now);
  const {request, tokenFor} = fixture(t, {});
  const token = tokenFor('42');
  const remaining = async () => {
    const response = await request('/session', {token});
    assert.equal(response.status, 200);
    return (await response.json()).remaining;
  };
  async function sendBatch(count) {
    const replies = await Promise.all(Array.from({length: count}, () => sendGreeting(request, token)));
    assert.ok(replies.every(response => response.status === 200));
  }

  await sendBatch(25);
  now = start + hour;
  assert.equal(await remaining(), 25);
  await sendBatch(25);
  now = start + 4 * hour - 1;
  assert.equal((await sendGreeting(request, token)).status, 429);
  now = start + 4 * hour;
  assert.equal(await remaining(), 25);
  const answer = await sendGreeting(request, token);
  assert.equal(answer.status, 200);
  assert.equal((await answer.json()).remaining, 24);
  now = start + 5 * hour;
  assert.equal(await remaining(), 49);
});

test('retryable provider errors return the reserved slot while other failures retain it', async t => {
  const statuses = [429, 500];
  const {request, chat, tokenFor} = fixture(t, {
    model: () => Response.json({error: {message: 'Test error'}}, {status: statuses.shift()})
  });
  const token = tokenFor('42');
  assert.equal((await sendGreeting(request, token)).status, 200);
  const busy = await chat(token);
  assert.equal(busy.status, 503);
  const refunded = await busy.json();
  assert.equal(refunded.error, 'provider_busy');
  assert.equal(refunded.remaining, 49);

  const unreachable = await chat(token);
  assert.equal(unreachable.status, 503);
  const kept = await unreachable.json();
  assert.equal(kept.error, 'unavailable');
  assert.equal(kept.remaining, 48);
});

test('the optional site-wide cap counts legacy same-day usage but keeps the new per-visitor allowance', async t => {
  let now = Date.parse('2026-12-08T15:20:00Z');
  t.mock.method(Date, 'now', () => now);
  const {request, tokenFor, env} = fixture(t, {settings: {SITE_VISITOR_DAILY_LIMIT: '2'}});
  await env.DB.prepare('INSERT INTO visitor_usage VALUES (?, ?, ?)').bind('2026-12-08', '42', 1).run();
  await env.DB.prepare('INSERT INTO visitor_usage VALUES (?, ?, ?)').bind('2026-12-07', '42', 100).run();
  const first = tokenFor('42');
  const second = tokenFor('43');

  const admitted = await sendGreeting(request, first);
  assert.equal(admitted.status, 200);
  assert.equal((await admitted.json()).remaining, 49);
  const blocked = await sendGreeting(request, second);
  assert.equal(blocked.status, 429);
  const allowance = await blocked.json();
  assert.equal(allowance.error, 'site_limit');
  assert.equal(allowance.remaining, 50);
  assert.equal((await sendGreeting(request, tokenFor('1'))).status, 200);

  now = Date.parse('2026-12-08T16:00:00Z');
  assert.equal((await sendGreeting(request, second)).status, 200);
  const session = await request('/session', {token: first});
  assert.equal((await session.json()).remaining, 49);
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

test('an expired shared session requires a fresh sign-in', async t => {
  const {login, request} = fixture(t, {settings: appSettings});
  const {session: {token}} = await login();
  const later = Date.now() + 9 * 60 * 60 * 1000;
  t.mock.method(Date, 'now', () => later);
  assert.equal((await request('/session', {token})).status, 401);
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
    ['/day-lab/comment', {data: {body: 'No token.'}}],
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
