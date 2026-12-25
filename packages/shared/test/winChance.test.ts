import { describe, expect, it } from 'vitest';
import { RESULTS } from '../src/roll';
import { battingWinProb, chaseWinProb } from '../src/winChance';

const chase = (needed: number, ballsLeft: number, wicketsLeft: number, freeHit = false) =>
  chaseWinProb({ needed, ballsLeft, wicketsLeft, freeHit });

const total = RESULTS.reduce((sum, [weight]) => sum + weight, 0);
/** How likely one ball is to do this. */
const odds = (does: (result: (typeof RESULTS)[number][1]) => boolean) =>
  RESULTS.filter(([, result]) => does(result)).reduce((sum, [weight]) => sum + weight / total, 0);

describe('the chance to win a chase', () => {
  it.each([
    [160, 120, 10, 0.485],
    [39, 33, 6, 0.706],
  ])('needing %i from %i balls with %i wickets is %f', (needed, balls, wickets, expected) => {
    expect(chase(needed, balls, wickets)).toBeCloseTo(expected, 2);
  });

  it('is nearly certain, or nearly hopeless, when it should be', () => {
    expect(chase(1, 6, 8)).toBeGreaterThan(0.99);
    expect(chase(40, 6, 5)).toBeLessThan(0.001);
  });

  it('is decided when nothing is needed, or nothing is left', () => {
    expect(chase(0, 0, 3)).toBe(1);
    expect(chase(-3, 10, 0)).toBe(1); // the winning hit was a four
    expect(chase(1, 0, 3)).toBe(0);
    expect(chase(1, 10, 0)).toBe(0);
    expect(chase(400, 120, 10)).toBeCloseTo(0, 6); // more than the table has
  });

  // With one ball left, it can be worked out by hand. A wide or a no-ball scores the 1 run.
  it('is the chance of the balls that are good enough', () => {
    const isExtraBall = odds(({ extraType }) => extraType === 'wide' || extraType === 'noball');
    const scores = (runs: number) =>
      odds(
        (r) =>
          r.runsBat + r.extraRuns >= runs && r.extraType !== 'wide' && r.extraType !== 'noball',
      );
    expect(chase(1, 1, 1)).toBeCloseTo(scores(1) + isExtraBall, 5);
    // Off 2, an extra ball brings it down to 1, and then the last ball is still to come.
    const afterWide = odds(({ extraType }) => extraType === 'wide') * chase(1, 1, 1);
    const afterNoBall = odds(({ extraType }) => extraType === 'noball') * chase(1, 1, 1, true);
    expect(chase(2, 1, 1)).toBeCloseTo(scores(2) + afterWide + afterNoBall, 5);
  });

  it('is better with a free hit, because a wicket costs nothing then', () => {
    expect(chase(6, 3, 1, true)).toBeGreaterThan(chase(6, 3, 1));
    const isOut = odds(({ wicket }) => wicket);
    // 1 from 2 balls with the last pair: only a wicket on the first ball makes the difference.
    const gain = chase(1, 2, 1, true) - chase(1, 2, 1);
    expect(gain).toBeCloseTo(isOut * chase(1, 1, 1), 5);
  });

  it.each([false, true])(
    'is the average of what the next ball can do (free hit: %s)',
    (freeHit) => {
      const [needed, balls, wickets] = [9, 6, 2];
      const average = RESULTS.reduce((sum, [weight, result]) => {
        const { runsBat, extraRuns, extraType, wicket } = result;
        const left = needed - runsBat - extraRuns;
        const isExtraBall = extraType === 'wide' || extraType === 'noball';
        const next = isExtraBall
          ? chase(left, balls, wickets, freeHit || extraType === 'noball') // it stays after a wide
          : chase(left, balls - 1, wicket && !freeHit ? wickets - 1 : wickets);
        return sum + (weight / total) * next;
      }, 0);
      expect(chase(needed, balls, wickets, freeHit)).toBeCloseTo(average, 6);
    },
  );

  it('gets better with fewer runs, more balls and more wickets', () => {
    expect(chase(30, 24, 5)).toBeLessThan(chase(29, 24, 5));
    expect(chase(30, 24, 5)).toBeLessThan(chase(30, 25, 5));
    expect(chase(30, 24, 5)).toBeLessThan(chase(30, 24, 6));
  });
});

describe('the chance of the batting team', () => {
  const after = (runs: number, wickets: number, legalBalls: number, target: number | null = null) =>
    battingWinProb({ score: { runs, wickets, legalBalls, target }, freeHit: false });

  it('counts a tie as half a win, so that the two teams always have 100% together', () => {
    const [win, winOrTie] = [chase(20, 12, 5), chase(19, 12, 5)];
    expect(after(100, 5, 108, 120)).toBeCloseTo((win + winOrTie) / 2, 6);
    expect(after(119, 7, 120, 120)).toBe(0.5); // it is a tie
    expect(after(118, 7, 120, 120)).toBe(0);
    expect(after(119, 10, 90, 120)).toBe(0.5);
    expect(after(122, 7, 119, 120)).toBe(1);
  });

  it('is what the other team will leave of it, once the first innings is over', () => {
    const theirs = (chase(161, 120, 10) + chase(160, 120, 10)) / 2;
    expect(after(160, 6, 120)).toBeCloseTo(1 - theirs, 5);
    expect(after(160, 10, 114)).toBeCloseTo(1 - theirs, 5);
  });

  it('looks ahead during the first innings', () => {
    expect(after(0, 0, 0)).toBeGreaterThan(0.4);
    expect(after(0, 0, 0)).toBeLessThan(0.6); // both teams have the same odds
    expect(after(100, 2, 60)).toBeGreaterThan(after(100, 6, 60) + 0.05);
    expect(after(100, 2, 60)).toBeGreaterThan(after(60, 2, 60) + 0.2);
    // One ball left: the average of all that can happen on it.
    expect(after(150, 5, 119)).toBeGreaterThan(after(150, 5, 120));
    expect(after(400, 0, 60)).toBeGreaterThan(0.999); // more than the table has
  });

  it('knows about a free hit', () => {
    const score = { runs: 100, wickets: 9, legalBalls: 60, target: null };
    expect(battingWinProb({ score, freeHit: true })).toBeGreaterThan(
      battingWinProb({ score, freeHit: false }) + 0.001,
    );
  });
});
