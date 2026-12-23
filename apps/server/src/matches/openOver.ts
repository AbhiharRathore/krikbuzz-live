import { isInningsOver } from '@krikbuzz/shared/scoring';
import type { Ball, OverId } from '@krikbuzz/shared/types';

export const OVERS_PER_INNINGS = 20;

/** The latest ball, or as much of it as matters here. */
export type Position = Pick<Ball, 'cycle' | 'innings' | 'over' | 'score'>;

/**
 * The next over that has not started, seen from the latest ball. The over of that ball has
 * started, so it is always the one after it. Pass undefined before the first ball.
 */
export function openOver(latest?: Position): OverId {
  if (!latest) return { cycle: 1, innings: 1, over: 0 };
  const { cycle, innings, over, score } = latest;
  if (over + 1 < OVERS_PER_INNINGS && !isInningsOver(score)) {
    return { cycle, innings, over: over + 1 };
  }
  // Nothing is left in this innings, so it is the first over of the next one.
  return innings === 1 ? { cycle, innings: 2, over: 0 } : { cycle: cycle + 1, innings: 1, over: 0 };
}

/**
 * The match a prediction for this over belongs to, or null if the over is locked. Every over
 * from the open one on can be predicted (decision 4).
 */
export function cycleToPredict(
  latest: Position | undefined,
  { innings, over }: Pick<OverId, 'innings' | 'over'>,
): number | null {
  const open = openOver(latest);
  // When this match has no open over left, innings 1 is the one of the next match. Innings 2
  // still means the one being bowled, so it is locked.
  if (latest && open.cycle > latest.cycle) return innings === 1 ? open.cycle : null;
  const isLater = innings > open.innings || (innings === open.innings && over >= open.over);
  return isLater ? open.cycle : null;
}
