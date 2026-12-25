-- The album sheet looks an album up by its artist.
CREATE INDEX rym_items_artist ON rym_items(lower(artist));
