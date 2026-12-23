import { isInningsOver } from '@krikbuzz/shared/scoring';
import type { Ball } from '@krikbuzz/shared/types';

const OVERS_PER_INNINGS = 20;

export interface OpenOver {
  innings: 1 | 2;
  over: number;
}

/**
 * The next over that has not started, seen from the latest ball. The over of that ball has
 * started, so it is always the one after it. Pass undefined before the first ball.
 */
export function openOver(latest?: Pick<Ball, 'innings' | 'over' | 'score'>): OpenOver {
  if (!latest) return { innings: 1, over: 0 };
  const { innings, over, score } = latest;
  if (over + 1 < OVERS_PER_INNINGS && !isInningsOver(score)) return { innings, over: over + 1 };
  // Nothing is left in this innings, so it is the first over of the next one.
  return { innings: innings === 1 ? 2 : 1, over: 0 };
}
