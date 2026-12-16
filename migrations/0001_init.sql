-- 麻吉健身 D1 schema

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  google_sub    TEXT UNIQUE,
  email         TEXT,
  name          TEXT NOT NULL,
  avatar        TEXT,
  friend_code   TEXT NOT NULL UNIQUE,
  created_at    INTEGER NOT NULL,
  -- 遊戲狀態（伺服器為準）
  xp            INTEGER NOT NULL DEFAULT 0,
  gems          INTEGER NOT NULL DEFAULT 50,
  freezes       INTEGER NOT NULL DEFAULT 0,
  xp_boost      INTEGER NOT NULL DEFAULT 0,      -- 剩下幾次雙倍經驗
  streak        INTEGER NOT NULL DEFAULT 0,
  best_streak   INTEGER NOT NULL DEFAULT 0,
  last_done     TEXT,                            -- YYYY-MM-DD（使用者當地日期）
  lost_streak   INTEGER NOT NULL DEFAULT 0,      -- 最近斷掉的連勝（可修復）
  lost_on       TEXT,
  league_tier   INTEGER NOT NULL DEFAULT 0,
  checkin_day   INTEGER NOT NULL DEFAULT 0,      -- 簽到循環第幾天 (1..7)
  last_checkin  TEXT,
  imported      INTEGER NOT NULL DEFAULT 0,
  profile       TEXT NOT NULL DEFAULT '{}',      -- 身高、目標、強度、提醒時間
  cosmetics     TEXT NOT NULL DEFAULT '{"owned":[],"band":"red","acc":null}'
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE workouts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date       TEXT NOT NULL,
  hour       INTEGER NOT NULL,
  reps       TEXT NOT NULL,          -- {"squat":20,...}
  total      INTEGER NOT NULL,
  mini       INTEGER NOT NULL DEFAULT 0,
  xp         INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_workouts_user_date ON workouts(user_id, date);

CREATE TABLE weights (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date    TEXT NOT NULL,
  kg      REAL NOT NULL,
  PRIMARY KEY (user_id, date)
);

-- 好友：一對只存一筆，a < b
CREATE TABLE friendships (
  a            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  b            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status       TEXT NOT NULL,        -- pending | accepted
  requested_by TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  streak       INTEGER NOT NULL DEFAULT 0,   -- 好友連勝：兩人同一天都有運動
  last_both    TEXT,
  PRIMARY KEY (a, b)
);
CREATE INDEX idx_friend_b ON friendships(b);

-- 戳一下 / 加油，每天每對每種一次
CREATE TABLE pokes (
  from_id TEXT NOT NULL,
  to_id   TEXT NOT NULL,
  date    TEXT NOT NULL,
  kind    TEXT NOT NULL,             -- nudge | cheer
  PRIMARY KEY (from_id, to_id, date, kind)
);

CREATE TABLE inbox (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  from_id    TEXT,
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  read       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_inbox_user ON inbox(user_id, read);

-- 每日任務領獎紀錄
CREATE TABLE quest_claims (
  user_id  TEXT NOT NULL,
  date     TEXT NOT NULL,
  quest_id TEXT NOT NULL,
  PRIMARY KEY (user_id, date, quest_id)
);

-- 每週聯賽
CREATE TABLE league_groups (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  week    TEXT NOT NULL,
  tier    INTEGER NOT NULL,
  size    INTEGER NOT NULL DEFAULT 0,
  settled INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_groups_week_tier ON league_groups(week, tier);

CREATE TABLE league_members (
  week     TEXT NOT NULL,
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL,
  xp       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (week, user_id)
);
CREATE INDEX idx_members_group ON league_members(group_id, xp);

-- 鑽石流水帳（方便查帳與防作弊）
CREATE TABLE gem_ledger (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL,
  delta      INTEGER NOT NULL,
  reason     TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ledger_user ON gem_ledger(user_id);
