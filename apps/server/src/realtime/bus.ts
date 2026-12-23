import { setTimeout as sleep } from 'node:timers/promises';
import type { Ball } from '@krikbuzz/shared/types';
import pg from 'pg';

/** Carries every new ball to all servers, whichever of them bowled it. */
export interface Bus {
  /** Part of the transaction that stores the ball: it is announced if, and only if, it is stored. */
  publish(client: pg.ClientBase, ball: Ball): Promise<void>;
  subscribe(listener: (ball: Ball) => void): void;
  stop(): Promise<void>;
}

const CHANNEL = 'krikbuzz';
const FIRST_RETRY_MS = 500;
const LONGEST_RETRY_MS = 10_000;

/** Uses Postgres LISTEN/NOTIFY. Listening needs a connection of its own, outside the pool. */
export function createPgBus(databaseUrl: string): Bus {
  const listeners: ((ball: Ball) => void)[] = [];
  const stopping = new AbortController();
  let connection: pg.Client | undefined;

  /** Listens until the connection is lost. */
  async function listen(onReady: () => void): Promise<void> {
    connection = new pg.Client({
      connectionString: databaseUrl,
      connectionTimeoutMillis: 5000,
      keepAlive: true,
    });
    const lost = new Promise<void>((resolve) => connection!.once('end', resolve));
    connection.on('error', (err) => console.error('Bus connection lost:', err.message));
    connection.on('notification', ({ payload }) => {
      const ball = JSON.parse(payload!) as Ball;
      for (const listener of listeners) listener(ball);
    });
    await connection.connect();
    await connection.query(`LISTEN ${CHANNEL}`);
    onReady();
    await lost;
  }

  async function keepListening(): Promise<void> {
    let retryAfter = FIRST_RETRY_MS;
    while (!stopping.signal.aborted) {
      try {
        await listen(() => (retryAfter = FIRST_RETRY_MS));
      } catch (err) {
        console.error('Bus cannot connect:', err instanceof Error ? err.message : err);
      }
      await sleep(retryAfter, undefined, { signal: stopping.signal }).catch(() => {});
      retryAfter = Math.min(retryAfter * 2, LONGEST_RETRY_MS);
    }
  }
  const finished = keepListening();

  return {
    async publish(client, ball) {
      await client.query('SELECT pg_notify($1, $2)', [CHANNEL, JSON.stringify(ball)]);
    },
    subscribe(listener) {
      listeners.push(listener);
    },
    async stop() {
      stopping.abort();
      await connection?.end();
      await finished;
    },
  };
}
