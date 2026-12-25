import { setTimeout as sleep } from 'node:timers/promises';
import { isInningsOver } from '@krikbuzz/shared/scoring';
import type { Ball } from '@krikbuzz/shared/types';
import type pg from 'pg';
import { type Commentator, lineFor } from '../ai/commentary';
import { createPool, withTransaction } from '../db/pool';
import { deleteOldBalls, lockDueMatch, msUntilNextBall, saveBall } from '../matches/repo';
import { announceOpenOver, finishOver } from '../predictions/overs';
import { voidOldPredictions } from '../predictions/repo';
import type { Bus } from '../realtime/bus';
import {
  continueMatch,
  type MatchState,
  newMatch,
  nextDelivery,
  overOf,
  toDeliveries,
} from './engine';
import { createRolls, rollWithVotes } from './rolls';

const LONGEST_SLEEP_MS = 500; // so a change of speed is noticed quickly
const RETRY_AFTER_ERROR_MS = 1000;

/**
 * Bowls and stores the next ball if it is due. Every server calls this, and the lock on the
 * match row lets one of them through. Returns null if there was nothing to do.
 */
export async function tick(
  pool: pg.Pool,
  bus: Bus,
  matchId: string,
  commentator?: Commentator,
): Promise<Ball | null> {
  return withTransaction(pool, (client) => bowlIfDue(client, bus, matchId, commentator));
}

/** The same, as a part of the caller's transaction. */
export async function bowlIfDue(
  client: pg.ClientBase,
  bus: Bus,
  matchId: string,
  commentator?: Commentator,
): Promise<Ball | null> {
  const match = await lockDueMatch(client, matchId);
  if (!match) return null;
  // Without a state this is the very first ball, or an older version saved the match in a
  // format we cannot continue. Then a new match starts.
  const saved = match.state ?? newMatch(match.lastSeq === 0 ? match.cycle : match.cycle + 1);
  const start = saved.planned.length === 0 ? await startOver(client, matchId, saved) : null;
  const next = nextDelivery(start?.state ?? saved);
  const seq = match.lastSeq + 1;
  const line = lineFor(seq, next.ball, commentator);
  const ball = await saveBall(client, matchId, seq, next.ball, next.state, line);
  await bus.publish(client, ball);
  await bus.publish(client, { type: 'commentary', ballSeq: seq, ...line });
  if (start) {
    commentator?.startOver(seq, next.state);
    const { cycle, innings, over } = ball;
    const split = { cycle, innings, over, counts: start.counts, locked: true };
    await bus.publish(client, { type: 'crowd_split', ...split });
  }
  if (next.state.planned.length === 0) await finishOver(client, bus, matchId, ball);
  // An innings that ends early also takes away the over that was open until now.
  if (start || isInningsOver(ball.score)) await announceOpenOver(client, bus, matchId, ball);
  return ball;
}

/** Locks the votes and rolls the next over. This may also start the next innings or match. */
async function startOver(
  client: pg.ClientBase,
  matchId: string,
  saved: MatchState,
): Promise<{ state: MatchState; counts: string }> {
  const state = continueMatch(saved);
  const { innings, legalBalls } = state.innings;
  if (innings === 1 && legalBalls === 0) {
    await createRolls(client, matchId, state.cycle);
    await deleteOldBalls(client, matchId);
    await voidOldPredictions(client, matchId, state.cycle);
  }
  const over = { cycle: state.cycle, innings, over: overOf(state.innings) };
  const { outcomes, counts } = await rollWithVotes(client, matchId, over);
  return { state: { ...state, planned: toDeliveries(state, outcomes) }, counts };
}

/** What happens after a ball, only on the server that has bowled it. It never throws. */
export type AfterBall = (ball: Ball) => Promise<unknown>;

export interface Ticker {
  /** Resolves once a ball that is being stored has finished. */
  stop(): Promise<void>;
}

/**
 * Bowls every ball when it is due, until stopped. An error is logged and tried again. It has its
 * own database connection, so the ball never queues behind a rush of visitors.
 */
export function startTicker(
  databaseUrl: string,
  bus: Bus,
  matchId: string,
  commentator?: Commentator,
  afterBall?: AfterBall,
): Ticker {
  const pool = createPool(databaseUrl, 1);
  let running = true;
  async function run(): Promise<void> {
    while (running) {
      try {
        const wait = await msUntilNextBall(pool, matchId);
        if (wait > 0) await sleep(Math.min(wait, LONGEST_SLEEP_MS));
        else {
          const ball = await tick(pool, bus, matchId, commentator);
          if (ball) void afterBall?.(ball); // the next ball does not wait for it
        }
      } catch (err) {
        // Only the message: the details of a database error can contain secret seeds.
        console.error('Ticker failed:', err instanceof Error ? err.message : err);
        await sleep(RETRY_AFTER_ERROR_MS);
      }
    }
  }
  const finished = run().then(() => pool.end());
  return {
    stop() {
      running = false;
      return finished;
    },
  };
}
