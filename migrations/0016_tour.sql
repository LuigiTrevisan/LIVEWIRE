-- A tour belongs to a band, not to the night: on a shared night each band keeps its own.
ALTER TABLE events ADD COLUMN tour TEXT;
