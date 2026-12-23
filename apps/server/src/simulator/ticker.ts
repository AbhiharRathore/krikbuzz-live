import { setTimeout as sleep } from 'node:timers/promises';
import type { Ball } from '@krikbuzz/shared/types';
import type pg from 'pg';
import { withTransaction } from '../db/pool';
import { deleteOldBalls, lockDueMatch, msUntilNextBall, saveBall } from '../matches/repo';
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
import { createRolls, revealRoll, rollWithVotes } from './rolls';

const LONGEST_SLEEP_MS = 500; // so a change of speed is noticed quickly
const RETRY_AFTER_ERROR_MS = 1000;

/**
 * Bowls and stores the next ball if it is due. Every server calls this, and the lock on the
 * match row lets one of them through. Returns null if there was nothing to do.
 */
export async function tick(pool: pg.Pool, bus: Bus, matchId: string): Promise<Ball | null> {
  return withTransaction(pool, (client) => bowlIfDue(client, bus, matchId));
}

/** The same, as a part of the caller's transaction. */
export async function bowlIfDue(
  client: pg.ClientBase,
  bus: Bus,
  matchId: string,
): Promise<Ball | null> {
  const match = await lockDueMatch(client, matchId);
  if (!match) return null;
  // Without a state this is the very first ball, or an older version saved the match in a
  // format we cannot continue. Then a new match starts.
  const saved = match.state ?? newMatch(match.lastSeq === 0 ? match.cycle : match.cycle + 1);
  const ready = saved.planned.length > 0 ? saved : await planNextOver(client, matchId, saved);
  const next = nextDelivery(ready);
  if (next.state.planned.length === 0) await revealRoll(client, matchId, next.ball);
  const ball = await saveBall(client, matchId, match.lastSeq + 1, next.ball, next.state);
  await bus.publish(client, ball);
  return ball;
}

async function planNextOver(
  client: pg.ClientBase,
  matchId: string,
  saved: MatchState,
): Promise<MatchState> {
  const state = continueMatch(saved);
  const { innings, legalBalls } = state.innings;
  if (innings === 1 && legalBalls === 0) {
    await createRolls(client, matchId, state.cycle);
    await deleteOldBalls(client, matchId);
    await voidOldPredictions(client, matchId, state.cycle);
  }
  const over = { cycle: state.cycle, innings, over: overOf(state.innings) };
  return { ...state, planned: toDeliveries(state, await rollWithVotes(client, matchId, over)) };
}

export interface Ticker {
  /** Resolves once a ball that is being stored has finished. */
  stop(): Promise<void>;
}

/** Bowls every ball when it is due, until stopped. An error is logged and tried again. */
export function startTicker(pool: pg.Pool, bus: Bus, matchId: string): Ticker {
  let running = true;
  async function run(): Promise<void> {
    while (running) {
      try {
        const wait = await msUntilNextBall(pool, matchId);
        if (wait > 0) await sleep(Math.min(wait, LONGEST_SLEEP_MS));
        else await tick(pool, bus, matchId);
      } catch (err) {
        // Only the message: the details of a database error can contain secret seeds.
        console.error('Ticker failed:', err instanceof Error ? err.message : err);
        await sleep(RETRY_AFTER_ERROR_MS);
      }
    }
  }
  const finished = run();
  return {
    stop() {
      running = false;
      return finished;
    },
  };
}
