-- 0022: things looked up once and kept: the weather on a show's night, CD credits, band members.
-- The key says what it is ("wx:", "cr:", "ar:"); the data is JSON, written by the browser that looked it up.
CREATE TABLE IF NOT EXISTS facts (
  key TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  checked_at INTEGER NOT NULL
);
-- How loud a show was, measured with the phone (a JSON summary, see src/loudness.ts).
ALTER TABLE events ADD COLUMN loudness TEXT;
