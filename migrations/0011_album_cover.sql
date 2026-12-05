-- 0011: a cover you add yourself (a small picture kept with the album), for CDs MusicBrainz has no art for.
ALTER TABLE albums ADD COLUMN cover_data TEXT;
