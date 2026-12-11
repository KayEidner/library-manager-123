-- Field names match the JSON export of the old app.
CREATE TABLE items (
  id             TEXT PRIMARY KEY,
  barcode        TEXT NOT NULL DEFAULT '',
  category       TEXT NOT NULL DEFAULT 'Buch',
  externalCode   TEXT NOT NULL DEFAULT '',
  title          TEXT NOT NULL DEFAULT '',
  subtitle       TEXT NOT NULL DEFAULT '',
  author         TEXT NOT NULL DEFAULT '',
  publisher      TEXT NOT NULL DEFAULT '',
  year           TEXT NOT NULL DEFAULT '',
  edition        TEXT NOT NULL DEFAULT '',
  tags           TEXT NOT NULL DEFAULT '',
  genre          TEXT NOT NULL DEFAULT '',
  pages          TEXT NOT NULL DEFAULT '',
  language       TEXT NOT NULL DEFAULT '',
  description    TEXT NOT NULL DEFAULT '',
  location       TEXT NOT NULL DEFAULT '',
  shelf          TEXT NOT NULL DEFAULT '',
  format         TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'Vorhanden',
  loanedTo       TEXT NOT NULL DEFAULT '',
  loanedDate     TEXT NOT NULL DEFAULT '',
  condition      TEXT NOT NULL DEFAULT '',
  estimatedValue TEXT NOT NULL DEFAULT '',
  rating         TEXT NOT NULL DEFAULT '',
  notes          TEXT NOT NULL DEFAULT '',
  date           TEXT NOT NULL DEFAULT '',
  -- Normalised codes, so a scan finds the entry however the code was typed.
  barcodeKey     TEXT NOT NULL DEFAULT '',
  codeKey        TEXT NOT NULL DEFAULT '',
  photoKey       TEXT NOT NULL DEFAULT '',  -- photo in our own storage
  photoUrl       TEXT NOT NULL DEFAULT '',  -- web link, if it could not be copied
  version        INTEGER NOT NULL DEFAULT 1,
  createdAt      TEXT NOT NULL,
  updatedAt      TEXT NOT NULL,
  updatedBy      TEXT NOT NULL,
  deletedAt      TEXT
);
CREATE INDEX items_barcode ON items(barcodeKey);
CREATE INDEX items_code ON items(codeKey);
CREATE INDEX items_shelf ON items(shelf);
CREATE INDEX items_location ON items(location);
CREATE INDEX items_updated ON items(updatedAt);

-- The previous state of an entry, kept on every change.
CREATE TABLE history (
  id        INTEGER PRIMARY KEY,
  itemId    TEXT NOT NULL REFERENCES items(id),
  version   INTEGER NOT NULL,
  data      TEXT NOT NULL,
  changedAt TEXT NOT NULL,
  changedBy TEXT NOT NULL
);
CREATE INDEX history_item ON history(itemId, version);
