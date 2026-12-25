import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';
import { sayGoodbye } from './goodbye';
import type { StoredBall } from './ringBuffer';

const MOST_UNSENT_BYTES = 1024 * 1024;
const RESTARTING = 1012;

export interface Client {
  socket: WebSocket;
  /** True while the client is catching up. New balls then go to `waiting`, not to the socket. */
  replaying: boolean;
  waiting: StoredBall[];
  /** False from a ping until its answer. */
  alive: boolean;
}

export interface Hub {
  /** From this moment on, no new ball can pass this client by. */
  add(socket: WebSocket): Client;
  sendBall(ball: StoredBall): void;
  /** For everything that is not a ball. It has no place in the order, so nobody waits for it. */
  sendNews(text: string): void;
  /** The latest votes, for everybody who joins between two changes. */
  latestSplit: string | null;
  /** The latest summary of an innings, for everybody who comes after its end. */
  latestSummary: string | null;
  size(): number;
  /**
   * Tells everybody to reconnect, spread over `spreadMs` so they do not all return at once.
   * Returns how many did not answer.
   */
  close(spreadMs: number): Promise<number>;
}

/** All the clients connected to this server. */
export function createHub({ pingEveryMs = 25_000 } = {}): Hub {
  const clients = new Set<Client>();

  // A phone that lost its network never says goodbye. It just stops answering.
  const pings = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) client.socket.terminate();
      client.alive = false;
      client.socket.ping();
    }
  }, pingEveryMs);

  return {
    latestSplit: null,
    latestSummary: null,

    add(socket) {
      const client: Client = { socket, replaying: true, waiting: [], alive: true };
      clients.add(client);
      socket.on('pong', () => (client.alive = true));
      socket.on('close', () => clients.delete(client));
      return client;
    },

    sendBall(ball) {
      for (const client of clients) {
        if (client.replaying) client.waiting.push(ball);
        // Too far behind to be live. It can reconnect and catch up, and the memory is freed.
        else if (client.socket.bufferedAmount > MOST_UNSENT_BYTES) client.socket.terminate();
        else client.socket.send(ball.text);
      }
    },

    sendNews(text) {
      for (const { socket } of clients) socket.send(text);
    },

    size: () => clients.size,

    async close(spreadMs) {
      clearInterval(pings);
      const pause = spreadMs / Math.max(1, clients.size);
      for (const { socket } of clients) {
        sayGoodbye(socket, RESTARTING, 'The server is restarting');
        await sleep(pause);
      }
      // Give the last ones a moment to answer, and do not wait for those who never will.
      for (let i = 0; i < 20 && clients.size > 0; i++) await sleep(50);
      const silent = clients.size;
      for (const { socket } of clients) socket.terminate();
      return silent;
    },
  };
}
