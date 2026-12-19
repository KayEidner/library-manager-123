-- Changes to many entries at once. Each belongs together under one id, so it can be undone as a whole.
CREATE TABLE bulk (
  id        TEXT PRIMARY KEY,
  label     TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  createdBy TEXT NOT NULL
);
ALTER TABLE history ADD COLUMN batch TEXT NOT NULL DEFAULT '';
CREATE INDEX history_batch ON history(batch) WHERE batch <> '';
