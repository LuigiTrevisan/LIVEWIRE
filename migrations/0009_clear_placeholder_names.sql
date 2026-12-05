-- The first seed gave ticketed shows a placeholder tour name. It only repeated the band name, so clear it.
UPDATE events SET event_name = NULL WHERE event_name LIKE '% — details to confirm';
