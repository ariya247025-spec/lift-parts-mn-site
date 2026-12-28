-- Лифтний нэгдсэн сан ба худалдан авалтын урамшуулал. Зөвхөн багана, хүснэгт нэмнэ.
ALTER TABLE lifts ADD COLUMN lift_type TEXT;
--> statement-breakpoint
ALTER TABLE lifts ADD COLUMN district TEXT;
--> statement-breakpoint
ALTER TABLE lifts ADD COLUMN made_year INTEGER;
--> statement-breakpoint
ALTER TABLE lifts ADD COLUMN floors INTEGER;
--> statement-breakpoint
ALTER TABLE lifts ADD COLUMN capacity_kg INTEGER;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN lift_id TEXT;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN discount INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE stock_requests ADD COLUMN lift_id TEXT;
--> statement-breakpoint
-- Харилцагчгүй, судалгаагаар цуглуулсан лифт. Хувь хүний мэдээлэл хадгалахгүй.
CREATE TABLE survey_lifts (
  id TEXT PRIMARY KEY, district TEXT NOT NULL, address TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
  brand TEXT NOT NULL, model TEXT, lift_type TEXT NOT NULL, made_year INTEGER, floors INTEGER, capacity_kg INTEGER,
  source TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL, UNIQUE (district, address, label)
);
--> statement-breakpoint
-- Урамшууллыг админ дүрмээ баталж асаах хүртэл унтраалттай байна.
INSERT INTO settings (key, value) VALUES ('reward_enabled', '0'), ('reward_percent', '10'), ('reward_threshold', '1000000'), ('reward_max_use', '20'), ('registry_target', '12000');
