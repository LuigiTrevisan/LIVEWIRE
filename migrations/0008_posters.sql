-- 0008: posters. An attachment can be a poster or banner shown in the collection.
-- Posters keep the original in R2 plus a small thumbnail (thumb_key) for the grid.
ALTER TABLE attachments ADD COLUMN kind TEXT NOT NULL DEFAULT 'file' CHECK(kind IN ('file','poster'));
ALTER TABLE attachments ADD COLUMN width INTEGER;
ALTER TABLE attachments ADD COLUMN height INTEGER;
ALTER TABLE attachments ADD COLUMN thumb_key TEXT;
