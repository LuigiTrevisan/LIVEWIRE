-- The RYM chart archive: each chart page the userscript saved, and the albums on it.
CREATE TABLE rym_pages (
  chart TEXT NOT NULL,
  page INTEGER NOT NULL,
  title TEXT,
  url TEXT NOT NULL,
  last_page INTEGER,
  items INTEGER NOT NULL,
  raw_key TEXT,
  captured_at TEXT NOT NULL,
  PRIMARY KEY (chart, page)
);
CREATE TABLE rym_items (
  chart TEXT NOT NULL,
  page INTEGER NOT NULL,
  rank INTEGER NOT NULL,
  url TEXT NOT NULL,
  artist TEXT NOT NULL,
  title TEXT NOT NULL,
  released TEXT,
  year INTEGER,
  type TEXT,
  genres TEXT,
  genres2 TEXT,
  descriptors TEXT,
  avg REAL,
  ratings INTEGER,
  reviews INTEGER,
  spotify_id TEXT,
  PRIMARY KEY (chart, rank)
);
CREATE INDEX rym_items_url ON rym_items(url);
CREATE INDEX rym_items_year ON rym_items(year);
