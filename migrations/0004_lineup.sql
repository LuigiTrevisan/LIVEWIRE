-- 0004: lineup column for shows with multiple artists (festivals, tours, opening acts).
-- JSON array of artist names. Primary artist stays in artist_id.
-- Safe for an already-populated database: additive column, nullable.
ALTER TABLE events ADD COLUMN lineup TEXT;
