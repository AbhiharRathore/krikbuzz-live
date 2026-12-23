-- Only adds things: during a deploy the previous version still runs against this database.

-- Scoring an over and counting its votes read all predictions for one over. Without this index
-- they would read every prediction ever made, while the match waits.
CREATE INDEX predictions_over_idx ON predictions (match_id, cycle, innings, over);
