-- Simplified text of each entry, so searches ignore upper case, accents and umlaut spelling.
ALTER TABLE items ADD COLUMN search TEXT NOT NULL DEFAULT '';
