-- Дансаар, нэхэмжлэлээр төлөх. transfer_at: харилцагч "шилжүүлсэн" гэж мэдэгдсэн; мөнгө орсныг админ баталгаажуулна.
ALTER TABLE payments ADD COLUMN transfer_at INTEGER;
--> statement-breakpoint
INSERT INTO settings (key, value) VALUES ('bank_name', ''), ('bank_account', ''), ('bank_holder', ''), ('seller_name', ''), ('seller_regno', '') ON CONFLICT(key) DO NOTHING;
