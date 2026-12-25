import { battingWinProb } from '@krikbuzz/shared/winChance';
import type { Ball } from '@krikbuzz/shared/types';
import { describe, expect, it } from 'vitest';
import { winChanceAfter } from '../src/matches/winChance';
import { TEAMS } from '../src/simulator/roster';
import { fakeBall } from './balls';

type Change = Partial<Omit<Ball, 'score'>> & { score?: Partial<Ball['score']> };
/** A ball to a batter of team A, unless `change` says something else. */
const ball = ({ score, ...change }: Change = {}) => {
  const plain = fakeBall(1, { batter: TEAMS.a.players[0]!, ...change });
  return { ...plain, score: { ...plain.score, ...score } };
};
const byTeamB = { batter: TEAMS.b.players[4]! };

describe('the chance of winning that is sent with a ball', () => {
  it('is always the one of team A, whoever is batting', () => {
    const score = { runs: 120, wickets: 2, legalBalls: 60 }; // a good start
    const chance = battingWinProb({ score: { ...score, target: null }, freeHit: false });
    expect(chance).toBeGreaterThan(0.8);
    expect(winChanceAfter(ball({ score }))).toBeCloseTo(chance, 1);
    expect(winChanceAfter(ball({ score, ...byTeamB }))).toBeCloseTo(1 - chance, 1);
  });

  it('is in whole percents', () => {
    for (const runs of [3, 47, 90, 101]) {
      const chance = winChanceAfter(ball({ score: { runs, legalBalls: 60 }, ...byTeamB }));
      expect(String(chance)).toMatch(/^0\.\d\d?$/); // not 0.5700000000000001
    }
  });

  it('is 0 or 1 only when the match is decided', () => {
    const last = (runs: number) => ({ runs, wickets: 5, legalBalls: 119, target: 170 });
    const chase = (runs: number, change: Change = {}) =>
      winChanceAfter(ball({ innings: 2, score: last(runs), ...change }));
    expect(chase(120)).toBe(0.01); // impossible, but the match is not over
    expect(chase(120, byTeamB)).toBe(0.99);
    expect(chase(170)).toBe(1);
    expect(chase(170, byTeamB)).toBe(0);
    const end = { ...last(120), legalBalls: 120 };
    expect(chase(0, { score: end })).toBe(0);
    expect(chase(0, { score: { ...end, runs: 169 } })).toBe(0.5); // a tie
    // The end of the first innings decides nothing.
    const huge = { runs: 299, legalBalls: 120 };
    expect(winChanceAfter(ball({ score: huge }))).toBe(0.99);
  });

  it('knows if the next ball is a free hit', () => {
    // 6 needed from the last ball, with the last pair: there, a free hit makes no difference. But
    // with 3 balls left it does, and it is also still there after a wide.
    const score = { runs: 164, wickets: 9, legalBalls: 114, target: 170 };
    const chance = (change: Change) => winChanceAfter(ball({ innings: 2, score, ...change }));
    const normal = chance({});
    const isFree = chance({ extraType: 'noball', extraRuns: 1, isLegal: false });
    expect(isFree).toBeGreaterThan(normal);
    const wide = { extraType: 'wide', extraRuns: 1, isLegal: false } as const;
    expect(chance({ ...wide, freeHit: true })).toBe(isFree);
    expect(chance(wide)).toBe(normal);
    expect(chance({ freeHit: true })).toBe(normal); // it was used
  });
});
