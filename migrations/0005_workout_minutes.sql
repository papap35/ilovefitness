-- 每週 333：記下每次訓練實際練了幾分鐘
ALTER TABLE workouts ADD COLUMN minutes INTEGER NOT NULL DEFAULT 0;
