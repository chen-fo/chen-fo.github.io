(() => {
  'use strict';

  const panel = document.getElementById('site-assistant');
  if (!panel) return;
  const preview = panel.hasAttribute('data-preview');
  const endpoint = panel.dataset.api?.trim().replace(/\/+$/, '');
  if (!preview && !endpoint) return;

  const look = selector => panel.querySelector(selector);
  const launch = look('.site-assistant-launch');
  const drawer = look('.site-assistant-panel');
  const dismiss = look('.site-assistant-dismiss');
  const messageList = look('.site-assistant-messages');
  const scrollbox = look('.site-assistant-content');
  const caption = look('#site-assistant-caption');
  const intro = look('.site-assistant-intro');
  const suggest = look('.site-assistant-suggest');
  const status = look('.site-assistant-status');
  const form = look('.site-assistant-form');
  const input = look('#site-assistant-input');
  const send = form.querySelector('button');
  const signin = look('.site-assistant-login');
  const signout = look('.site-assistant-logout');
  const notice = look('.site-assistant-data-notice');
  const tools = look('.site-assistant-tools');
  const clear = look('.site-assistant-clear');
  const preferences = look('#site-assistant-preferences');

  const sessionKey = 'site-assistant:token:v1';
  const sharedSessionKey = 'site-account:token:v1';
  const guestUsageKey = 'site-assistant:guest-id:v1';
  const guestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const loginKey = 'site-assistant:login:v1';
  const loginErrorKey = 'site-account:login-error:v1';
  const callbackPrefix = '#day-lab-assistant-auth=';
  const callbackErrorPrefix = '#day-lab-assistant-error=';
  const retainedMessages = 30;
  const storage = name => {
    try { return window[name]; } catch { return null; }
  };
  const session = storage('sessionStorage');
  const local = storage('localStorage');
  const get = (from, key) => {
    try { return from?.getItem(key) || ''; } catch { return ''; }
  };
  const set = (inStorage, key, value) => {
    try { inStorage?.setItem(key, value); } catch { /* Memory still works until this page closes. */ }
  };
  const remove = (from, key) => {
    try { from?.removeItem(key); } catch { /* The current conversation is still cleared from memory. */ }
  };
  const readJSON = (from, key) => {
    try { return JSON.parse(get(from, key)); } catch { return null; }
  };

  const labels = {
    open: ['Chat with Sprout', '和小芽聊天'],
    close: ['Close chat', '关闭对话'],
    title: ['Sprout', '小芽'],
    question: ['Your question', '你的问题'],
    placeholder: ['Ask about this site…', '问问这个网站…'],
    send: ['Send', '发送'],
    login: ['Sign in with GitHub (optional)', '用 GitHub 登录（可选）'],
    logout: ['Sign out', '退出登录'],
    settings: ['Preferences', '对话设置'],
    preferences: ['Response style', '回答偏好'],
    styleExample: ['For example, keep answers brief.', '例如，回答简洁一些。'],
    clear: ['New chat', '开始新对话'],
    messages: ['Conversation', '对话记录'],
    user: ['You', '你'],
    welcome: ['Hi, I’m Sprout. What caught your eye?', '嗨，我是小芽。你看到什么有意思的了？'],
    here: ['What recipes are in Day Lab?', 'Day Lab 有哪些配方？'],
    starter: ['What does Fanke work on?', '站主在研究什么？'],
    trackQuestion: ['Who sings this song?', '这首歌是谁唱的？'],
    trackListen: ['Where can I listen to this song?', '这首歌在哪儿能听？'],
    trackArtist: ['Where can I read more about this artist?', '在哪儿能了解这位歌手？'],
    trackPlaylist: ['Which playlist is this song in?', '这首歌收录在哪张歌单？'],
    trackNext: ['What should I listen to next on this playlist?', '这张歌单里，接下来可以听哪首？'],
    playlistQuestion: ['Which songs are on this playlist?', '这张歌单有哪些歌？'],
    recipeQuestion: ['What goes into this recipe?', '这份配方要用哪些材料？'],
    guest: ['Guest', '访客'],
    dataNotice: ['This site saves your chat history only in this browser.', '本站仅在你当前使用的浏览器中保存聊天记录。'],
    loading: ['Checking your session…', '正在检查登录状态…'],
    working: ['Thinking…', '正在思考…'],
    preview: ['Preview · sample replies', '预览 · 示例回答'],
    owner: ['Site owner', '站主'],
    unauthorized: ['Your GitHub sign-in has expired.', '你的 GitHub 登录已过期。'],
    usage_limit: ['You’ve used all of your Sprout API requests.', '你的小芽 API 使用次数已用完。'],
    provider_quota: ['The assistant’s API balance or token quota is exhausted. The site owner needs to top it up.', '助手的 API 余额或 Token 额度已用完，需要站主补充额度。'],
    provider_busy: ['The AI service is busy. Try again shortly.', 'AI 服务暂时繁忙，请稍后再试。'],
    unavailable: ['The assistant is temporarily unavailable. Try again shortly.', '助手暂时无法使用，请稍后再试。'],
    invalid: ['This message could not be read. Try a shorter question.', '这条消息无法处理，可以试试更短的问题。'],
    loginFailed: ['Sign-in could not finish. Try again.', '登录未完成，请再试一次。'],
    loginCancelled: ['GitHub sign-in was cancelled.', 'GitHub 登录已取消。'],
    loginCallback: ['The GitHub sign-in response could not be verified. Start sign-in again.', '无法验证 GitHub 的登录返回，请重新发起登录。'],
    loginCredentials: ['GitHub sign-in is misconfigured. The site owner needs to check the setup.', 'GitHub 登录配置有误，需要站主检查设置。'],
    loginUpstream: ['GitHub sign-in is temporarily unavailable. Try again shortly.', 'GitHub 登录暂时不可用，请稍后再试。'],
    loginIdentity: ['The assistant could not read your GitHub profile. Try signing in again.', '小助手无法读取你的 GitHub 账号资料，请重新登录。'],
    loginTab: ['This tab lost the sign-in session. Start sign-in again in this tab.', '此标签页丢失了登录会话，请在当前标签页重新发起登录。'],
    loginExchange: ['The assistant could not complete sign-in with its server. Try signing in again.', '小助手未能向服务器完成登录验证，请重新登录。'],
    browserStorage: ['Allow this site’s session storage to sign in.', '请允许此网站使用会话存储，再尝试登录。']
  };
  const trackQuestions = ['trackQuestion', 'trackListen', 'trackArtist', 'trackPlaylist', 'playlistQuestion', 'trackNext'];
  const callbackErrors = new Map([
    ['cancelled', 'loginCancelled'],
    ['callback', 'loginCallback'],
    ['credentials', 'loginCredentials'],
    ['upstream', 'loginUpstream'],
    ['identity', 'loginIdentity']
  ]);
  const serverErrors = new Set(['provider_quota', 'provider_busy', 'unavailable', 'unauthorized',
    'invalid', 'discussion_login', 'discussion_access', 'discussion_pending', 'not_found',
    'forbidden', 'conflict', 'too_large', 'unsupported_image', 'usage_limit']);
  const storedToken = () => get(local, sharedSessionKey) || get(session, sessionKey);

  let language = window.dayLabLocale?.language || get(local, 'day-lab-language') ||
    (preview && document.documentElement.lang) || navigator.language;
  let trackSuggestion = trackQuestions[Math.floor(Math.random() * trackQuestions.length)];
  let viewer = null;
  let token = '';
  let memoryGuestId;
  let recent = [];
  let checking = !preview && Boolean(storedToken());
  let sending = false;
  let authorizing = false;
  let error = '';
  let accountError = '';
  let attempt = 0;
  const dayLab = /\/day-lab\/recipes\/?$/.test(location.pathname);
  const siteManager = /\/(?:day-lab\/)?manage\/?$/.test(location.pathname);
  const zh = () => /^zh\b/i.test(language);
  const t = key => labels[key][zh() ? 1 : 0];

  function readingContext() {
    const recipeId = document.getElementById('detail')?.dataset.recipeId;
    if (dayLab && recipeId) return {recipeId};
    const playlist = document.querySelector('details[data-playlist-id][open][data-sprout-current]');
    if (!playlist) return {};
    const track = playlist.querySelector('[data-track-id][data-sprout-current]');
    return {playlistId: playlist.dataset.playlistId, trackId: track?.dataset.trackId};
  }

  function readingQuestion({trackId, playlistId, recipeId}) {
    if (trackId) return t(trackSuggestion);
    if (playlistId) return t('playlistQuestion');
    if (recipeId) return t('recipeQuestion');
    return '';
  }

  function accountKey() {
    if (preview) return null;
    const account = viewer?.id ?? viewer?.login.toLowerCase();
    return account == null ? 'site-assistant:guest-chat:v1' : 'site-assistant:chat:v1:' + String(account);
  }

  function guestId() {
    const saved = get(local, guestUsageKey);
    if (guestIdPattern.test(saved)) return saved;
    memoryGuestId ||= window.crypto?.randomUUID?.();
    if (memoryGuestId) set(local, guestUsageKey, memoryGuestId);
    return memoryGuestId;
  }

  function persist(messages = recent) {
    const key = accountKey();
    if (key) set(local, key, JSON.stringify({messages, preferences: preferences.value}));
  }

  function safeText(target, value) {
    let last = 0;
    for (const match of value.matchAll(/\[([^\]\n]+)\]\((https?:\/\/[^\s)<>]+)\)/gi)) {
      target.append(value.slice(last, match.index));
      const link = document.createElement('a');
      link.textContent = match[1];
      link.href = match[2];
      link.target = link.origin === location.origin ? '_self' : '_blank';
      link.rel = 'noopener noreferrer';
      target.append(link);
      last = match.index + match[0].length;
    }
    target.append(value.slice(last));
  }

  function drawMessages() {
    messageList.replaceChildren();
    intro.hidden = Boolean(recent.length);
    for (const {role, content} of recent) {
      const item = document.createElement('li');
      if (role === 'user') item.className = 'site-assistant-user';
      const speaker = document.createElement('span');
      speaker.className = 'site-assistant-sr';
      speaker.textContent = (role === 'user' ? t('user') : t('title')) + ' ';
      item.append(speaker);
      safeText(item, content);
      messageList.append(item);
    }
    scrollbox.scrollTop = scrollbox.scrollHeight;
  }

  function render() {
    panel.lang = zh() ? 'zh-CN' : 'en';
    for (const element of panel.querySelectorAll('[data-assistant-text]')) {
      element.textContent = t(element.dataset.assistantText);
    }
    launch.setAttribute('aria-label', t('open'));
    dismiss.setAttribute('aria-label', t('close'));
    messageList.setAttribute('aria-label', t('messages'));
    look('#site-assistant-welcome').textContent = t('welcome');
    const question = readingQuestion(readingContext());
    suggest.textContent = question || t(dayLab ? 'here' : 'starter');
    suggest.disabled = checking;
    input.placeholder = question || t('placeholder');
    input.required = !question;
    preferences.placeholder = t('styleExample');
    caption.textContent = preview ? t('preview') : checking ? t('loading') : viewer
      ? '@' + viewer.login + (viewer.owner ? ' · ' + t('owner') : '') : t('guest');
    form.hidden = false;
    input.disabled = checking;
    send.disabled = sending || checking;
    signin.hidden = preview || Boolean(viewer) || checking;
    signin.disabled = authorizing;
    notice.hidden = preview;
    tools.hidden = checking;
    signout.hidden = !viewer;
    clear.disabled = sending || !recent.length;
    status.toggleAttribute('data-alert', Boolean(error));
    status.textContent = error ? t(error) : sending ? t('working') : '';
  }

  function open(focus = true) {
    drawer.hidden = false;
    launch.setAttribute('aria-expanded', 'true');
    launch.hidden = true;
    if (focus) (checking ? dismiss : input).focus();
    scrollbox.scrollTop = scrollbox.scrollHeight;
  }

  function close() {
    drawer.hidden = true;
    launch.hidden = false;
    launch.setAttribute('aria-expanded', 'false');
    launch.focus();
  }

  function loadConversation() {
    attempt++;
    sending = false;
    error = '';
    input.value = '';
    const saved = readJSON(local, accountKey());
    recent = Array.isArray(saved?.messages) ? saved.messages.filter(message =>
      (message?.role === 'user' || message?.role === 'assistant') && typeof message.content === 'string'
    ).slice(-retainedMessages) : [];
    preferences.value = typeof saved?.preferences === 'string' ? saved.preferences.slice(0, 500) : '';
    drawMessages();
  }

  function acceptSession(data, bearer) {
    if (!data.viewer || typeof data.viewer.login !== 'string' || !data.viewer.login || !bearer) {
      throw new Error('unauthorized');
    }
    const previousKey = accountKey();
    viewer = data.viewer;
    token = bearer;
    set(session, sessionKey, token);
    if (viewer.community && get(local, sharedSessionKey) !== token) set(local, sharedSessionKey, token);
    if (accountKey() !== previousKey) loadConversation();
  }

  function announceAccount() {
    const management = document.querySelector('[data-site-management]');
    if (management) management.hidden = viewer?.owner !== true;
    document.dispatchEvent(new CustomEvent('site-account:change', {detail: {viewer}}));
  }

  function endSession(failedToken = token) {
    viewer = null;
    token = '';
    tools.querySelector('details').open = false;
    remove(session, sessionKey);
    if (failedToken && get(local, sharedSessionKey) === failedToken) remove(local, sharedSessionKey);
    loadConversation();
    announceAccount();
  }

  async function request(path, body, bearer, method = body ? 'POST' : 'GET') {
    const headers = {Accept: 'application/json'};
    if (body) headers['Content-Type'] = 'application/json';
    if (bearer) headers.Authorization = 'Bearer ' + bearer;
    const response = await fetch(endpoint + path, {
      method, headers, body: body && JSON.stringify(body), cache: 'no-store',
      signal: AbortSignal.timeout?.(45000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const code = serverErrors.has(data.error) ? data.error : response.status === 401 ? 'unauthorized' : 'unavailable';
      throw new Error(code);
    }
    return data;
  }

  async function login({returnHash} = {}) {
    if (authorizing) return false;
    authorizing = true;
    error = '';
    render();
    try {
      const verifier = [...crypto.getRandomValues(new Uint8Array(32))]
        .map(value => value.toString(16).padStart(2, '0')).join('');
      const hashed = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      const challenge = btoa(String.fromCharCode(...new Uint8Array(hashed))).replace(/=+$/u, '').replace(/\+/g, '-').replace(/\//g, '_');
      const fromCommunity = (dayLab || siteManager) && /^#[\w+=/-]{1,145}$/.test(returnHash || '');
      set(session, loginKey, JSON.stringify({
        verifier, returnPath: location.pathname + location.search + (fromCommunity ? returnHash : location.hash),
        openAssistant: !fromCommunity
      }));
      if (!get(session, loginKey)) throw new Error('browserStorage');
      const url = new URL(endpoint + '/auth/github');
      url.searchParams.set('challenge', challenge);
      url.searchParams.set('lang', zh() ? 'zh-CN' : 'en');
      if (fromCommunity) url.searchParams.set('community', '1');
      location.assign(url.href);
      return true;
    } catch (failure) {
      error = failure.message === 'browserStorage' ? 'browserStorage' : 'loginFailed';
      authorizing = false;
      render();
      return false;
    }
  }

  function consumeLogin() {
    const authorized = location.hash.startsWith(callbackPrefix);
    if (!authorized && !location.hash.startsWith(callbackErrorPrefix)) return null;
    const code = authorized ? location.hash.slice(callbackPrefix.length) : '';
    const error = authorized ? '' : callbackErrors.get(location.hash.slice(callbackErrorPrefix.length)) || 'loginFailed';
    history.replaceState(history.state, '', location.pathname + location.search);
    const pending = readJSON(session, loginKey);
    remove(session, loginKey);
    return {code, pending, error};
  }

  async function restoreSession() {
    const callback = consumeLogin();
    const existing = storedToken();
    const rememberedError = get(session, loginErrorKey);
    remove(session, loginErrorKey);
    if (Object.hasOwn(labels, rememberedError)) accountError = rememberedError;
    if (!callback && !existing) {
      loadConversation();
      return;
    }
    const pending = callback?.pending;
    const openAssistant = pending?.openAssistant !== false;
    checking = true;
    render();
    try {
      if (callback) {
        const {code} = callback;
        if (!code) throw new Error(callback.error || 'loginFailed');
        if (typeof pending?.verifier !== 'string' || !pending.verifier) throw new Error('loginTab');
        try {
          const data = await request('/auth/exchange', {code, verifier: pending.verifier});
          acceptSession(data, data.token);
        } catch {
          throw new Error('loginExchange');
        }
      } else {
        const data = await request('/session', null, existing);
        if (storedToken() === existing) acceptSession(data, existing);
      }
    } catch (failure) {
      if (!callback && failure.message === 'unauthorized' && storedToken() === existing) endSession(existing);
      else if (!viewer) loadConversation();
      error = callback
        ? (Object.hasOwn(labels, failure.message) ? failure.message : 'loginFailed')
        : (failure.message === 'unauthorized' ? 'unauthorized' : 'unavailable');
      if (callback && !openAssistant) accountError = error;
    }
    checking = false;
    if (pending?.returnPath?.startsWith('/') && !pending.returnPath.startsWith('//')) {
      const target = new URL(pending.returnPath, location.origin);
      if (target.origin === location.origin && target.pathname + target.search !== location.pathname + location.search) {
        if (openAssistant) set(session, 'site-assistant:open:v1', '1');
        if (error) set(session, loginErrorKey, error);
        location.replace(target.href);
        return;
      }
      if (target.origin === location.origin && target.hash && !target.hash.startsWith(callbackPrefix)) {
        history.replaceState(history.state, '', target.pathname + target.search + target.hash);
      }
    }
    if (rememberedError && !error && Object.hasOwn(labels, rememberedError)) error = rememberedError;
    render();
    announceAccount();
    if ((callback && openAssistant) || get(session, 'site-assistant:open:v1')) {
      remove(session, 'site-assistant:open:v1');
      open();
    }
  }

  async function accountRequest(path, {method = 'GET', body} = {}) {
    const bearer = token;
    try {
      return await request(path, body, bearer, method);
    } catch (failure) {
      if (failure.message === 'unauthorized' && bearer && bearer === token) {
        endSession();
        render();
      }
      throw failure;
    }
  }

  async function accountImageRequest(path, {method = 'GET', body} = {}) {
    const upload = method === 'POST' && path === '/day-lab/admin/image' && body instanceof Blob;
    const download = method === 'GET' && /^\/day-lab\/admin\/image\/[A-Za-z0-9._-]+$/.test(path);
    if (!upload && !download) throw new Error('invalid');
    const bearer = token;
    if (!bearer) throw new Error('unauthorized');
    const headers = {Authorization: 'Bearer ' + bearer};
    if (upload) headers['Content-Type'] = body.type || 'application/octet-stream';
    const response = await fetch(endpoint + path, {
      method, body, headers, cache: 'no-store', signal: AbortSignal.timeout?.(45000)
    });
    if (response.status === 401 && bearer === token) {
      endSession();
      render();
    }
    return response;
  }

  function demo(question) {
    if (/你是谁|你叫什么|你能做什么|介绍一下自己|who are you|your name|what can you do/i.test(question)) {
      return t('welcome');
    }
    if (/doi|研究|博士|论文|research|paper|phd/i.test(question)) {
      return zh() ? '站主在同济大学攻读博士，研究方向包括具身智能、多智能体和强化学习。论文列表在「关于我」页面。' :
        'Fanke is a PhD student at Tongji University. His research includes embodied intelligence and multi-agent reinforcement learning. See the About page for publications.';
    }
    if (/day lab|生活实验|配方|recipe|coffee|咖啡|tea|茶/i.test(question)) {
      return zh() ? '生活实验室收录饮品配方和日常手作记录。你可以查看材料、用量和做法，也可以在公共评论区聊聊试做结果。' :
        'Day Lab is a notebook for recipes and everyday DIY. Look up ingredients, quantities and methods, or share how your version turned out in the community comments.';
    }
    return t('welcome');
  }

  async function submit(event) {
    event.preventDefault();
    const reading = readingContext();
    const question = input.value.trim() || readingQuestion(reading);
    if (!question || sending || checking) return;
    const activeAttempt = ++attempt;
    const message = {role: 'user', content: question};
    const messages = recent.slice(-8).map(({role, content}) => ({role, content: content.slice(0, 1700)})).concat(message);
    const bearer = token;
    sending = true;
    error = '';
    input.value = '';
    recent = recent.concat(message);
    drawMessages();
    render();
    try {
      const response = preview ? {answer: demo(question)} : await request('/chat', {
        messages, pagePath: location.pathname, ...reading,
        preferences: preferences.value.trim(), language: zh() ? 'zh-CN' : 'en',
        guestId: bearer ? undefined : guestId()
      }, bearer);
      if (attempt !== activeAttempt) return;
      if (typeof response.answer !== 'string' || !response.answer.trim()) throw new Error('unavailable');
      recent = recent.concat({role: 'assistant', content: response.answer}).slice(-retainedMessages);
      persist();
    } catch (failure) {
      if (attempt !== activeAttempt) return;
      if (failure.message === 'unauthorized' && bearer && token === bearer) {
        const draft = input.value || question;
        endSession(bearer);
        input.value = draft;
        error = 'unauthorized';
        render();
        return;
      }
      recent.pop();
      if (!input.value) input.value = question;
      error = failure.message !== 'unauthorized' && Object.hasOwn(labels, failure.message) ? failure.message : 'unavailable';
    } finally {
      if (attempt === activeAttempt) {
        sending = false;
        drawMessages();
        render();
        const current = readingContext();
        if (!error && reading.playlistId && reading.playlistId === current.playlistId && reading.trackId === current.trackId) {
          const citedTracks = [...messageList.lastElementChild.querySelectorAll('a')].filter(link =>
            link.origin === location.origin && link.pathname === location.pathname && link.hash.startsWith('#track-'));
          if (new Set(citedTracks.map(link => link.hash)).size === 1) {
            document.dispatchEvent(new CustomEvent('sprout:point', {detail: {id: citedTracks[0].hash.slice(1)}}));
          }
        }
      }
    }
  }

  launch.addEventListener('click', () => open());
  document.addEventListener('sprout:reading', render);
  document.addEventListener('sprout:ask', () => {
    const choices = trackQuestions.filter(key => key !== trackSuggestion);
    trackSuggestion = choices[Math.floor(Math.random() * choices.length)];
    render();
    open();
  });
  messageList.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
        link.origin !== location.origin || link.pathname !== location.pathname) return;
    const target = document.getElementById(link.hash.slice(1));
    if (target?.matches('[data-track-id], details[data-playlist-id]')) {
      event.preventDefault();
      close();
      if (link.hash !== location.hash) history.pushState(history.state, '', link.hash);
      document.dispatchEvent(new CustomEvent('sprout:point', {detail: {id: target.id, navigate: true}}));
    } else if (dayLab) {
      const projectId = new URL(link.href).searchParams.get('recipe');
      if (projectId && !link.hash) {
        event.preventDefault();
        close();
        document.dispatchEvent(new CustomEvent('day-lab:open-recipe', {detail: {projectId}}));
      }
    }
  });
  dismiss.addEventListener('click', close);
  drawer.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
  });
  suggest.addEventListener('click', () => {
    if (!input.value.trim()) input.value = suggest.textContent;
    input.focus();
  });
  form.addEventListener('submit', submit);
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) form.requestSubmit();
  });
  signin.addEventListener('click', () => login());
  signout.addEventListener('click', () => {
    if (viewer?.community) request('/auth/logout', undefined, token, 'POST').catch(() => {});
    endSession();
    error = '';
    render();
    input.focus();
  });
  clear.addEventListener('click', () => {
    recent = [];
    input.value = '';
    error = '';
    persist();
    drawMessages();
    render();
    input.focus();
  });
  preferences.addEventListener('input', () => persist(sending ? recent.slice(0, -1) : recent));
  document.addEventListener('day-lab:language', event => {
    language = event.detail.language;
    render();
    drawMessages();
  });
  panel.hidden = false;
  render();
  if (!preview) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', announceAccount, {once: true});
    const account = {
      get viewer() { return viewer; },
      get error() { return accountError ? t(accountError) : ''; },
      ready: restoreSession(),
      login,
      request: accountRequest,
      requestRaw: accountImageRequest
    };
    window.siteAccount = account;
    document.dispatchEvent(new CustomEvent('site-account:ready', {detail: {account}}));
    window.addEventListener('storage', async event => {
      if (event.key !== sharedSessionKey || event.newValue === token) return;
      if (!event.newValue) {
        endSession();
        render();
        return;
      }
      try {
        const data = await request('/session', null, event.newValue);
        if (get(local, sharedSessionKey) !== event.newValue) return;
        acceptSession(data, event.newValue);
        announceAccount();
        render();
      } catch (failure) {
        if (failure.message === 'unauthorized' && get(local, sharedSessionKey) === event.newValue) {
          endSession(event.newValue);
          render();
        }
      }
    });
  }
})();
