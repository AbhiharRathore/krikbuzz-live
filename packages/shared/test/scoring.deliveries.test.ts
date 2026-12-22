import { describe, expect, it } from 'vitest';
import { applyBall, formatOvers } from '../src/scoring';
import type { WicketKind } from '../src/types';
import {
  bat,
  bye,
  dot,
  ends,
  legBye,
  newInnings,
  noBall,
  out,
  play,
  repeat,
  wide,
} from './helpers';

describe('overs and legal balls', () => {
  it.each([
    [0, '0.0'],
    [1, '0.1'],
    [5, '0.5'],
    [6, '1.0'],
    [75, '12.3'],
    [120, '20.0'],
  ])('formats %i legal balls as %s overs', (balls, text) => {
    expect(formatOvers(balls)).toBe(text);
  });

  it('counts only legal balls: a wide and a no-ball do not advance the over', () => {
    expect(play(newInnings(), dot, wide(), noBall(), dot).legalBalls).toBe(2);
  });
});

describe('runs off the bat', () => {
  it('gives them to the team, the batter and the bowler', () => {
    const s = play(newInnings(), bat(4));
    expect(s.runs).toBe(4);
    expect(s.extras).toBe(0);
    expect(s.batting.P1).toEqual({ runs: 4, balls: 1 });
    expect(s.bowling.Bowler).toEqual({ runs: 4, legalBalls: 1, wickets: 0 });
  });
});

describe('wide', () => {
  it('adds 1 extra, is not a ball faced, and is charged to the bowler', () => {
    const s = play(newInnings(), wide());
    expect(s.runs).toBe(1);
    expect(s.extras).toBe(1);
    expect(s.batting.P1).toEqual({ runs: 0, balls: 0 });
    expect(s.bowling.Bowler).toEqual({ runs: 1, legalBalls: 0, wickets: 0 });
  });

  it('plus 4 byes is 5 extras, all charged to the bowler', () => {
    const s = play(newInnings(), wide(4));
    expect(s.runs).toBe(5);
    expect(s.extras).toBe(5);
    expect(s.batting.P1?.runs).toBe(0);
    expect(s.bowling.Bowler?.runs).toBe(5);
  });
});

describe('no-ball', () => {
  it('adds 1 extra, is not legal, but is a ball faced', () => {
    const s = play(newInnings(), noBall());
    expect(s.runs).toBe(1);
    expect(s.extras).toBe(1);
    expect(s.legalBalls).toBe(0);
    expect(s.batting.P1).toEqual({ runs: 0, balls: 1 });
  });

  it('hit for 6 is 7 runs: 6 to the batter, 1 extra, 7 charged to the bowler', () => {
    const s = play(newInnings(), noBall(6));
    expect(s.runs).toBe(7);
    expect(s.extras).toBe(1);
    expect(s.batting.P1).toEqual({ runs: 6, balls: 1 });
    expect(s.bowling.Bowler).toEqual({ runs: 7, legalBalls: 0, wickets: 0 });
  });

  it('with 2 byes is 3 extras, but only the 1-run penalty is charged to the bowler', () => {
    const s = play(newInnings(), noBall(0, 2));
    expect(s.runs).toBe(3);
    expect(s.extras).toBe(3);
    expect(s.bowling.Bowler?.runs).toBe(1);
  });
});

describe('byes and leg-byes', () => {
  it.each([
    ['bye', bye(2)],
    ['leg-bye', legBye(2)],
  ])('a %s is a legal ball: extras only, nothing to batter or bowler', (_name, delivery) => {
    const s = play(newInnings(), delivery);
    expect(s.runs).toBe(2);
    expect(s.extras).toBe(2);
    expect(s.legalBalls).toBe(1);
    expect(s.batting.P1).toEqual({ runs: 0, balls: 1 });
    expect(s.bowling.Bowler).toEqual({ runs: 0, legalBalls: 1, wickets: 0 });
  });
});

describe('free hit', () => {
  it('follows a no-ball', () => {
    expect(newInnings().freeHit).toBe(false);
    expect(play(newInnings(), noBall()).freeHit).toBe(true);
  });

  it('ends after one legal ball', () => {
    expect(play(newInnings(), noBall(), dot).freeHit).toBe(false);
  });

  it('carries over when the free hit is a wide', () => {
    expect(play(newInnings(), noBall(), wide()).freeHit).toBe(true);
  });

  it('is given again when the free hit is another no-ball', () => {
    expect(play(newInnings(), noBall(), noBall()).freeHit).toBe(true);
  });
});

describe('dismissals', () => {
  const kinds: WicketKind[] = ['bowled', 'caught', 'lbw', 'stumped', 'runout'];

  it.each(kinds)('%s is allowed on a normal ball', (kind) => {
    expect(play(newInnings(), out(kind, 'P1')).wickets).toBe(1);
  });

  it.each(['stumped', 'runout'] as const)('%s is allowed on a wide', (kind) => {
    expect(play(newInnings(), out(kind, 'P1', wide())).wickets).toBe(1);
  });

  it.each(['bowled', 'caught', 'lbw'] as const)('%s is rejected on a wide', (kind) => {
    const s = newInnings();
    expect(() => applyBall(s, out(kind, 'P1', wide()))).toThrow(/cannot be out/);
  });

  it('only run out is allowed on a no-ball', () => {
    const s = newInnings();
    expect(applyBall(s, out('runout', 'P1', noBall())).wickets).toBe(1);
    for (const kind of kinds.filter((k) => k !== 'runout')) {
      expect(() => applyBall(s, out(kind, 'P1', noBall()))).toThrow(/cannot be out/);
    }
  });

  it('only run out is allowed on a free hit', () => {
    const s = play(newInnings(), noBall());
    expect(applyBall(s, out('runout', 'P1')).wickets).toBe(1);
    for (const kind of kinds.filter((k) => k !== 'runout')) {
      expect(() => applyBall(s, out(kind, 'P1'))).toThrow(/cannot be out/);
    }
  });

  it('stumped is rejected on a free hit that is a wide', () => {
    const s = play(newInnings(), noBall());
    expect(() => applyBall(s, out('stumped', 'P1', wide()))).toThrow(/cannot be out/);
  });

  it.each([
    ['bowled', 1],
    ['caught', 1],
    ['lbw', 1],
    ['stumped', 1],
    ['runout', 0],
  ] as const)('%s adds %i to the bowler’s wickets', (kind, credited) => {
    expect(play(newInnings(), out(kind, 'P1')).bowling.Bowler?.wickets).toBe(credited);
  });

  it('brings the next batter in on strike when the striker is bowled', () => {
    expect(ends(play(newInnings(), out('bowled', 'P1')))).toEqual(['P3', 'P2']);
  });

  it('puts the new batter on strike when the non-striker is run out too', () => {
    expect(ends(play(newInnings(), out('runout', 'P2')))).toEqual(['P3', 'P1']);
  });

  it('keeps the completed runs on a run out, with the new batter still on strike', () => {
    const s = play(newInnings(), out('runout', 'P1', bat(1)));
    expect(s.runs).toBe(1);
    expect(s.batting.P1?.runs).toBe(1);
    expect(ends(s)).toEqual(['P3', 'P2']);
  });

  it('puts the new batter at the other end after a wicket on the last ball of an over', () => {
    for (const wicket of [out('bowled', 'P1'), out('runout', 'P1', bat(1))]) {
      expect(ends(play(newInnings(), ...repeat(5, dot), wicket))).toEqual(['P2', 'P3']);
    }
  });

  it('rejects dismissing someone who is not batting, or a non-striker bowled', () => {
    const s = newInnings();
    expect(() => applyBall(s, out('runout', 'P9'))).toThrow(/not at the crease/);
    expect(() => applyBall(s, out('bowled', 'P2'))).toThrow(/striker/);
  });
});
