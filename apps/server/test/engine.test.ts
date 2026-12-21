import { describe, expect, it } from 'vitest';
import {
  type MatchState,
  newMatch,
  nextDelivery,
  type SimulatedBall,
} from '../src/simulator/engine';
import { createRng } from '../src/simulator/rng';
import { bowlersOf, keeperOf, TEAMS } from '../src/simulator/roster';

/** Plays one whole match (both innings). */
function playMatch(seed: number): { balls: SimulatedBall[]; end: MatchState } {
  let state = newMatch(1, seed);
  const balls: SimulatedBall[] = [];
  while (!(state.innings.innings === 2 && state.innings.complete)) {
    const next = nextDelivery(state);
    balls.push(next.ball);
    state = next.state;
  }
  return { balls, end: state };
}

const matches = Array.from({ length: 200 }, (_, seed) => playMatch(seed));
const inningsOf = (balls: SimulatedBall[], n: 1 | 2) => balls.filter((b) => b.innings === n);
const groupByOver = (balls: SimulatedBall[]) => {
  const overs: SimulatedBall[][] = [];
  for (const ball of balls) (overs[ball.over] ??= []).push(ball);
  return overs;
};
/** Every innings of 200 matches, as a list of balls. */
const allInnings = matches.flatMap(({ balls }) => [inningsOf(balls, 1), inningsOf(balls, 2)]);

describe('random numbers', () => {
  it('are the same for the same seed, different for another, and between 0 and 1', () => {
    const take = (seed: number) => {
      const rng = createRng(seed);
      return Array.from({ length: 1000 }, () => rng.next());
    };
    expect(take(7)).toEqual(take(7));
    expect(take(7)).not.toEqual(take(8));
    expect(take(7).every((n) => n >= 0 && n < 1)).toBe(true);
    const mean = take(7).reduce((a, b) => a + b) / 1000;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });

  it('continue from a saved state', () => {
    const rng = createRng(7);
    rng.next();
    const resumed = createRng(rng.state());
    expect(resumed.next()).toBe(rng.next());
  });
});

describe('the roster', () => {
  it('has 11 players and 6 bowlers a side, a keeper who does not bowl, and no shared names', () => {
    const { a, b } = TEAMS;
    expect(new Set([...a.players, ...b.players]).size).toBe(22);
    for (const team of [a, b]) {
      expect(team.players).toHaveLength(11);
      expect(bowlersOf(team)).toHaveLength(6);
      expect(bowlersOf(team)).not.toContain(keeperOf(team));
    }
  });
});

describe('repeatability', () => {
  it('the same seed gives the same match, another seed a different one', () => {
    expect(playMatch(42)).toEqual(playMatch(42));
    expect(playMatch(42).balls).not.toEqual(playMatch(43).balls);
  });

  it('a match saved as JSON mid-over continues exactly as it would have', () => {
    let state = newMatch(1, 42);
    for (let i = 0; i < 33; i++) state = nextDelivery(state).state;
    const saved = JSON.parse(JSON.stringify(state)) as MatchState;
    expect(nextDelivery(saved)).toEqual(nextDelivery(state));
  });

  it('does not change the state passed in', () => {
    const state = newMatch(1, 42);
    const copy = structuredClone(state);
    nextDelivery(state);
    expect(state).toEqual(copy);
  });
});

describe('in 200 simulated matches', () => {
  it('every completed over has exactly 6 legal balls, and no over has more', () => {
    for (const innings of allInnings) {
      const legal = groupByOver(innings).map((over) => over.filter((b) => b.isLegal).length);
      expect(legal.slice(0, -1).every((n) => n === 6)).toBe(true);
      expect(legal.at(-1)).toBeLessThanOrEqual(6);
      expect(legal.length).toBeLessThanOrEqual(20);
    }
  });

  it('ballInOver counts the legal balls of the over, and matches the scoreboard', () => {
    // One expect per over instead of per ball keeps this fast.
    for (const innings of allInnings) {
      for (const over of groupByOver(innings)) {
        let legal = 0;
        const expected = over.map((ball) => (legal += ball.isLegal ? 1 : 0));
        expect(over.map((ball) => ball.ballInOver)).toEqual(expected);
        expect(over.map((ball) => ball.score.legalBalls - ball.over * 6)).toEqual(expected);
      }
    }
  });

  it('the scoreboard always equals the balls added up', () => {
    for (const innings of allInnings) {
      let runs = 0;
      let wickets = 0;
      for (const ball of innings) {
        runs += ball.runsBat + ball.extraRuns;
        if (ball.wicket) wickets += 1;
        expect(ball.score).toMatchObject({ runs, wickets });
      }
    }
  });

  it('an innings ends at 10 wickets, 20 overs or the target, and never before', () => {
    const isOver = ({ score }: SimulatedBall) =>
      score.wickets === 10 ||
      score.legalBalls === 120 ||
      (score.target !== null && score.runs >= score.target);
    for (const innings of allInnings) {
      expect(isOver(innings.at(-1)!)).toBe(true);
      expect(innings.slice(0, -1).some(isOver)).toBe(false);
    }
  });

  it('the target is the first-innings total + 1', () => {
    for (const { balls } of matches) {
      const total = inningsOf(balls, 1).at(-1)!.score.runs;
      expect(inningsOf(balls, 2)[0]!.score.target).toBe(total + 1);
    }
  });

  it('one bowler bowls a whole over, never two in a row, and at most 4', () => {
    for (const innings of allInnings) {
      const perOver = groupByOver(innings).map((over) => new Set(over.map((b) => b.bowler)));
      expect(perOver.every((names) => names.size === 1)).toBe(true);
      const bowlers = perOver.map((names) => [...names][0]!);
      bowlers.forEach((name, i) => expect(name).not.toBe(bowlers[i - 1]));
      for (const name of bowlers) {
        expect(bowlers.filter((b) => b === name).length).toBeLessThanOrEqual(4);
      }
    }
  });

  it('batters come from one team, bowlers and fielders from the other, and they swap', () => {
    for (const { balls } of matches) {
      const first = TEAMS.a.players.includes(balls[0]!.batter) ? TEAMS.a : TEAMS.b;
      const second = first === TEAMS.a ? TEAMS.b : TEAMS.a;
      const wrong = balls.filter((ball) => {
        const [batting, fielding] = ball.innings === 1 ? [first, second] : [second, first];
        const fielder = ball.wicket?.fielder;
        return !(
          batting.players.includes(ball.batter) &&
          batting.players.includes(ball.nonStriker) &&
          bowlersOf(fielding).includes(ball.bowler) &&
          (fielder === undefined || fielding.players.includes(fielder))
        );
      });
      expect(wrong).toEqual([]);
    }
  });

  it('marks the free hit after a no-ball, and only a run out can dismiss on it', () => {
    let freeHits = 0;
    for (const innings of allInnings) {
      innings.forEach((ball, i) => {
        const previous = innings[i - 1];
        const expected =
          previous?.extraType === 'noball' || Boolean(previous?.freeHit && !previous.isLegal);
        expect(ball.freeHit).toBe(expected);
        if (!ball.freeHit) return;
        freeHits += 1;
        if (ball.wicket) expect(ball.wicket.kind).toBe('runout');
      });
    }
    expect(freeHits).toBeGreaterThan(100);
  });

  it('every kind of outcome happens, about as often as planned', () => {
    const balls = matches.flatMap((m) => m.balls);
    const share = (test: (b: SimulatedBall) => boolean) => balls.filter(test).length / balls.length;
    const plain = (runs: number) => (b: SimulatedBall) =>
      !b.extraType && !b.wicket && b.runsBat === runs;
    // The plan's weights add up to 105.5, so each share is weight / 105.5.
    const planned: [(b: SimulatedBall) => boolean, number][] = [
      [plain(0), 34],
      [plain(1), 36],
      [plain(2), 8],
      [plain(3), 1],
      [plain(4), 11],
      [plain(6), 5],
      [(b) => b.wicket !== null, 4.5],
      [(b) => b.extraType === 'wide', 3],
      [(b) => b.extraType === 'noball', 1],
      [(b) => b.extraType === 'bye' || b.extraType === 'legbye', 2],
    ];
    for (const [test, weight] of planned) {
      expect(Math.abs(share(test) - weight / 105.5)).toBeLessThan(0.01);
    }
    const kinds = new Set(balls.flatMap((b) => b.wicket?.kind ?? []));
    expect([...kinds].sort()).toEqual(['bowled', 'caught', 'lbw', 'runout', 'stumped']);
  });
});

describe('looping', () => {
  it('innings 2 starts on the very next ball after innings 1', () => {
    const { balls } = playMatch(42);
    const i = balls.findIndex((b) => b.innings === 2);
    expect(balls[i]).toMatchObject({ over: 0, cycle: 1 });
    expect(balls[i - 1]!.innings).toBe(1);
  });

  it('a new, different match with the next cycle number starts on the very next ball', () => {
    const { balls, end } = playMatch(42);
    const { ball, state } = nextDelivery(end);
    expect(ball).toMatchObject({ cycle: 2, innings: 1, over: 0 });
    expect(ball.score.target).toBeNull();
    expect(state.cycle).toBe(2);
    let next = state;
    const second = [ball];
    while (second.length < 30) {
      const step = nextDelivery(next);
      second.push(step.ball);
      next = step.state;
    }
    const runs = (list: SimulatedBall[]) => list.map((b) => b.runsBat);
    expect(runs(second)).not.toEqual(runs(balls.slice(0, 30)));
  });
});
