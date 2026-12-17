-- 有氧運動紀錄：和訓練放在同一張表，kind 是有氧種類（空字串 = App 裡的重訓課表）
-- cid 是前端產生的編號，重複送出（重試、離線補送）只會記一次
ALTER TABLE workouts ADD COLUMN kind TEXT NOT NULL DEFAULT '';
ALTER TABLE workouts ADD COLUMN cid TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS workouts_cid ON workouts (user_id, cid) WHERE cid IS NOT NULL;
