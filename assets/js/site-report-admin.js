(() => {
  'use strict';

  // Owner-only panel under /manage/. It reads /admin/site-report for the traffic
  // numbers and /admin/comments for the moderation list, and reuses the same
  // account object the rest of the admin workspace signs in with.
  window.createSiteReport = (panel, chinese) => {
    const local = (en, zh) => chinese() ? zh : en;
    const number = value => new Intl.NumberFormat(local('en', 'zh-CN')).format(value);
    const ranges = [
      {days: 7, label: ['7 days', '7 天']},
      {days: 30, label: ['30 days', '30 天']},
      {days: 90, label: ['90 days', '90 天']}
    ];
    let account, activity, message;
    let report = null;
    let comments = null;
    let days = 30;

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

    function requestError(error) {
      if (error?.message === 'unauthorized') return ['Sign in again.', '请重新登录。'];
      if (error?.message === 'forbidden') return ['Only the site owner can see this report.', '只有站主可以查看这份报告。'];
      return ['Could not load the report. Try refreshing.', '暂时无法读取报告，请刷新重试。'];
    }

    function dayLabel(value) {
      try {
        return new Intl.DateTimeFormat(local('en', 'zh-CN'), {
          timeZone: 'Asia/Shanghai', month: 'short', day: 'numeric'
        }).format(new Date(value + 'T00:00:00+08:00'));
      } catch {
        return value;
      }
    }

    // A plain bar list rather than a chart library: one dependency fewer, and it
    // stays readable when there are only a handful of visits.
    function seriesList(rows) {
      const list = element('ol', null, 'site-report-series');
      const peak = Math.max(1, ...rows.map(row => row.views));
      for (const row of rows) {
        const item = element('li');
        const bar = element('span', null, 'site-report-bar');
        bar.style.setProperty('--share', (row.views / peak * 100).toFixed(1) + '%');
        item.append(element('span', dayLabel(row.day), 'site-report-day'),
          element('span', number(row.views), 'site-report-count'));
        item.append(bar);
        list.append(item);
      }
      return list;
    }

    function pagesList(rows) {
      const list = element('ol', null, 'site-report-pages');
      for (const row of rows) {
        const item = element('li');
        const link = element('a', row.path, 'site-report-path');
        link.href = row.path;
        item.append(link, element('span', number(row.views), 'site-report-count'));
        list.append(item);
      }
      return list;
    }

    function renderComments() {
      const section = element('section', null, 'site-report-comments');
      section.append(element('h3', local('Recent comments', '最近的留言')));
      if (!comments) return section;
      if (!comments.comments.length) {
        section.append(element('p', local('No comments yet.', '还没有留言。'), 'muted'));
        return section;
      }
      const list = element('ul', null, 'site-report-comment-list');
      for (const comment of comments.comments) {
        const item = element('li', null, 'site-report-comment');
        if (comment.hidden) item.setAttribute('data-hidden', 'true');
        const head = element('div', null, 'site-report-comment-head');
        head.append(element('strong', comment.author),
          element('span', comment.section + ' · ' + comment.postId, 'muted'));
        item.append(head, element('p', comment.body, 'site-report-comment-body'));
        if (comment.hidden) {
          item.append(element('p', local('Hidden from the site.', '已在网站上隐藏。'), 'muted'));
        } else {
          const hide = button(local('Hide', '隐藏'), () => hide(comment.id));
          hide.className = 'btn admin-danger';
          item.append(hide);
        }
        list.append(item);
      }
      section.append(list);
      return section;
    }

    function render() {
      const title = element('h2', local('Site report', '网站数据'));
      title.id = 'site-report-title';
      const refresh = button(local('Refresh', '刷新'), () => load(days));
      const heading = element('header', null, 'admin-heading');
      heading.append(title, refresh);
      const status = element('p', message ? local(...message.text) : '', 'sprout-usage-status');
      status.setAttribute('role', 'status');
      status.toggleAttribute('data-error', message?.error === true);
      panel.replaceChildren(heading, status);
      if (!report) return;

      const totals = element('dl', null, 'site-report-totals');
      for (const [label, value] of [
        [['All-time views', '累计访问'], report.views],
        [['Unique visitor-days', '独立访客（按天计）'], report.uniques],
        [['Post likes', '帖子点赞'], report.likes],
        [['Comments', '留言'], report.comments]
      ]) {
        const group = element('div');
        group.append(element('dt', local(...label)), element('dd', number(value)));
        totals.append(group);
      }
      panel.append(totals);

      const range = element('div', null, 'site-report-ranges');
      range.setAttribute('role', 'group');
      range.setAttribute('aria-label', local('Date range', '时间范围'));
      for (const option of ranges) {
        const control = button(local(...option.label), () => load(option.days));
        control.setAttribute('aria-pressed', String(option.days === days));
        range.append(control);
      }
      panel.append(range);

      if (report.series.length) {
        panel.append(element('h3', local('Views by day', '每日访问')), seriesList(report.series));
      } else {
        panel.append(element('p', local('No visits in this range.', '这个时间段还没有访问记录。'), 'muted'));
      }

      if (report.pages.length) {
        panel.append(element('h3', local('Most-read pages', '访问最多的页面')), pagesList(report.pages));
      }
      panel.append(renderComments());
    }

    async function perform(status, action) {
      if (activity || !account?.viewer?.owner) return;
      const job = {};
      activity = job;
      message = {text: status};
      render();
      try {
        const apply = await action(account);
        if (activity === job) apply();
      } catch (error) {
        if (activity === job) message = {text: requestError(error), error: true};
      } finally {
        if (activity === job) {
          activity = null;
          render();
        }
      }
    }

    function load(range) {
      return perform(['Loading the report…', '正在读取数据…'], async authorizedAccount => {
        const [nextReport, nextComments] = await Promise.all([
          authorizedAccount.request('/admin/site-report?days=' + range),
          authorizedAccount.request('/admin/comments')
        ]);
        if (!Number.isSafeInteger(nextReport.views) || !Array.isArray(nextReport.series)) {
          throw new Error('unavailable');
        }
        return () => {
          report = nextReport;
          comments = nextComments;
          days = range;
          message = null;
        };
      });
    }

    function hide(commentId) {
      return perform(['Hiding the comment…', '正在隐藏留言…'], async authorizedAccount => {
        await authorizedAccount.request('/day-lab/admin/comment-hide', {
          method: 'POST', body: {commentId}
        });
        return () => {
          comments.comments = comments.comments.map(comment =>
            comment.id === commentId ? {...comment, hidden: true} : comment);
          report.comments = Math.max(0, report.comments - 1);
          message = {text: ['Comment hidden.', '留言已隐藏。']};
        };
      });
    }

    return {
      show(authorizedAccount) {
        if (account !== authorizedAccount) {
          account = authorizedAccount;
          load(days);
        } else render();
      },
      hide() {
        if (!account) return;
        account = activity = message = report = comments = null;
        days = 30;
        panel.replaceChildren();
      }
    };
  };
})();
