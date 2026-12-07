-- 0015: one-show share links. A link shows one show and only what was picked for it, and stops
-- working at expires_at. Deleting the show (or an attachment's row) removes its links.
CREATE TABLE IF NOT EXISTS shares (
  token TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL,
  file_ids TEXT NOT NULL DEFAULT '[]',
  show_link INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_shares_event ON shares(event_id);
