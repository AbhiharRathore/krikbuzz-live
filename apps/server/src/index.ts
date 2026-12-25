import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { Ball } from '@krikbuzz/shared/types';
import { createCommentator } from './ai/commentary';
import { createLlm } from './ai/llm';
import { createSummarizer, latestSummary } from './ai/summary';
import { createApp } from './app';
import { loadConfig } from './config';
import { createPool } from './db/pool';
import { startNews } from './predictions/news';
import { createAlerts, deliverWith } from './push/sender';
import { createPgBus } from './realtime/bus';
import { startFeed } from './realtime/feed';
import { createHub } from './realtime/hub';
import { acceptWebSockets } from './realtime/wsServer';
import { shutDown } from './shutdown';
import { startTicker } from './simulator/ticker';

const MATCH_ID = 'demo';
const WEB_DIR = fileURLToPath(new URL('../../web/dist', import.meta.url)); // `npm run build`
const LONGEST_SHUTDOWN_MS = 20_000; // Render stops waiting after 30 s

async function main(): Promise<void> {
  const config = loadConfig();
  const { jwtSecret } = config;
  const pool = createPool(config.databaseUrl);
  const bus = createPgBus(config.databaseUrl);
  const hub = createHub();
  const feed = await startFeed(pool, bus, MATCH_ID, hub.sendBall);
  const { ring } = feed;
  const llm = config.llm ? createLlm(pool, config.llm) : undefined;
  console.log(config.llm ? `AI: ${config.llm.model}` : 'No AI: LLM_API_KEY is not set');
  const commentator =
    llm &&
    createCommentator({
      llm,
      hourly: config.llm!.hourly.commentary,
      watchers: () => hub.size(),
      said: ring.after(0).balls.map(({ text }) => JSON.parse(text) as Ball),
    });
  const summarize = createSummarizer({
    ...{ pool, bus, ring, matchId: MATCH_ID, llm },
    hourly: config.llm?.hourly.summary ?? 0,
    watchers: () => hub.size(),
  });
  const { push } = config;
  console.log(push ? 'Wicket alerts are on' : 'No wicket alerts: VAPID_PUBLIC_KEY is not set');
  const alertFans = push && createAlerts({ pool, matchId: MATCH_ID, deliver: deliverWith(push) });
  const afterBall = (ball: Ball) => Promise.all([summarize(ball), alertFans?.(ball)]);
  const news = startNews({ pool, bus, hub, ring, matchId: MATCH_ID });
  const summary = await latestSummary(pool, MATCH_ID);
  if (summary) hub.latestSummary ??= JSON.stringify(summary); // unless a newer one just came

  // The port opens only now, so no visitor ever reaches a server without its balls.
  const server = createServer(
    createApp({
      ...{ pool, jwtSecret, ring, bus, llm, commentator, afterBall },
      ...{ pushKey: push?.publicKey, webDir: WEB_DIR },
    }),
  );
  server.on('error', fail);
  acceptWebSockets(server, { matchId: MATCH_ID, ring, hub });
  await new Promise<void>((resolve) => server.listen(config.port, resolve));
  console.log(`Server listening on http://localhost:${config.port}`);
  const ticker = startTicker(config.databaseUrl, bus, MATCH_ID, commentator, afterBall);

  const stop = (signal: NodeJS.Signals) => {
    // If this line is missing in Render's log after a deploy, the signal never arrived.
    console.log(`${signal} received, ${hub.size()} clients are connected`);
    setTimeout(() => process.exit(1), LONGEST_SHUTDOWN_MS).unref();
    shutDown({ server, ticker, hub, feed, news, bus, pool }).then(() => process.exit(0), fail);
  };
  process.once('SIGTERM', stop); // from Render
  process.once('SIGINT', stop); // Ctrl+C
}

function fail(err: unknown): never {
  console.error('Server failed:', err instanceof Error ? err.message : err);
  process.exit(1);
}

main().catch(fail);
