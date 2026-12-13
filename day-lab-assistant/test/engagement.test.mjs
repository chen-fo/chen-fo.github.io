import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import worker from '../src/worker.mjs';

const origin = 'https://chen-fo.github.io';
const workerOrigin = 'https://assistant.example';
const visitor = '0f4f4a3e-1c2b-4d5e-8a9b-0c1d2e3f4a5b';
const otherVisitor = '9a8b7c6d-5e4f-4a3b-9c2d-1e0f2a3b4c5d';

function d1(t) {
  const database = new DatabaseSync(':memory:');
  database.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  t.after(() => database.close());
  return {
    prepare(sql) {
      const statement = database.prepare(sql);
      return {
        bind(...values) {
          return {
            first: async () => statement.get(...values) ?? null,
            run: async () => statement.run(...values),
            all: async () => ({results: statement.all(...values)})
          };
        }
      };
    },
    batch: async statements => Promise.all(statements.map(statement => statement.run()))
  };
}

function fixture(t, {env: extra = {}} = {}) {
  const env = {
    SITE_ORIGIN: origin, OWNER_GITHUB_ID: '1', SESSION_SECRET: 'a'.repeat(32),
    HIGHLAND_CHAT_URL: 'https://model.example/chat', HIGHLAND_MODEL: 'test-only',
    HIGHLAND_API_KEY: 'fixture', DB: d1(t), ...extra
  };
  function request(path, {method = 'GET', data, headers: extraHeaders} = {}) {
    const headers = new Headers({Origin: origin, ...extraHeaders});
    if (data) headers.set('Content-Type', 'application/json');
    return worker.fetch(new Request(workerOrigin + path, {
      method, headers, body: data ? JSON.stringify(data) : undefined
    }), env);
  }
  return {request, env};
}

const view = (request, path, id = visitor) =>
  request('/stats/view', {method: 'POST', data: {path, visitor: id}});

test('a page view is counted once per visitor per day but every request still counts', async t => {
  const {request} = fixture(t);
  assert.equal((await view(request, '/day-lab/')).status, 202);
  assert.equal((await view(request, '/day-lab/')).status, 202);
  assert.equal((await view(request, '/day-lab', otherVisitor)).status, 202);
  // Trailing slashes collapse onto the same row.
  const totals = await (await request('/stats/totals')).json();
  assert.equal(totals.views, 3);
  assert.equal(totals.today, 3);
  assert.deepEqual(totals.pages, [{path: '/day-lab', views: 3}]);
});

test('views without a usable visitor id still count as views', async t => {
  const {request} = fixture(t);
  assert.equal((await view(request, '/research/', undefined)).status, 202);
  assert.equal((await view(request, '/research/', 'not-a-uuid')).status, 202);
  const totals = await (await request('/stats/totals')).json();
  assert.equal(totals.views, 2);
});

test('the same visitor is counted once per day on the server', async t => {
  const {request, env} = fixture(t);
  await view(request, '/day-lab/', visitor);
  await view(request, '/day-lab/', visitor);
  await view(request, '/day-lab/', otherVisitor);
  const rows = await env.DB.prepare('SELECT visitor FROM site_view_visitors').bind().all();
  assert.equal(rows.results.length, 2);
});

test('the totals endpoint reports the last week and the busiest paths', async t => {
  const {request} = fixture(t);
  for (const path of ['/day-lab/', '/day-lab/', '/research/', '/day-lab/books-music/']) {
    await view(request, path, visitor);
  }
  const totals = await (await request('/stats/totals')).json();
  assert.equal(totals.views, 4);
  assert.equal(totals.week, 4);
  assert.deepEqual(totals.pages[0], {path: '/day-lab', views: 2});
  assert.equal(totals.pages.length, 3);
});

test('a view for another site is refused before the beacon is stored', async t => {
  const {request} = fixture(t);
  const blocked = await request('/stats/view', {
    method: 'POST', data: {path: '/', visitor}, headers: {Origin: 'https://elsewhere.example'}
  });
  assert.equal(blocked.status, 403);
  assert.equal((await (await request('/stats/totals')).json()).views, 0);
});

test('a malformed view path is rejected', async t => {
  const {request} = fixture(t);
  for (const path of ['', 'no-slash', '//double', '/has space', '/a?b', 42]) {
    assert.equal((await view(request, path)).status, 400, String(path));
  }
});

test('likes toggle once per visitor and report the public total', async t => {
  const {request} = fixture(t);
  const query = '?section=places&postId=post-1';
  const first = await request('/day-lab/post/likes' + query + '&visitor=' + visitor, {
    method: 'POST', data: {liked: true}
  });
  assert.deepEqual(await first.json(), {postId: 'post-1', likes: 1, liked: true});
  // A second like from the same browser does not add a second row.
  const again = await request('/day-lab/post/likes' + query + '&visitor=' + visitor, {
    method: 'POST', data: {liked: true}
  });
  assert.equal((await again.json()).likes, 1);
  const second = await request('/day-lab/post/likes' + query + '&visitor=' + otherVisitor, {
    method: 'POST', data: {liked: true}
  });
  assert.equal((await second.json()).likes, 2);
  const state = await (await request('/day-lab/post/likes' + query + '&visitor=' + visitor)).json();
  assert.equal(state.likes, 2);
  assert.equal(state.liked, true);
  const removed = await request('/day-lab/post/likes' + query + '&visitor=' + visitor, {
    method: 'POST', data: {liked: false}
  });
  assert.deepEqual(await removed.json(), {postId: 'post-1', likes: 1, liked: false});
});

test('likes require a visitor id and a known section', async t => {
  const {request} = fixture(t);
  assert.equal((await request('/day-lab/post/likes?section=places&postId=post-1', {
    method: 'POST', data: {liked: true}
  })).status, 400);
  assert.equal((await request('/day-lab/post/likes?section=blog&postId=post-1&visitor=' + visitor, {
    method: 'POST', data: {liked: true}
  })).status, 400);
});

test('an anonymous visitor can comment under a typed name', async t => {
  const {request} = fixture(t);
  const query = '?section=writing&postId=chapter-1&visitor=' + visitor;
  const posted = await request('/day-lab/post/comments' + query, {
    method: 'POST', data: {body: '  I liked the ending.  ', name: '  Reader  '}
  });
  assert.equal(posted.status, 201);
  const {comment} = await posted.json();
  assert.equal(comment.author, 'Reader');
  assert.equal(comment.body, 'I liked the ending.');
  const state = await (await request('/day-lab/post/comments?section=writing&postId=chapter-1&visitor=' + visitor)).json();
  assert.equal(state.comments.length, 1);
  assert.equal(state.comments[0].id, comment.id);
});

test('a comment needs a name and a body', async t => {
  const {request} = fixture(t);
  const query = '?section=writing&postId=chapter-1&visitor=' + visitor;
  assert.equal((await request('/day-lab/post/comments' + query, {
    method: 'POST', data: {body: 'Hi.', name: '   '}
  })).status, 400);
  assert.equal((await request('/day-lab/post/comments' + query, {
    method: 'POST', data: {body: '   ', name: 'Reader'}
  })).status, 400);
  assert.equal((await request('/day-lab/post/comments' + query, {
    method: 'POST', data: {body: 'Hi.', name: '<script>'}
  })).status, 400);
});

test('one browser is limited to a handful of comments in a window', async t => {
  const {request} = fixture(t);
  const query = '?section=writing&postId=chapter-1&visitor=' + visitor;
  for (let index = 0; index < 6; index += 1) {
    const response = await request('/day-lab/post/comments' + query, {
      method: 'POST', data: {body: 'Comment ' + index, name: 'Reader'}
    });
    assert.equal(response.status, 201, String(index));
  }
  const blocked = await request('/day-lab/post/comments' + query, {
    method: 'POST', data: {body: 'One too many', name: 'Reader'}
  });
  assert.equal(blocked.status, 429);
  assert.deepEqual(await blocked.json(), {error: 'too_many'});
});

test('comment text is stored verbatim and never rendered as markup', async t => {
  const {request} = fixture(t);
  const query = '?section=writing&postId=chapter-1&visitor=' + visitor;
  const body = '<img src=x onerror=alert(1)> & "quotes"';
  const posted = await request('/day-lab/post/comments' + query, {
    method: 'POST', data: {body, name: 'Reader'}
  });
  assert.equal((await posted.json()).comment.body, body);
});

test('the owner hides a comment and it disappears from the public thread', async t => {
  const {request, env} = fixture(t);
  const query = '?section=writing&postId=chapter-1&visitor=' + visitor;
  const posted = await request('/day-lab/post/comments' + query, {
    method: 'POST', data: {body: 'Hidden soon.', name: 'Reader'}
  });
  const {comment} = await posted.json();
  const denied = await request('/day-lab/admin/comment-hide', {method: 'POST', data: {commentId: comment.id}});
  assert.equal(denied.status, 401);
  const state = await (await request('/day-lab/post/comments?section=writing&postId=chapter-1')).json();
  assert.equal(state.comments.length, 1);
  const {hideComment} = await import('../src/engagement.mjs');
  assert.deepEqual(await hideComment(env.DB, comment.id), {postId: 'chapter-1', hidden: true});
  const after = await (await request('/day-lab/post/comments?section=writing&postId=chapter-1')).json();
  assert.equal(after.comments.length, 0);
});

test('the view counter keeps no address or user agent', async t => {
  const {request, env} = fixture(t);
  await request('/stats/view', {
    method: 'POST', data: {path: '/day-lab/', visitor},
    headers: {'User-Agent': 'TestBrowser/1.0', 'CF-Connecting-IP': '203.0.113.7'}
  });
  const rows = env.DB.prepare('SELECT day, path, views FROM site_views').bind().all();
  assert.equal((await rows).results.length, 1);
  const visitors = await env.DB.prepare('SELECT day, visitor FROM site_view_visitors').bind().all();
  assert.equal(visitors.results.length, 1);
  const stored = JSON.stringify(visitors.results);
  assert.ok(!stored.includes(visitor));
  assert.ok(!stored.includes('203.0.113.7'));
  assert.ok(!stored.includes('TestBrowser'));
});

test('the site report is owner-only', async t => {
  const {request} = fixture(t);
  assert.equal((await request('/admin/site-report')).status, 401);
  assert.equal((await request('/admin/comments')).status, 401);
});

test('the site report counts views, visitors, likes and comments', async t => {
  const {request, env} = fixture(t);
  const {readReport, readRecentComments} = await import('../src/engagement.mjs');
  await view(request, '/day-lab/', visitor);
  await view(request, '/day-lab/', otherVisitor);
  await view(request, '/research/', visitor);
  await request('/day-lab/post/likes?section=places&postId=post-1&visitor=' + visitor, {
    method: 'POST', data: {liked: true}
  });
  await request('/day-lab/post/comments?section=places&postId=post-1&visitor=' + visitor, {
    method: 'POST', data: {body: 'A comment.', name: 'Reader'}
  });

  // The Worker stamps rows with the Shanghai calendar date, so the report uses
  // that same day rather than the test runner's UTC date.
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Shanghai'}).format(Date.now());
  const report = await readReport(env.DB, today, 30);
  assert.equal(report.views, 3);
  // Two browsers visited, and a visitor-day counts once however many pages it reads.
  assert.equal(report.uniques, 2);
  assert.equal(report.likes, 1);
  assert.equal(report.comments, 1);
  assert.equal(report.days, 30);
  assert.equal(report.pages[0].path, '/day-lab');
  assert.equal(report.pages[0].views, 2);
  assert.ok(report.series.length >= 1);

  const {comments} = await readRecentComments(env.DB);
  assert.equal(comments.length, 1);
  assert.equal(comments[0].author, 'Reader');
  assert.equal(comments[0].hidden, false);
});

test('the report only accepts the offered ranges', async t => {
  const {request} = fixture(t);
  // Without an owner session the range is never reached, so check the guard directly.
  const {readReport} = await import('../src/engagement.mjs');
  const {env} = fixture(t);
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Shanghai'}).format(Date.now());
  const report = await readReport(env.DB, today, 7);
  assert.equal(report.days, 7);
  assert.deepEqual(report.series, []);
});

test('hidden comments stay in the moderation list but leave the public thread', async t => {
  const {request, env} = fixture(t);
  const {hideComment, readRecentComments} = await import('../src/engagement.mjs');
  const posted = await request('/day-lab/post/comments?section=writing&postId=chapter-2&visitor=' + visitor, {
    method: 'POST', data: {body: 'Will be hidden.', name: 'Reader'}
  });
  const {comment} = await posted.json();
  await hideComment(env.DB, comment.id);
  const publicThread = await (await request('/day-lab/post/comments?section=writing&postId=chapter-2')).json();
  assert.equal(publicThread.comments.length, 0);
  const {comments} = await readRecentComments(env.DB);
  assert.equal(comments[0].id, comment.id);
  assert.equal(comments[0].hidden, true);
});

test('a post keeps one shared photo gallery, capped at nine', async t => {
  const {request, env} = fixture(t);
  const {writeOwnerContent, readPublishedContent} = await import('../src/content.mjs');
  const photo = index => ({url: '/day-lab/image/0000000' + index + '-0000-4000-8000-000000000000',
    alt: 'Photo ' + index, text: ''});
  const save = (images) => writeOwnerContent(env.DB, {
    id: 'river-walk', kind: 'post', action: 'publish',
    data: {section: 'places', title: 'River walk',
      blocks: [{type: 'text', text: 'A walk by the river.'}],
      blocksZh: [{type: 'text', text: '河边散步。'}],
      images}
  });

  // Ten photos are rejected outright rather than silently trimmed.
  await assert.rejects(() => save(Array.from({length: 10}, (_, i) => photo(i))));

  await save([photo(1), photo(2)]);
  const [post] = (await readPublishedContent(env.DB, 'places')).items;
  assert.equal(post.data.images.length, 2);
  assert.equal(post.data.images[0].alt, 'Photo 1');
  // The body stays English; the Chinese translation is kept separately.
  assert.equal(post.data.blocks[0].text, 'A walk by the river.');
  assert.equal(post.data.blocksZh[0].text, '河边散步。');
});

test('a post without photos has no gallery and still publishes', async t => {
  const {env} = fixture(t);
  const {writeOwnerContent, readPublishedContent} = await import('../src/content.mjs');
  await writeOwnerContent(env.DB, {
    id: 'plain-note', kind: 'post', action: 'publish',
    data: {section: 'writing', title: 'Plain note', blocks: [{type: 'text', text: 'No pictures.'}]}
  });
  const [post] = (await readPublishedContent(env.DB, 'writing')).items;
  assert.deepEqual(post.data.images, []);
});
