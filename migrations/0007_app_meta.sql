-- 0007: small key/value table for housekeeping flags.
--  seeded        - the demo bands were inserted once; never insert them again
--  nights_lock   - held briefly while records are migrated to nights
CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- A database that already has bands has been seeded (or filled by hand).
INSERT OR IGNORE INTO app_meta(key, value) SELECT 'seeded', '1' WHERE EXISTS (SELECT 1 FROM artists);
