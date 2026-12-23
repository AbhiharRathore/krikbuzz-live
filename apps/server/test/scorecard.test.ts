import { deriveScoreboard } from '@krikbuzz/shared/scoring';
import type { Ball, InningsCard } from '@krikbuzz/shared/types';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { migrate } from '../src/db/migrate';
import { seed } from '../src/db/seed';
import { listBalls } from '../src/matches/repo';
import { buildScorecard } from '../src/matches/scorecard';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { startNewMatch } from '../src/simulator/controls';
import { TEAMS } from '../src/simulator/roster';
import { fakeBall, range } from './balls';
import { playMatch } from './simulate';
import { bowl, createTestDb, noBus } from './testDb';

const numbered = (cycle: number): Ball[] =>
  playMatch(cycle).balls.map((ball, i) => fakeBall(101 + i, ball));
const sum = <T>(list: T[], value: (item: T) => number) =>
  list.reduce((total, item) => total + value(item), 0);
const legalBalls = (overs: string) => {
  const [full, rest] = overs.split('.').map(Number);
  return full! * 6 + rest!;
};

describe('the scorecard of a match', () => {
  it('agrees with the balls and the score, in 60 matches', () => {
    for (const cycle of range(1, 60)) {
      const balls = numbered(cycle);
      const { asOfSeq, firstSeq, innings } = buildScorecard(balls);
      expect([firstSeq, asOfSeq]).toEqual([101, 100 + balls.length]);
      expect(innings.map((card) => card.innings)).toEqual([1, 2]);
      for (const card of innings) {
        checkCard(
          card,
          balls.filter((ball) => ball.innings === card.innings),
        );
      }
    }
  });

  function checkCard({ score, extras, batting, bowling }: InningsCard, balls: Ball[]) {
    expect(score).toEqual(balls.at(-1)!.score);
    expect(sum(batting, ({ runs }) => runs) + extras).toBe(score.runs);
    expect(batting.filter(({ out }) => out)).toHaveLength(score.wickets);
    expect(sum(bowling, ({ overs }) => legalBalls(overs))).toBe(score.legalBalls);
    for (const { name, runs, balls: faced, out } of batting) {
      const own = balls.filter(({ batter }) => batter === name);
      expect(runs).toBe(sum(own, ({ runsBat }) => runsBat));
      expect(faced).toBe(own.filter(({ extraType }) => extraType !== 'wide').length);
      const last = balls.find(({ wicket }) => wicket?.playerOut === name);
      const { kind, fielder } = last?.wicket ?? {};
      expect(out).toEqual(last ? { kind, fielder, bowler: last.bowler } : null);
    }
    for (const { name, wickets } of bowling) {
      const own = balls.filter(({ bowler }) => bowler === name);
      const credited = own.filter(({ wicket }) => wicket && wicket.kind !== 'runout');
      expect(wickets).toBe(credited.length);
    }
  }

  it('names the teams, and has the batters in the order in which they came in', () => {
    const odd = buildScorecard(numbered(1)).innings;
    const even = buildScorecard(numbered(2)).innings;
    expect(odd.map(({ battingTeam }) => battingTeam)).toEqual([TEAMS.a.name, TEAMS.b.name]);
    expect(even.map(({ battingTeam }) => battingTeam)).toEqual([TEAMS.b.name, TEAMS.a.name]);
    const names = odd[0]!.batting.map(({ name }) => name);
    expect(names).toEqual(TEAMS.a.players.slice(0, names.length));
  });

  it('has both batters from the first ball on, but only the innings that has begun', () => {
    const [first] = numbered(1);
    const { innings } = buildScorecard([first!]);
    expect(innings).toHaveLength(1);
    expect(innings[0]!.batting).toHaveLength(first!.wicket ? 3 : 2);
    expect(innings[0]!.bowling.map(({ name }) => name)).toEqual([first!.bowler]);
  });

  it('is empty before the first ball', () => {
    expect(buildScorecard([])).toEqual({ asOfSeq: 0, firstSeq: 0, innings: [] });
  });
});

describe('GET /api/matches/:id/scorecard', () => {
  let pool: pg.Pool;
  let drop: () => Promise<void>;
  let ring: RingBuffer;

  beforeAll(async () => {
    ({ pool, drop } = await createTestDb());
    await migrate(pool);
  });
  afterAll(() => drop());
  beforeEach(async () => {
    await pool.query('TRUNCATE matches, users, over_rolls CASCADE');
    await seed(pool, { adminEmail: 'a@example.com', adminPassword: 'admin-pass', demoFan: null });
    ring = new RingBuffer();
  });
  const catchUp = async () => {
    for (const ball of await listBalls(pool, 'demo', ring.latestSeq)) ring.add(ball);
  };
  const server = () => createApp({ pool, jwtSecret: 'x'.repeat(32), ring, bus: noBus });
  const get = (app = server(), id = 'demo') => request(app).get(`/api/matches/${id}/scorecard`);

  it('needs no login, and follows every ball', async () => {
    const app = server();
    const before = await get(app);
    expect(before.status).toBe(200);
    expect(before.body).toEqual({ asOfSeq: 0, firstSeq: 0, innings: [] });
    for (const seq of [3, 4]) {
      await bowl(pool, seq - ring.latestSeq);
      await catchUp();
      const { body } = await get(app);
      expect(body).toMatchObject({ asOfSeq: seq, firstSeq: 1 });
      const { rows } = await pool.query('SELECT state FROM matches');
      expect(body.innings[0].score).toEqual(deriveScoreboard(rows[0].state.innings));
    }
  });

  it('forgets the last match when the next one starts', async () => {
    await bowl(pool, 5);
    await startNewMatch(pool, noBus, 'demo');
    await bowl(pool, 1);
    await catchUp();
    const { body } = await get();
    expect(body).toMatchObject({ firstSeq: 6, asOfSeq: 7 });
    expect(body.innings).toHaveLength(1);
    expect(body.innings[0].battingTeam).toBe(TEAMS.b.name);
  });

  it('answers 404 for an unknown match', async () => {
    const { status, body } = await get(server(), 'nope');
    expect(status).toBe(404);
    expect(body).toEqual({ error: 'match_not_found', message: expect.any(String) });
  });
});
