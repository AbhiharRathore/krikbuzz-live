-- Only adds things: during a deploy the previous version still runs against this database.

ALTER TABLE matches
  -- Innings and over of the latest ball, written together with that ball. -1 = none bowled.
  ADD COLUMN cur_innings  SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN cur_over     SMALLINT NOT NULL DEFAULT -1,
  ADD COLUMN interval_ms  INT NOT NULL DEFAULT 2000,
  -- The match clock lives in the database, so every server agrees on when to bowl.
  ADD COLUMN next_ball_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE over_rolls (                      -- "the crowd rolls the dice", decision 6
  match_id    TEXT NOT NULL,
  cycle       INT NOT NULL,
  innings     SMALLINT NOT NULL,
  over        SMALLINT NOT NULL,
  seed        TEXT NOT NULL,                   -- secret until the over ends
  commit      TEXT NOT NULL,                   -- sha256(seed), public from the start of the cycle
  counts      TEXT NULL,                       -- votes per bucket, such as '12-30-7', frozen at the lock
  revealed_at TIMESTAMPTZ NULL,
  PRIMARY KEY (match_id, cycle, innings, over)
);

CREATE TABLE push_subscriptions (
  endpoint     TEXT PRIMARY KEY,
  keys         JSONB NOT NULL,
  match_id     TEXT NOT NULL,
  cycle        INT NOT NULL,                   -- valid for this cycle only
  last_sent_at TIMESTAMPTZ NULL
);

CREATE TABLE rate_events (                     -- shared by all servers, so limits survive a deploy
  user_id BIGINT NOT NULL,
  kind    TEXT NOT NULL,                       -- 'chat' | 'ask'
  at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX rate_events_idx ON rate_events (user_id, kind, at);

CREATE TABLE llm_usage (                       -- hourly budget, shared by all servers
  hour    TIMESTAMPTZ NOT NULL,
  purpose TEXT NOT NULL,
  calls   INT NOT NULL DEFAULT 0,
  PRIMARY KEY (hour, purpose)
);
