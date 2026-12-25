import { type ChildProcess, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import { commitOf, verifyOver } from '@krikbuzz/shared/roll';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrate } from '../src/db/migrate';
import { createPool } from '../src/db/pool';
import { seed } from '../src/db/seed';
import { listBalls } from '../src/matches/repo';
import type { BusMessage } from '../src/realtime/bus';
import { startTicker, tick } from '../src/simulator/ticker';
import { range } from './balls';
import { bowl, createTestDb, fillHistory, noBus } from './testDb';

let pool: pg.Pool;
let url: string;
let drop: () => Promise<void>;

beforeAll(async () => {
  ({ pool, url, drop } = await createTestDb());
  await migrate(pool);
});
afterAll(() => drop());
beforeEach(async () => {
  await pool.query('TRUNCATE matches, users, over_rolls CASCADE');
  await seed(pool, { adminEmail: 'admin@example.com', adminPassword: 'admin-pass', demoFan: null });
});
afterEach(() => vi.restoreAllMocks());

const match = async () => (await pool.query('SELECT * FROM matches')).rows[0];
const balls = async () => (await pool.query('SELECT * FROM balls ORDER BY seq')).rows;
const seqs = async () => (await balls()).map((b) => b.seq);
const rolls = async () =>
  (await pool.query('SELECT * FROM over_rolls ORDER BY cycle, innings, over')).rows;
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const setMatch = (sql: string) => pool.query(`UPDATE matches SET ${sql}`);
const waitForBalls = (n: number) =>
  vi.waitFor(async () => expect((await balls()).length).toBeGreaterThanOrEqual(n), 10_000);

describe('one tick', () => {
  it('stores a ball, returns it, and saves the match with it', async () => {
    await bowl(pool, 9);
    const ball = await tick(pool, noBus, 'demo');
    expect(ball).toMatchObject({ type: 'ball', seq: 10, matchId: 'demo', cycle: 1, innings: 1 });
    // The same format as over REST. Only the commentary comes later (decision A57).
    const [kept] = await listBalls(pool, 'demo', 9);
    expect(kept).toMatchObject({ commentary: expect.any(String), commentarySource: 'template' });
    expect(ball).toEqual({ ...kept, commentary: null, commentarySource: null });
    expect(await seqs()).toEqual(upTo(10));

    const { last_seq, cycle, cur_innings, cur_over, state } = await match();
    expect({ last_seq, cycle, cur_innings, cur_over }).toEqual({
      last_seq: 10,
      cycle: 1,
      cur_innings: 1,
      cur_over: ball!.over,
    });
    const { runs, wickets, legalBalls } = state.innings;
    expect((await balls()).at(-1).score).toMatchObject({ runs, wickets, legalBalls });
  });

  it('announces a ball in the transaction that stores it, so nobody hears of a lost ball', async () => {
    const stored: (number | null)[] = [];
    const bus = {
      ...noBus,
      async publish(client: pg.ClientBase, message: BusMessage) {
        if (message.type !== 'ball') return;
        // Until it is committed, only its own transaction can see the ball.
        for (const db of [client, pool]) {
          const { rowCount } = await db.query('SELECT 1 FROM balls WHERE seq = $1', [message.seq]);
          stored.push(rowCount);
        }
      },
    };
    await tick(pool, bus, 'demo');
    expect(stored).toEqual([1, 0]);
  });

  it('does nothing before the next ball is due', async () => {
    expect(await tick(pool, noBus, 'demo')).not.toBeNull();
    expect(await tick(pool, noBus, 'demo')).toBeNull();
    expect(await seqs()).toEqual([1]);
  });

  it('bowls one ball when many servers try at the same moment', async () => {
    const other = createPool(url);
    const results = await Promise.all(
      upTo(8).map((i) => tick(i % 2 ? pool : other, noBus, 'demo')),
    );
    await other.end();
    expect(results.filter((ball) => ball !== null)).toHaveLength(1);
    expect(await seqs()).toEqual([1]);
  });

  it('keeps its rhythm when a ball is a little late', async () => {
    await setMatch(`next_ball_at = now() - interval '900 ms'`);
    const due = (await match()).next_ball_at.getTime();
    await tick(pool, noBus, 'demo');
    expect((await match()).next_ball_at.getTime() - due).toBe(2000);
  });

  it('bowls one ball after a long stop, not a burst to catch up', async () => {
    await setMatch(`next_ball_at = now() - interval '1 hour'`);
    expect(await tick(pool, noBus, 'demo')).not.toBeNull();
    expect(await tick(pool, noBus, 'demo')).toBeNull();
  });

  it('changes nothing if storing the ball fails, so seq has no gaps', async () => {
    await bowl(pool, 1);
    const before = await match();
    // Occupy seq 2, so the next insert breaks the primary key.
    await pool.query(
      `INSERT INTO balls (match_id, seq, cycle, innings, over, ball_in_over, batter, non_striker,
         bowler, is_legal, score) VALUES ('demo', 2, 1, 1, 0, 1, 'x', 'y', 'z', true, '{}')`,
    );
    await expect(tick(pool, noBus, 'demo')).rejects.toMatchObject({ code: '23505' });
    expect(await match()).toEqual(before);

    await pool.query('DELETE FROM balls WHERE seq = 2');
    await tick(pool, noBus, 'demo');
    expect(await seqs()).toEqual([1, 2]);
  });

  it('starts a new match if the saved one has the format of an older version', async () => {
    await setMatch(`last_seq = 500, cycle = 7, state = '{"innings": {}, "rng": 1}'`);
    expect(await tick(pool, noBus, 'demo')).toMatchObject({
      seq: 501,
      cycle: 8,
      innings: 1,
      over: 0,
    });
  });
});

describe('old balls', () => {
  it('are deleted when a new match starts, keeping the newest 2,000', async () => {
    await fillHistory(pool, 2600);
    await bowl(pool, 1); // the first ball of a new match
    expect(await seqs()).toEqual(upTo(2001).map((n) => n + 600)); // 2,000 old ones and the new one
    await bowl(pool, 1);
    expect(await seqs()).toHaveLength(2002); // not on every ball
  });
});

describe('the roll behind every over', () => {
  it('promises all 40 overs at the start of a match, and shows no seed yet', async () => {
    await bowl(pool, 1);
    const all = await rolls();
    expect(all).toHaveLength(40);
    expect(new Set(all.map((r) => r.seed)).size).toBe(40);
    for (const roll of all) {
      expect(roll.seed).toMatch(/^[0-9a-f]{64}$/);
      expect(roll.commit).toBe(await commitOf(roll.seed));
      expect(roll.revealed_at).toBeNull();
    }
    expect(all.filter((r) => r.counts !== null)).toHaveLength(1); // only the over being bowled
  });

  it('counts the votes for an over at its first ball', async () => {
    await pool.query(
      `INSERT INTO users (email, password_hash, name)
       SELECT n || '@example.com', 'x', 'Fan' FROM generate_series(1, 6) n`,
    );
    await pool.query(
      `INSERT INTO predictions (match_id, user_id, cycle, innings, over, bucket)
       SELECT 'demo', id, 1, 1, 0,
         (ARRAY['0-5','6-10','6-10','11+','11+','11+'])[row_number() OVER (ORDER BY id)]
       FROM users WHERE role = 'fan'`,
    );
    // Votes for other overs and matches must not count.
    await pool.query(
      `INSERT INTO predictions (match_id, user_id, cycle, innings, over, bucket)
       SELECT 'demo', id, c, i, o, '0-5' FROM users, (VALUES (2,1,0), (1,2,0), (1,1,1)) v(c, i, o)`,
    );
    await bowl(pool, 1);
    expect((await rolls())[0].counts).toBe('1-2-3');
  });

  it('lets anyone verify every finished over of a match, and loops without resetting seq', async () => {
    while ((await match()).cycle === 1) await bowl(pool, 5);
    const all = await balls();
    expect(all.map((b) => b.seq)).toEqual(upTo(all.length));

    let checked = 0;
    for (const { cycle, innings, over, seed, commit, counts, revealed_at } of await rolls()) {
      const bowled = all.filter(
        (b) => b.cycle === cycle && b.innings === innings && b.over === over,
      );
      if (cycle === 2) continue;
      // Shown once the over has ended; never if it was not bowled.
      expect(revealed_at !== null).toBe(bowled.length > 0);
      if (bowled.length === 0) continue;
      const seen = bowled.map((b) => ({
        runsBat: b.runs_bat,
        extraType: b.extra_type,
        extraRuns: b.extra_runs,
        wicket: b.wicket,
        score: b.score,
      }));
      expect(await verifyOver(seed, commit, { cycle, innings, over, counts }, seen)).toBe(true);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(20);
  }, 60_000); // a whole match, about 250 transactions
});

describe('the ticker', () => {
  it('keeps bowling, stops when told, and a restart continues the match', async () => {
    await setMatch('interval_ms = 20');
    const first = startTicker(url, noBus, 'demo');
    await waitForBalls(5);
    await first.stop();
    const stoppedAt = (await balls()).length;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await balls()).toHaveLength(stoppedAt);

    const second = startTicker(url, noBus, 'demo');
    await waitForBalls(stoppedAt + 3);
    await second.stop();
    const all = await balls();
    expect(all.map((b) => b.seq)).toEqual(upTo(all.length));
    const legal = all.filter((b) => b.is_legal && b.innings === 1).length;
    expect(all.at(-1).score.legalBalls).toBe(legal);
  });

  it('shows every ball to whoever writes the summaries, once it is stored', async () => {
    await setMatch('interval_ms = 20');
    const seen: [seq: number, stored: number][] = [];
    const ticker = startTicker(url, noBus, 'demo', undefined, async ({ seq }) => {
      seen.push([seq, (await balls()).length]);
    });
    await waitForBalls(4);
    await ticker.stop();
    expect(seen.length).toBeGreaterThan(2);
    for (const [i, [seq, stored]] of seen.entries()) {
      expect(seq).toBe(i + 1);
      expect(stored).toBeGreaterThanOrEqual(seq);
    }
  });

  it('bowls on time while visitors use every connection of the server', async () => {
    await setMatch('interval_ms = 20');
    const visitors = await Promise.all(range(1, pool.options.max!).map(() => pool.connect()));
    const ticker = startTicker(url, noBus, 'demo');
    try {
      await vi.waitFor(async () => {
        const { rows } = await visitors[0]!.query('SELECT last_seq FROM matches');
        expect(rows[0].last_seq).toBeGreaterThan(5);
      }, 3000);
    } finally {
      for (const visitor of visitors) visitor.release();
      await ticker.stop();
    }
  });

  it('carries on after an error, without printing secret seeds', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await setMatch('interval_ms = 20');
    // Postgres then rejects the new seeds, and puts the whole rejected row in the error.
    await pool.query('ALTER TABLE over_rolls ADD CONSTRAINT broken CHECK (cycle < 0)');
    const ticker = startTicker(url, noBus, 'demo');
    await vi.waitFor(() => expect(logged).toHaveBeenCalled(), 5000);
    await pool.query('ALTER TABLE over_rolls DROP CONSTRAINT broken');
    await waitForBalls(2);
    await ticker.stop();
    expect((await seqs())[0]).toBe(1);
    const output = logged.mock.calls.flat().map((part) => inspect(part));
    expect(output.join()).toContain('broken');
    expect(output.join()).not.toMatch(/[0-9a-f]{64}/);
  });

  it('survives one server being killed while a second runs and a third joins', async () => {
    await setMatch('interval_ms = 40');
    const start = (await match()).next_ball_at.getTime();
    const script = fileURLToPath(new URL('./tickerProcess.ts', import.meta.url));
    const servers: ChildProcess[] = [];
    const startServer = () => {
      const server = spawn(process.execPath, ['--import', 'tsx', script, url], {
        stdio: 'inherit',
      });
      servers.push(server);
      return server;
    };
    try {
      const first = startServer();
      startServer();
      await waitForBalls(40);
      first.kill('SIGKILL');
      startServer();
      await waitForBalls(120);
    } finally {
      const ended = servers.map((s) => new Promise((resolve) => s.once('exit', resolve)));
      const running = servers.filter((s) => s.exitCode === null && s.signalCode === null);
      for (const server of running) server.kill('SIGKILL');
      await Promise.all(ended.filter((_, i) => running.includes(servers[i]!)));
    }
    const all = await balls();
    expect(all.map((b) => b.seq)).toEqual(upTo(all.length));
    // Every ball moved the clock by at least one interval, so servers never add up to a faster pace.
    const elapsed = (await match()).next_ball_at.getTime() - start;
    expect(elapsed).toBeGreaterThanOrEqual(all.length * 40);
  }, 30_000);
});
