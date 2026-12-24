import { setTimeout as sleep } from 'node:timers/promises';
import type { Ball } from '@krikbuzz/shared/types';
import type pg from 'pg';
import { latestSeqOf, listBalls } from '../matches/repo';
import type { Bus } from './bus';
import { RingBuffer, type StoredBall } from './ringBuffer';

export interface Feed {
  ring: RingBuffer;
  stop(): Promise<void>;
}

/**
 * Keeps this server's ring buffer up to date, and calls `onBall` for every new ball, once and in
 * order. The bus is fast but can lose a ball. So a watchdog also compares with the database, and
 * a lost ball becomes a short delay instead of a missing ball.
 */
export async function startFeed(
  pool: pg.Pool,
  bus: Bus,
  matchId: string,
  onBall: (ball: StoredBall) => void,
  checkEveryMs = 1000,
): Promise<Feed> {
  const ring = new RingBuffer();
  const stopping = new AbortController();

  function accept(ball: Ball): void {
    if (ball.seq > ring.latestSeq) onBall(ring.add(ball));
  }
  async function loadMissing(): Promise<void> {
    for (const ball of await listBalls(pool, matchId, ring.latestSeq)) accept(ball);
  }
  function logFailure(err: unknown): void {
    console.error('Feed failed:', err instanceof Error ? err.message : err);
  }

  for (const ball of await listBalls(pool, matchId, 0)) ring.add(ball);
  // A ball bowled between these two steps is not lost: the next ball or the watchdog finds it.
  bus.subscribe((message) => {
    // If its ball is not here yet, it will come from the database, together with its commentary.
    if (message.type === 'commentary') ring.comment(message);
    if (message.type !== 'ball') return;
    if (message.seq > ring.latestSeq + 1) loadMissing().catch(logFailure);
    else accept(message);
  });

  async function watch(): Promise<void> {
    while (!stopping.signal.aborted) {
      await sleep(checkEveryMs, undefined, { signal: stopping.signal }).catch(() => {});
      try {
        if ((await latestSeqOf(pool, matchId)) > ring.latestSeq) await loadMissing();
      } catch (err) {
        logFailure(err);
      }
    }
  }
  const finished = watch();

  return {
    ring,
    stop() {
      stopping.abort();
      return finished;
    },
  };
}
