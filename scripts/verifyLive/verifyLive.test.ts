import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../apps/server/src/db/migrate';
import { seed } from '../../apps/server/src/db/seed';
import { shutDown } from '../../apps/server/src/shutdown';
import { startServer } from '../../apps/server/test/startServer';
import { createTestDb } from '../../apps/server/test/testDb';
import { type Fault, startSpoiled } from './spoil';
import { type Login, type Result, verify } from './verify';

const admin: Login = { email: 'admin@example.com', password: 'admin-pass' };
let server: Awaited<ReturnType<typeof startServer>>;
let drop: () => Promise<void>;

beforeAll(async () => {
  const db = await createTestDb();
  drop = db.drop;
  await migrate(db.pool);
  await seed(db.pool, { adminEmail: admin.email, adminPassword: admin.password, demoFan: null });
  // An admin's ball needs 500 ms after the one before, so do not bowl faster than that.
  await db.pool.query('UPDATE matches SET interval_ms = 600');
  server = await startServer(db.url);
});
afterAll(async () => {
  await shutDown(server, 300);
  await drop();
});

async function resultsOf(url: string, login: Login | null = admin): Promise<Result[]> {
  const results: Result[] = [];
  await verify({ url, admin: login, awayMs: 500, report: (result) => results.push(result) });
  return results;
}
const failedRows = (results: Result[]) => [
  ...new Set(results.filter(({ outcome }) => outcome === 'failed').map(({ row }) => row)),
];

it('finds nothing wrong with our own server', async () => {
  const results = await resultsOf(`http://${server.address}`);
  expect(results.filter(({ outcome, why }) => outcome !== 'ok' || why)).toEqual([]);
  expect(new Set(results.map(({ row }) => row)).size).toBe(12);
}, 30_000);

it('says what it could not check without the admin login', async () => {
  const results = await resultsOf(`http://${server.address}`, null);
  const others = results.filter(({ outcome }) => outcome !== 'ok');
  expect(others).toMatchObject([{ row: 'POST /api/matches/:id/simulate', outcome: 'skipped' }]);
}, 30_000);

it('says so if there is no server at all', async () => {
  const results = await resultsOf('http://localhost:1');
  expect(results.length).toBeGreaterThan(10);
  expect(results.every(({ outcome }) => outcome === 'failed')).toBe(true);
}, 60_000);

describe('a proxy that keeps the end of a connection to itself', () => {
  // These checks run at the same time, so any of them can be the first to finish.
  const closings = (results: Result[]) =>
    results
      .filter(({ check }) => check.startsWith('closes '))
      .map(({ outcome, why }) => [outcome, why])
      .sort();

  it('is no reason to complain if the server has said why before, but is mentioned', async () => {
    const spoiled = await startSpoiled(server.address, { closeCode: () => null });
    const results = await resultsOf(spoiled.url, null);
    spoiled.stop();
    expect(failedRows(results)).toEqual([]);
    const lost = (code: number) => [
      'ok',
      `code ${code} was lost on the way, only the message arrived`,
    ];
    expect(closings(results)).toEqual([lost(4400), lost(4400), lost(4404)]);
  }, 60_000);

  it('is found if the message is lost, too', async () => {
    const news = (message: { type: string }) => (message.type === 'closing' ? [] : [message]);
    const spoiled = await startSpoiled(server.address, { closeCode: () => null, news });
    const results = await resultsOf(spoiled.url, null);
    spoiled.stop();
    expect(closings(results).map(([outcome]) => outcome)).toEqual(['failed', 'failed', 'failed']);
  }, 90_000);
});

const on = (method: string, end: string, change: NonNullable<Fault['http']>): Fault => ({
  http(answer) {
    const [path = ''] = answer.path.split('?');
    if (answer.method === method && path.endsWith(end)) change(answer);
  },
});
const HEALTH = 'GET /api/health';
const ANY = 'Everything under /api';
const SIGNUP = 'POST /api/auth/signup';
const LOGIN = 'POST /api/auth/login';
const MATCHES = 'GET /api/matches';
const BALLS = 'GET /api/matches/:id/balls';
const SOCKET = 'WS /ws';
const PREDICTIONS = 'POST /api/matches/:id/predictions';
const LEADERBOARD = 'GET /api/matches/:id/leaderboard';
const CHAT = 'POST /api/matches/:id/chat';
const ASK = 'POST /api/matches/:id/ask';
const SIMULATE = 'POST /api/matches/:id/simulate';

const faults: [name: string, row: string, fault: Fault][] = [
  ['one more field in /health', HEALTH, on('GET', '/health', (a) => (a.body.version = 1))],
  [
    'a website that may not ask',
    ANY,
    { http: (a) => delete a.headers['access-control-allow-origin'] },
  ],
  ['a 404 without a message', ANY, on('GET', '-page', (a) => delete a.body.message)],
  ['a signup that answers 200', SIGNUP, on('POST', '/signup', (a) => (a.status &&= 200))],
  [
    'a signup that makes admins',
    SIGNUP,
    on('POST', '/signup', (a) => a.body.user && (a.body.user.role = 'admin')),
  ],
  [
    'a second account with the same email',
    SIGNUP,
    on('POST', '/signup', (a) => a.status === 409 && (a.status = 400)),
  ],
  [
    'a login that says which emails exist',
    LOGIN,
    on('POST', '/login', (a) => a.sent.includes('nobody') && (a.body.message = 'Unknown email')),
  ],
  ['no demo match', MATCHES, on('GET', '/matches', (a) => (a.body.matches[0].id = 'other'))],
  ['a ball missing', BALLS, on('GET', '/balls', (a) => a.body.balls?.splice(2, 1))],
  [
    '`since` itself among the balls',
    BALLS,
    on('GET', '/balls', (a) => {
      const since = Number(a.path.split('since=')[1] ?? 0);
      if (a.body.balls?.[0] && since) a.body.balls.unshift({ ...a.body.balls[0], seq: since });
    }),
  ],
  [
    'seq as text',
    BALLS,
    on('GET', '/balls', (a) => a.body.balls?.forEach((ball: { seq: unknown }) => (ball.seq += ''))),
  ],
  [
    'a wrong `since` accepted',
    BALLS,
    on('GET', '/balls', (a) => {
      if (a.status === 400) Object.assign(a, { status: 200, body: { balls: [] } });
    }),
  ],
  ['a ball lost on the way', SOCKET, { ball: (ball) => (ball.seq % 4 === 0 ? [] : [ball]) }],
  ['a ball sent twice', SOCKET, { ball: (ball) => (ball.seq % 4 === 0 ? [ball, ball] : [ball]) }],
  ['the wrong code for an unknown match', SOCKET, { closeCode: () => 4400 }],
  [
    'the wrong code for a wrong `since`',
    SOCKET,
    { closeCode: (code) => (code === 4400 ? 4404 : code) },
  ],
  [
    'two guesses for one over',
    PREDICTIONS,
    on('POST', '/predictions', (a) => a.body.error === 'already_predicted' && (a.status = 201)),
  ],
  [
    'a guess that is too late',
    PREDICTIONS,
    on('POST', '/predictions', (a) => a.body.error === 'over_locked' && (a.body.error = 'late')),
  ],
  [
    'a guess without a login',
    PREDICTIONS,
    on('POST', '/predictions', (a) => a.status === 401 && (a.status = 400)),
  ],
  [
    'a fan who is not in the ranking',
    LEADERBOARD,
    on('GET', '/leaderboard', (a) => a.body.leaderboard?.splice(0)),
  ],
  ['abuse in the chat', CHAT, on('POST', '/chat', (a) => a.status === 422 && (a.status = 201))],
  [
    'a sixth message at once',
    CHAT,
    on('POST', '/chat', (a) => a.status === 429 && (a.status = 422)),
  ],
  [
    'an answer that is not a text',
    ASK,
    on('POST', '/ask', (a) => (a.body.answer &&= { text: '' })),
  ],
  [
    'an answer from somewhere else',
    ASK,
    on('POST', '/ask', (a) => a.sent.includes('2011') && (a.body.answer = 'India won it.')),
  ],
  [
    'questions without an end',
    ASK,
    on('POST', '/ask', (a) => a.status === 429 && (a.status = 200)),
  ],
  [
    'a fan who can bowl',
    SIMULATE,
    on('POST', '/simulate', (a) => a.status === 403 && (a.status = 200)),
  ],
  [
    'an admin who cannot',
    SIMULATE,
    on('POST', '/simulate', (a) => a.status === 200 && (a.status = 400)),
  ],
];

describe('a server with one fault', () => {
  it.concurrent.each(faults)(
    'is not passed: %s',
    async (_name, row, fault) => {
      const spoiled = await startSpoiled(server.address, fault);
      try {
        // The admin's balls need time between them, so only the runs that are about them bowl.
        const results = await resultsOf(spoiled.url, row === SIMULATE ? admin : null);
        expect(failedRows(results)).toEqual([row]);
      } finally {
        spoiled.stop();
      }
    },
    60_000,
  );
});
