-- Лифт засдаг хүмүүсийг олох: өөрсдөө бүртгүүлсэн эсвэл админ нэмсэн. Нэг утас нэг л удаа.
CREATE TABLE masters (
  id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, name TEXT NOT NULL, mode TEXT, years INTEGER, brands TEXT, area TEXT, referred_by TEXT,
  source TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','called','interested','joined','no')), note TEXT, created_at INTEGER NOT NULL
);
