import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLlm, type Purpose } from '../src/ai/llm';
import { migrate } from '../src/db/migrate';
import { createPool } from '../src/db/pool';
import { range } from './balls';
import { hangs, refuses, says, sends, stallsHalfway, startFakeLlm } from './fakeLlm';
import { createTestDb } from './testDb';

let pool: pg.Pool;
let url: string;
let drop: () => Promise<void>;
let fake: Awaited<ReturnType<typeof startFakeLlm>>;
let log: string[];

beforeAll(async () => {
  ({ pool, url, drop } = await createTestDb());
  await migrate(pool);
  fake = await startFakeLlm();
});
afterAll(async () => {
  await fake.stop();
  await drop();
});
beforeEach(async () => {
  await pool.query('TRUNCATE llm_usage');
  fake.requests.length = 0;
  fake.reply = says('ok');
  log = [];
  const write = (...parts: unknown[]) => void log.push(parts.join(' '));
  vi.spyOn(console, 'error').mockImplementation(write);
  vi.spyOn(console, 'log').mockImplementation(write);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const calls = async (purpose: Purpose) =>
  (await pool.query('SELECT calls FROM llm_usage WHERE purpose = $1', [purpose])).rows[0]?.calls;

describe('one call', () => {
  it('sends the instructions and the input apart, with the key, and gives back the text', async () => {
    fake.reply = says('  Kale is batting well.\n');
    const llm = createLlm(pool, fake.config());
    expect(await llm('ask', 'Be short.', 'Who bats?')).toBe('Kale is batting well.');
    expect(fake.requests).toEqual([
      {
        path: 'POST /v1/chat/completions',
        key: 'Bearer secret-key',
        body: {
          model: 'some-model',
          messages: [
            { role: 'system', content: 'Be short.' },
            { role: 'user', content: 'Who bats?' },
          ],
        },
      },
    ]);
    expect(log).toEqual([]);
  });

  it('works with a slash at the end of the address, too', async () => {
    const config = fake.config();
    await createLlm(pool, { ...config, baseUrl: `${config.baseUrl}/` })('ask', 'a', 'b');
    expect(fake.requests[0]!.path).toBe('POST /v1/chat/completions');
  });

  it.each([
    ['a wrong key', refuses(401), 'status 401'],
    ['a provider that is broken', refuses(500), 'status 500'],
    ['an answer that is not JSON', sends('<html>'), 'JSON'],
    ['an answer without choices', sends('{}'), 'no text'],
    ['an answer without text', says(null), 'no text'],
    ['an empty answer', says(' \n'), 'no text'],
  ])('gives null for %s, and logs the reason', async (_name, reply, reason) => {
    fake.reply = reply;
    expect(await createLlm(pool, fake.config())('ask', 'Be short.', 'my question')).toBeNull();
    expect(log).toEqual([expect.stringContaining('LLM ask: ')]);
    expect(log[0]).toContain(reason);
    expect(log[0]).not.toMatch(/secret-key|my question/);
  });

  it('gives null if there is no provider at the address, or no database', async () => {
    const nobody = { ...fake.config(), baseUrl: 'http://localhost:1/v1' };
    expect(await createLlm(pool, nobody)('ask', 'a', 'b')).toBeNull();
    const closed = createPool(url);
    await closed.end();
    expect(await createLlm(closed, fake.config())('ask', 'a', 'b')).toBeNull();
    expect(log).toHaveLength(2);
    expect(fake.requests).toEqual([]);
  });

  it.each([
    ['never answers', hangs],
    ['stops in the middle of its answer', stallsHalfway],
  ])('gives up on a chat message after 700 ms if the provider %s', async (_name, reply) => {
    fake.reply = reply;
    const start = performance.now();
    expect(await createLlm(pool, fake.config())('moderation', 'a', 'b')).toBeNull();
    const took = performance.now() - start;
    expect(took).toBeGreaterThan(600);
    expect(took).toBeLessThan(1200);
    expect(log[0]).toContain('timeout');
  });
});

describe('the hourly budget', () => {
  it('holds for two servers together, also for 20 calls at the same moment', async () => {
    const otherPool = createPool(url);
    const servers = [pool, otherPool].map((p) => createLlm(p, fake.config({ ask: 7 })));
    const answers = await Promise.all(range(1, 20).map((n) => servers[n % 2]!('ask', 'a', 'b')));
    await otherPool.end();
    expect(answers.filter((answer) => answer === 'ok')).toHaveLength(7);
    expect(answers.filter((answer) => answer === null)).toHaveLength(13);
    expect(fake.requests).toHaveLength(7);
    expect(log).toEqual([expect.stringContaining('LLM ask: the 7 calls of this hour are used up')]);
  });

  it('is separate for each purpose, and 0 turns one off', async () => {
    const llm = createLlm(pool, fake.config({ commentary: 1, moderation: 0 }));
    expect(await llm('commentary', 'a', 'b')).toBe('ok');
    expect(await llm('commentary', 'a', 'b')).toBeNull();
    expect(await llm('moderation', 'a', 'b')).toBeNull();
    expect(await llm('ask', 'a', 'b')).toBe('ok');
    expect(fake.requests).toHaveLength(2);
  });

  it('starts again with the next hour', async () => {
    const llm = createLlm(pool, fake.config({ ask: 1 }));
    await llm('ask', 'a', 'b');
    expect(await llm('ask', 'a', 'b')).toBeNull();
    await pool.query("UPDATE llm_usage SET hour = hour - interval '1 hour'");
    expect(await llm('ask', 'a', 'b')).toBe('ok');
  });

  it('counts calls that fail, because the provider counts them too', async () => {
    fake.reply = refuses(500);
    await createLlm(pool, fake.config())('ask', 'a', 'b');
    expect(await calls('ask')).toBe(1);
  });
});

describe('when the provider says "too many" (429)', () => {
  it('commentary and summaries stop first and longest, then the chat check, and questions never', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const llm = createLlm(pool, fake.config());
    fake.reply = refuses(429);
    expect(await llm('ask', 'a', 'b')).toBeNull();
    fake.reply = says('ok');

    const working = async () => {
      const purposes: Purpose[] = ['ask', 'moderation', 'commentary', 'summary'];
      const answers = await Promise.all(purposes.map((purpose) => llm(purpose, 'a', 'b')));
      return purposes.filter((_, i) => answers[i] === 'ok');
    };
    const minutesLater = (n: number) => vi.setSystemTime(Date.now() + n * 60_000);
    expect(await working()).toEqual(['ask']);
    minutesLater(1);
    expect(await working()).toEqual(['ask', 'moderation']);
    minutesLater(8.9);
    expect(await working()).toEqual(['ask', 'moderation']);
    minutesLater(0.1);
    expect(await working()).toEqual(['ask', 'moderation', 'commentary', 'summary']);
    // What was not sent is not counted either.
    expect(await calls('commentary')).toBe(1);
  });
});
