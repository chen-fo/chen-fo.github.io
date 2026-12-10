(() => {
  'use strict';

  const endpoint = '/admin/sprout-usage';
  const maximumRemaining = 1000000;

  window.createSproutUsage = (panel, chinese) => {
    const local = (en, zh) => chinese() ? zh : en;
    const number = value => new Intl.NumberFormat(local('en', 'zh-CN')).format(value);
    let account, activity, message;
    let data = null;
    let offset = 0;
    let history = [];
    const edits = new Map();

    function element(tag, text, className) {
      const node = document.createElement(tag);
      if (text != null) node.textContent = text;
      if (className) node.className = className;
      return node;
    }

    function button(label, action) {
      const control = element('button', label, 'btn');
      control.type = 'button';
      control.disabled = Boolean(activity);
      control.addEventListener('click', action);
      return control;
    }

    function requestError(error, saving = false) {
      if (error?.message === 'unauthorized') return ['Sign in again.', '请重新登录。'];
      if (error?.message === 'forbidden') return ['Only the site owner can manage usage.', '只有站主可以管理用量。'];
      return saving ? ['Could not save the allowance. Try again.', '次数保存失败，请重试。']
        : ['Could not load usage. Try refreshing.', '暂时无法读取用量，请刷新重试。'];
    }

    function renderUser(user) {
      const {id, label, accountType, calls, remaining} = user;
      const row = element('li', null, 'sprout-usage-row');
      const profile = element('div');
      profile.append(element('strong', label), element('small', accountType === 'github'
        ? 'GitHub' : local('Guest browser', '访客浏览器')));
      const count = element('p', local(number(calls) + ' API calls', '已调用 API ' + number(calls) + ' 次'), 'sprout-usage-count');
      const form = element('form', null, 'sprout-usage-form');
      const labelInput = element('label', null, 'admin-field');
      const name = element('span', local('Remaining calls', '剩余次数'));
      const input = element('input');
      input.type = 'number';
      input.min = '0';
      input.max = String(maximumRemaining);
      input.step = '1';
      input.placeholder = local('Unlimited', '不限');
      input.value = edits.get(id) ?? remaining ?? '';
      input.disabled = Boolean(activity);
      input.setAttribute('aria-label', local('Remaining calls for ' + label, label + '的剩余次数'));
      input.addEventListener('input', () => edits.set(id, input.value));
      labelInput.append(name, input);

      const submit = element('button', local('Save', '保存'), 'btn');
      submit.type = 'submit';
      submit.disabled = Boolean(activity);
      submit.setAttribute('aria-label', local('Save allowance for ' + label, '保存' + label + '的次数'));
      form.append(labelInput, submit);
      form.addEventListener('submit', event => {
        event.preventDefault();
        if (input.reportValidity()) save(id, input.value === '' ? null : input.valueAsNumber);
      });
      row.append(profile, count, form);
      return row;
    }

    function render() {
      const title = element('h2', local('Sprout usage', '小芽用量'));
      title.id = 'sprout-usage-title';
      const refresh = button(local('Refresh', '刷新'), () => load(0, []));
      const heading = element('header', null, 'admin-heading');
      heading.append(title, refresh);
      const details = element('p', local(
        'Counts start when tracking was enabled. Model API attempts are counted even if the provider fails. Local replies such as greetings are free. Chat text is never recorded here.',
        '从启用统计起累计。发送给模型 API 的请求会计数，模型报错时也计数。问候等站内回复不计数。这里只保存次数。'
      ), 'muted sprout-usage-detail');
      const status = element('p', message ? local(...message.text) : '', 'sprout-usage-status');
      status.setAttribute('role', 'status');
      status.toggleAttribute('data-error', message?.error === true);
      panel.replaceChildren(heading, details, status);
      if (!data) return;

      const total = element('p', null, 'sprout-usage-total');
      total.append(element('strong', number(data.total)), element('span', local('total model API calls', '模型 API 调用总次数')));
      const help = element('p', local(
        'Set the remaining calls for each user. Leave the field blank for unlimited use. Signed-in users are identified by their GitHub account. A different browser or cleared browser data creates a new guest entry.',
        '可调整每位用户剩余的 API 次数，留空为不限。登录用户按 GitHub 账号识别。未登录访客换浏览器或清除浏览器数据后会成为新访客。'
      ), 'muted sprout-usage-detail');
      panel.append(total, help);
      if (!data.users.length) {
        const empty = data.total
          ? local('No users on this page.', '这一页没有用户。')
          : local('No model API calls yet.', '还没有模型 API 调用记录。');
        panel.append(element('p', empty, 'muted'));
      } else {
        const users = element('ul', null, 'sprout-usage-users');
        users.append(...data.users.map(renderUser));
        panel.append(users);
      }
      if (history.length || data.next != null) {
        const links = element('nav', null, 'admin-actions');
        links.setAttribute('aria-label', local('Usage pages', '用量分页'));
        if (history.length) links.append(button(local('Previous', '上一页'), () => load(history.at(-1), history.slice(0, -1))));
        if (data.next != null) links.append(button(local('Next', '下一页'), () => load(data.next, [...history, offset])));
        panel.append(links);
      }
    }

    async function perform(status, action, saving = false) {
      if (activity || !account?.viewer?.owner) return;
      const job = {};
      activity = job;
      message = {text: status};
      render();
      try {
        const apply = await action(account);
        if (activity === job) apply();
      } catch (error) {
        if (activity === job) message = {text: requestError(error, saving), error: true};
      } finally {
        if (activity === job) {
          activity = null;
          render();
        }
      }
    }

    function load(nextOffset, nextHistory) {
      return perform(['Loading usage…', '正在读取用量…'], async authorizedAccount => {
        const nextData = await authorizedAccount.request(endpoint + '?offset=' + nextOffset);
        if (!Number.isSafeInteger(nextData.total) || !Array.isArray(nextData.users)) throw new Error('unavailable');
        return () => {
          data = nextData;
          offset = nextOffset;
          history = nextHistory;
          edits.clear();
          message = null;
        };
      });
    }

    function save(id, remaining) {
      return perform(['Saving allowance…', '正在保存次数…'], async authorizedAccount => {
        const {user} = await authorizedAccount.request(endpoint, {method: 'PUT', body: {id, remaining}});
        if (user?.id !== id) throw new Error('unavailable');
        return () => {
          data.users = data.users.map(previous => previous.id === id ? user : previous);
          edits.delete(id);
          message = {text: ['Allowance saved.', '剩余次数已保存。']};
        };
      }, true);
    }

    return {
      show(authorizedAccount) {
        if (account !== authorizedAccount) {
          account = authorizedAccount;
          load(0, []);
        } else render();
      },
      hide() {
        if (!account) return;
        account = activity = message = data = null;
        edits.clear();
        history = [];
        offset = 0;
        panel.replaceChildren();
      }
    };
  };
})();
