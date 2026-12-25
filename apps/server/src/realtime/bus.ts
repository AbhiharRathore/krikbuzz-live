import { setTimeout as sleep } from 'node:timers/promises';
import type {
  Ball,
  ChatNews,
  Commentary,
  CrowdSplit,
  InningsSummary,
  OverScored,
  PredictionWindow,
} from '@krikbuzz/shared/types';
import pg from 'pg';

/** A chat message, a summary, or what happens in the transaction of a ball. */
export type BusMessage =
  Ball | ChatNews | Commentary | CrowdSplit | InningsSummary | OverScored | PredictionWindow;

/** Carries every new ball and chat message to all servers, whichever of them stored it. */
export interface Bus {
  /** Part of the transaction that stores it: it is announced if, and only if, it is stored. */
  publish(client: pg.ClientBase, message: BusMessage): Promise<void>;
  /** Messages of one transaction arrive in the order they were published. */
  subscribe(listener: (message: BusMessage) => void): void;
  stop(): Promise<void>;
}

const CHANNEL = 'krikbuzz';
const FIRST_RETRY_MS = 500;
const LONGEST_RETRY_MS = 10_000;

/** Uses Postgres LISTEN/NOTIFY. Listening needs a connection of its own, outside the pool. */
export function createPgBus(databaseUrl: string): Bus {
  const listeners: ((message: BusMessage) => void)[] = [];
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
      const message = JSON.parse(payload!) as BusMessage;
      for (const listener of listeners) listener(message);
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
    async publish(client, message) {
      await client.query('SELECT pg_notify($1, $2)', [CHANNEL, JSON.stringify(message)]);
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
