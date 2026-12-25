import type { ChatMessage } from '@krikbuzz/shared/types';
import type { Express } from 'express';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { signToken } from '../src/auth/tokens';
import { migrate } from '../src/db/migrate';
import { seed } from '../src/db/seed';
import type { BusMessage } from '../src/realtime/bus';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { range } from './balls';
import { createTestDb, noBus } from './testDb';

const SECRET = 'test-secret-that-is-32-characters';
let app: Express;
let pool: pg.Pool;
let drop: () => Promise<void>;
let asha: number;
let dev: number;
/** What went to all servers. */
let published: BusMessage[];
let busWorks: boolean;

beforeAll(async () => {
  ({ pool, drop } = await createTestDb());
  await migrate(pool);
  const publish = async (_client: unknown, message: BusMessage) => {
    if (!busWorks) throw new Error('no bus');
    published.push(message);
  };
  app = createApp({
    ...{ pool, jwtSecret: SECRET, ring: new RingBuffer() },
    bus: { ...noBus, publish },
  });
});
afterAll(() => drop());
beforeEach(async () => {
  await pool.query('TRUNCATE matches, users, rate_events CASCADE');
  await seed(pool, { adminEmail: 'admin@example.com', adminPassword: 'admin-pass', demoFan: null });
  const { rows } = await pool.query(
    `INSERT INTO users (email, password_hash, name)
     VALUES ('asha@example.com', 'x', 'Asha'), ('dev@example.com', 'x', 'Dev') RETURNING id`,
  );
  [asha, dev] = rows.map((row) => row.id);
  published = [];
  busWorks = true;
});

const say = (userId: number, body: object | string, matchId = 'demo') =>
  request(app)
    .post(`/api/matches/${matchId}/chat`)
    .set('Authorization', `Bearer ${signToken({ id: userId, role: 'fan' }, SECRET)}`)
    .set('Content-Type', 'application/json')
    .send(body);
/** Says it `n` times, one after the other, and returns the status codes. */
async function sayOften(n: number, text: string): Promise<number[]> {
  const codes: number[] = [];
  while (codes.length < n) codes.push((await say(asha, { text })).status);
  return codes;
}
const history = async (): Promise<ChatMessage[]> =>
  (await request(app).get('/api/matches/demo/chat')).body.messages;
const errorBody = (error: string) => ({ error, message: expect.any(String) });
/** Makes all attempts so far look `ms` older. */
const letTimePass = (ms: number) =>
  pool.query("UPDATE rate_events SET at = at - $1 * interval '1 ms'", [ms]);

describe('POST /api/matches/:id/chat', () => {
  it('stores the message, answers with it and sends it to everybody', async () => {
    const res = await say(asha, { text: '  What a shot! 👏 ' });
    expect(res.status).toBe(201);
    const message = {
      id: expect.any(Number),
      user: { id: asha, name: 'Asha' },
      text: 'What a shot! 👏',
      createdAt: expect.any(Number),
    };
    expect(res.body).toEqual({ message });
    expect(Math.abs(res.body.message.createdAt - Date.now())).toBeLessThan(5000);
    expect(published).toEqual([{ type: 'chat', message: res.body.message }]);
    expect(await history()).toEqual([res.body.message]);
  });

  it('stores nothing if the message cannot be sent to the others', async () => {
    busWorks = false;
    expect((await say(asha, { text: 'hello' })).status).toBe(500);
    expect(await history()).toEqual([]);
  });

  it.each([
    ['no text', {}],
    ['an empty text', { text: '' }],
    ['only spaces', { text: ' \n ' }],
    ['only invisible characters', { text: '\u200b\u2060' }],
    ['281 characters', { text: 'a'.repeat(281) }],
    ['a number', { text: 5 }],
    ['a character that cannot be stored', { text: 'a\u0000b' }],
    ['broken JSON', '{'],
  ])('answers 400 for %s', async (_name, body) => {
    const res = await say(asha, body);
    expect(res.status).toBe(400);
    expect(res.body).toEqual(errorBody('invalid_request'));
    expect(published).toEqual([]);
  });

  it('answers 401 if the account of a valid token is gone, so that the page logs in again', async () => {
    const gone = Math.max(asha, dev) + 1000;
    const res = await say(gone, { text: 'hello' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual(errorBody('unauthorized'));
  });

  it('accepts 280 characters, and ignores fields a fan must not choose', async () => {
    const text = 'a'.repeat(280);
    const res = await say(asha, { text, userId: dev, user: { name: 'Dev' }, id: 1 });
    expect(res.status).toBe(201);
    expect(res.body.message).toMatchObject({ text, user: { id: asha, name: 'Asha' } });
  });

  it('answers 422 for abuse, and nobody sees it', async () => {
    const res = await say(asha, { text: 'fuck you' });
    expect(res.status).toBe(422);
    expect(res.body).toEqual(errorBody('message_blocked'));
    expect(published).toEqual([]);
    expect(await history()).toEqual([]);
  });

  it('checks the login first, then the match, then the text, then the limit', async () => {
    const path = '/api/matches/nope/chat';
    expect((await request(app).post(path).send({ text: 'fuck' })).status).toBe(401);
    expect((await say(asha, {}, 'nope')).body).toEqual(errorBody('match_not_found'));
    await sayOften(5, 'hello');
    expect((await say(asha, {})).status).toBe(400);
    expect((await say(asha, { text: 'fuck' })).status).toBe(429);
  });
});

describe('the rate limit', () => {
  it('is 5 messages in 10 seconds, for each fan', async () => {
    expect(await sayOften(5, 'hello')).toEqual([201, 201, 201, 201, 201]);
    const sixth = await say(asha, { text: 'hello' });
    expect(sixth.status).toBe(429);
    expect(sixth.body).toEqual({
      ...errorBody('rate_limited'),
      retryAfterMs: expect.any(Number),
    });
    expect(sixth.body.retryAfterMs).toBeGreaterThan(8000);
    expect(sixth.body.retryAfterMs).toBeLessThanOrEqual(10_000);
    expect(await history()).toHaveLength(5);
    expect((await say(dev, { text: 'hello' })).status).toBe(201);
  });

  it('counts blocked messages too', async () => {
    expect(await sayOften(5, 'fuck')).toEqual([422, 422, 422, 422, 422]);
    expect(await sayOften(1, 'hello')).toEqual([429]);
  });

  it('does not count messages that were empty or refused by the limit', async () => {
    expect(await sayOften(2, '')).toEqual([400, 400]);
    expect(await sayOften(7, 'hello')).toEqual([201, 201, 201, 201, 201, 429, 429]);
    await letTimePass(10_000);
    expect(await sayOften(1, 'hello')).toEqual([201]);
  });

  it('slides: a fan can write again as soon as the oldest message is 10 seconds old', async () => {
    await say(asha, { text: '1' });
    await letTimePass(6000);
    for (const n of range(2, 5)) await say(asha, { text: String(n) });
    const { body } = await say(asha, { text: '6' });
    expect(body.retryAfterMs).toBeGreaterThan(2000);
    expect(body.retryAfterMs).toBeLessThanOrEqual(4000);
    await letTimePass(body.retryAfterMs);
    expect((await say(asha, { text: '6' })).status).toBe(201);
    expect((await say(asha, { text: '7' })).status).toBe(429);
  });

  it('lets exactly 5 of 20 through that come at the same moment', async () => {
    // Storing an attempt takes 50 ms here. Without a lock, others would count before it is stored.
    await pool.query(`
      CREATE FUNCTION wait() RETURNS trigger LANGUAGE plpgsql
        AS 'BEGIN PERFORM pg_sleep(0.05); RETURN NEW; END';
      CREATE TRIGGER slow BEFORE INSERT ON rate_events FOR EACH ROW EXECUTE FUNCTION wait()`);
    const answers = await Promise.all(range(1, 20).map(() => say(asha, { text: 'hello' })));
    await pool.query('DROP FUNCTION wait CASCADE');
    const passed = answers.filter(({ status }) => status === 201);
    expect(passed).toHaveLength(5);
    expect(answers.filter(({ status }) => status === 429)).toHaveLength(15);
    expect(await history()).toHaveLength(5);
  });
});

describe('GET /api/matches/:id/chat', () => {
  it('has the newest 50 messages, the oldest first, for everybody', async () => {
    expect(await history()).toEqual([]);
    await pool.query(
      `INSERT INTO chat_messages (match_id, user_id, text)
       SELECT 'demo', $1, 'message ' || n FROM generate_series(1, 60) n`,
      [dev],
    );
    const messages = await history();
    expect(messages.map(({ text }) => text)).toEqual(range(11, 60).map((n) => `message ${n}`));
    expect(messages[0]).toEqual({
      ...{ id: expect.any(Number), user: { id: dev, name: 'Dev' }, text: 'message 11' },
      createdAt: expect.any(Number),
    });
  });

  it('answers 404 for an unknown match', async () => {
    const res = await request(app).get('/api/matches/nope/chat');
    expect(res.status).toBe(404);
    expect(res.body).toEqual(errorBody('match_not_found'));
  });
});
