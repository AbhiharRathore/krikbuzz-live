import { compare } from 'bcrypt';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate';
import { seed } from '../src/db/seed';
import { createTestDb } from './testDb';

const admin = {
  adminEmail: 'admin@example.com',
  adminPassword: 'first-password',
  demoFan: null,
};
const withFan = { ...admin, demoFan: { email: 'fan@example.com', password: 'fan-password' } };
let pool: pg.Pool;
let drop: () => Promise<void>;

beforeAll(async () => {
  ({ pool, drop } = await createTestDb());
  await migrate(pool);
});
afterAll(() => drop());
beforeEach(() => pool.query('TRUNCATE users, matches CASCADE'));

const one = async (sql: string) => (await pool.query(sql)).rows[0];

it('creates the demo match', async () => {
  await seed(pool, admin);
  expect(await one('SELECT id, cycle, last_seq, state FROM matches')).toEqual({
    id: 'demo',
    cycle: 1,
    last_seq: 0,
    state: {},
  });
});

it('does not reset a match in progress', async () => {
  await seed(pool, admin);
  await pool.query(`UPDATE matches SET cycle = 3, last_seq = 1042, state = '{"over": 14}'`);
  await seed(pool, admin);
  expect(await one('SELECT cycle, last_seq, state FROM matches')).toEqual({
    cycle: 3,
    last_seq: 1042,
    state: { over: 14 },
  });
});

it('gives a match in progress the team names of today', async () => {
  await seed(pool, admin);
  const names = await one('SELECT title, team_a, team_b FROM matches');
  await pool.query(
    `UPDATE matches SET title = 'Old A v Old B', team_a = 'Old A', team_b = 'Old B'`,
  );
  await seed(pool, admin);
  expect(await one('SELECT title, team_a, team_b FROM matches')).toEqual(names);
});

it('creates the admin with a hashed password', async () => {
  await seed(pool, admin);
  const user = await one('SELECT * FROM users');
  expect(user).toMatchObject({ email: 'admin@example.com', role: 'admin' });
  expect(user.password_hash).not.toContain('first-password');
  expect(await compare('first-password', user.password_hash)).toBe(true);
});

it('updates the admin password when the environment changes, keeping one account', async () => {
  await seed(pool, admin);
  await seed(pool, { ...admin, adminPassword: 'second-password' });
  const { rows } = await pool.query('SELECT password_hash FROM users');
  expect(rows).toHaveLength(1);
  expect(await compare('second-password', rows[0].password_hash)).toBe(true);
});

it('takes over the admin email if a fan signed up with it, so their password stops working', async () => {
  await pool.query(
    `INSERT INTO users (email, password_hash, name) VALUES ('admin@example.com', 'fan-hash', 'Fan')`,
  );
  await seed(pool, admin);
  const user = await one('SELECT role, password_hash FROM users');
  expect(user.role).toBe('admin');
  expect(await compare('first-password', user.password_hash)).toBe(true);
});

it('creates the demo fan as a normal fan, next to the admin', async () => {
  await seed(pool, withFan);
  const { rows } = await pool.query('SELECT email, role, password_hash FROM users ORDER BY email');
  expect(rows.map((r) => [r.email, r.role])).toEqual([
    ['admin@example.com', 'admin'],
    ['fan@example.com', 'fan'],
  ]);
  expect(await compare('fan-password', rows[1].password_hash)).toBe(true);
});

it('resets the demo fan to the environment on every deploy, keeping the same account', async () => {
  await seed(pool, withFan);
  const before = await one(`SELECT id FROM users WHERE email = 'fan@example.com'`);
  await pool.query(`UPDATE users SET role = 'admin' WHERE email = 'fan@example.com'`);
  await seed(pool, { ...admin, demoFan: { email: 'fan@example.com', password: 'new-password' } });
  const after = await one(`SELECT * FROM users WHERE email = 'fan@example.com'`);
  expect(after).toMatchObject({ id: before.id, role: 'fan' });
  expect(await compare('new-password', after.password_hash)).toBe(true);
});

it('the database allows one prediction per fan per over, and another in the next cycle', async () => {
  await seed(pool, admin);
  const predict = (cycle: number) =>
    pool.query(
      `INSERT INTO predictions (match_id, user_id, cycle, innings, over, bucket)
       SELECT 'demo', id, $1, 1, 5, '6-10' FROM users`,
      [cycle],
    );
  await predict(1);
  await expect(predict(1)).rejects.toMatchObject({ code: '23505' });
  await expect(predict(2)).resolves.toMatchObject({ rowCount: 1 });
});
