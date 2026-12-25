import { rollOver } from '@krikbuzz/shared/roll';
import type { Ball } from '@krikbuzz/shared/types';
import {
  continueMatch,
  type MatchState,
  newMatch,
  nextDelivery,
  overOf,
  type SimulatedBall,
  toDeliveries,
} from '../src/simulator/engine';

export interface Over {
  balls: SimulatedBall[];
  /** The match after the first ball. This is when the AI is asked about the others. */
  afterFirst: MatchState;
}

/** Bowls match after match. The seed is fixed, so it is the same cricket every time. */
export async function* bowlOvers(): AsyncGenerator<Over> {
  for (let state = newMatch(1); ;) {
    state = continueMatch(state);
    const { cycle, innings } = state;
    const over = { cycle, innings: innings.innings, over: overOf(innings), counts: '0-0-0' };
    state = { ...state, planned: toDeliveries(state, await rollOver('eval', over)) };
    const first = nextDelivery(state);
    const balls = [first.ball];
    state = first.state;
    while (state.planned.length > 0) {
      const next = nextDelivery(state);
      balls.push(next.ball);
      state = next.state;
    }
    yield { balls, afterFirst: first.state };
  }
}

/** The first balls of the first match, as they are stored. */
export async function firstBalls(count: number): Promise<Ball[]> {
  const balls: Ball[] = [];
  for await (const over of bowlOvers()) {
    for (const ball of over.balls) {
      const seq = balls.length + 1;
      const stored = { type: 'ball', seq, matchId: 'demo', serverTs: 0, winChance: 0.5 } as const;
      balls.push({ ...ball, ...stored, commentary: null, commentarySource: null });
      if (balls.length === count) return balls;
    }
  }
  return balls;
}
