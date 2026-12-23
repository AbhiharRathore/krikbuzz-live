import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { createApp } from '../src/app';
import { migrate } from '../src/db/migrate';
import { createPool } from '../src/db/pool';
import { seed } from '../src/db/seed';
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
  const ticker = startTicker(pool, bus, 'demo');
  const address = `localhost:${(server.address() as AddressInfo).port}`;
  return { pool, bus, hub, feed, server, ticker, address };
}

/** A fan who reconnects to `next` when the first server goes away. */
function follow(first: string, next: string) {
  const seqs: number[] = [];
  const codes: number[] = [];
  let socket: WebSocket;
  const connect = (address: string) => {
    socket = new WebSocket(`ws://${address}/ws?matchId=demo&since=${seqs.at(-1) ?? 0}`);
    socket.on('message', (data) => {
      const message = JSON.parse(String(data));
      if (message.type === 'ball') seqs.push(message.seq);
    });
    socket.once('close', (code) => {
      codes.push(code);
      if (codes.length === 1) connect(next);
    });
  };
  connect(first);
  return { seqs, codes, leave: () => socket.close() };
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
  await shutDown(old, 300);
  await expect(fetch(`http://${old.address}/api/health`)).rejects.toThrow(); // really gone

  const now = next.feed.ring.latestSeq;
  await vi.waitFor(() => expect(fans.every((f) => f.seqs.at(-1)! > now + 20)).toBe(true), 10_000);
  for (const { seqs, codes, leave } of fans) {
    expect(codes).toEqual([1012]);
    expect(seqs).toEqual(range(1, seqs.length));
    leave();
  }
  await shutDown(next, 0);
  await drop();
}, 30_000);
