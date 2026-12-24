import type { Express } from 'express';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createLlm } from '../src/ai/llm';
import { createApp } from '../src/app';
import { signToken } from '../src/auth/tokens';
import { migrate } from '../src/db/migrate';
import { seed } from '../src/db/seed';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { hangs, refuses, says, startFakeLlm } from './fakeLlm';
import { createTestDb, noBus } from './testDb';

const SECRET = 'test-secret-that-is-32-characters';
/** An insult that has no word from the blocklist. */
const SLY = 'go home, nobody here likes people like you';

let app: Express;
let pool: pg.Pool;
let drop: () => Promise<void>;
let fake: Awaited<ReturnType<typeof startFakeLlm>>;
let asha: number;
let log: string[];

beforeAll(async () => {
  ({ pool, drop } = await createTestDb());
  await migrate(pool);
  fake = await startFakeLlm();
});
afterAll(async () => {
  await fake.stop();
  await drop();
});
beforeEach(async () => {
  await pool.query('TRUNCATE matches, users, rate_events, llm_usage CASCADE');
  await seed(pool, { adminEmail: 'admin@example.com', adminPassword: 'admin-pass', demoFan: null });
  const { rows } = await pool.query(
    "INSERT INTO users (email, password_hash, name) VALUES ('a@x.com', 'x', 'Asha') RETURNING id",
  );
  asha = rows[0].id;
  // A new one for each test, because it remembers a "too many" from the provider.
  const llm = createLlm(pool, fake.config());
  app = createApp({ pool, jwtSecret: SECRET, ring: new RingBuffer(), bus: noBus, llm });
  fake.requests.length = 0;
  fake.reply = says('ok');
  log = [];
  vi.spyOn(console, 'error').mockImplementation((...parts) => void log.push(parts.join(' ')));
});
afterEach(() => void vi.restoreAllMocks());

const say = (text: string) =>
  request(app)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${signToken({ id: asha, role: 'fan' }, SECRET)}`)
    .send({ text });
const stored = async () =>
  (await pool.query('SELECT text FROM chat_messages')).rows.map(({ text }) => text);

it.each(['abuse', 'hate', 'sexual', 'Abuse.', '"hate"\n'])(
  'blocks a message that the AI calls %j, like one from the blocklist',
  async (category) => {
    fake.reply = says(category);
    const res = await say(SLY);
    expect(res.status).toBe(422);
    expect(res.body).toEqual({ error: 'message_blocked', message: expect.any(String) });
    expect(await stored()).toEqual([]);
  },
);

it('lets a message through that the AI calls ok', async () => {
  expect((await say('What a shot!')).status).toBe(201);
  expect(await stored()).toEqual(['What a shot!']);
  expect(log).toEqual([]);
});

it.each(['spam', 'This is not abuse.', 'no hate here', 'okabuse'])(
  'lets a message through, and logs it, if the AI answers with something else: %s',
  async (answer) => {
    fake.reply = says(answer);
    expect((await say('test message')).status).toBe(201);
    expect(log).toEqual([expect.stringContaining('none of the four words')]);
    expect(log[0]).not.toContain('test message');
  },
);

it.each([
  ['is broken', refuses(500)],
  ['has had too many questions', refuses(429)],
  ['does not answer in time', hangs],
])('lets a message through if the provider %s', async (_name, reply) => {
  fake.reply = reply;
  expect((await say('What a shot!')).status).toBe(201);
  expect(await stored()).toEqual(['What a shot!']);
});

it('still blocks the words on the list without the AI, and does not ask it', async () => {
  fake.reply = refuses(500);
  expect((await say('fuck you')).status).toBe(422);
  expect(fake.requests).toEqual([]);
});

it('answers 429 to the 6th message in a row, also while the AI hangs', async () => {
  fake.reply = hangs;
  const codes: number[] = [];
  for (const n of [1, 2, 3, 4, 5, 6]) codes.push((await say(`message ${n}`)).status);
  expect(codes).toEqual([201, 201, 201, 201, 201, 429]);
  expect(fake.requests).toHaveLength(5);
});

it('tells the AI what was written, and not who wrote it', async () => {
  await say('  What a shot!  ');
  const { messages } = fake.requests[0]!.body;
  expect(messages.map(({ role }) => role)).toEqual(['system', 'user']);
  expect(messages[1]!.content).toBe('What a shot!');
  expect(JSON.stringify(fake.requests)).not.toMatch(/asha|a@x\.com/i);
});
