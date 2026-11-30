-- 0005: allow decimal ratings (e.g. 8.5). SQLite is dynamically typed, so the
-- column type change is a no-op for existing integer values; the CHECK bound
-- is recreated to keep validating 1..10.
-- Safe for an already-populated database.
CREATE TABLE events_new (
  id TEXT PRIMARY KEY, artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
  event_name TEXT, event_date TEXT, venue TEXT, city TEXT, state TEXT, country TEXT DEFAULT 'Brazil',
  ticket_status TEXT NOT NULL DEFAULT 'none' CHECK(ticket_status IN ('none','purchased','attended')),
  ticket_price REAL, currency TEXT DEFAULT 'BRL', ticket_url TEXT, travel_notes TEXT,
  rating REAL CHECK(rating BETWEEN 1 AND 10), review TEXT, setlist_url TEXT, lineup TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO events_new (id,artist_id,event_name,event_date,venue,city,state,country,ticket_status,ticket_price,currency,ticket_url,travel_notes,rating,review,setlist_url,lineup,created_at,updated_at) SELECT id,artist_id,event_name,event_date,venue,city,state,country,ticket_status,ticket_price,currency,ticket_url,travel_notes,rating,review,setlist_url,lineup,created_at,COALESCE(updated_at,CURRENT_TIMESTAMP) FROM events;
DROP TABLE events;
ALTER TABLE events_new RENAME TO events;
CREATE INDEX IF NOT EXISTS idx_events_date ON events(event_date);
