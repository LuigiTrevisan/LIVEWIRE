-- 0023: a band's MusicBrainz id and its details from there (genres, members, years, photo), as JSON.
ALTER TABLE artists ADD COLUMN mbid TEXT;
ALTER TABLE artists ADD COLUMN profile TEXT;
