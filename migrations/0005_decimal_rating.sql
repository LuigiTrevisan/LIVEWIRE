-- 0005: allow decimal ratings (e.g. 8.5).
-- SQLite uses dynamic typing: an INTEGER-affinity column can store REAL values
-- whenever the value is not mathematically integral. The existing CHECK
-- constraint (rating BETWEEN 1 AND 10) already accepts decimal ratings.
-- Rebuilding events here would DROP the parent table and trigger ON DELETE
-- CASCADE on memories and attachments. No table rebuild is needed.
SELECT 1;
