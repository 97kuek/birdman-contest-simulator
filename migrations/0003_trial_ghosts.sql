-- Only opted-in personal bests have a trace. Never expose a pilot's cookie.
CREATE TABLE IF NOT EXISTS trial_ghosts (
  event TEXT NOT NULL,
  pilot TEXT NOT NULL,
  score INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,
  trace TEXT NOT NULL,
  PRIMARY KEY (event,pilot)
) WITHOUT ROWID;
