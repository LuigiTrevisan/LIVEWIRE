-- 0013: a fourth list, "heard": albums you have listened to and rated that you neither own nor plan to buy.
-- SQLite cannot change a CHECK constraint in place, so the table is rebuilt with the same columns and rows.
CREATE TABLE albums_new (
  id TEXT PRIMARY KEY,
  artist TEXT NOT NULL,
  title TEXT NOT NULL,
  year INTEGER,
  status TEXT NOT NULL CHECK(status IN ('owned','buy','listen','heard')),
  mbid TEXT,
  barcode TEXT,
  label TEXT,
  edition TEXT,
  price REAL,
  currency TEXT,
  bought_on TEXT,
  link TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cover_data TEXT,
  rating REAL
);
INSERT INTO albums_new(id,artist,title,year,status,mbid,barcode,label,edition,price,currency,bought_on,link,notes,created_at,cover_data,rating)
  SELECT id,artist,title,year,status,mbid,barcode,label,edition,price,currency,bought_on,link,notes,created_at,cover_data,rating FROM albums;
DROP TABLE albums;
ALTER TABLE albums_new RENAME TO albums;
CREATE INDEX IF NOT EXISTS idx_albums_status ON albums(status);
CREATE INDEX IF NOT EXISTS idx_albums_artist ON albums(artist COLLATE NOCASE);
