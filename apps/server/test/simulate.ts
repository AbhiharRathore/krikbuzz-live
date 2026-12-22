import { rollOver } from '@krikbuzz/shared/roll';
import {
  continueMatch,
  type MatchState,
  newMatch,
  nextDelivery,
  type SimulatedBall,
  toDeliveries,
} from '../src/simulator/engine';

/** Real rolled overs. Rolling is slow and has its own tests, so all matches share these. */
export const overs = await Promise.all(
  Array.from({ length: 3000 }, (_, cycle) =>
    rollOver('test-seed', { cycle, innings: 1, over: 0, counts: '0-0-0' }),
  ),
);

/** Bowls forever, without a database. `state` is the match after that ball. */
export function* bowlFrom(
  state: MatchState,
): Generator<{ ball: SimulatedBall; state: MatchState }> {
  // Every match starts somewhere else in the list, so no two matches are the same.
  for (let i = state.cycle * 41; ; i++) {
    state = continueMatch(state);
    state = { ...state, planned: toDeliveries(state, overs[(i * 7) % overs.length]!) };
    while (state.planned.length > 0) {
      const next = nextDelivery(state);
      state = next.state;
      yield next;
    }
  }
}

/** Plays one whole match (both innings). */
export function playMatch(cycle: number): { balls: SimulatedBall[]; end: MatchState } {
  const balls: SimulatedBall[] = [];
  for (const { ball, state } of bowlFrom(newMatch(cycle))) {
    balls.push(ball);
    if (ball.innings === 2 && state.innings.complete) return { balls, end: state };
  }
  throw new Error('unreachable: bowlFrom never ends');
}
