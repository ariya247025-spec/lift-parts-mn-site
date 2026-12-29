-- Байрны баг: СӨХ (эзэмшигч) лифтчин, гэрээт ХХК-ийн инженер, механикаа утсаар нь нэмнэ. Зөвхөн нэмэлт өөрчлөлт.
ALTER TABLE users ADD COLUMN service_org TEXT;
--> statement-breakpoint
ALTER TABLE users ADD COLUMN service_phone TEXT;
--> statement-breakpoint
CREATE TABLE team (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), phone TEXT NOT NULL, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('attendant','engineer','mechanic')), created_at INTEGER NOT NULL, UNIQUE (owner_id, phone)
);
--> statement-breakpoint
CREATE INDEX team_phone ON team(phone);
--> statement-breakpoint
CREATE TABLE breakdowns (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), lift_id TEXT NOT NULL REFERENCES lifts(id), reporter TEXT NOT NULL,
  description TEXT NOT NULL, code TEXT, photos TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')), fix_note TEXT, fixed_by TEXT, created_at INTEGER NOT NULL, done_at INTEGER
);
--> statement-breakpoint
CREATE INDEX breakdowns_owner ON breakdowns(owner_id, created_at);
--> statement-breakpoint
ALTER TABLE stock_requests ADD COLUMN requested_by TEXT;
--> statement-breakpoint
ALTER TABLE stock_requests ADD COLUMN fit TEXT CHECK (fit IN ('yes','no'));
--> statement-breakpoint
ALTER TABLE stock_requests ADD COLUMN fit_by TEXT;
--> statement-breakpoint
ALTER TABLE stock_requests ADD COLUMN fit_note TEXT;
