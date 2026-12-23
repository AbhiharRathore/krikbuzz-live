import type { ReplayDone } from '@krikbuzz/shared/types';
import type WebSocket from 'ws';
import type { Client } from './hub';
import type { RingBuffer, StoredBall } from './ringBuffer';

const PAGE = 200;

/** Sends a client every ball after `since`, and then makes it live, without a gap or a repeat. */
export async function replay(client: Client, ring: RingBuffer, since: number): Promise<void> {
  // 1. From here on, the hub puts every new ball in the client's waiting list.
  client.replaying = true;

  // 2. Copy the missed balls. There is no await since step 1, so no ball can fall in between.
  //    A copy, because the ring may drop old balls while a slow client is still receiving them.
  const missed = ring.after(since);

  // 3. Some balls after `since` may be gone already. The client has to know.
  const { truncated } = missed;

  // 4. The last ball the client has. A `since` from the future would hide the next real balls.
  let lastSent = Math.min(since, ring.latestSeq);

  // 5. Send one page at a time. All at once would fill the memory for every slow client.
  for (let i = 0; i < missed.balls.length; i += PAGE) {
    const page = missed.balls.slice(i, i + PAGE);
    if (!(await deliver(client.socket, page))) return; // the client has left
    lastSent = page.at(-1)!.seq;
  }

  // 6. Go live. Again no await: a new ball comes either before all this or after it, never during.
  for (const ball of client.waiting) {
    if (ball.seq <= lastSent) continue;
    client.socket.send(ball.text);
    lastSent = ball.seq;
  }
  client.waiting = [];
  client.replaying = false;
  const done: ReplayDone = { type: 'replay_done', lastSeq: lastSent, truncated };
  client.socket.send(JSON.stringify(done));
}

/** Resolves once the whole page has left this server: true, or false if the connection is gone. */
function deliver(socket: WebSocket, page: StoredBall[]): Promise<boolean> {
  return new Promise((resolve) => {
    // Messages leave in order, so when the last one is out, all of them are.
    page.forEach((ball, i) => {
      if (i < page.length - 1) socket.send(ball.text);
      else socket.send(ball.text, (err) => resolve(!err));
    });
  });
}
