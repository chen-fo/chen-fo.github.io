(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const locale = window.dayLabLocale;
  const formState = id => {
    const form = byId(id);
    return {
      form, input: form.querySelector('textarea'), submit: form.querySelector('[type="submit"]'),
      signIn: form.querySelector('.day-lab-sign-in'), status: form.querySelector('.day-lab-post-status'),
      busy: false, message: ''
    };
  };
  const comment = formState('recipe-thread');
  const reply = formState('day-lab-reply-thread');
  const replyDialog = byId('day-lab-reply-dialog');
  const attachmentSummary = byId('day-lab-attachment-summary');
  const attachedName = byId('day-lab-attached-name');
  const attach = byId('day-lab-attachment-form').querySelector('[type="submit"]');
  const accountName = comment.form.querySelector('.day-lab-account-name');
  const likePanel = byId('recipe-likes');
  const likeButton = byId('day-lab-like-button');
  const likeStatus = byId('day-lab-like-status');
  const draftKey = 'day-lab:discussion-draft:v1';
  const counts = new Map();
  const liveCounts = new Map();
  let account, accountReady = false, selected, parentId, attachment, replyDraft;
  let reaction, reactionMessage = '', reactionBusy = false, reactionRequest = 0;
  let signingIn = false;
  const canWrite = () => accountReady && account.viewer?.community === true;

  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey));
    if (typeof draft?.comment === 'string') comment.input.value = draft.comment;
    if (draft?.attachment?.recipe?.name) attachment = draft.attachment;
    if (typeof draft?.reply?.body === 'string') replyDraft = draft.reply;
    sessionStorage.removeItem(draftKey);
  } catch { /* Drafts can also live in the page when session storage is disabled. */ }

  function renderForm(state, showAuthError) {
    state.submit.hidden = !canWrite();
    state.signIn.hidden = !accountReady || canWrite();
    state.signIn.disabled = signingIn;
    state.submit.disabled = state.busy;
    state.input.readOnly = state.busy;
    state.status.textContent = locale.text(state.message) || (showAuthError ? account?.error || '' : '');
  }

  function renderReaction() {
    const count = liveCounts.get(selected) ?? counts.get(selected);
    byId('recipe-like-count').textContent = Number.isSafeInteger(count) ? ' (' + count + ')' : '';
    likeButton.hidden = !accountReady || !selected;
    likeButton.disabled = signingIn || reactionBusy;
    if (canWrite()) likeButton.setAttribute('aria-pressed', String(reaction?.liked === true));
    else likeButton.removeAttribute('aria-pressed');
    likeButton.textContent = locale.text(!canWrite() ? 'Sign in with GitHub' : reaction?.liked ? 'Unlike' : 'Like');
    likeStatus.textContent = locale.text(reactionMessage) ||
      (!canWrite() && location.hash === '#recipe-likes' ? account?.error || '' : '');
  }

  function render() {
    renderForm(comment, !canWrite() && location.hash === '#recipe-discussion');
    renderForm(reply, !canWrite() && location.hash === '#day-lab-comment-' + parentId);
    renderReaction();
    accountName.textContent = canWrite() ? '@' + account.viewer.login : '';
    attachmentSummary.hidden = !attachment;
    attach.disabled = comment.busy;
    byId('day-lab-attachment-remove').disabled = comment.busy;
    attachedName.textContent = attachment ? attachment.recipe.emoji + ' ' + attachment.recipe.name : '';
  }

  function rememberDraft() {
    const currentReply = parentId ? {parentId, body: reply.input.value} : replyDraft;
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({
        comment: comment.input.value, reply: currentReply, attachment
      }));
    } catch { /* Sign-in can still continue if the browser cannot store the draft. */ }
  }

  async function signIn(returnHash, showError) {
    if (!accountReady || signingIn) return;
    signingIn = true;
    rememberDraft();
    render();
    try {
      if (await account.login({returnHash}) === false) showError();
    } catch {
      showError();
    } finally {
      signingIn = false;
      render();
    }
  }

  const signInError = 'Could not start sign-in. Try again.';
  comment.signIn.addEventListener('click', () => signIn('#recipe-discussion', () => { comment.message = signInError; }));
  reply.signIn.addEventListener('click', () => signIn('#day-lab-comment-' + parentId, () => { reply.message = signInError; }));

  function errorMessage(error, fallback) {
    const code = error?.code || error?.message;
    if (code === 'unauthorized' || code === 'discussion_login') return 'Sign in with GitHub to continue.';
    if (code === 'discussion_access') return 'GitHub did not allow this action in Day Lab.';
    if (code === 'discussion_pending') return 'The discussion is getting ready. Try again in a moment.';
    return fallback;
  }

  async function post(event, state, replying) {
    event.preventDefault();
    if (state.busy || !canWrite()) return;
    const text = state.input.value.trim();
    const attached = replying ? null : attachment;
    if (!text && !attached) {
      state.message = replying ? 'Write a reply.' : 'Write a comment or attach a recipe.';
      render();
      state.input.focus();
      return;
    }
    const parent = replying ? parentId : undefined;
    if (replying && !parent) return;
    const body = attached ? text + window.dayLabHandoff.attachmentMarker(attached.recipe, attached.lang) : text;
    if (body.length > 16384) {
      state.message = 'The comment and attachment are too long. Shorten either one and try again.';
      render();
      return;
    }
    state.busy = true;
    state.message = 'Posting…';
    render();
    try {
      const data = await account.request('/day-lab/comment', {method: 'POST', body: {body, parentId: parent}});
      if (typeof data.comment?.id !== 'string') throw new Error('invalid response');
      document.dispatchEvent(new CustomEvent('day-lab:comment-posted', {detail: {
        ...data.comment, body: replying ? data.comment.body : text, ...(parent ? {parentId: parent} : {}), ...(attached || {})
      }}));
      if (replying && replyDraft?.parentId === parent && replyDraft.body.trim() === text) replyDraft = null;
      if (!replying || parentId === parent) {
        state.input.value = '';
        if (replying) {
          replyDraft = null;
          if (replyDialog.open) replyDialog.close();
          comment.message = 'Reply posted.';
        } else {
          attachment = null;
          state.message = 'Comment posted.';
        }
      }
    } catch (error) {
      if (!replying || parentId === parent) state.message = errorMessage(error, 'Could not post. Your draft is still here.');
    } finally {
      state.busy = false;
      render();
    }
  }

  comment.form.addEventListener('submit', event => post(event, comment, false));
  reply.form.addEventListener('submit', event => post(event, reply, true));
  document.addEventListener('day-lab:attachment', event => {
    if (comment.busy) return;
    attachment = event.detail;
    comment.message = '';
    render();
  });
  byId('day-lab-attachment-remove').addEventListener('click', () => {
    attachment = null;
    render();
    byId('day-lab-compose').querySelector('summary').focus();
  });

  document.addEventListener('day-lab:reply-open', event => {
    parentId = event.detail.parentId;
    reply.input.value = replyDraft?.parentId === parentId ? replyDraft.body : '';
    reply.message = '';
    render();
    reply.input.focus();
  });
  replyDialog.addEventListener('close', () => {
    if (parentId && reply.input.value.trim()) replyDraft = {parentId, body: reply.input.value};
    parentId = null;
  });

  function acceptReaction(recipeId, data) {
    if (!Number.isSafeInteger(data?.count) || data.count < 0 || typeof data.liked !== 'boolean') {
      throw new Error('invalid response');
    }
    liveCounts.set(recipeId, data.count);
    reaction = data;
  }

  async function updateReaction(method) {
    const recipeId = selected;
    const request = ++reactionRequest;
    const writing = method === 'POST';
    reactionBusy = true;
    reactionMessage = '';
    renderReaction();
    try {
      const data = writing
        ? await account.request('/day-lab/reaction', {method, body: {recipeId, liked: !reaction?.liked}})
        : await account.request('/day-lab/reaction?' + new URLSearchParams({recipeId}));
      if (request === reactionRequest) acceptReaction(recipeId, data);
    } catch (error) {
      if (request === reactionRequest) reactionMessage = errorMessage(error, 'Could not update likes. Try again.');
    } finally {
      if (request === reactionRequest) {
        reactionBusy = false;
        renderReaction();
      }
    }
  }

  likeButton.addEventListener('click', () => {
    if (!canWrite()) return signIn('#recipe-likes', () => { reactionMessage = signInError; });
    // Obtain the current viewer state before changing an existing like.
    if (!reaction) return updateReaction('GET');
    return updateReaction('POST');
  });

  function resetReaction() {
    reactionRequest++;
    reaction = undefined;
    reactionMessage = '';
    reactionBusy = false;
    renderReaction();
  }

  document.addEventListener('day-lab:select', event => {
    const id = event.detail.projectId;
    if (selected === id) return;
    const open = !selected && location.hash === '#recipe-likes';
    selected = id;
    resetReaction();
    likePanel.open = open;
  });
  likePanel.addEventListener('toggle', () => {
    if (likePanel.open && selected && accountReady && !reactionBusy) updateReaction('GET');
  });
  document.addEventListener('day-lab:reaction-counts', event => {
    for (const [id, count] of Object.entries(event.detail.counts)) counts.set(id, count);
    renderReaction();
  });
  document.addEventListener('day-lab:language', render);

  function renderAccount() {
    if (!accountReady) return;
    document.dispatchEvent(new CustomEvent('day-lab:viewer', {detail: {login: account.viewer?.login || ''}}));
    resetReaction();
    if (likePanel.open && selected) updateReaction('GET');
    render();
  }

  async function connect(siteAccount) {
    account = siteAccount;
    document.addEventListener('site-account:change', renderAccount);
    try {
      await account.ready;
      accountReady = true;
      renderAccount();
    } catch {
      comment.message = 'Could not start sign-in. Try again.';
      render();
    }
  }

  if (window.siteAccount) connect(window.siteAccount);
  else document.addEventListener('site-account:ready', event => connect(event.detail.account), {once: true});
  render();
})();
