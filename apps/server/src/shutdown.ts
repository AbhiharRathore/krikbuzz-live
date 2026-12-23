import type { Server } from 'node:http';
import type pg from 'pg';
import type { News } from './predictions/news';
import type { Bus } from './realtime/bus';
import type { Feed } from './realtime/feed';
import type { Hub } from './realtime/hub';
import type { Ticker } from './simulator/ticker';

export interface RunningServer {
  server: Server;
  ticker: Ticker;
  hub: Hub;
  feed: Feed;
  news: News;
  bus: Bus;
  pool: pg.Pool;
}

/**
 * Stops everything in order. During a deploy the new server is bowling already, so there is
 * nothing to hand over: clients only have to reconnect.
 */
export async function shutDown(running: RunningServer, spreadMs = 5000): Promise<void> {
  const { server, ticker, hub, feed, news, bus, pool } = running;
  const closed = new Promise((resolve) => server.close(resolve)); // no new connections from here
  await ticker.stop();
  const clients = hub.size();
  const silent = await hub.close(spreadMs); // the feed still runs, so they get every ball until then
  console.log(`Told ${clients} clients to reconnect, ${silent} did not answer`);
  await closed; // open requests finish
  await news.stop();
  await feed.stop();
  await bus.stop();
  await pool.end();
}
