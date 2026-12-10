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
