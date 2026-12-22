import { expect, it } from 'vitest';
import { openOver } from '../src/matches/openOver';
import { newMatch } from '../src/simulator/engine';
import { bowlFrom } from './simulate';

it('is over 0 of innings 1 before the first ball', () => {
  expect(openOver(newMatch(4))).toEqual({ cycle: 4, innings: 1, over: 0 });
});

// Checked against what the simulator really bowls next, over 50 matches.
it('is always the next over that has not started, whatever just happened', () => {
  const checked = { sameOver: 0, newOver: 0, wideFirst: 0, newInnings: 0, newCycle: 0 };
  for (let cycle = 1; cycle <= 50; cycle++) {
    const match = bowlFrom(newMatch(cycle));
    let { ball: last, state: current } = match.next().value!;
    while (current.cycle === cycle) {
      const open = openOver(current);
      const { ball: next, state: after } = match.next().value!;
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
            ? { cycle, innings: 2, over: 0 }
            : { cycle: cycle + 1, innings: 1, over: 0 };
        expect(open).toEqual(expected);
      } else {
        expect(open).toEqual({ cycle, innings: last.innings, over: last.over + 1 });
        checked.sameOver += 1;
        if (last.ballInOver === 0) checked.wideFirst += 1;
      }
      last = next;
      current = after;
    }
  }
  // Make sure every situation really came up.
  for (const count of Object.values(checked)) expect(count).toBeGreaterThan(0);
});
