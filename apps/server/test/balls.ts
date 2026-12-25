import type { Ball } from '@krikbuzz/shared/types';

/** A made-up ball. Only `seq` matters in the tests that use it. */
export function fakeBall(seq: number, change: Partial<Ball> = {}): Ball {
  return {
    type: 'ball',
    seq,
    matchId: 'demo',
    cycle: 1,
    innings: 1,
    over: 0,
    ballInOver: 1,
    batter: 'A',
    nonStriker: 'B',
    bowler: 'C',
    runsBat: 0,
    extraType: null,
    extraRuns: 0,
    isLegal: true,
    freeHit: false,
    wicket: null,
    score: {
      runs: 0,
      wickets: 0,
      overs: '0.1',
      legalBalls: 1,
      runRate: 0,
      target: null,
      requiredRate: null,
    },
    winChance: 0.5,
    commentary: null,
    commentarySource: null,
    serverTs: 1_766_338_200_000 + seq,
    ...change,
  };
}

/** The numbers from `first` up to and including `last`. */
export const range = (first: number, last: number): number[] =>
  Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);
