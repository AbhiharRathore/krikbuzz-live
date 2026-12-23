-- Only adds things: during a deploy the previous version still runs against this database.

ALTER TABLE matches
  ADD COLUMN speed_until  TIMESTAMPTZ NULL,    -- when a changed interval_ms goes back to normal
  ADD COLUMN new_match_at TIMESTAMPTZ NULL,    -- when an admin last started a new match
  ADD COLUMN next_step_at TIMESTAMPTZ NULL;    -- the first free turn for an admin's step
