-- Нэргүй зан төлөвийн тоо. Хэрэглэгчийн id, утас, IP хадгалахгүй; sid нь нэг удаагийн зочлолтын санамсаргүй дугаар.
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, sid TEXT NOT NULL, type TEXT NOT NULL, value TEXT NOT NULL DEFAULT '', ctype TEXT, created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX events_type_time ON events(type, created_at);
