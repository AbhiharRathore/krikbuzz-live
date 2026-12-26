import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { runsInOver } from '@krikbuzz/shared/scoring';
import type { Ball, InningsSummary } from '@krikbuzz/shared/types';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { addMessage } from '../src/chat/repo';
import { migrate } from '../src/db/migrate';
import { withTransaction } from '../src/db/pool';
import { seed } from '../src/db/seed';
import { listBalls } from '../src/matches/repo';
import { type News, startNews } from '../src/predictions/news';
import { addPrediction } from '../src/predictions/repo';
import { type Bus, createPgBus } from '../src/realtime/bus';
import { type Feed, startFeed } from '../src/realtime/feed';
import { createHub, type Hub } from '../src/realtime/hub';
import { acceptWebSockets } from '../src/realtime/wsServer';
import { range } from './balls';
import { bowl, createTestDb } from './testDb';

// Two whole servers and one fan at each, as during a deploy: both fans must hear the same.

interface Running {
  bus: Bus;
  hub: Hub;
  feed: Feed;
  news: News;
  close(): void;
  /** Another fan at this server. */
  join(): Promise<Message[]>;
  messages: Message[];
}
type Message = { type: string } & Record<string, unknown>;

let pool: pg.Pool;
let url: string;
let drop: () => Promise<void>;
let servers: Running[] = [];
let fans: number[];

beforeAll(async () => {
  ({ pool, url, drop } = await createTestDb());
  await migrate(pool);
});
afterAll(() => drop());
beforeEach(async () => {
  await pool.query('TRUNCATE matches, users, over_rolls CASCADE');
  await seed(pool, { adminEmail: 'admin@example.com', adminPassword: 'admin-pass', demoFan: null });
  const { rows } = await pool.query(
    `INSERT INTO users (email, password_hash, name)
     SELECT n || '@example.com', 'x', 'Fan ' || n FROM generate_series(1, 25) n RETURNING id`,
  );
  fans = rows.map((row) => row.id);
  servers = [await startServer(), await startServer()];
  await vi.waitFor(async () => {
    const listening = `SELECT 1 FROM pg_stat_activity
      WHERE datname = current_database() AND query LIKE 'LISTEN%'`;
    expect((await pool.query(listening)).rowCount).toBe(2);
  }, 5000);
});
afterEach(async () => {
  for (const { bus, hub, feed, news, close } of servers) {
    await news.stop();
    await hub.close(0);
    close();
    await feed.stop();
    await bus.stop();
  }
});

async function startServer(): Promise<Running> {
  const bus = createPgBus(url);
  const hub = createHub();
  const feed = await startFeed(pool, bus, 'demo', hub.sendBall);
  const news = startNews({ pool, bus, hub, ring: feed.ring, matchId: 'demo' }, 50);
  const server = createServer();
  acceptWebSockets(server, { matchId: 'demo', ring: feed.ring, hub });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  const join = async () => {
    const messages: Message[] = [];
    const socket = new WebSocket(`ws://localhost:${port}/ws?matchId=demo`);
    socket.on('message', (data) => messages.push(JSON.parse(String(data))));
    await vi.waitFor(() => expect(messages.map((m) => m.type)).toContain('replay_done'));
    return messages;
  };
  return { bus, hub, feed, news, close: () => server.close(), join, messages: await join() };
}

const vote = (fan: number, over: number, bucket: '0-5' | '6-10' | '11+' = '6-10') =>
  addPrediction(pool, 'demo', fans[fan]!, { innings: 1, over, bucket });
const bowlOne = () => bowl(pool, 1, servers[0]!.bus);
/** What each of the two fans has heard. */
const heard = (type: string) =>
  servers.map(({ messages }) => messages.filter((message) => message.type === type));
const both = (type: string, check: (messages: Message[]) => void) =>
  vi.waitFor(() => heard(type).forEach(check), 3000);
const planned = async () =>
  (await pool.query('SELECT state FROM matches')).rows[0].state.planned.length;
async function finishOver() {
  do await bowlOne();
  while ((await planned()) > 0);
}

it('sends the line of a ball after the ball, and keeps it for those who come later', async () => {
  for (let i = 0; i < 3; i++) await bowlOne();
  await both('commentary', (m) => expect(m.map(({ ballSeq }) => ballSeq)).toEqual([1, 2, 3]));
  for (const { messages, feed } of servers) {
    const order = messages
      .filter(({ type }) => type === 'ball' || type === 'commentary')
      .map(({ type, seq, ballSeq }) => `${type} ${seq ?? ballSeq}`);
    expect(order).toEqual(range(1, 3).flatMap((seq) => [`ball ${seq}`, `commentary ${seq}`]));
    const kept = feed.ring.after(0).balls.map(({ text }) => JSON.parse(text) as Ball);
    expect(kept).toEqual(await listBalls(pool, 'demo', 0));
    expect(kept.map(({ commentary }) => commentary)).toEqual(
      heard('commentary')[0]!.map(({ text }) => text),
    );
  }
});

it('announces which over is open, with its promise, when an over starts', async () => {
  await bowlOne();
  const { rows } = await pool.query('SELECT commit FROM over_rolls WHERE innings = 1 AND over = 1');
  const open = { type: 'prediction_window', cycle: 1, innings: 1, over: 1 };
  await both('prediction_window', (m) => expect(m).toEqual([{ ...open, ...rows[0] }]));
  await finishOver();
  await bowlOne();
  await both('prediction_window', (m) => {
    expect(m.map((message) => message.over)).toEqual([1, 2]); // once per over, not per ball
  });
});

it('shows how the crowd votes, and the final votes at the lock', async () => {
  await bowlOne();
  const split = { type: 'crowd_split', cycle: 1, innings: 1, over: 1 };
  await vote(0, 1, '11+');
  await both('crowd_split', (m) => {
    expect(m.at(-1)).toEqual({ ...split, counts: '0-0-1', locked: false });
  });
  await vote(1, 1);
  await vote(2, 1);
  await vote(3, 5); // another over: not in this split
  await both('crowd_split', (m) => {
    expect(m.at(-1)).toEqual({ ...split, counts: '0-2-1', locked: false });
  });
  await finishOver();
  await bowlOne();
  await both('crowd_split', (m) => {
    expect(m).toContainEqual({ ...split, counts: '0-2-1', locked: true });
  });
});

it('sends the split only when it has changed', async () => {
  await bowlOne();
  await vote(0, 1);
  await both('crowd_split', (m) => expect(m.at(-1)).toMatchObject({ counts: '0-1-0' }));
  const before = heard('crowd_split')[0]!.length;
  await new Promise((resolve) => setTimeout(resolve, 300)); // 6 more looks at the votes
  expect(heard('crowd_split')[0]).toHaveLength(before);
});

it('tells somebody who joins later how the crowd has voted so far', async () => {
  await bowlOne();
  await vote(0, 1);
  await both('crowd_split', (m) => expect(m.at(-1)).toMatchObject({ counts: '0-1-0' }));
  const messages = await servers[0]!.join(); // nobody votes from here on
  expect(messages[0]!.type).toBe('hello');
  const split = { type: 'crowd_split', cycle: 1, innings: 1, over: 1, counts: '0-1-0' };
  expect(messages).toContainEqual({ ...split, locked: false });
});

it('tells the result of an over with its seed, and then the new leaderboard', async () => {
  for (const fan of fans.keys()) await vote(fan, 0, '0-5');
  await finishOver();
  await finishOver(); // nobody has voted on this one, so the leaderboard stays the same
  await both('over_scored', (m) => expect(m).toHaveLength(2));

  const { rows } = await pool.query('SELECT * FROM over_rolls WHERE innings = 1 AND over = 0');
  const messages = servers[0]!.messages;
  const balls = messages.filter((m) => m.type === 'ball') as unknown as Ball[];
  const runs = runsInOver(balls.filter((ball) => ball.over === 0));
  const [scored] = heard('over_scored')[1]!;
  expect(scored).toEqual({
    ...{ type: 'over_scored', cycle: 1, innings: 1, over: 0, actualRuns: runs },
    ...{ bucket: runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+', counts: '25-0-0' },
    ...{ seed: rows[0].seed, commit: rows[0].commit },
  });

  // Only the top 20, so that the message stays small.
  await both('leaderboard', (m) => {
    expect(m).toHaveLength(1);
    expect(m[0]!.leaderboard).toHaveLength(20);
  });
  const points = runs <= 5 ? 10 : runs <= 10 ? 3 : 0;
  const [{ leaderboard }] = heard('leaderboard')[0] as unknown as [{ leaderboard: object[] }];
  expect(leaderboard[0]).toEqual({ rank: 1, userId: fans[0], name: 'Fan 1', points });

  // The last ball comes first, so a fan never knows the result before the ball.
  const order = messages.map((m) => (m.type === 'ball' ? `ball ${m.over}` : m.type));
  expect(order.lastIndexOf('ball 0')).toBeLessThan(order.indexOf('over_scored'));
  expect(order.indexOf('over_scored')).toBeLessThan(order.indexOf('leaderboard'));
});

it('sends the summary of an innings, also to somebody who joins later', async () => {
  const highlight = { text: 'Kale has 45 runs.', sources: range(1, 40) };
  const summary: InningsSummary = {
    ...{ type: 'innings_summary', cycle: 1, innings: 1, text: 'Mumbai made 150 for 7.' },
    ...{ highlights: [highlight, highlight, highlight], source: 'ai' },
  };
  expect((await servers[1]!.join()).map(({ type }) => type)).not.toContain('innings_summary');
  await withTransaction(pool, (client) => servers[0]!.bus.publish(client, summary));
  await both('innings_summary', (m) => expect(m).toEqual([summary]));
  for (const server of servers) {
    const messages = await server.join();
    expect(messages[0]!.type).toBe('hello');
    expect(messages).toContainEqual(summary);
  }
});

it('sends a chat message to the fans of all servers, as large as it can be', async () => {
  const text = '🏏'.repeat(140); // 280 characters for JavaScript, and 560 bytes
  const message = await addMessage(pool, servers[0]!.bus, 'demo', fans[0]!, text);
  expect(message).toMatchObject({ text, user: { id: fans[0], name: 'Fan 1' } });
  await both('chat', (m) => expect(m).toEqual([{ type: 'chat', message }]));
});

it('never sends a seed before its over is finished', async () => {
  await vote(0, 0);
  for (let i = 0; i < 30; i++) await bowlOne();
  await both('ball', (m) => expect(m).toHaveLength(30));
  const { rows } = await pool.query('SELECT seed FROM over_rolls WHERE revealed_at IS NULL');
  expect(rows.length).toBeGreaterThan(30);
  const everything = JSON.stringify(servers.map((server) => server.messages));
  for (const { seed } of rows) expect(everything).not.toContain(seed);
  expect(everything).not.toContain('planned');
});
