-- Баримтыг аль СӨХ, байгууллага дээр авсан. Хэрэглэгч ба СӨХ-ны хамаарлыг төлөгдсөн худалдан авалтаас л тооцно.
ALTER TABLE orders ADD COLUMN receipt_regno TEXT;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN receipt_org TEXT;
--> statement-breakpoint
ALTER TABLE stock_requests ADD COLUMN receipt_regno TEXT;
--> statement-breakpoint
ALTER TABLE stock_requests ADD COLUMN receipt_org TEXT;
--> statement-breakpoint
-- Төлөгдсөн төлбөр бүрд РД-аар нэг eBarimt. Төлбөр баталгаажихтай нэг гүйлгээнд үүснэ.
CREATE TABLE ebarimts (
  payment_id TEXT PRIMARY KEY REFERENCES payments(id), user_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL, ref_id TEXT NOT NULL,
  regno TEXT NOT NULL, org TEXT, amount INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('waiting','sending','issued','failed','demo')),
  qpay_payment_id TEXT, ddtd TEXT, qr TEXT, error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER
);
--> statement-breakpoint
CREATE INDEX ebarimts_user ON ebarimts (user_id, created_at);
--> statement-breakpoint
-- Үүнээс ОЛОН өөр СӨХ, ХХК дээр баримт авсан хүнийг хувиараа засварчин гэж ангилна.
INSERT INTO settings (key, value) VALUES ('fixer_orgs', '5') ON CONFLICT(key) DO NOTHING;
