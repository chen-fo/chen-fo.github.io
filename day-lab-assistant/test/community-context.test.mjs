import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import test from 'node:test';
import worker from '../src/worker.mjs';

const site = 'https://chen-fo.github.io';
const repo = 'chen-fo/chen-fo.github.io';
const modelURL = 'https://model.example/chat';
const latte = {
  id: 'base-1', name: 'Latte', ingredients: [['Milk', '180 ml']], steps: 'Mix.',
  zh: {name: '拿铁', ingredients: [['牛奶', '180 ml']], steps: '拌匀。'}
};

function comment(number, body, extra = {}) {
  return {
    id: 'DC_' + number, body, author: 'reader-' + number,
    url: 'https://github.com/' + repo + '/discussions/17#discussioncomment-' + number,
    createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    ...extra
  };
}

const root = comment(101, '我把拿铁的牛奶换成燕麦奶。', {projectId: latte.id});
const reply = comment(102, '燕麦奶打泡更细了。', {
  parentId: root.id, lang: 'zh-CN',
  recipe: {
    name: '燕麦小杯', emoji: '☕', kind: 'Coffee', ingredients: [['燕麦奶', '123 ml']],
    steps: '先打出细泡，再倒入咖啡。', tip: '用小杯。'
  }
});

function projection(comments) {
  return {version: 1, community: {number: 17, comments}, threads: {}};
}

// A fresh module instance gives each independent feed its own in-memory cache.
async function reader(testName) {
  const module = await import('../src/community-context.mjs?test=' + encodeURIComponent(testName));
  return module.loadCommunityContext;
}

test('Chinese comments, nested reply context and recipe attachments keep their public sources', async t => {
  const read = await reader(t.name);
  t.mock.method(globalThis, 'fetch', async () => Response.json(projection([root, reply])));
  const result = await read({questions: ['拿铁的评论里有人试过燕麦奶吗？'], recipeId: latte.id, recipes: [latte]});
  assert.equal(result.status, 'available');
  const entry = result.entries.find(item => item.body === reply.body);
  assert.ok(entry);
  assert.equal(entry.source, reply.url);
  const attachment = JSON.stringify(entry.recipe);
  for (const detail of ['燕麦小杯', '燕麦奶', '123 ml', '先打出细泡']) assert.ok(attachment.includes(detail));
  assert.ok(JSON.stringify(entry.replyTo).includes(root.body));
  assert.ok(JSON.stringify(entry.replyTo).includes(root.url));
});

test('Chinese and English summaries include recent short comments from the shared feed', async t => {
  const read = await reader(t.name);
  const latest = comment(900, 'Tried it!', {createdAt: '2026-12-08T12:00:00Z'});
  t.mock.method(globalThis, 'fetch', async () => Response.json(projection([root, reply, latest])));
  for (const question of ['评论区都在聊什么？', 'Summarize the public comments']) {
    const result = await read({questions: [question]});
    assert.ok(result.entries.some(entry => entry.body === latest.body && entry.source === latest.url), question);
  }
});

test('conversational Chinese retrieves comments by recipe and preserves scope on follow-up', async t => {
  const read = await reader(t.name);
  const cocoa = {id: 'base-8', name: 'Light Cocoa', zh: {name: '清爽可可水'}};
  const note = comment(801, 'where is scotland alice coffee', {projectId: cocoa.id});
  const other = comment(802, 'I tried oat milk.', {projectId: latte.id});
  t.mock.method(globalThis, 'fetch', async () => Response.json(projection([note, other])));
  const first = '清爽可可水下面有人留了什么言';
  const followup = '你能看到评论区吗';
  for (const [questions, expected] of [
    [[first], [note.url]],
    [[first, followup], [note.url]],
    [[followup], [note.url, other.url]]
  ]) {
    await t.test(questions.join(' → '), async () => {
      const result = await read({questions, recipes: [cocoa, latte]});
      assert.equal(result?.status, 'available');
      assert.deepEqual(result.entries.map(item => item.source).sort(), expected.sort());
      assert.ok(result.entries.some(item => item.body === note.body));
    });
  }
});

test('English requests find relevant feedback among newer unrelated comments', async t => {
  const read = await reader(t.name);
  const cedar = comment(500, 'My cedar planter retained more moisture with mulch.');
  const newer = Array.from({length: 24}, (_, i) => comment(600 + i, 'The milk foam held up.', {
    createdAt: '2026-12-01T00:00:00Z', projectId: latte.id
  }));
  t.mock.method(globalThis, 'fetch', async () => Response.json(projection([cedar, ...newer])));
  const question = 'Did anyone comment on the cedar planter?';
  for (const questions of [[question], [question, 'What did they try?']]) {
    const result = await read({questions, recipes: [latte]});
    assert.equal(result.status, 'available');
    assert.ok(result.entries.some(item => item.body === cedar.body && item.source === cedar.url));
    assert.ok(result.entries.length <= 6);
  }
});

test('old and new Day Lab recipe links both associate comments with the same recipe', async t => {
  const read = await reader(t.name);
  const oldPath = comment(810, 'I changed the ice. [Recipe](' + site + '/day-lab/?recipe=' + latte.id + ')');
  const newPath = comment(811, 'I used less foam. [Recipe](' + site + '/day-lab/recipes/?recipe=' + latte.id + ')', {url: null});
  t.mock.method(globalThis, 'fetch', async () => Response.json(projection([oldPath, newPath])));
  const result = await read({questions: ['拿铁的评论有哪些？'], recipes: [latte]});
  assert.equal(result.status, 'available');
  assert.deepEqual(result.entries.map(item => item.source).sort(), [
    site + '/day-lab/recipes/#day-lab-comment-' + newPath.id, oldPath.url
  ].sort());
});

test('unrelated questions skip retrieval and do not inherit public comments from an earlier topic', async t => {
  const read = await reader(t.name);
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected public feed request'); });
  for (const question of [
    'Which papers has Fanke published?',
    '陈凡可是谁',
    '谁是陈凡可？他在哪？',
    'Who is Chen Fanke?',
    'Who is Yifeng Zeng?',
  ]) {
    const result = await read({questions: ['What do the Day Lab comments say?', question]});
    assert.equal(result, null, question);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('comment author follow-ups preserve reply context and explicit owner comment searches still work', async t => {
  const read = await reader(t.name);
  const ownerComment = comment(103, '这里有陈凡可的建议。');
  t.mock.method(globalThis, 'fetch', async () => Response.json(projection([root, reply, ownerComment])));
  for (const question of ['这是谁说的？', '谁说的？', 'Who wrote?']) {
    const result = await read({questions: ['拿铁的留言说了什么？', question], recipes: [latte]});
    assert.ok(result.entries.some(entry => entry.source === root.url), question);
    assert.ok(!result.entries.some(entry => entry.source === ownerComment.url), question);
  }
  const explicitComments = await read({questions: ['评论里有人提到陈凡可吗？'], recipes: [latte]});
  assert.ok(explicitComments.entries.some(entry => entry.source === ownerComment.url));
});

test('an empty public feed is distinct from an unavailable or malformed feed', async t => {
  for (const [name, response, status] of [
    ['empty', Response.json(projection([])), 'available'],
    ['offline', new Response(null, {status: 503}), 'unavailable'],
    ['malformed', Response.json({comments: [root]}), 'unavailable'],
    ['oversized', new Response(' '.repeat(3 * 1024 * 1024) + JSON.stringify(projection([root]))), 'unavailable']
  ]) {
    await t.test(name, async t => {
      const read = await reader(name);
      t.mock.method(globalThis, 'fetch', async () => response);
      const result = await read({questions: ['What do the latest public comments say?']});
      assert.equal(result.status, status);
      assert.deepEqual(result.entries, []);
    });
  }
});

test('refreshing the feed removes moderated comments and their orphaned replies', async t => {
  const read = await reader(t.name);
  let now = Date.now();
  let comments = [root, reply];
  t.mock.method(Date, 'now', () => now);
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(projection(comments)));
  const lookup = {questions: ['What are the public comments?']};
  assert.equal((await read(lookup)).entries.length, 2);
  comments = [{...root, isMinimized: true}, reply];
  await read(lookup);
  assert.equal(fetch.mock.callCount(), 1);
  now += 3 * 60 * 1000;
  assert.deepEqual((await read(lookup)).entries, []);
  assert.equal(fetch.mock.callCount(), 2);
});

test('only bounded public fields and validated source links reach the model reference', async t => {
  const read = await reader(t.name);
  const rows = Array.from({length: 20}, (_, i) => comment(200 + i, 'Milk foam '.repeat(250), {
    url: 'https://unrelated.example/discussioncomment-' + i,
    unpublishedDraft: 'internal-draft-not-for-the-model'
  }));
  t.mock.method(globalThis, 'fetch', async () => Response.json(projection([null, {}, ...rows])));
  const result = await read({questions: ['What are the latest public comments about milk foam?']});
  assert.equal(result.status, 'available');
  const serialized = JSON.stringify(result);
  assert.ok(serialized.length < 9000);
  assert.ok(result.entries.length <= 6);
  assert.ok(!serialized.includes('unrelated.example'));
  assert.ok(!serialized.includes('internal-draft-not-for-the-model'));
});

function sessionToken(secret, id) {
  const identity = {id, login: 'reader-' + id, exp: Math.floor(Date.now() / 1000) + 300};
  const payload = Buffer.from(JSON.stringify(identity)).toString('base64url');
  const signature = createHmac('sha256', secret).update('session.' + payload).digest('base64url');
  return payload + '.' + signature;
}

test('the chat route sends public evidence as data and keeps each account’s turns separate', async t => {
  const env = {
    SITE_ORIGIN: site, OWNER_GITHUB_ID: '1', SESSION_SECRET: 'local-test-session-key-never-used-in-deployment',
    HIGHLAND_MODEL: 'test', HIGHLAND_CHAT_URL: modelURL, HIGHLAND_API_KEY: 'test-only',
    DB: {prepare: () => ({bind: () => ({first: () => ({remaining: null})})})}
  };
  const requests = [];
  const feedRequests = [];
  const cocoa = {id: 'base-8', name: 'Light Cocoa', ingredients: [], zh: {name: '清爽可可水'}};
  const cocoaComment = comment(103, 'where is scotland alice coffee', {projectId: cocoa.id});
  let modelAnswer = () => requests.length === 1 ? 'Sample [C1]' : 'Test answer.';
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    if (url.href === site + '/assets/data/site-assistant.json') {
      return Response.json({name: 'Fanke', about: 'Public biography', posts: [], recipes: [latte, cocoa]});
    }
    if (url.href === modelURL) {
      const messages = JSON.parse(options.body).messages;
      requests.push(messages);
      return Response.json({choices: [{message: {content: modelAnswer(messages)}}]});
    }
    feedRequests.push([url.href, options]);
    return Response.json(projection([root, reply, cocoaComment]));
  });
  async function ask(id, messages, language) {
    const token = sessionToken(env.SESSION_SECRET, id);
    const req = new Request('https://assistant.example/chat', {
      method: 'POST', headers: {Origin: site, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
      body: JSON.stringify({pagePath: '/', language, messages})
    });
    const response = await worker.fetch(req, env);
    assert.equal(response.status, 200);
    return (await response.json()).answer;
  }
  const question = '拿铁的公开评论里有人试过燕麦奶吗？';
  const answer = await ask('11', [
    {role: 'user', content: '我的私人杯子代号是松针。'},
    {role: 'assistant', content: '收到。'},
    {role: 'user', content: question}
  ], 'zh-CN');
  await ask('22', [{role: 'user', content: 'Which papers has Fanke published?'}], 'en');
  assert.equal(requests.length, 2);
  const last = requests[0].at(-1);
  assert.equal(last.role, 'user');
  const {publicDayLabComments, visitorRequest} = JSON.parse(last.content);
  assert.equal(visitorRequest, question);
  assert.ok(publicDayLabComments.entries.some(entry => entry.body === reply.body));
  const firstCitation = publicDayLabComments.entries.find(entry => entry.citation === 'C1');
  assert.ok(answer.includes(firstCitation.source));
  assert.ok(requests[0].filter(m => m.role === 'system').every(m => !m.content.includes(reply.body)));
  assert.ok(!JSON.stringify(requests[1]).includes('松针'));
  assert.ok(!JSON.stringify(requests[1]).includes(reply.body));
  assert.ok(feedRequests.length);
  for (const [url, options] of feedRequests) {
    assert.ok(['raw.githubusercontent.com', 'api.github.com'].includes(new URL(url).hostname));
    assert.equal(options.body, undefined);
    assert.equal(new Headers(options.headers).has('authorization'), false);
    assert.ok(!decodeURI(url).includes('松针'));
  }

  for (const [language, question, cited, text, label] of [
    ['en', 'What do the Light Cocoa comments say?', cocoaComment,
      `清爽可可水下面有一条留言：“${cocoaComment.body}”`, '原留言'],
    ['zh-CN', '拿铁的留言说了什么？', root,
      `They wrote on 拿铁: “${root.body}”`, 'Original comment']
  ]) {
    await t.test(`reply language controls the citation with the UI set to ${language}`, async () => {
      modelAnswer = messages => {
        const {publicDayLabComments} = JSON.parse(messages.at(-1).content);
        const source = publicDayLabComments.entries.find(entry => entry.source === cited.url);
        return `${text} [${source.citation}]`;
      };
      const result = await ask('22', [{role: 'user', content: question}], language);
      assert.equal(result, `${text} [${label}](${cited.url})`);
    });
  }

  await t.test('retrieved links are only included when the answer cites them', async () => {
    const text = '留言里没有提到红茶。';
    modelAnswer = messages => {
      const {publicDayLabComments} = JSON.parse(messages.at(-1).content);
      assert.ok(publicDayLabComments.entries.some(entry => entry.source === root.url));
      return text;
    };
    const result = await ask('22', [{role: 'user', content: '拿铁的评论里有人试过红茶吗？'}], 'zh-CN');
    assert.equal(result, text);
  });

  await t.test('an owner biography question after a comment does not receive fresh comment references', async () => {
    const question = '陈凡可是谁';
    const text = '陈凡可是这个网站的站主。';
    modelAnswer = messages => {
      const evidence = JSON.parse(messages.at(-1).content);
      assert.equal(evidence.visitorRequest, question);
      assert.match(evidence.publishedSiteReference, /Public biography/);
      assert.ok(!('publicDayLabComments' in evidence));
      assert.ok(!messages[0].content.includes('publicDayLabComments'));
      return text;
    };
    const result = await ask('11', [
      {role: 'user', content: '拿铁的评论里有人试过燕麦奶吗？'},
      {role: 'assistant', content: answer},
      {role: 'user', content: question},
    ], 'zh-CN');
    assert.equal(result, text);
  });
});
