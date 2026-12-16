-- 成就徽章 + iPhone 健康 App 體重匯入

CREATE TABLE achievements (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  badge       TEXT NOT NULL,          -- 例如 streak:7
  unlocked_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, badge)
);

-- 給 iOS 捷徑用的個人金鑰（只存雜湊，一個帳號一把）
CREATE TABLE health_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_used  INTEGER
);

ALTER TABLE weights ADD COLUMN body_fat REAL;
ALTER TABLE weights ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
