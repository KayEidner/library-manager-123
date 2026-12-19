-- How many copies of the same thing there are. Empty means one.
DROP VIEW shown;
ALTER TABLE items ADD COLUMN copies TEXT NOT NULL DEFAULT '';
CREATE VIEW shown AS
  SELECT items.*, COALESCE(places.room, items.room) AS placeRoom
  FROM items LEFT JOIN places ON places.code = upper(items.location);
