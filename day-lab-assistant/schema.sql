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
