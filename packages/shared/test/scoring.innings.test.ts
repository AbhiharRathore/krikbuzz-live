import { describe, expect, it } from 'vitest';
import {
  applyBall,
  deriveScoreboard,
  formatOvers,
  matchResult,
  requiredRate,
  runRate,
  runsInOver,
  startInnings,
} from '../src/scoring';
import {
  PLAYERS,
  bat,
  bye,
  chase,
  dot,
  ends,
  legBye,
  loseWickets,
  newInnings,
  noBall,
  out,
  play,
  repeat,
  wide,
} from './helpers';

describe('strike rotation', () => {
  it.each([
    ['1 run', bat(1), true],
    ['2 runs', bat(2), false],
    ['3 runs', bat(3), true],
    ['4 runs', bat(4), false],
    ['1 bye', bye(1), true],
    ['1 leg-bye', legBye(1), true],
    ['a wide with no run', wide(), false],
    ['a wide plus 1 run', wide(1), true],
    ['a no-ball with no run', noBall(), false],
    ['a no-ball plus 1 off the bat', noBall(1), true],
  ])('%s: strike changes = %s', (_name, delivery, changes) => {
    const s = play(newInnings(), delivery);
    expect(ends(s)).toEqual(changes ? ['P2', 'P1'] : ['P1', 'P2']);
  });

  it('swaps at the end of an over', () => {
    const s = play(newInnings(), ...repeat(6, dot));
    expect(formatOvers(s.legalBalls)).toBe('1.0');
    expect(ends(s)).toEqual(['P2', 'P1']);
  });

  it('a single off the last ball keeps the same batter on strike', () => {
    expect(ends(play(newInnings(), ...repeat(5, dot), bat(1)))).toEqual(['P1', 'P2']);
  });

  it('does not swap when a wide follows the end of an over', () => {
    expect(ends(play(newInnings(), ...repeat(6, dot), wide()))).toEqual(['P2', 'P1']);
  });

  it('an over with a wide needs a seventh delivery', () => {
    const six = play(newInnings(), wide(), ...repeat(5, dot));
    expect(formatOvers(six.legalBalls)).toBe('0.5');
    expect(formatOvers(applyBall(six, dot).legalBalls)).toBe('1.0');
  });
});

describe('run rate and required rate', () => {
  it('run rate is runs per 6 legal balls, to 2 decimals', () => {
    expect(runRate(132, 87)).toBe(9.1);
    expect(runRate(10, 9)).toBe(6.67);
  });

  it('run rate is 0 before any legal ball, even after a wide', () => {
    expect(deriveScoreboard(play(newInnings(), wide())).runRate).toBe(0);
  });

  it('required rate is runs needed per 6 balls left, to 2 decimals', () => {
    expect(requiredRate(39, 33)).toBe(7.09);
  });

  it('required rate is 0 once nothing is needed, and null when no balls are left', () => {
    expect(requiredRate(0, 0)).toBe(0);
    expect(requiredRate(-3, 12)).toBe(0);
    expect(requiredRate(5, 0)).toBeNull();
  });
});

describe('end of an innings', () => {
  it('ends at 10 wickets, not 9', () => {
    const nine = loseWickets(newInnings(), 9);
    expect(nine.complete).toBe(false);
    const ten = loseWickets(nine, 1);
    expect(ten.wickets).toBe(10);
    expect(ten.complete).toBe(true);
  });

  it('ends at 120 legal balls, not 119', () => {
    const almost = play(newInnings(), ...repeat(119, dot));
    expect(almost.complete).toBe(false);
    expect(applyBall(almost, wide()).complete).toBe(false);
    expect(applyBall(almost, dot).complete).toBe(true);
  });

  it('sets the target to the first-innings total + 1', () => {
    expect(newInnings().target).toBeNull();
    expect(chase(170)).toMatchObject({ innings: 2, target: 171 });
  });

  it('a first innings of 0 still gives a target of 1', () => {
    expect(chase(0)).toMatchObject({ innings: 2, target: 1 });
  });

  it('innings 2 ends mid-over when the target is reached', () => {
    const level = play(chase(10), bat(6), bat(4));
    expect(level.complete).toBe(false);
    const won = applyBall(level, bat(1));
    expect(won.complete).toBe(true);
    expect(won.legalBalls).toBe(3);
  });

  it('a wide can win the match', () => {
    expect(play(chase(0), wide())).toMatchObject({ complete: true, legalBalls: 0 });
  });

  it('refuses another ball after the innings has ended', () => {
    expect(() => applyBall(play(chase(0), bat(1)), dot)).toThrow(/complete/);
  });
});

describe('result of the match', () => {
  it('is a win for the chasing team when they reach the target', () => {
    expect(matchResult(play(chase(5), bat(6)))).toBe('chasing');
  });

  it('is a win for the defending team when the chase ends short', () => {
    expect(matchResult(play(chase(5), ...repeat(120, dot)))).toBe('defending');
  });

  it('is a tie when the scores are level, also when all out', () => {
    expect(matchResult(play(chase(4), bat(4), ...repeat(119, dot)))).toBe('tie');
    expect(matchResult(loseWickets(play(chase(4), bat(4)), 10))).toBe('tie');
  });

  it('is null until innings 2 has ended', () => {
    expect(matchResult(play(chase(4), bat(4)))).toBeNull();
    expect(matchResult(loseWickets(newInnings(), 10))).toBeNull();
  });
});

describe('scoreboard', () => {
  it('has no target or required rate in innings 1', () => {
    expect(deriveScoreboard(play(newInnings(), bat(4), bat(2), dot))).toEqual({
      runs: 6,
      wickets: 0,
      overs: '0.3',
      legalBalls: 3,
      runRate: 12,
      target: null,
      requiredRate: null,
    });
  });

  it('shows target and required rate in innings 2', () => {
    // 121 to win; 6 scored off 6 balls leaves 115 off 114.
    expect(deriveScoreboard(play(chase(120), ...repeat(6, bat(1))))).toMatchObject({
      overs: '1.0',
      target: 121,
      requiredRate: 6.05,
    });
  });
});

describe('invalid input', () => {
  it('needs a team of 11 different players', () => {
    expect(() => startInnings(PLAYERS.slice(1))).toThrow(/11/);
    expect(() => startInnings([...PLAYERS.slice(1), 'P2'])).toThrow(/11/);
  });

  it.each([
    ['bat runs on a wide', { ...wide(), runsBat: 1 }],
    ['bat runs on a bye', { ...bye(1), runsBat: 1 }],
    ['a wide without its penalty run', { ...wide(), extraRuns: 0 }],
    ['a no-ball without its penalty run', { ...noBall(), extraRuns: 0 }],
    ['a bye of 0', bye(0)],
    ['extra runs without an extra type', { ...dot, extraRuns: 1 }],
    ['negative runs', bat(-1)],
  ])('rejects %s', (_name, delivery) => {
    expect(() => applyBall(newInnings(), delivery)).toThrow(/invalid delivery/);
  });

  it('does not change the state passed in', () => {
    const before = play(newInnings(), dot);
    const copy = structuredClone(before);
    applyBall(before, out('runout', 'P1', noBall(1)));
    expect(before).toEqual(copy);
  });
});

describe('runs in an over (for predictions)', () => {
  it('adds bat runs and extras over every delivery, legal or not', () => {
    expect(runsInOver([bat(4), wide(4), noBall(6), bye(1), dot])).toBe(17);
  });

  it('works for a partial over, and is 0 for no deliveries', () => {
    expect(runsInOver([bat(6), bat(1)])).toBe(7);
    expect(runsInOver([])).toBe(0);
  });
});
