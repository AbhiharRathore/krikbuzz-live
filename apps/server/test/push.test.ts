import type { Ball } from '@krikbuzz/shared/types';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { migrate } from '../src/db/migrate';
import { seed } from '../src/db/seed';
import { createAlerts, type Deliver } from '../src/push/sender';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { fakeBall, range } from './balls';
import { createTestDb, noBus } from './testDb';

let pool: pg.Pool;
let drop: () => Promise<void>;
let log: string[];

beforeAll(async () => {
  ({ pool, drop } = await createTestDb());
  await migrate(pool);
});
afterAll(() => drop());
beforeEach(async () => {
  await pool.query('TRUNCATE matches, users, push_subscriptions CASCADE');
  await seed(pool, { adminEmail: 'admin@example.com', adminPassword: 'admin-pass', demoFan: null });
  await pool.query('UPDATE matches SET cycle = 3');
  log = [];
  vi.spyOn(console, 'error').mockImplementation((...parts) => void log.push(parts.join(' ')));
});
afterEach(() => void vi.restoreAllMocks());

const HOST = 'https://fcm.googleapis.com/fcm/send/';
const keys = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
const stored = async () => {
  const { rows } = await pool.query('SELECT * FROM push_subscriptions ORDER BY endpoint');
  return rows;
};

describe('asking for alerts', () => {
  const app = (pushKey?: string) =>
    createApp({ pool, jwtSecret: 'x', ring: new RingBuffer(), bus: noBus, pushKey });
  const ask = (body: object | string, { matchId = 'demo', key = 'public' as string | null } = {}) =>
    request(app(key ?? undefined))
      .post(`/api/matches/${matchId}/alerts`)
      .set('Content-Type', 'application/json')
      .send(body);

  it('needs the public key of the server, which everybody may have', async () => {
    const url = '/api/matches/demo/alerts';
    expect((await request(app('public')).get(url)).body).toEqual({ key: 'public' });
    expect((await request(app()).get(url)).body).toEqual({ key: null });
    expect((await request(app('public')).get('/api/matches/x/alerts')).status).toBe(404);
  });

  it('is for the match that is played now', async () => {
    const res = await ask({ endpoint: `${HOST}a`, keys, expirationTime: null });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ alerts: { cycle: 3 } });
    expect(await stored()).toMatchObject([
      { endpoint: `${HOST}a`, keys, match_id: 'demo', cycle: 3, last_sent_at: null },
    ]);
  });

  it('again, by the same browser, is for the new match, and does not end the quiet minute', async () => {
    await ask({ endpoint: `${HOST}a`, keys });
    await pool.query('UPDATE push_subscriptions SET last_sent_at = now()');
    await pool.query('UPDATE matches SET cycle = 4');
    const fresh = { ...keys, auth: 'b'.repeat(22) };
    expect((await ask({ endpoint: `${HOST}a`, keys: fresh })).body).toEqual({
      alerts: { cycle: 4 },
    });
    expect(await stored()).toMatchObject([
      { keys: fresh, cycle: 4, last_sent_at: expect.any(Date) },
    ]);
  });

  it.each([
    'https://updates.push.services.mozilla.com/wpush/v2/x',
    'https://web.push.apple.com/x',
    'https://wns2-par02p.notify.windows.com/w/?token=x',
  ])('works for other browsers: %s', async (endpoint) => {
    expect((await ask({ endpoint, keys })).status).toBe(201);
  });

  // The server sends a request to this address, so it must never lead anywhere else.
  it.each([
    'http://fcm.googleapis.com/x',
    'https://example.com/fcm.googleapis.com',
    'https://fcm.googleapis.com.example.com/x',
    'https://notfcm.googleapis.com/x',
    'https://localhost/x',
    'https://127.0.0.1/x',
    'https://fcm.googleapis.com:5432/x',
    'https://example.com#fcm.googleapis.com',
    'https://example.com\\@fcm.googleapis.com/x',
    `${HOST}${'x'.repeat(1000)}`,
    'nothing',
    5,
  ])('refuses any other address: %s', async (endpoint) => {
    const res = await ask({ endpoint, keys });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'invalid_request', message: expect.any(String) });
    expect(await stored()).toEqual([]);
  });

  it.each([
    {},
    { p256dh: keys.p256dh },
    { ...keys, auth: 'short' },
    { ...keys, p256dh: '+'.repeat(87) },
    { ...keys, p256dh: 'B'.repeat(86) },
    { ...keys, p256dh: 'B'.repeat(88) },
  ])('refuses wrong keys: %j', async (wrong) => {
    expect((await ask({ endpoint: `${HOST}a`, keys: wrong })).status).toBe(400);
  });

  it('checks the match before the body, and says no if the server cannot send', async () => {
    expect((await ask('{', { matchId: 'x' })).status).toBe(404);
    const res = await ask({ endpoint: `${HOST}a`, keys }, { key: null });
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: 'alerts_off', message: expect.any(String) });
  });

  it('has room for 500 fans in one match', async () => {
    const fill = (cycle: number, n: number) =>
      pool.query(
        `INSERT INTO push_subscriptions (endpoint, keys, match_id, cycle)
         SELECT $1::int || '-' || n, '{}', 'demo', $1 FROM generate_series(1, $2::int) n`,
        [cycle, n],
      );
    await fill(2, 500); // of the match before
    await fill(3, 499);
    expect((await ask({ endpoint: `${HOST}a`, keys })).status).toBe(201);
    const res = await ask({ endpoint: `${HOST}b`, keys });
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: 'alerts_full', message: expect.any(String) });
  });
});

describe('a wicket', () => {
  const score = { ...fakeBall(1).score, runs: 88, wickets: 7, overs: '15.3', legalBalls: 93 };
  const wicket: Ball['wicket'] = { kind: 'caught', playerOut: 'R. Kale', fielder: 'O. Parmar' };
  const out = (change: Partial<Ball> = {}) =>
    fakeBall(9, { cycle: 3, batter: 'R. Kale', bowler: 'H. Nagar', wicket, score, ...change });

  let sent: { to: string; message: string }[];
  /** What the push service answers for an address. Everything else works. */
  let answers: Record<string, unknown>;
  beforeEach(() => ((sent = []), (answers = {})));
  const deliver: Deliver = async ({ endpoint }, message) => {
    sent.push({ to: endpoint, message });
    if (answers[endpoint]) throw answers[endpoint];
  };
  const alertFans = (given: Deliver = deliver) =>
    createAlerts({ pool, matchId: 'demo', deliver: given });
  const add = (endpoint: string, cycle = 3, matchId = 'demo') =>
    pool.query(
      'INSERT INTO push_subscriptions (endpoint, keys, match_id, cycle) VALUES ($1, $2, $3, $4)',
      [endpoint, keys, matchId, cycle],
    );
  const names = () => sent.map(({ to }) => to).sort();

  it('is told to everybody who wants it, in words for the lock screen', async () => {
    await add('a');
    await add('b');
    const seen: unknown[] = [];
    await alertFans(async (to, message) => void seen.push(to, message))(out());
    const message = JSON.stringify({
      title: 'Out! Comets 88/7',
      body: 'Kale is caught by Parmar, off Nagar. After 15.3 overs.',
    });
    expect(seen).toHaveLength(4);
    expect(seen).toContainEqual({ endpoint: 'a', keys });
    expect(seen).toContainEqual({ endpoint: 'b', keys });
    expect(seen.filter((it) => it === message)).toHaveLength(2);
  });

  it('names the team that is batting', async () => {
    await add('a');
    await alertFans()(
      out({ batter: 'O. Parmar', wicket: { kind: 'bowled', playerOut: 'O. Parmar' } }),
    );
    expect(JSON.parse(sent[0]!.message)).toMatchObject({
      title: 'Out! Meteors 88/7',
      body: 'Parmar is bowled by Nagar. After 15.3 overs.',
    });
  });

  it('is the only thing that is told', async () => {
    await add('a');
    await alertFans()(out({ wicket: null, runsBat: 6 }));
    expect(sent).toEqual([]);
  });

  it('is told at most once a minute', async () => {
    await add('a');
    await alertFans()(out());
    await add('b'); // came later, so it gets the next one
    await alertFans()(out());
    expect(names()).toEqual(['a', 'b']);
    await pool.query(`UPDATE push_subscriptions SET last_sent_at = now() - interval '59 seconds'`);
    await alertFans()(out());
    expect(names()).toEqual(['a', 'b']);
    await pool.query(`UPDATE push_subscriptions SET last_sent_at = now() - interval '61 seconds'`);
    await alertFans()(out());
    expect(names()).toEqual(['a', 'a', 'b', 'b']);
  });

  it('is told once, even if two servers try at the same moment', async () => {
    for (const n of range(1, 20)) await add(`fan ${n}`);
    await Promise.all([alertFans()(out()), alertFans()(out())]);
    expect(new Set(names()).size).toBe(20);
    expect(sent).toHaveLength(20);
  });

  it('is not told any more when the match is over, and the address is deleted', async () => {
    await add('a', 3);
    await add('b', 4);
    await alertFans()(out({ cycle: 4 }));
    expect(names()).toEqual(['b']);
    expect((await stored()).map(({ endpoint }) => endpoint)).toEqual(['b']);
  });

  it('stays in its own match', async () => {
    await pool.query(`INSERT INTO matches (id, title, team_a, team_b) VALUES ('x', 'X', 'A', 'B')`);
    await add('of another match', 2, 'x');
    await add('of another match, with the same number', 3, 'x');
    await add('of the next match', 4); // it has started, but this alert is a little late
    await alertFans()(out());
    expect(sent).toEqual([]);
    expect(await stored()).toHaveLength(3);
  });

  it.each([404, 410])('is not told to a browser that is gone: %i', async (statusCode) => {
    for (const name of ['a', 'b', 'c']) await add(name);
    answers = { b: Object.assign(new Error('gone'), { statusCode }) };
    await alertFans()(out());
    expect(names()).toEqual(['a', 'b', 'c']);
    expect((await stored()).map(({ endpoint }) => endpoint)).toEqual(['a', 'c']);
    expect(log).toEqual([]);
  });

  it('is still told to the others if one fails, and the log never has the address', async () => {
    for (const name of ['a', 'secret-address', 'c']) await add(name);
    const error = Object.assign(new Error('Received unexpected response code'), {
      ...{ statusCode: 403, endpoint: 'secret-address' },
    });
    answers = { 'secret-address': error };
    await alertFans()(out());
    expect(sent).toHaveLength(3);
    expect(await stored()).toHaveLength(3); // it may be our mistake, so it stays
    expect(log).toEqual(['Wicket alert failed: 403 Received unexpected response code']);
  });

  it('is told to 5 fans at a time, so that the match keeps its speed', async () => {
    for (const n of range(1, 23)) await add(`fan ${n}`);
    let now = 0;
    let most = 0;
    await alertFans(async ({ endpoint }) => {
      sent.push({ to: endpoint, message: '' });
      most = Math.max(most, ++now);
      await new Promise((resolve) => setTimeout(resolve, 2));
      now--;
    })(out());
    expect(sent).toHaveLength(23);
    expect(most).toBe(5);
  });

  it('never stops the match if the database fails', async () => {
    const broken = { query: async () => Promise.reject(new Error('no database')) };
    const alert = createAlerts({ pool: broken as unknown as pg.Pool, matchId: 'demo', deliver });
    await expect(alert(out())).resolves.toBeUndefined();
    expect(log).toEqual(['Wicket alerts failed: no database']);
  });
});
