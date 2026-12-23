import { describe, expect, it } from 'vitest';
import { cycleToPredict, openOver } from '../src/matches/openOver';
import { newMatch } from '../src/simulator/engine';
import { fakeBall } from './balls';
import { bowlFrom } from './simulate';

it('is over 0 of innings 1 before the first ball', () => {
  expect(openOver()).toEqual({ cycle: 1, innings: 1, over: 0 });
});

// Checked against what the simulator really bowls next, over 50 matches.
it('is always the next over that has not started, whatever just happened', () => {
  const checked = { sameOver: 0, newOver: 0, wideFirst: 0, newInnings: 0, newCycle: 0 };
  for (let cycle = 1; cycle <= 50; cycle++) {
    const match = bowlFrom(newMatch(cycle));
    let { ball: last, state: current } = match.next().value!;
    while (current.cycle === cycle) {
      const open = openOver(last);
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
        const nextInnings =
          last.innings === 1 ? { cycle, innings: 2 } : { cycle: cycle + 1, innings: 1 };
        expect(open).toEqual({ ...nextInnings, over: 0 });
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
}, 20_000); // takes 2 s, but more than the usual limit of 5 s on a busy computer

describe('which overs can be predicted, and for which match', () => {
  const at = (innings: 1 | 2, over: number, score = {}) => {
    const board = {
      runs: 50,
      wickets: 2,
      legalBalls: over * 6 + 1,
      target: innings === 2 ? 160 : null,
    };
    return { cycle: 7, innings, over, score: { ...fakeBall(1).score, ...board, ...score } };
  };
  const ask = (innings: 1 | 2, over: number) => ({ innings, over });

  it.each([
    ['the next over', at(1, 4), ask(1, 5), 7],
    ['the over being bowled', at(1, 4), ask(1, 4), null],
    ['an old over', at(1, 4), ask(1, 0), null],
    ['any later over', at(1, 4), ask(1, 19), 7],
    ['innings 2 during innings 1', at(1, 4), ask(2, 0), 7],
    ['innings 1 during innings 2', at(2, 4), ask(1, 19), null],
    [
      'a later over after the innings has ended early',
      at(1, 15, { wickets: 10 }),
      ask(1, 17),
      null,
    ],
    ['innings 2 after innings 1 has ended early', at(1, 15, { wickets: 10 }), ask(2, 0), 7],
    ['the next match during the last over', at(2, 19), ask(1, 0), 8],
    ['the last over itself', at(2, 19), ask(2, 19), null],
    ['the next match once this one is won', at(2, 15, { runs: 160 }), ask(1, 3), 8],
    ['a later over of a match that is won', at(2, 15, { runs: 160 }), ask(2, 17), null],
    ['the next match in the middle of this one', at(2, 15), ask(1, 0), null],
  ])('%s', (_name, latest, asked, cycle) => {
    expect(cycleToPredict(latest, asked)).toBe(cycle);
  });

  it('everything is open before the first ball', () => {
    expect(cycleToPredict(undefined, ask(1, 0))).toBe(1);
    expect(cycleToPredict(undefined, ask(2, 19))).toBe(1);
  });
});
