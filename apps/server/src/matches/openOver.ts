import type { MatchState } from '../simulator/engine';

const OVERS_PER_INNINGS = 20;

export interface OpenOver {
  cycle: number;
  innings: 1 | 2;
  over: number;
}

/** The one over fans may predict now: the next one that has not started (decision 4). */
export function openOver({ cycle, innings, overInProgress }: MatchState): OpenOver {
  const completedOvers = Math.floor(innings.legalBalls / 6);
  const over = overInProgress ? completedOvers + 1 : completedOvers;
  if (!innings.complete && over < OVERS_PER_INNINGS) {
    return { cycle, innings: innings.innings, over };
  }
  // Nothing is left in this innings, so it is the first over of the next one.
  return innings.innings === 1
    ? { cycle, innings: 2, over: 0 }
    : { cycle: cycle + 1, innings: 1, over: 0 };
}
