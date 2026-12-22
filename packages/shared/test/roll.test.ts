import { beforeAll, describe, expect, it } from 'vitest';
import { commitOf, type Outcome, type RollContext, rollOver, verifyOver } from '../src/roll';
import { applyBall, deriveScoreboard } from '../src/scoring';
import type { InningsState } from '../src/types';
import { chase, newInnings } from './helpers';

const seed = 'a'.repeat(64);
const ctx: RollContext = { cycle: 3, innings: 2, over: 14, counts: '12-30-7' };

/** What the server would store for this over, stopping if the innings ends. */
function bowlOver(outcomes: Outcome[], innings: InningsState = newInnings()) {
  const balls = [];
  for (const { runsBat, extraType, extraRuns, wicket: isOut } of outcomes) {
    if (innings.complete) break;
    const wicket = isOut ? { kind: 'runout' as const, playerOut: innings.striker } : null;
    innings = applyBall(innings, { bowler: 'Bowler', runsBat, extraType, extraRuns, wicket });
    balls.push({ runsBat, extraType, extraRuns, wicket, score: deriveScoreboard(innings) });
  }
  return balls;
}
const isLegal = (o: Outcome) => o.extraType !== 'wide' && o.extraType !== 'noball';

describe('the public promise', () => {
  it('is the SHA-256 of the seed, so anyone can check it with a standard tool', async () => {
    expect(await commitOf('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('rolling an over', () => {
  it('always gives the same over for the same seed and votes', async () => {
    expect(await rollOver(seed, ctx)).toEqual(await rollOver(seed, ctx));
  });

  it('gives another over if anything changes, even by one vote', async () => {
    const original = await rollOver(seed, ctx);
    const changed = await Promise.all([
      rollOver('b' + seed.slice(1), ctx),
      rollOver(seed, { ...ctx, counts: '12-31-7' }),
      rollOver(seed, { ...ctx, over: 15 }),
      rollOver(seed, { ...ctx, innings: 1 }),
      rollOver(seed, { ...ctx, cycle: 4 }),
    ]);
    for (const over of changed) expect(over).not.toEqual(original);
  });

  // Worked out separately in Python with hmac.new(seed, b"244.1.0.0-0-0.<n>", sha256). If this
  // test fails, overs that were already bowled can no longer be checked.
  it('gives the same over as another program that follows the description', async () => {
    const over = await rollOver(seed, { cycle: 244, innings: 1, over: 0, counts: '0-0-0' });
    const dot = { runsBat: 0, extraType: null, extraRuns: 0, wicket: false };
    expect(over).toEqual([
      { ...dot, runsBat: 4, detail: 4165379827 },
      { ...dot, detail: 1629299157 },
      { ...dot, runsBat: 4, detail: 895612011 },
      { ...dot, wicket: true, detail: 1240586400 },
      { ...dot, detail: 4190397023 },
      { ...dot, extraType: 'noball', extraRuns: 1, detail: 256604911 },
      { ...dot, runsBat: 1, detail: 1280095384 },
    ]);
  });
});

describe('3,000 rolled overs', () => {
  let overs: Outcome[][];
  beforeAll(async () => {
    const contexts = Array.from({ length: 3000 }, (_, cycle) => ({ ...ctx, cycle }));
    overs = await Promise.all(contexts.map((c) => rollOver(seed, c)));
  }, 30_000);

  it('have exactly 6 legal balls, the last ball being one of them', () => {
    expect(overs.every((over) => over.filter(isLegal).length === 6)).toBe(true);
    expect(overs.every((over) => isLegal(over.at(-1)!))).toBe(true);
  });

  it('turn a wicket on a free hit into a dot ball', () => {
    let freeHits = 0;
    for (const over of overs) {
      let freeHit = false;
      for (const outcome of over) {
        if (freeHit) {
          freeHits += 1;
          expect(outcome.wicket).toBe(false);
        }
        freeHit = outcome.extraType === 'noball' || (freeHit && !isLegal(outcome));
      }
    }
    expect(freeHits).toBeGreaterThan(100);
  });

  it('follow the planned odds', () => {
    const balls = overs.flat();
    const plain = (runs: number) => (o: Outcome) => !o.extraType && !o.wicket && o.runsBat === runs;
    const extra = (type: string) => (o: Outcome) =>
      o.extraType === type && o.extraRuns === 1 && o.runsBat === 0;
    // The weights add up to 105.5, so each share is weight / 105.5.
    const planned: [string, (o: Outcome) => boolean, number][] = [
      ['dot', plain(0), 34],
      ['one', plain(1), 36],
      ['two', plain(2), 8],
      ['three', plain(3), 1],
      ['four', plain(4), 11],
      ['six', plain(6), 5],
      ['wicket', (o) => o.wicket, 4.5],
      ['wide', extra('wide'), 3],
      ['no-ball', extra('noball'), 1],
      ['bye', extra('bye'), 1],
      ['leg-bye', extra('legbye'), 1],
    ];
    for (const [name, test, weight] of planned) {
      const share = balls.filter(test).length / balls.length;
      expect(Math.abs(share - weight / 105.5), name).toBeLessThan(0.01);
    }
  });
});

describe('checking an over', () => {
  it('accepts the balls that were rolled', async () => {
    const balls = bowlOver(await rollOver(seed, ctx));
    expect(await verifyOver(seed, await commitOf(seed), ctx, balls)).toBe(true);
  });

  it('rejects a seed that is not the promised one, and other votes', async () => {
    const commit = await commitOf(seed);
    const other = 'b'.repeat(64);
    const otherBalls = bowlOver(await rollOver(other, ctx));
    expect(await verifyOver(other, commit, ctx, otherBalls)).toBe(false);
    const balls = bowlOver(await rollOver(seed, ctx));
    expect(await verifyOver(seed, commit, { ...ctx, counts: '12-31-7' }, balls)).toBe(false);
  });

  it('rejects any change to a ball, a missing ball and an extra ball', async () => {
    const commit = await commitOf(seed);
    const balls = bowlOver(await rollOver(seed, ctx));
    const check = (changed: typeof balls) => verifyOver(seed, commit, ctx, changed);
    for (const ball of balls) {
      const wicket = ball.wicket ? null : { kind: 'bowled' as const, playerOut: 'P1' };
      const checkWith = (change: object) =>
        check(balls.map((b) => (b === ball ? { ...ball, ...change } : b)));
      expect(await checkWith({ runsBat: ball.runsBat + 1 })).toBe(false);
      expect(await checkWith({ extraRuns: ball.extraRuns + 1 })).toBe(false);
      expect(await checkWith({ extraType: 'noball' })).toBe(false);
      expect(await checkWith({ wicket })).toBe(false);
    }
    expect(await check(balls.slice(0, -1))).toBe(false);
    expect(await check([])).toBe(false);
    expect(await check([...balls, balls[0]!])).toBe(false);
  });

  it('accepts a shorter over only if the innings ended with it', async () => {
    const outcomes = await rollOver(seed, ctx);
    const scoring = outcomes.findIndex((o) => o.runsBat + o.extraRuns > 0);
    expect(scoring).toBeLessThan(outcomes.length - 1); // or this seed would prove nothing
    const balls = bowlOver(outcomes, chase(0)); // one run wins
    expect(balls).toHaveLength(scoring + 1);
    expect(await verifyOver(seed, await commitOf(seed), ctx, balls)).toBe(true);
  });
});
