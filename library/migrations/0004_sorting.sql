-- Simplified values for sorting: umlauts in the right place, authors by last name, shelf R2 before R14.
ALTER TABLE items ADD COLUMN sortTitle TEXT NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN sortAuthor TEXT NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN sortPlace TEXT NOT NULL DEFAULT '';
