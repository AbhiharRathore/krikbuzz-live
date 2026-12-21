CREATE TABLE users (
  id            BIGSERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,          -- stored lower-cased
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan','admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE matches (
  id         TEXT PRIMARY KEY,                 -- 'demo'
  title      TEXT NOT NULL,
  team_a     TEXT NOT NULL,
  team_b     TEXT NOT NULL,
  cycle      INT  NOT NULL DEFAULT 1,          -- increments every time the demo match loops
  last_seq   BIGINT NOT NULL DEFAULT 0,        -- seq allocator; NEVER reset
  state      JSONB NOT NULL DEFAULT '{}',      -- engine state snapshot, so a restart resumes mid-over
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE balls (
  match_id     TEXT NOT NULL REFERENCES matches(id),
  seq          BIGINT NOT NULL,
  cycle        INT NOT NULL,
  innings      SMALLINT NOT NULL,              -- 1 | 2
  over         SMALLINT NOT NULL,              -- 0-based over index
  ball_in_over SMALLINT NOT NULL,              -- legal balls in this over after this delivery (0..6)
  batter       TEXT NOT NULL,
  non_striker  TEXT NOT NULL,
  bowler       TEXT NOT NULL,
  runs_bat     SMALLINT NOT NULL DEFAULT 0,
  extra_type   TEXT NULL CHECK (extra_type IN ('wide','noball','bye','legbye')),
  extra_runs   SMALLINT NOT NULL DEFAULT 0,
  is_legal     BOOLEAN NOT NULL,
  free_hit     BOOLEAN NOT NULL DEFAULT false,
  wicket       JSONB NULL,                     -- {kind, playerOut, fielder?}
  score        JSONB NOT NULL,                 -- scoreboard snapshot AFTER this ball
  commentary   TEXT NULL,
  commentary_source TEXT NULL CHECK (commentary_source IN ('ai','template')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq)
);
CREATE INDEX balls_over_idx ON balls (match_id, cycle, innings, over);

CREATE TABLE predictions (
  id          BIGSERIAL PRIMARY KEY,
  match_id    TEXT NOT NULL REFERENCES matches(id),
  user_id     BIGINT NOT NULL REFERENCES users(id),
  cycle       INT NOT NULL,                    -- hidden from the API; set by the server
  innings     SMALLINT NOT NULL,
  over        SMALLINT NOT NULL,
  bucket      TEXT NOT NULL CHECK (bucket IN ('0-5','6-10','11+')),
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','scored','void')),
  actual_runs SMALLINT NULL,
  points      SMALLINT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (match_id, user_id, cycle, innings, over)   -- "one prediction per fan per over", enforced by the DB
);

CREATE TABLE chat_messages (
  id         BIGSERIAL PRIMARY KEY,
  match_id   TEXT NOT NULL REFERENCES matches(id),
  user_id    BIGINT NOT NULL REFERENCES users(id),
  text       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX chat_match_idx ON chat_messages (match_id, id DESC);

CREATE TABLE innings_summaries (
  match_id TEXT NOT NULL, cycle INT NOT NULL, innings SMALLINT NOT NULL,
  summary  JSONB NOT NULL,                     -- {text, highlights:[3], source}
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, cycle, innings)
);
