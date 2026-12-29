-- Шинэ хүснэгтүүдийг л нэмнэ. Хуучин хүснэгт, өгөгдөлд хүрэхгүй.
CREATE TABLE users (
  id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','engineer','admin')),
  ctype TEXT CHECK (ctype IN ('individual','professional','organization')),
  name TEXT, email TEXT, org TEXT, regno TEXT,
  cert_level TEXT NOT NULL DEFAULT 'none' CHECK (cert_level IN ('none','professional','consulting')), cert_no TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE otps (phone TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE idempotency (user_id TEXT NOT NULL, key TEXT NOT NULL, response TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, key));
--> statement-breakpoint
CREATE TABLE files (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), shared_with TEXT, is_public INTEGER NOT NULL DEFAULT 0,
  mime TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE audit (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id TEXT NOT NULL, action TEXT NOT NULL, ref TEXT, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE lifts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL, address TEXT, brand TEXT, model TEXT, rope_diameter REAL, rope_length REAL,
  cabinet_file TEXT, door_file TEXT, cabin_file TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','rejected')),
  admin_note TEXT, created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX lifts_user ON lifts(user_id);
--> statement-breakpoint
CREATE INDEX lifts_status ON lifts(status);
--> statement-breakpoint
-- Нэг хэрэглэгчид нэг шалтгаанаар нэг л удаа бонус орно.
CREATE TABLE bonuses (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), lift_id TEXT, reason TEXT NOT NULL,
  amount INTEGER NOT NULL, created_at INTEGER NOT NULL, UNIQUE (user_id, reason)
);
--> statement-breakpoint
CREATE TABLE products (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', brands TEXT NOT NULL DEFAULT '',
  price INTEGER CHECK (price IS NULL OR price > 0), photo_file TEXT, sprite TEXT,
  active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE orders (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN ('awaiting_payment','preparing','shipping','delivered','cancelled')),
  total INTEGER NOT NULL, address TEXT NOT NULL, delivery_note TEXT, created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX orders_user ON orders(user_id);
--> statement-breakpoint
CREATE TABLE order_items (order_id TEXT NOT NULL REFERENCES orders(id), product_id TEXT NOT NULL, name TEXT NOT NULL, price INTEGER NOT NULL, qty INTEGER NOT NULL, PRIMARY KEY (order_id, product_id));
--> statement-breakpoint
CREATE TABLE stock_requests (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), part TEXT NOT NULL, description TEXT NOT NULL,
  qty INTEGER NOT NULL, photos TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting_quote' CHECK (status IN ('waiting_quote','quoted','reserved','issued','rejected')),
  unit_price INTEGER, total INTEGER, deposit INTEGER, admin_note TEXT, created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX stock_user ON stock_requests(user_id);
--> statement-breakpoint
CREATE TABLE fault_codes (
  id TEXT PRIMARY KEY, brand TEXT NOT NULL, brand_norm TEXT NOT NULL, code TEXT NOT NULL, code_norm TEXT NOT NULL,
  description TEXT NOT NULL, action TEXT NOT NULL, source TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE (brand_norm, code_norm)
);
--> statement-breakpoint
CREATE TABLE emergencies (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), brand TEXT NOT NULL, code TEXT, description TEXT NOT NULL,
  address TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN ('awaiting_payment','new','confirmed','assigned','enroute','working','reported','closed','cancelled')),
  deposit INTEGER NOT NULL, engineer_id TEXT REFERENCES users(id), eng_lat REAL, eng_lng REAL, eng_loc_at INTEGER, eta_minutes INTEGER,
  customer_note TEXT, report TEXT, report_files TEXT, final_total INTEGER, final_paid INTEGER NOT NULL DEFAULT 0,
  rating INTEGER CHECK (rating BETWEEN 1 AND 5), rating_comment TEXT, created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX emergencies_user ON emergencies(user_id);
--> statement-breakpoint
CREATE INDEX emergencies_engineer ON emergencies(engineer_id);
--> statement-breakpoint
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id), author_id TEXT NOT NULL,
  from_staff INTEGER NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX messages_user ON messages(user_id);
--> statement-breakpoint
CREATE TABLE consults (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), type TEXT NOT NULL CHECK (type IN ('order','handover','technical')),
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','assigned','quoted','in_progress','done','cancelled')),
  engineer_id TEXT REFERENCES users(id), hours REAL, rate INTEGER, total INTEGER, engineer_note TEXT, conclusion TEXT, created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX consults_user ON consults(user_id);
--> statement-breakpoint
CREATE TABLE contracts (
  user_id TEXT PRIMARY KEY REFERENCES users(id), appoint_file TEXT, license_file TEXT, hoa_file TEXT, director_file TEXT, signed_file TEXT,
  status TEXT NOT NULL DEFAULT 'collecting' CHECK (status IN ('collecting','signed_uploaded','valid','rejected')),
  admin_note TEXT, updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE receipts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), regno TEXT NOT NULL, paid_on TEXT NOT NULL, amount INTEGER NOT NULL,
  txn TEXT NOT NULL, statement_file TEXT,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','matched','issued','rejected')),
  ebarimt_no TEXT, admin_note TEXT, created_at INTEGER NOT NULL, UNIQUE (user_id, txn)
);
--> statement-breakpoint
CREATE TABLE payments (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('order','stock','emergency','emergency_final','consult')), ref_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0), status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid')),
  provider TEXT NOT NULL CHECK (provider IN ('demo','qpay','bank')), invoice_id TEXT, invoice_json TEXT, claimed_at INTEGER,
  created_at INTEGER NOT NULL, paid_at INTEGER,
  UNIQUE (kind, ref_id)
);
--> statement-breakpoint
INSERT INTO settings (key, value) VALUES
  ('emergency_deposit', '180000'), ('consult_rate', '125000'), ('lift_bonus', '50000'),
  ('consult_min_level', 'none'),
  ('consult_notice', 'Зөвлөх инженерийн дүгнэлт, гарын үсэг, тамганы эрх зүйн хүчинтэй байдлыг энэ систем баталгаажуулахгүй.'),
  ('contract_required_fields', 'name,phone,org,regno'),
  ('contract_template', 'ТӨСӨЛ — ХУУЛЬЧААР ХЯНУУЛЖ, ЭЦСИЙН ЭХЭЭР СОЛИНО УУ

ЛИФТНИЙ ҮЙЛЧИЛГЭЭНИЙ ГЭРЭЭ

Огноо: {{date}}

Захиалагч: {{org}}
Регистрийн дугаар: {{regno}}
Төлөөлөх: {{name}}
Утас: {{phone}}   Мэйл: {{email}}

Гэрээнд хамаарах лифт:
{{lifts}}

[Гэрээний нөхцөлийг энд оруулна]


Захиалагч: ____________________ / {{name}} /      (тамга)


Гүйцэтгэгч: ____________________                  (тамга)');
