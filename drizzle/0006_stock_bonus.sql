-- Үнийн саналаар авах сэлбэгээс бонус хасна. total нь хасалтын дараах дүн.
ALTER TABLE stock_requests ADD COLUMN discount INTEGER NOT NULL DEFAULT 0;
