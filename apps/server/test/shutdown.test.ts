import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { followMatch } from '../../web/src/live/followMatch';
import { createApp } from '../src/app';
import { migrate } from '../src/db/migrate';
import { createPool } from '../src/db/pool';
import { seed } from '../src/db/seed';
import { startNews } from '../src/predictions/news';
import { createPgBus } from '../src/realtime/bus';
import { startFeed } from '../src/realtime/feed';
import { createHub } from '../src/realtime/hub';
import { acceptWebSockets } from '../src/realtime/wsServer';
import { shutDown } from '../src/shutdown';
import { startTicker } from '../src/simulator/ticker';
import { range } from './balls';
import { createTestDb } from './testDb';

/** The same steps as index.ts, but on a free port. */
async function startServer(url: string) {
  const pool = createPool(url);
  const bus = createPgBus(url);
  const hub = createHub();
  const feed = await startFeed(pool, bus, 'demo', hub.sendBall);
  const server = createServer(createApp({ pool, jwtSecret: 'x'.repeat(32), ring: feed.ring, bus }));
  acceptWebSockets(server, { matchId: 'demo', ring: feed.ring, hub });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const news = startNews({ pool, bus, hub, ring: feed.ring, matchId: 'demo' });
  const ticker = startTicker(url, bus, 'demo');
  const address = `localhost:${(server.address() as AddressInfo).port}`;
  return { pool, bus, hub, feed, news, server, ticker, address };
}

/** The website's own code, on the server at `first`, and on `next` once that one goes away. */
function follow(first: string, next: string) {
  const seqs: number[] = [];
  const codes: number[] = [];
  const address = () => (codes.length === 0 ? first : next);
  const following = followMatch({
    connect(since, on) {
      const socket = new WebSocket(`ws://${address()}/ws?matchId=demo&since=${since}`);
      socket.on('message', (data) => on.message(String(data)));
      socket.on('close', (code) => {
        codes.push(code);
        on.closed();
      });
      return { close: () => socket.terminate() };
    },
    async newestSeq() {
      const res = await fetch(`http://${address()}/api/matches`);
      return ((await res.json()) as { matches: { latestSeq: number }[] }).matches[0]!.latestSeq;
    },
    onStatus() {},
    onReset: () => seqs.splice(0),
    onBall: (ball) => seqs.push(ball.seq),
  });
  return { seqs, codes, leave: following.stop };
}

it('hands all fans over to the next server in the middle of a match, without losing a ball', async () => {
  const { pool, url, drop } = await createTestDb();
  await migrate(pool);
  await seed(pool, { adminEmail: 'admin@example.com', adminPassword: 'admin-pass', demoFan: null });
  await pool.query('UPDATE matches SET interval_ms = 30');

  const old = await startServer(url);
  const next = await startServer(url);
  const fans = range(1, 20).map(() => follow(old.address, next.address));
  await vi.waitFor(() => expect(fans.every((f) => f.seqs.length > 20)).toBe(true), 10_000);
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  await shutDown(old, 300);
  expect(log).toHaveBeenCalledWith('Told 20 clients to reconnect, 0 did not answer');
  await expect(fetch(`http://${old.address}/api/health`)).rejects.toThrow(); // really gone

  const now = next.feed.ring.latestSeq;
  await vi.waitFor(() => expect(fans.every((f) => f.seqs.at(-1)! > now + 20)).toBe(true), 10_000);
  for (const { seqs, codes, leave } of fans) {
    expect(codes).toEqual([1012]);
    expect(seqs).toEqual(range(seqs[0]!, seqs.at(-1)!));
    leave();
  }
  await shutDown(next, 0);
  await drop();
}, 30_000);
