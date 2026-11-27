PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS artists (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, genre TEXT NOT NULL DEFAULT 'Unclassified',
  status TEXT NOT NULL DEFAULT 'want' CHECK(status IN ('want','ticketed','attended')),
  priority INTEGER NOT NULL DEFAULT 3 CHECK(priority BETWEEN 1 AND 5), notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
  event_name TEXT, event_date TEXT, venue TEXT, city TEXT, state TEXT, country TEXT DEFAULT 'Brazil',
  ticket_status TEXT NOT NULL DEFAULT 'none' CHECK(ticket_status IN ('none','purchased','attended')),
  ticket_price REAL, currency TEXT DEFAULT 'BRL', ticket_url TEXT, travel_notes TEXT,
  rating INTEGER CHECK(rating BETWEEN 1 AND 10), review TEXT, setlist_url TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  note TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_artists_status ON artists(status);
CREATE INDEX IF NOT EXISTS idx_events_date ON events(event_date);
