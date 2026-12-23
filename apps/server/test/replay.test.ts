import { beforeEach, expect, it } from 'vitest';
import type WebSocket from 'ws';
import type { Client } from '../src/realtime/hub';
import { replay } from '../src/realtime/replay';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { fakeBall, range } from './balls';

// replay(client, ring, since) sends a client the balls it missed, and then makes it live.
// It starts with client.replaying = true, so the hub puts every new ball in client.waiting.

/** A socket that needs a moment to deliver each message, like a real one. */
class FakeSocket {
  readyState = 1; // open
  received: string[] = [];
  private unsent: { text: string; done?: (err?: Error) => void }[] = [];
  private delivering = false;
  mostUnsent = 0;
  /** Called after each delivered message. */
  onDelivered = () => {};

  send(text: string, done?: (err?: Error) => void) {
    if (this.readyState !== 1) return void setImmediate(() => done?.(new Error('not open')));
    this.unsent.push({ text, done });
    this.mostUnsent = Math.max(this.mostUnsent, this.unsent.length);
    this.deliverNext();
  }
  private deliverNext() {
    if (this.delivering || this.unsent.length === 0) return;
    this.delivering = true;
    setImmediate(() => {
      this.delivering = false;
      const message = this.unsent.shift();
      if (!message) return; // disconnected meanwhile
      this.received.push(message.text);
      message.done?.();
      this.onDelivered();
      this.deliverNext();
    });
  }
  get bufferedAmount() {
    return this.unsent.reduce((sum, { text }) => sum + text.length, 0);
  }
  /** The connection is lost: everything that was not delivered fails. */
  disconnect() {
    this.readyState = 3; // closed
    for (const { done } of this.unsent.splice(0)) done?.(new Error('connection lost'));
  }
}

let socket: FakeSocket;
let client: Client;
let ring: RingBuffer;

beforeEach(() => {
  socket = new FakeSocket();
  client = { socket: socket as unknown as WebSocket, replaying: true, waiting: [], alive: true };
  ring = new RingBuffer();
});

const fill = (first: number, last: number) => {
  for (const seq of range(first, last)) ring.add(fakeBall(seq));
};
/** What the server does with a new ball: the ring first, then the hub. */
const bowlLive = (seq: number) => {
  const ball = ring.add(fakeBall(seq));
  if (client.replaying) client.waiting.push(ball);
  else socket.send(ball.text);
};
const messages = () => socket.received.map((text) => JSON.parse(text));
const balls = () => messages().flatMap((m) => (m.type === 'ball' ? [m.seq] : []));
const delivered = async () => {
  while (socket.bufferedAmount > 0) await new Promise((resolve) => setImmediate(resolve));
};

it('sends every ball after `since` in order, then replay_done, and the client is live', async () => {
  fill(1, 50);
  await replay(client, ring, 20);
  await delivered();
  expect(balls()).toEqual(range(21, 50));
  expect(messages()[0]).toEqual(fakeBall(21)); // exactly the ball, nothing added
  expect(messages().at(-1)).toEqual({ type: 'replay_done', lastSeq: 50, truncated: false });
  expect(client.replaying).toBe(false);
});

it('sends only replay_done when nothing was missed', async () => {
  fill(1, 50);
  await replay(client, ring, 50);
  await delivered();
  expect(messages()).toEqual([{ type: 'replay_done', lastSeq: 50, truncated: false }]);
  expect(client.replaying).toBe(false);
});

it('works before the first ball of all', async () => {
  await replay(client, ring, 0);
  await delivered();
  expect(messages()).toEqual([{ type: 'replay_done', lastSeq: 0, truncated: false }]);
});

it('treats a `since` from the future as the latest ball, so the next one is not skipped', async () => {
  fill(1, 50);
  await replay(client, ring, 999);
  bowlLive(51);
  await delivered();
  expect(messages()[0]).toEqual({ type: 'replay_done', lastSeq: 50, truncated: false });
  expect(balls()).toEqual([51]);
});

it('says truncated when older balls are gone', async () => {
  ring = new RingBuffer(30);
  fill(1, 50);
  await replay(client, ring, 5);
  await delivered();
  expect(balls()).toEqual(range(21, 50));
  expect(messages().at(-1)).toEqual({ type: 'replay_done', lastSeq: 50, truncated: true });
});

it('sends at most 200 balls, then waits until they are delivered before sending more', async () => {
  fill(1, 1000);
  await replay(client, ring, 0);
  await delivered();
  expect(balls()).toEqual(range(1, 1000));
  expect(socket.mostUnsent).toBeLessThanOrEqual(201); // a page, and perhaps replay_done
});

it('loses and repeats nothing when balls are bowled during the replay', async () => {
  fill(1, 500);
  let next = 501;
  // A new ball after every 7th message, also in the very last moments of the replay.
  socket.onDelivered = () => {
    if (socket.received.length % 7 === 0 && next <= 600) bowlLive(next++);
  };
  await replay(client, ring, 100);
  while (next <= 600) bowlLive(next++);
  await delivered();
  expect(balls()).toEqual(range(101, 600));
});

// Going live must happen in one go. If it ever waits in the middle, a ball that arrives right then
// is lost, so every position is tried twice: at once, and one turn of the event loop later.
const moments = range(1, 12).flatMap((n) => [
  { n, when: 'at once', run: (bowl: () => void) => bowl() },
  { n, when: 'a moment later', run: (bowl: () => void) => void setImmediate(bowl) },
]);
it.each(moments)(
  'goes live without a gap if a ball is bowled $n messages in, $when',
  async (at) => {
    fill(1, 10);
    const bowlOnce = () => {
      if (ring.latestSeq === 10) bowlLive(11);
    };
    socket.onDelivered = () => {
      if (socket.received.length === at.n) at.run(bowlOnce);
    };
    await replay(client, ring, 0);
    await delivered();
    bowlOnce();
    bowlLive(12);
    await delivered();
    expect(balls()).toEqual(range(1, 12));
    // Every ball before replay_done is part of the replay, and every ball after it is live.
    const done = messages().findIndex((m) => m.type === 'replay_done');
    expect(messages()[done].lastSeq).toBe(messages()[done - 1].seq);
  },
);

it('stays complete for a slow client, even if the ring drops those balls meanwhile', async () => {
  ring = new RingBuffer(300);
  fill(1, 300);
  let next = 301;
  // By the time the first page is delivered, balls 1 to 250 are no longer in the ring.
  socket.onDelivered = () => {
    while (next <= 550) bowlLive(next++);
  };
  await replay(client, ring, 0);
  await delivered();
  expect(balls()).toEqual(range(1, 550));
});

it('ends quietly when the client leaves halfway', async () => {
  fill(1, 1000);
  socket.onDelivered = () => {
    if (socket.received.length === 250) socket.disconnect();
  };
  await replay(client, ring, 0); // must neither throw nor wait forever
  await delivered();
  expect(socket.received).toHaveLength(250);
});
