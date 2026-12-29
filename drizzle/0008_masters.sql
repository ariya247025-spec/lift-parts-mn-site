-- Лифт засдаг хүмүүсийг олох: өөрсдөө бүртгүүлсэн эсвэл админ нэмсэн. Нэг утас нэг л удаа.
CREATE TABLE masters (
  id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, name TEXT NOT NULL, mode TEXT, years INTEGER, brands TEXT, area TEXT, referred_by TEXT,
  source TEXT NOT NULL, -- trial_at: туршилт эхэлсэн үе, борлуулалтыг үүнээс хойш тоолно
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','called','interested','offered','trial','joined','no')), note TEXT, trial_at INTEGER, created_at INTEGER NOT NULL
);
--> statement-breakpoint
INSERT INTO settings (key, value) VALUES ('master_target', '2000000') ON CONFLICT(key) DO NOTHING;
--> statement-breakpoint
-- Мастерын үнэ: каталогийн үнээс хасах хувь. Нэгдсэн мастерт шууд, туршилтынханд зорилтод хүрмэгц.
INSERT INTO settings (key, value) VALUES ('master_percent', '10') ON CONFLICT(key) DO NOTHING;
--> statement-breakpoint
ALTER TABLE stock_requests ADD COLUMN master_percent INTEGER NOT NULL DEFAULT 0;
