-- 0017: album covers are served from their own address instead of riding along with every page load.
-- cover_v changes whenever the picture does, so the browser can keep each one for good.
ALTER TABLE albums ADD COLUMN cover_v INTEGER NOT NULL DEFAULT 0;
UPDATE albums SET cover_v = 1 WHERE cover_data IS NOT NULL AND cover_data <> '';
