// Public page views, post likes and post comments. Everything here is keyed by
// a visitor id the Worker derives from a browser-generated UUID, never by an
// address or user agent, so stored rows cannot be traced back to a person.

const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/;
const visitorPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const pathPattern = /^\/(?!\/)[^?#[\]\\\x00-\x20]{0,199}$/;
const sections = new Set(['places', 'writing']);
const namePattern = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u;
const loginPattern = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const commentIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const controlPattern = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const nameLimit = 40;
const bodyLimit = 2000;
const commentWindow = 3600;
const commentsPerWindow = 6;
const commentsPerPost = 200;

export class EngagementError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

const invalid = () => new EngagementError('invalid', 400);
const notFound = () => new EngagementError('not_found', 404);

export function validVisitor(value) {
  return typeof value === 'string' && visitorPattern.test(value);
}

// Trim and reject control characters, then normalise line endings so the same
// text always produces the same stored bytes.
function text(value, limit, required = false) {
  if (typeof value !== 'string' || value.length > limit || controlPattern.test(value) ||
      !value.isWellFormed()) throw invalid();
  const result = value.replace(/\r\n?/g, '\n').trim();
  if (required && !result) throw invalid();
  return result;
}

function sitePath(value) {
  if (typeof value !== 'string' || !pathPattern.test(value)) throw invalid();
  // Collapse trailing slashes so "/day-lab/" and "/day-lab" share a row.
  const trimmed = value.replace(/\/+$/, '');
  return trimmed || '/';
}

function section(value) {
  if (typeof value !== 'string' || !sections.has(value)) throw invalid();
  return value;
}

function postId(value) {
  if (typeof value !== 'string' || !idPattern.test(value)) throw invalid();
  return value;
}

// Only the path is validated here. An unusable visitor id must not discard the
// view itself, so the Worker resolves the visitor separately.
export function readView({path}) {
  return {path: sitePath(path)};
}

// A view is always counted; a repeat visitor on the same day only updates the
// unique counter once. The primary key does the de-duplication, so concurrent
// requests cannot both win.
export async function recordView(db, day, {path}, countedVisitor) {
  await db.prepare(
    `INSERT INTO site_views (day, path, views) VALUES (?, ?, 1)
     ON CONFLICT (day, path) DO UPDATE SET views = views + 1`
  ).bind(day, path).run();
  if (!countedVisitor) return;
  await db.prepare(
    'INSERT INTO site_view_visitors (day, visitor) VALUES (?, ?) ON CONFLICT DO NOTHING'
  ).bind(day, countedVisitor).run();
}

// Totals for the public counter. `today` comes from the Worker so the day
// boundary matches the site's Shanghai calendar rather than D1's UTC clock.
export async function readTotals(db, today) {
  const [all, day, week, pages] = await Promise.all([
    db.prepare('SELECT COALESCE(SUM(views), 0) AS views FROM site_views').bind().first(),
    db.prepare('SELECT COALESCE(SUM(views), 0) AS views FROM site_views WHERE day = ?').bind(today).first(),
    db.prepare(
      `SELECT COALESCE(SUM(views), 0) AS views FROM site_views
       WHERE day > date(?, '-7 days') AND day <= ?`
    ).bind(today, today).first(),
    db.prepare(
      `SELECT path, SUM(views) AS views FROM site_views
       GROUP BY path ORDER BY views DESC, path LIMIT 8`
    ).bind().all()
  ]);
  return {
    views: Number(all?.views) || 0,
    today: Number(day?.views) || 0,
    week: Number(week?.views) || 0,
    pages: (pages?.results || []).map(row => ({path: row.path, views: Number(row.views) || 0}))
  };
}

// Owner-only report for /manage/: a daily series, unique visitors and the full
// per-path ranking. Kept separate from readTotals so the public counter never
// exposes anything beyond its four numbers.
export async function readReport(db, today, days = 30) {
  const [all, uniques, series, pages, comments, likes] = await Promise.all([
    db.prepare('SELECT COALESCE(SUM(views), 0) AS views FROM site_views').bind().first(),
    db.prepare('SELECT COUNT(*) AS total FROM site_view_visitors').bind().first(),
    db.prepare(
      `SELECT day, SUM(views) AS views FROM site_views
       WHERE day > date(?, ?) AND day <= ?
       GROUP BY day ORDER BY day`
    ).bind(today, '-' + days + ' days', today).all(),
    db.prepare(
      `SELECT path, SUM(views) AS views FROM site_views
       GROUP BY path ORDER BY views DESC, path LIMIT 25`
    ).bind().all(),
    db.prepare('SELECT COUNT(*) AS total FROM post_comments WHERE hidden = 0').bind().first(),
    db.prepare('SELECT COUNT(*) AS total FROM post_likes').bind().first()
  ]);
  return {
    views: Number(all?.views) || 0,
    uniques: Number(uniques?.total) || 0,
    comments: Number(comments?.total) || 0,
    likes: Number(likes?.total) || 0,
    days,
    series: (series?.results || []).map(row => ({day: row.day, views: Number(row.views) || 0})),
    pages: (pages?.results || []).map(row => ({path: row.path, views: Number(row.views) || 0}))
  };
}

// The moderation list: newest comments first, including hidden ones so the owner
// can see what was removed.
export async function readRecentComments(db, limit = 50) {
  const {results} = await db.prepare(
    `SELECT id, post_id AS postId, section, author, body, created_at AS createdAt, hidden
     FROM post_comments ORDER BY created_at DESC, id LIMIT ?`
  ).bind(limit).all();
  return {
    comments: (results || []).map(row => ({
      id: row.id, postId: row.postId, section: row.section, author: row.author,
      body: row.body, createdAt: Number(row.createdAt), hidden: Boolean(row.hidden)
    }))
  };
}

export function readPostQuery(searchParams) {
  return {postId: postId(searchParams.get('postId')), section: section(searchParams.get('section'))};
}

export async function readPostEngagement(db, {postId: id, section: area}, visitor) {
  const [likes, comments, mine] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS total FROM post_likes WHERE post_id = ?').bind(id).first(),
    db.prepare(
      `SELECT id, author, body, created_at AS createdAt FROM post_comments
       WHERE post_id = ? AND hidden = 0 ORDER BY created_at, id`
    ).bind(id).all(),
    visitor
      ? db.prepare('SELECT 1 AS liked FROM post_likes WHERE post_id = ? AND visitor = ?').bind(id, visitor).first()
      : null
  ]);
  return {
    postId: id,
    section: area,
    likes: Number(likes?.total) || 0,
    liked: Boolean(mine),
    comments: (comments?.results || []).map(row => ({
      id: row.id, author: row.author, body: row.body, createdAt: Number(row.createdAt)
    }))
  };
}

export async function toggleLike(db, {postId: id, section: area}, visitor, liked) {
  if (typeof liked !== 'boolean') throw invalid();
  if (liked) {
    await db.prepare(
      `INSERT INTO post_likes (post_id, section, visitor, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT DO NOTHING`
    ).bind(id, area, visitor, Math.floor(Date.now() / 1000)).run();
  } else {
    await db.prepare('DELETE FROM post_likes WHERE post_id = ? AND visitor = ?').bind(id, visitor).run();
  }
  const total = await db.prepare('SELECT COUNT(*) AS total FROM post_likes WHERE post_id = ?').bind(id).first();
  return {postId: id, likes: Number(total?.total) || 0, liked};
}

export function readComment({postId: id, section: area, body, name}, viewer) {
  const value = text(body, bodyLimit, true);
  // A signed-in visitor is identified by their GitHub login, so any typed name is ignored.
  const login = typeof viewer?.login === 'string' && loginPattern.test(viewer.login) ? viewer.login : null;
  const author = login || text(name, nameLimit, true);
  if (!login && !namePattern.test(author)) throw invalid();
  return {postId: id, section: area, body: value, author};
}

async function spendCommentBudget(db, visitor) {
  const windowStart = Math.floor(Date.now() / 1000 / commentWindow) * commentWindow;
  const row = await db.prepare(
    `INSERT INTO post_comment_budget (visitor, window_start, posts) VALUES (?, ?, 1)
     ON CONFLICT (visitor, window_start) DO UPDATE SET posts = posts + 1
     WHERE posts < ? RETURNING posts`
  ).bind(visitor, windowStart, commentsPerWindow).first();
  return Boolean(row);
}

export async function writeComment(db, {postId: id, section: area, body, author}, visitor) {
  const existing = await db.prepare('SELECT COUNT(*) AS total FROM post_comments WHERE post_id = ?').bind(id).first();
  if (Number(existing?.total) >= commentsPerPost) throw new EngagementError('too_many', 429);
  if (!await spendCommentBudget(db, visitor)) throw new EngagementError('too_many', 429);
  const comment = {
    id: crypto.randomUUID(),
    postId: id,
    section: area,
    author,
    body,
    createdAt: Math.floor(Date.now() / 1000)
  };
  await db.prepare(
    `INSERT INTO post_comments (id, post_id, section, visitor, author, body, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(comment.id, id, area, visitor, author, body, comment.createdAt).run();
  return comment;
}

// The owner hides a comment instead of deleting it, so the row stays for review.
export async function hideComment(db, commentId) {
  if (typeof commentId !== 'string' || !commentIdPattern.test(commentId)) throw invalid();
  const row = await db.prepare(
    'UPDATE post_comments SET hidden = 1 WHERE id = ? RETURNING post_id AS postId'
  ).bind(commentId).first();
  if (!row) throw notFound();
  return {postId: row.postId, hidden: true};
}

// Housekeeping for the scheduled trigger. Views are kept for a year, and comment
// budgets only need to outlive their own window.
export function pruneStatements(db, today) {
  return [
    db.prepare("DELETE FROM site_views WHERE day < date(?, '-365 days')").bind(today),
    db.prepare("DELETE FROM site_view_visitors WHERE day < date(?, '-365 days')").bind(today),
    db.prepare('DELETE FROM post_comment_budget WHERE window_start <= ?')
      .bind(Math.floor(Date.now() / 1000) - commentWindow * 2)
  ];
}
