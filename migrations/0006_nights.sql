-- 0006: nights. Every band on a night keeps its own show record; records that share a
-- night_id are one night, and `role` says what the band was (headliner, cohead, opener, act).
-- Additive and nullable, safe for a populated database. Existing records are given a
-- night_id and a role by the Worker the first time it runs (it also turns the old text
-- `lineup` into one record per band), so apply this migration BEFORE deploying the Worker.
ALTER TABLE events ADD COLUMN night_id TEXT;
ALTER TABLE events ADD COLUMN role TEXT CHECK(role IS NULL OR role IN ('headliner','cohead','opener','act'));
CREATE INDEX IF NOT EXISTS idx_events_night ON events(night_id);
