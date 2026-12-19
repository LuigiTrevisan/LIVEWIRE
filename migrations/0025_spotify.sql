-- 0025: the Spotify login, kept by the Worker, and the To hear playlist it keeps in step.
-- One row (id 1). Spotify's PKCE login needs no client secret, so none is stored.
CREATE TABLE IF NOT EXISTS spotify (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  access_token TEXT,
  refresh_token TEXT,
  expires_at INTEGER,
  user_id TEXT,
  user_name TEXT,
  playlist_id TEXT,
  pushed_hash TEXT,
  last_sync TEXT,
  last_error TEXT,
  needs_reconnect INTEGER NOT NULL DEFAULT 0,
  connected_at TEXT,
  sync_started_at INTEGER,
  pending INTEGER NOT NULL DEFAULT 0,
  oauth_state TEXT,
  oauth_verifier TEXT,
  oauth_started_at INTEGER
);
-- The album's match on Spotify: its id, or '' when a search found none, and when that was decided.
ALTER TABLE albums ADD COLUMN spotify_id TEXT;
ALTER TABLE albums ADD COLUMN spotify_checked_at TEXT;
