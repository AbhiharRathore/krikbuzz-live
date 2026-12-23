import type { Ball } from '@krikbuzz/shared/types';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { withTransaction } from '../src/db/pool';
import { type Bus, createPgBus } from '../src/realtime/bus';
import { fakeBall, range } from './balls';
import { createTestDb } from './testDb';

let pool: pg.Pool;
let url: string;
let drop: () => Promise<void>;
let bus: Bus;
let received: Ball[];

beforeAll(async () => {
  ({ pool, url, drop } = await createTestDb());
});
afterAll(() => drop());
beforeEach(async () => {
  received = [];
  bus = createPgBus(url);
  bus.subscribe((message) => received.push(message as Ball));
  await isListening();
});
afterEach(async () => {
  await bus.stop();
  vi.restoreAllMocks();
});

const LISTENERS = `FROM pg_stat_activity WHERE datname = current_database() AND query LIKE 'LISTEN%'`;
const isListening = () =>
  vi.waitFor(
    async () => expect((await pool.query(`SELECT 1 ${LISTENERS}`)).rowCount).toBe(1),
    5000,
  );
const publish = (ball: Ball) => withTransaction(pool, (client) => bus.publish(client, ball));

it('delivers balls complete and in the order they were stored', async () => {
  for (const seq of range(1, 20)) await publish(fakeBall(seq));
  await vi.waitFor(() => expect(received).toHaveLength(20));
  expect(received).toEqual(range(1, 20).map((seq) => fakeBall(seq)));
});

it('never announces a ball whose transaction failed', async () => {
  const failing = withTransaction(pool, async (client) => {
    await bus.publish(client, fakeBall(1));
    throw new Error('not stored');
  });
  await expect(failing).rejects.toThrow('not stored');
  await publish(fakeBall(2));
  await vi.waitFor(() => expect(received).not.toHaveLength(0));
  expect(received.map((b) => b.seq)).toEqual([2]);
});

it('connects again by itself when its connection is killed', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { rows } = await pool.query(`SELECT pid ${LISTENERS}`);
  await pool.query('SELECT pg_terminate_backend($1)', [rows[0].pid]);
  await vi.waitFor(async () => {
    const now = await pool.query(`SELECT pid ${LISTENERS}`);
    expect(now.rows[0]?.pid).toBeTypeOf('number');
    expect(now.rows[0].pid).not.toBe(rows[0].pid);
  }, 5000);
  await publish(fakeBall(3));
  await vi.waitFor(() => expect(received.map((b) => b.seq)).toEqual([3]));
});
