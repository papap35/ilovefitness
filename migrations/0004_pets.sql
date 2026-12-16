-- 養麻吉：寵物、背包（飼料、碎片）

ALTER TABLE users ADD COLUMN pets TEXT NOT NULL DEFAULT '{}';
ALTER TABLE users ADD COLUMN inventory TEXT NOT NULL DEFAULT '{}';
