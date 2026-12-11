CREATE TABLE IF NOT EXISTS visitor_usage (
  day TEXT NOT NULL,
  github_id TEXT NOT NULL,
  requests INTEGER NOT NULL CHECK (requests >= 0),
  PRIMARY KEY (day, github_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS visitor_chat_requests (
  id TEXT PRIMARY KEY,
  github_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  day TEXT NOT NULL
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS visitor_chat_requests_account_time ON visitor_chat_requests (github_id, created_at);
CREATE INDEX IF NOT EXISTS visitor_chat_requests_day ON visitor_chat_requests (day);

CREATE TABLE IF NOT EXISTS redeemed_codes (
  nonce TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS github_sessions (
  id TEXT PRIMARY KEY,
  github_id TEXT NOT NULL,
  encrypted_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  token_expires_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS day_lab_discussion_creation (
  title TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS day_lab_content (
  kind TEXT NOT NULL CHECK (kind IN ('section', 'post', 'playlist', 'recipe')),
  id TEXT NOT NULL,
  draft TEXT CHECK (json_valid(draft) OR draft IS NULL),
  live TEXT CHECK (json_valid(live) OR live IS NULL),
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (kind, id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS day_lab_images (
  key TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  storage TEXT NOT NULL CHECK (storage IN ('d1', 'r2'))
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS day_lab_image_parts (
  key TEXT NOT NULL REFERENCES day_lab_images(key) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  body BLOB NOT NULL,
  PRIMARY KEY (key, part)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS day_lab_doodle_icons (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL UNIQUE CHECK (json_valid(data)),
  created_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS sprout_api_usage (
  id TEXT PRIMARY KEY,
  account_type TEXT NOT NULL CHECK (account_type IN ('github', 'guest')),
  label TEXT NOT NULL,
  calls INTEGER NOT NULL CHECK (calls >= 0),
  remaining INTEGER CHECK (remaining >= 0)
) WITHOUT ROWID;

-- One row per counted page view. `path` is the site path without a query or hash.
CREATE TABLE IF NOT EXISTS site_views (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  views INTEGER NOT NULL CHECK (views >= 0),
  PRIMARY KEY (day, path)
) WITHOUT ROWID;

-- Distinguishes visitors per day without storing an address or user agent. The
-- stored value is an HMAC of the day and a browser-generated id.
CREATE TABLE IF NOT EXISTS site_view_visitors (
  day TEXT NOT NULL,
  visitor TEXT NOT NULL,
  PRIMARY KEY (day, visitor)
) WITHOUT ROWID;

-- One row per browser and post, so a returning visitor keeps one vote.
CREATE TABLE IF NOT EXISTS post_likes (
  post_id TEXT NOT NULL,
  section TEXT NOT NULL,
  visitor TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, visitor)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS post_likes_section ON post_likes (section);

CREATE TABLE IF NOT EXISTS post_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  section TEXT NOT NULL,
  visitor TEXT NOT NULL,
  author TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1))
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS post_comments_post ON post_comments (post_id, created_at);

-- Rolling write budget for anonymous comments, so one browser cannot fill the table.
CREATE TABLE IF NOT EXISTS post_comment_budget (
  visitor TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  posts INTEGER NOT NULL CHECK (posts >= 0),
  PRIMARY KEY (visitor, window_start)
) WITHOUT ROWID;
