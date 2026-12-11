import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../src/worker.mjs';

const origin = 'https://reading.example';
const page = '/day-lab/books-music/';
const recipe = {id:'cocoa', name:'Light Cocoa', ingredients:[['Cocoa', '3 g']], steps:'Stir.',
  zh:{name:'清爽可可水', ingredients:[['可可粉','3克']], steps:'搅匀。'}};
const playlist = {id:'pilgrimage', path:page, title:'Years of Pilgrimage', description:'Memory.',
  zh:{title:'巡礼之年', description:'记忆也恰好归来。'}, tracks:[
    {id:'heroes', title:'Heroes', artist:'David Bowie', zh:{artist:'大卫·鲍伊'}},
    {id:'live', title:'Here, There and Everywhere (Live)', artist:'Paul McCartney', zh:{artist:'保罗·麦卡特尼'}}]};
const library = {documents:[{path:'/research/', title:'Research', sections:[
  {heading:'Trials', anchor:'real-robot-tests', text:'The tactile gripper needed two trials to succeed.\nRead our newsletter.'}
]}], playlists:[playlist]};

function visitor(t, published = [], {
  endpoint = 'https://upstream.example/chat', model = 'gpt-test', answer, provider, tongjiKey,
  expectedEndpoint = endpoint, expectedKey = 'fixture'
} = {}) {
  const env = {SITE_ORIGIN: origin, OWNER_GITHUB_ID:'1', SESSION_SECRET:'a'.repeat(32),
    HIGHLAND_CHAT_URL:endpoint, HIGHLAND_MODEL:model, HIGHLAND_API_KEY:'fixture',
    SITE_ASSISTANT_PROVIDER:provider, TONGJI_API_KEY:tongjiKey,
    DB: {prepare: sql => sql.includes('sprout_api_usage')
      ? {bind: () => ({first: async () => ({remaining: null})})}
      : {all: async () => ({results: published})}}};
  const modelCalls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url) === origin + '/assets/data/site-assistant.json') {
      return Response.json({about:'Site owner', posts:[], recipes:[recipe], library:'/assets/data/site-library.json'});
    }
    if (String(url) === origin + '/assets/data/site-library.json') return Response.json(library);
    assert.equal(String(url), expectedEndpoint);
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer ' + expectedKey);
    modelCalls.push(JSON.parse(options.body));
    if (answer) return Response.json({choices:[{message:{content:answer}}]});
    return Response.json({}, {status:402});
  });
  async function ask(question, loc, language = 'en') {
    const res = await worker.fetch(new Request('https://assistant.example/chat', {
      method:'POST', headers:{origin, 'content-type':'application/json'},
      body: JSON.stringify({language, messages:[{role:'user',content:question}], ...loc})
    }), env);
    return {status:res.status, ...await res.json()};
  }
  return {ask, modelCalls};
}

test('Sprout uses OpenAI Chat Completions for Luna even when a Tongji key is configured', async t => {
  const answer = 'The tactile gripper needed two trials.';
  const {ask, modelCalls} = visitor(t, [], {
    endpoint:'https://api.openai.com/v1/chat/completions', model:'gpt-6-luna', answer,
    provider:'openai', tongjiKey:'tongji-fixture'
  });
  const result = await ask('Summarize the tactile gripper trials.', {pagePath:'/research/'});
  assert.equal(result.status, 200);
  assert.equal(result.answer, answer);
  assert.equal(modelCalls.length, 1);
  const [request] = modelCalls;
  assert.equal(request.model, 'gpt-6-luna');
  assert.equal(request.max_completion_tokens, 1024);
  assert.equal(request.reasoning_effort, 'low');
  assert.equal(Object.hasOwn(request, 'max_tokens'), false);
});

test('Sprout uses the Tongji endpoint and key when Tongji is explicitly selected', async t => {
  const answer = 'The tactile gripper needed two trials.';
  const {ask, modelCalls} = visitor(t, [], {
    answer, provider:'tongji', tongjiKey:'tongji-fixture',
    expectedEndpoint:'https://agi.tongji.edu.cn/v1/chat/completions', expectedKey:'tongji-fixture'
  });
  const result = await ask('Summarize the tactile gripper trials.', {pagePath:'/research/'});
  assert.equal(result.status, 200);
  assert.equal(result.answer, answer);
  assert.equal(modelCalls.length, 1);
  const [request] = modelCalls;
  assert.equal(request.model, 'DeepSeek-V4.1-Flash');
  assert.equal(request.max_tokens, 500);
});

test('playlist ordinals, current song and language are resolved from the published track list', async t => {
  const {ask, modelCalls} = visitor(t);
  const open = {pagePath:page, playlistId:playlist.id};
  assert.match((await ask('第二首是谁唱的？', {...open, trackId:'heroes'})).answer, /#track-live\).*保罗·麦卡特尼/u);
  assert.match((await ask('Who sings this song?', {...open, trackId:'heroes'}, 'zh-CN')).answer, /#track-heroes\) is by David Bowie/);
  assert.match((await ask('这张歌单有哪些歌？', open)).answer, /Heroes[\s\S]*#track-live/);
  assert.match((await ask('这首是谁唱的？', open)).answer, /哪一首/u);
  assert.match((await ask('第三首呢？', open)).answer, /2 首/u);
  assert.equal(modelCalls.length, 0);
});

test('current recipe and its amounts are available without model credit', async t => {
  const {ask, modelCalls} = visitor(t);
  for (const pagePath of ['/day-lab/recipes/', '/day-lab/']) {
    const open = {pagePath, recipeId:recipe.id};
    for (const text of ['这份配方要用哪些材料？', '加多少可可粉？']) {
      const result = await ask(text, open);
      assert.equal(result.status, 200);
      assert.match(result.answer, /\/day-lab\/recipes\/\?recipe=cocoa/);
      assert.match(result.answer, /可可粉 3克/u);
    }
    assert.match((await ask('What goes into this recipe?', open)).answer, /Cocoa 3 g/);
  }
  assert.equal(modelCalls.length, 0);
});

test('the daily homepage and its old path both cite the current Day Lab homepage', async t => {
  const {ask, modelCalls} = visitor(t, [{kind:'post', id:'cedar-trail', live:JSON.stringify({
    section:'places', title:'Cedar Trail', blocks:[{type:'text',text:'We found basalt along the Cedar Trail.'}]
  })}]);
  for (const pagePath of ['/day-lab/', '/day-lab/places/']) {
    const currentPage = await ask('我在看什么？', {pagePath});
    assert.match(currentPage.answer, /\[日常\]\(https:\/\/reading.example\/day-lab\/\)/);
  }
  assert.equal(modelCalls.length, 0);
  const result = await ask('Where is the basalt mentioned?', {pagePath:'/day-lab/'});
  assert.match(result.answer, /\/day-lab\/#post-cedar-trail/);
});

test('cross-site search cites a separate public page during an outage, and ignores song IDs from the wrong page', async t => {
  const {ask, modelCalls} = visitor(t);
  const result = await ask('Which tactile gripper trials are documented?', {pagePath:'/', playlistId:playlist.id, trackId:'heroes'});
  assert.equal(result.status, 200);
  assert.match(result.answer, /out of credit/);
  assert.match(result.answer, /\/research\/#real-robot-tests/);
  assert.match(result.answer, /two trials/);
  assert.doesNotMatch(result.answer, /newsletter/);
  const ref = JSON.parse(modelCalls[0].messages.at(-1).content).publishedSiteReference;
  assert.doesNotMatch(ref, /Focused song|Open playlist/);
  assert.equal((await ask('Who sings this song?',{pagePath:page,playlistId:'invalid id'})).status,400);
});

test('a published academic page replaces stale build-time context and points to its academic URL', async t => {
  const {ask, modelCalls} = visitor(t, [{kind:'post', id:'academic-research', live:JSON.stringify({
    section:'academic-research', title:'Research',
    blocks:[{type:'heading',text:'Robot trials'}, {type:'text',text:'The tactile gripper completed three recorded trials.'}]
  })}]);
  const result = await ask('What tactile gripper trials are documented?', {pagePath:'/'});
  assert.equal(result.status, 200);
  assert.match(result.answer, /\/research\/\)/);
  assert.match(result.answer, /three recorded trials/);
  const reference = JSON.parse(modelCalls[0].messages.at(-1).content).publishedSiteReference;
  assert.doesNotMatch(reference, /two trials|\/day-lab\/section/);
});
