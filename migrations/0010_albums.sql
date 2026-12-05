-- 0010: the music library. Albums you own (CDs), want to buy, or want to hear.
-- An album is tied to a band by name, so it follows the band whether or not you track it for shows.
CREATE TABLE IF NOT EXISTS albums (
  id TEXT PRIMARY KEY,
  artist TEXT NOT NULL,
  title TEXT NOT NULL,
  year INTEGER,
  status TEXT NOT NULL CHECK(status IN ('owned','buy','listen')),
  mbid TEXT,
  barcode TEXT,
  label TEXT,
  edition TEXT,
  price REAL,
  currency TEXT,
  bought_on TEXT,
  link TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_albums_status ON albums(status);
CREATE INDEX IF NOT EXISTS idx_albums_artist ON albums(artist COLLATE NOCASE);
