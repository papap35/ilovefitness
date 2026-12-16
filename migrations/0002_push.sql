-- Web Push 推播

CREATE TABLE push_subscriptions (
  endpoint   TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_push_user ON push_subscriptions(user_id);

-- 伺服器設定（VAPID 金鑰、網站網址）
CREATE TABLE app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

ALTER TABLE users ADD COLUMN tz_offset INTEGER NOT NULL DEFAULT 480;
ALTER TABLE users ADD COLUMN last_remind TEXT;
ALTER TABLE users ADD COLUMN last_danger TEXT;
ALTER TABLE users ADD COLUMN push_prefs TEXT NOT NULL DEFAULT '{"daily":true,"social":true}';
