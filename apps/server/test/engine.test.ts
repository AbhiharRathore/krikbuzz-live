import type { Outcome } from '@krikbuzz/shared/roll';
import { describe, expect, it } from 'vitest';
import {
  continueMatch,
  type MatchState,
  newMatch,
  nextDelivery,
  type SimulatedBall,
  toDeliveries,
} from '../src/simulator/engine';
import { bowlersOf, keeperOf, TEAMS } from '../src/simulator/roster';
import { overs, playMatch } from './simulate';

const matches = Array.from({ length: 1000 }, (_, i) => playMatch(i + 1));
const inningsOf = (balls: SimulatedBall[], n: 1 | 2) => balls.filter((b) => b.innings === n);
const groupByOver = (balls: SimulatedBall[]) => {
  const overs: SimulatedBall[][] = [];
  for (const ball of balls) (overs[ball.over] ??= []).push(ball);
  return overs;
};
/** Every innings of 1,000 matches, as a list of balls. */
const allInnings = matches.flatMap(({ balls }) => [inningsOf(balls, 1), inningsOf(balls, 2)]);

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

describe('an over that has been rolled', () => {
  const dot: Outcome = { runsBat: 0, extraType: null, extraRuns: 0, wicket: false, detail: 0 };
  const plan = (state: MatchState, outcomes: Outcome[]) => ({
    ...state,
    planned: toDeliveries(state, outcomes),
  });

  it('is bowled ball by ball, exactly as rolled', () => {
    for (const outcomes of overs.slice(0, 50)) {
      let state = plan(newMatch(1), outcomes);
      for (const { runsBat, extraType, extraRuns, wicket } of outcomes) {
        const next = nextDelivery(state);
        expect(next.ball).toMatchObject({ runsBat, extraType, extraRuns });
        expect(next.ball.wicket !== null).toBe(wicket);
        state = next.state;
      }
      expect(state.planned).toEqual([]);
    }
  });

  it('must be rolled before its first ball', () => {
    expect(() => nextDelivery(newMatch(1))).toThrow(/rolled/);
  });

  it('continues exactly the same after being saved as JSON halfway', () => {
    const state = nextDelivery(plan(newMatch(1), overs[0]!)).state;
    const saved = JSON.parse(JSON.stringify(state)) as MatchState;
    expect(nextDelivery(saved)).toEqual(nextDelivery(state));
  });

  it('is cut short when the innings ends', () => {
    const { end } = playMatch(1);
    const chase = continueMatch({ ...end, innings: { ...end.innings, innings: 1, runs: 5 } });
    expect(chase.innings.target).toBe(6);
    const six = { ...dot, runsBat: 6 };
    expect(toDeliveries(chase, [dot, six, dot, dot, dot, dot])).toHaveLength(2);
  });

  it('does not change the state passed in', () => {
    const state = plan(newMatch(1), overs[0]!);
    const copy = structuredClone(state);
    nextDelivery(state);
    toDeliveries(state, overs[1]!);
    expect(state).toEqual(copy);
  });
});

describe('in 1,000 simulated matches', () => {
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
        // Comparing first keeps this fast: expect() is slow for 250,000 balls.
        if (ball.score.runs !== runs || ball.score.wickets !== wickets) {
          expect(ball.score).toMatchObject({ runs, wickets });
        }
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

  it('marks the free hit after a no-ball, and nobody is out on one', () => {
    let freeHits = 0;
    for (const innings of allInnings) {
      const expected = innings.map((_, i) => {
        const previous = innings[i - 1];
        return previous?.extraType === 'noball' || !!(previous?.freeHit && !previous.isLegal);
      });
      expect(innings.map((ball) => ball.freeHit)).toEqual(expected);
      const onFreeHit = innings.filter((ball) => ball.freeHit);
      expect(onFreeHit.some((ball) => ball.wicket)).toBe(false);
      freeHits += onFreeHit.length;
    }
    expect(freeHits).toBeGreaterThan(1000);
  });

  it('uses every kind of dismissal, crediting the keeper with stumpings', () => {
    const wickets = matches.flatMap((m) => m.balls.flatMap((b) => b.wicket ?? []));
    const share = (kind: string) => wickets.filter((w) => w.kind === kind).length / wickets.length;
    const planned = { caught: 0.6, bowled: 0.18, lbw: 0.09, runout: 0.09, stumped: 0.04 };
    for (const [kind, expected] of Object.entries(planned)) {
      expect(Math.abs(share(kind) - expected), kind).toBeLessThan(0.03);
    }
    const keepers = [keeperOf(TEAMS.a), keeperOf(TEAMS.b)];
    for (const { kind, fielder } of wickets) {
      if (kind === 'stumped') expect(keepers).toContain(fielder);
      if (kind === 'bowled' || kind === 'lbw') expect(fielder).toBeUndefined();
    }
  });

  it('gives realistic totals: about 159 runs and 5 wickets an innings', () => {
    const first = matches.map(({ balls }) => inningsOf(balls, 1).at(-1)!.score);
    const mean = (pickNumber: (s: (typeof first)[0]) => number) =>
      first.reduce((sum, score) => sum + pickNumber(score), 0) / first.length;
    expect(mean((s) => s.runs)).toBeGreaterThan(150);
    expect(mean((s) => s.runs)).toBeLessThan(168);
    expect(mean((s) => s.wickets)).toBeGreaterThan(4.5);
    expect(mean((s) => s.wickets)).toBeLessThan(6);
  });
});

describe('looping', () => {
  it('innings 2 starts on the very next ball after innings 1, with no over left behind', () => {
    const { balls } = playMatch(42);
    const i = balls.findIndex((b) => b.innings === 2);
    expect(balls[i]).toMatchObject({ over: 0, cycle: 42 });
    expect(balls[i - 1]!.innings).toBe(1);
  });

  it('a new match with the next cycle number follows, and the other team bats first', () => {
    const { balls, end } = playMatch(42);
    const next = continueMatch(end);
    expect(next).toEqual(newMatch(43));
    expect(next.innings).toMatchObject({ innings: 1, target: null, legalBalls: 0 });
    expect(next.innings.striker).toBe(playMatch(43).balls[0]!.batter);
    expect(next.innings.striker).not.toBe(balls[0]!.batter);
  });
});
