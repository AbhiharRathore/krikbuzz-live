import { randomInt } from 'node:crypto';
import type pg from 'pg';
import { withTransaction } from '../db/pool';
import { insertBall, saveMatchState, takeNextSeq } from '../matches/repo';
import { newMatch, nextDelivery } from './engine';

/**
 * Bowls and stores one ball. The state is read from the database every time, never kept in
 * memory, so a restart simply continues with the next ball.
 */
export async function bowlNextBall(pool: pg.Pool, matchId: string): Promise<void> {
  await withTransaction(pool, async (client) => {
    const { seq, cycle, state } = await takeNextSeq(client, matchId);
    const next = nextDelivery(state ?? newMatch(cycle, randomInt(2 ** 32)));
    await insertBall(client, matchId, seq, next.ball);
    await saveMatchState(client, matchId, next.state);
  });
}

export interface Simulator {
  /** Resolves once a ball that is being stored has finished. */
  stop(): Promise<void>;
}

/** Bowls a ball now, and then one every `intervalMs`. */
export function startSimulator(pool: pg.Pool, matchId: string, intervalMs: number): Simulator {
  let current: Promise<void> | null = null;

  const tick = () => {
    if (current) return; // the previous ball is still being stored: skip this one
    current = bowlNextBall(pool, matchId)
      // Nothing was stored, so the next tick simply tries the same ball again.
      .catch((err: unknown) => console.error('Simulator tick failed:', err))
      .finally(() => {
        current = null;
      });
  };

  tick();
  const timer = setInterval(tick, intervalMs);
  return {
    async stop() {
      clearInterval(timer);
      await current;
    },
  };
}
