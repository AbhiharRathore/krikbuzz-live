import type { Delivery, InningsState, Wicket, WicketKind } from '@krikbuzz/shared/types';
import { pick, pickWeighted, type Rng } from './rng';
import { keeperOf, type Team } from './roster';

type Outcome = 0 | 1 | 2 | 3 | 4 | 6 | 'wicket' | 'wide' | 'noball' | 'bye' | 'legbye';

/** T20 weights from PLAN task 1.3. They add up to 105.5; only their proportions matter. */
const OUTCOMES: [Outcome, number][] = [
  [0, 34],
  [1, 36],
  [2, 8],
  [3, 1],
  [4, 11],
  [6, 5],
  ['wicket', 4.5],
  ['wide', 3],
  ['noball', 1],
  ['bye', 1],
  ['legbye', 1],
];

// The plan gives no numbers for the details below; these are rough T20 proportions.
const WICKETS: [WicketKind, number][] = [
  ['caught', 60],
  ['bowled', 18],
  ['lbw', 9],
  ['runout', 9],
  ['stumped', 4],
];
const RUNS_ADDED_TO_WIDE: [number, number][] = [
  [0, 88],
  [1, 7],
  [4, 5],
];
const RUNS_OFF_NO_BALL: [number, number][] = [
  [0, 40],
  [1, 35],
  [4, 15],
  [6, 10],
];
const BYES: [number, number][] = [
  [1, 75],
  [2, 13],
  [4, 12],
];

/** Decides what happens on one ball. */
export function randomDelivery(
  rng: Rng,
  innings: InningsState,
  bowler: string,
  fielding: Team,
): Delivery {
  const dot: Delivery = { bowler, runsBat: 0, extraType: null, extraRuns: 0, wicket: null };
  const outcome = pickWeighted(rng, OUTCOMES);
  switch (outcome) {
    case 'wide':
      return { ...dot, extraType: 'wide', extraRuns: 1 + pickWeighted(rng, RUNS_ADDED_TO_WIDE) };
    case 'noball': {
      const runsBat = pickWeighted(rng, RUNS_OFF_NO_BALL);
      return { ...dot, extraType: 'noball', extraRuns: 1, runsBat };
    }
    case 'bye':
    case 'legbye':
      return { ...dot, extraType: outcome, extraRuns: pickWeighted(rng, BYES) };
    case 'wicket':
      return randomWicket(rng, innings, dot, fielding);
    default:
      return { ...dot, runsBat: outcome };
  }
}

function randomWicket(rng: Rng, innings: InningsState, dot: Delivery, fielding: Team): Delivery {
  const kind = pickWeighted(rng, WICKETS);
  if (kind === 'runout') {
    const wicket: Wicket = {
      kind,
      playerOut: pick(rng, [innings.striker, innings.nonStriker]),
      fielder: pick(rng, fielding.players),
    };
    return { ...dot, runsBat: pick(rng, [0, 1]), wicket };
  }
  // Only a run out counts on a free hit, so any other dismissal is just a dot ball.
  if (innings.freeHit) return dot;

  const wicket: Wicket = { kind, playerOut: innings.striker };
  if (kind === 'caught') wicket.fielder = pick(rng, fielding.players);
  if (kind === 'stumped') wicket.fielder = keeperOf(fielding);
  return { ...dot, wicket };
}
