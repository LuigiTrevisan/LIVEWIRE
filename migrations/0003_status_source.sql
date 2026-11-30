-- 0003: track whether an artist status was set manually or derived from concerts.
-- Lets status reconciliation avoid silently downgrading manually managed statuses
-- while still fixing contradictions when derived evidence disappears.
-- Safe for an already-populated database: additive column with a default.
ALTER TABLE artists ADD COLUMN status_source TEXT NOT NULL DEFAULT 'derived' CHECK(status_source IN ('manual','derived'));
