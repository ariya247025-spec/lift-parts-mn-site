-- Ойролцоо үнэтэй бараа: шууд худалдахгүй, хүсэлтээр бодит үнэ өгнө. Одоо байгаа бараа тодорхой үнэтэй хэвээр.
ALTER TABLE products ADD COLUMN approx INTEGER NOT NULL DEFAULT 0;
