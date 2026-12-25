import { deriveScoreboard } from '@krikbuzz/shared/scoring';
import type { Ball, Scoreboard } from '@krikbuzz/shared/types';
import type pg from 'pg';
import type { Line } from '../ai/commentary';
import type { MatchState, SimulatedBall } from '../simulator/engine';
import type { Position } from './openOver';
import { winChanceAfter } from './winChance';

/** How many balls are kept and sent, about 67 minutes. */
export const HISTORY_BALLS = 2000;

const NORMAL_INTERVAL_MS = 2000;

export interface LockedMatch {
  lastSeq: number;
  cycle: number;
  /** Null before the first ball, or if an older version of the server saved it. */
  state: MatchState | null;
}

/** 0 or less when the next ball is due. Uses the database's clock, which all servers share. */
export async function msUntilNextBall(pool: pg.Pool, matchId: string): Promise<number> {
  const { rows } = await pool.query<{ ms: number }>(
    `SELECT ceil(extract(epoch FROM next_ball_at - clock_timestamp()) * 1000)::int AS ms
     FROM matches WHERE id = $1`,
    [matchId],
  );
  if (!rows[0]) throw new Error(`There is no match "${matchId}"`);
  return rows[0].ms;
}

/**
 * Locks the match row until the transaction ends, so only one ball at a time can be bowled, and
 * predictions can take the same lock (decision 5). Null if the next ball is not due.
 */
export async function lockDueMatch(
  client: pg.ClientBase,
  matchId: string,
): Promise<LockedMatch | null> {
  const { rows } = await client.query<Omit<LockedMatch, 'state'> & { state: object }>(
    `SELECT last_seq AS "lastSeq", cycle, state FROM matches
     WHERE id = $1 AND next_ball_at <= now() FOR UPDATE`,
    [matchId],
  );
  const row = rows[0];
  return row ? { ...row, state: parseState(row.state) } : null;
}

/**
 * Where the match stands after its latest ball, undefined before the first one. This also locks
 * the match row, so no ball can be bowled until the transaction ends.
 */
export async function lockPosition(
  client: pg.ClientBase,
  matchId: string,
): Promise<Position | undefined> {
  const { rows } = await client.query<Omit<Position, 'score'> & { state: object }>(
    `SELECT cycle, cur_innings AS innings, cur_over AS over, state FROM matches
     WHERE id = $1 FOR UPDATE`,
    [matchId],
  );
  const { state, ...over } = rows[0]!;
  const innings = parseState(state)?.innings;
  return innings && { ...over, score: deriveScoreboard(innings) };
}

/** A new match row has the state '{}', and older versions had no `planned`. */
function parseState(state: object): MatchState | null {
  return 'planned' in state ? (state as MatchState) : null;
}

/**
 * Stores the ball with its commentary, saves the match after it, and sets the time of the next
 * ball. The ball that is returned has no commentary: that follows in a message of its own.
 */
export async function saveBall(
  client: pg.ClientBase,
  matchId: string,
  seq: number,
  ball: SimulatedBall,
  state: MatchState,
  line: Line,
): Promise<Ball> {
  // This server's clock, not the database's now(): it becomes serverTs, which clients compare
  // with other times from this server.
  const createdAt = new Date();
  // Normally the clock moves by exactly one interval, so a late ball does not delay the next.
  // After a long stop it starts again from now, so there is no burst of balls to catch up.
  await client.query(
    `UPDATE matches SET last_seq = $2, cycle = $3, cur_innings = $4, cur_over = $5, state = $6,
       interval_ms = CASE WHEN speed_until <= now() THEN $7 ELSE interval_ms END,
       next_ball_at = interval_ms * interval '1 ms' +
         CASE WHEN next_ball_at < now() - interval_ms * interval '1 ms' THEN now()
              ELSE next_ball_at END
     WHERE id = $1`,
    [matchId, seq, ball.cycle, ball.innings, ball.over, state, NORMAL_INTERVAL_MS],
  );
  await client.query(
    `INSERT INTO balls (match_id, seq, cycle, innings, over, ball_in_over, batter, non_striker,
       bowler, runs_bat, extra_type, extra_runs, is_legal, free_hit, wicket, score, created_at,
       commentary, commentary_source)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
    [
      matchId,
      seq,
      ball.cycle,
      ball.innings,
      ball.over,
      ball.ballInOver,
      ball.batter,
      ball.nonStriker,
      ball.bowler,
      ball.runsBat,
      ball.extraType,
      ball.extraRuns,
      ball.isLegal,
      ball.freeHit,
      ball.wicket,
      ball.score,
      createdAt,
      line.text,
      line.source,
    ],
  );
  return {
    type: 'ball',
    seq,
    matchId,
    ...ball,
    winChance: winChanceAfter(ball),
    commentary: null,
    commentarySource: null,
    serverTs: createdAt.getTime(),
  };
}

export interface Match {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  cycle: number;
  latestSeq: number;
  /** The over of the latest ball. */
  currentOver: number;
  state: MatchState | null;
  /** The score after the latest ball of the first innings. */
  firstInnings: Scoreboard | null;
}

export async function listMatches(pool: pg.Pool): Promise<Match[]> {
  const { rows } = await pool.query<Match & { state: object }>(
    `SELECT id, title, team_a AS "teamA", team_b AS "teamB", cycle, last_seq AS "latestSeq",
       cur_over AS "currentOver", state,
       (SELECT score FROM balls b WHERE b.match_id = m.id AND b.cycle = m.cycle AND b.innings = 1
        ORDER BY seq DESC LIMIT 1) AS "firstInnings"
     FROM matches m ORDER BY created_at, id`,
  );
  return rows.map((row) => ({ ...row, state: parseState(row.state) }));
}

export async function matchExists(pool: pg.Pool, matchId: string): Promise<boolean> {
  const { rowCount } = await pool.query('SELECT 1 FROM matches WHERE id = $1', [matchId]);
  return rowCount === 1;
}

export async function latestSeqOf(pool: pg.Pool, matchId: string): Promise<number> {
  const { rows } = await pool.query<{ last_seq: number }>(
    'SELECT last_seq FROM matches WHERE id = $1',
    [matchId],
  );
  return rows[0]?.last_seq ?? 0;
}

type StoredRow = Omit<Ball, 'type' | 'winChance' | 'serverTs'> & { createdAt: Date };

/** Balls after `since`, oldest first, but only from the newest HISTORY_BALLS (decision 11). */
export async function listBalls(pool: pg.Pool, matchId: string, since: number): Promise<Ball[]> {
  const { rows } = await pool.query<StoredRow>(
    `SELECT seq, match_id AS "matchId", cycle, innings, over, ball_in_over AS "ballInOver",
       batter, non_striker AS "nonStriker", bowler, runs_bat AS "runsBat",
       extra_type AS "extraType", extra_runs AS "extraRuns", is_legal AS "isLegal",
       free_hit AS "freeHit", wicket, score, commentary, commentary_source AS "commentarySource",
       created_at AS "createdAt"
     FROM balls
     WHERE match_id = $1 AND seq > $2
       AND seq > (SELECT last_seq - $3::int FROM matches WHERE id = $1)
     ORDER BY seq`,
    [matchId, since, HISTORY_BALLS],
  );
  return rows.map(({ createdAt, ...ball }) => ({
    type: 'ball',
    ...ball,
    winChance: winChanceAfter(ball),
    serverTs: createdAt.getTime(),
  }));
}

/** Without this, the match would add about 43,000 balls a day to the database. */
export async function deleteOldBalls(client: pg.ClientBase, matchId: string): Promise<void> {
  await client.query(
    `DELETE FROM balls
     WHERE match_id = $1 AND seq <= (SELECT last_seq - $2::int FROM matches WHERE id = $1)`,
    [matchId, HISTORY_BALLS],
  );
}
