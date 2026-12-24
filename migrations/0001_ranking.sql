-- Smaller is better. Glide distances use negative centimetres.
CREATE TABLE IF NOT EXISTS best_scores (
  event TEXT NOT NULL,
  pilot TEXT NOT NULL,
  score INTEGER NOT NULL,
  recorded INTEGER NOT NULL,
  PRIMARY KEY (event, pilot)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS podium ON best_scores(event, score, recorded, pilot);
