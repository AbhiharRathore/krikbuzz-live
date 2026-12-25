import { RESULTS } from './roll';
import type { Scoreboard } from './types';

// The exact chance of winning, for the odds that this match is rolled with. It is not a model of
// real cricket. Only the server uses this file: making the tables takes too long for a phone.

const BALLS = 120;
const WICKETS = 10;
/** Enough for a table: a total above this is as good as won, and a target as good as lost. */
const MOST_RUNS = 300;

const TOTAL_WEIGHT = RESULTS.reduce((sum, [weight]) => sum + weight, 0);
const ODDS = RESULTS.map(([weight, { runsBat, extraType, extraRuns, wicket }]) => ({
  chance: weight / TOTAL_WEIGHT,
  runs: runsBat + extraRuns,
  isLegal: extraType !== 'wide' && extraType !== 'noball',
  isNoBall: extraType === 'noball',
  wicket,
}));

interface Left {
  ballsLeft: number;
  wicketsLeft: number;
  freeHit: boolean;
}

/**
 * Works out every state of an innings, from its end to its start: the chance now is the average
 * of the chances after each possible ball. `runs` counts down to 0, where the innings stops.
 * `atEnd` is the chance to win with that many runs left at the end.
 */
function solve(atEnd: (runs: number) => number): (left: Left, runs: number) => number {
  const table = new Float32Array((BALLS + 1) * (WICKETS + 1) * 2 * (MOST_RUNS + 1));
  const at = (balls: number, wickets: number, freeHit: number, runs: number) =>
    ((balls * (WICKETS + 1) + wickets) * 2 + freeHit) * (MOST_RUNS + 1) + Math.max(0, runs);

  for (let balls = 0; balls <= BALLS; balls++) {
    for (let wickets = 0; wickets <= WICKETS; wickets++) {
      for (let runs = 0; runs <= MOST_RUNS; runs++) {
        for (const freeHit of [0, 1]) {
          let chance = 0;
          if (balls === 0 || wickets === 0 || runs === 0) chance = atEnd(runs);
          else {
            for (const ball of ODDS) {
              // An extra ball leaves fewer runs, and those states are done already.
              const next = ball.isLegal
                ? at(
                    balls - 1,
                    ball.wicket && !freeHit ? wickets - 1 : wickets,
                    0,
                    runs - ball.runs,
                  )
                : at(balls, wickets, ball.isNoBall ? 1 : freeHit, runs - ball.runs);
              chance += ball.chance * table[next]!;
            }
          }
          table[at(balls, wickets, freeHit, runs)] = chance;
        }
      }
    }
  }
  return ({ ballsLeft, wicketsLeft, freeHit }, runs) =>
    table[at(ballsLeft, wicketsLeft, Number(freeHit), Math.min(runs, MOST_RUNS))]!;
}

const chase = solve((needed) => (needed === 0 ? 1 : 0));

/** The chance to get the runs that are still needed. */
export function chaseWinProb({ needed, ...left }: Left & { needed: number }): number {
  return chase(left, needed);
}

/** A tie is half a win for both, so it counts half. It is what is left when 1 run is missing. */
function chaseChance(left: Left, needed: number): number {
  return (chase(left, needed) + chase(left, needed - 1)) / 2;
}

const START: Left = { ballsLeft: BALLS, wicketsLeft: WICKETS, freeHit: false };
/** In the first innings, `runs` is how far the total is below the end of the table. */
const setTarget = solve((runs) => 1 - chaseChance(START, MOST_RUNS - runs + 1));

/** The chance that the batting team wins the match. `freeHit` is about the next ball. */
export function battingWinProb(now: {
  score: Pick<Scoreboard, 'runs' | 'wickets' | 'legalBalls' | 'target'>;
  freeHit: boolean;
}): number {
  const { runs, wickets, legalBalls, target } = now.score;
  const { freeHit } = now;
  const left = { ballsLeft: BALLS - legalBalls, wicketsLeft: WICKETS - wickets, freeHit };
  return target === null ? setTarget(left, MOST_RUNS - runs) : chaseChance(left, target - runs);
}
