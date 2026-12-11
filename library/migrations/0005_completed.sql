-- Games: "1" if played through, otherwise empty.
ALTER TABLE items ADD COLUMN completed TEXT NOT NULL DEFAULT '';
