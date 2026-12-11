-- Room > shelf or box > compartment. The room belongs to the shelf, so moving a shelf is one change.
CREATE TABLE places (
  code TEXT PRIMARY KEY, -- the shelf or box as in items.location, in capitals
  room TEXT NOT NULL
);
-- Only used for things that are in no shelf, or in one whose room is unknown.
ALTER TABLE items ADD COLUMN room TEXT NOT NULL DEFAULT '';
CREATE VIEW shown AS
  SELECT items.*, COALESCE(places.room, items.room) AS placeRoom
  FROM items LEFT JOIN places ON places.code = upper(items.location);
