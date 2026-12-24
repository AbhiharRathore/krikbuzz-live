import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app';
import { createPool } from '../src/db/pool';
import { startNews } from '../src/predictions/news';
import { createPgBus } from '../src/realtime/bus';
import { startFeed } from '../src/realtime/feed';
import { createHub } from '../src/realtime/hub';
import { acceptWebSockets } from '../src/realtime/wsServer';
import { startTicker } from '../src/simulator/ticker';

/** A whole server that bowls: the same steps as index.ts, but on a free port. */
export async function startServer(url: string) {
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
