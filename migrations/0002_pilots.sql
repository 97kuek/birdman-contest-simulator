-- Separate public names from previously anonymous submissions.
CREATE TABLE IF NOT EXISTS pilot_profiles (
  pilot TEXT PRIMARY KEY,
  nickname TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS published_events (
  pilot TEXT NOT NULL,
  event TEXT NOT NULL,
  PRIMARY KEY (pilot, event)
) WITHOUT ROWID;
