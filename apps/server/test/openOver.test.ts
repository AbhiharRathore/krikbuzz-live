import { expect, it } from 'vitest';
import { openOver } from '../src/matches/openOver';
import { newMatch, nextDelivery } from '../src/simulator/engine';

it('is over 0 of innings 1 before the first ball', () => {
  expect(openOver(newMatch(4, 1))).toEqual({ cycle: 4, innings: 1, over: 0 });
});

// Checked against what the simulator really bowls next, over 50 matches.
it('is always the next over that has not started, whatever just happened', () => {
  const checked = { sameOver: 0, newOver: 0, wideFirst: 0, newInnings: 0, newCycle: 0 };
  for (let seed = 0; seed < 50; seed++) {
    let state = newMatch(1, seed);
    let { ball: last, state: current } = nextDelivery(state);
    while (current.cycle === 1) {
      const open = openOver(current);
      const { ball: next, state: after } = nextDelivery(current);
      const startsNewOver =
        next.over !== last.over || next.innings !== last.innings || next.cycle !== last.cycle;
      if (startsNewOver) {
        // Between overs, the open over is the one about to start.
        expect(open).toEqual({ cycle: next.cycle, innings: next.innings, over: next.over });
        if (next.cycle !== last.cycle) checked.newCycle += 1;
        else if (next.innings !== last.innings) checked.newInnings += 1;
        else checked.newOver += 1;
      } else if (last.over === 19) {
        // During the last over, it is the first over of the next innings or match.
        const expected =
          last.innings === 1
            ? { cycle: 1, innings: 2, over: 0 }
            : { cycle: 2, innings: 1, over: 0 };
        expect(open).toEqual(expected);
      } else {
        expect(open).toEqual({ cycle: 1, innings: last.innings, over: last.over + 1 });
        checked.sameOver += 1;
        if (last.ballInOver === 0) checked.wideFirst += 1;
      }
      last = next;
      current = after;
      state = after;
    }
    expect(state.cycle).toBe(2);
  }
  // Make sure every situation really came up.
  for (const count of Object.values(checked)) expect(count).toBeGreaterThan(0);
});
