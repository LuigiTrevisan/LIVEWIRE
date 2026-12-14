-- 0024: the album coach (a Claude skill) keeps its memory here.
-- A pitched album carries the coach's note (JSON, see src/coach.ts); the album's own rating is the verdict.
ALTER TABLE albums ADD COLUMN coach TEXT;
-- The coach's working files (mood lists, blocked artists, taste profile, sync point), as text.
CREATE TABLE IF NOT EXISTS coach_files (
  name TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
