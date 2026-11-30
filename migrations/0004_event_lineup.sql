-- 0004: persist the supporting lineup for each concert.
-- Additive migration: existing concert records remain untouched.
ALTER TABLE events ADD COLUMN lineup TEXT;
