-- 0019: real pictures of the physical CD (back cover, disc, spine) found in the Cover Art Archive.
-- One row per album; a row with no links means "looked, found nothing", so it is not asked again for a while.
CREATE TABLE IF NOT EXISTS album_art (
  album_id TEXT PRIMARY KEY REFERENCES albums(id) ON DELETE CASCADE,
  mbid TEXT,
  art TEXT NOT NULL,
  checked_at INTEGER NOT NULL
);
