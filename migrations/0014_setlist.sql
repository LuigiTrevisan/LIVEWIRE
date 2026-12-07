-- 0014: the setlist of a show, kept as JSON text: [{"name":null,"songs":["..."]},{"name":"Encore","songs":["..."]}].
-- Additive and nullable, safe for a populated database. Apply it BEFORE deploying the Worker.
ALTER TABLE events ADD COLUMN setlist TEXT;
