import { isInningsOver } from '@krikbuzz/shared/scoring';
import type { Ball } from '@krikbuzz/shared/types';
import { battingWinProb } from '@krikbuzz/shared/winChance';
import { TEAMS } from '../simulator/roster';

type Situation = Pick<Ball, 'innings' | 'batter' | 'score' | 'extraType' | 'isLegal' | 'freeHit'>;

/**
 * The chance that team A wins, after this ball, in whole percents. It comes from the score alone,
 * never from the balls that are already rolled. So it is not stored: every ball has all it takes.
 */
export function winChanceAfter(ball: Situation): number {
  const { innings, batter, score, extraType, isLegal } = ball;
  const freeHit = extraType === 'noball' || (ball.freeHit && !isLegal); // the next one
  const batting = battingWinProb({ score, freeHit });
  const chance = TEAMS.a.players.includes(batter) ? batting : 1 - batting;
  const isDecided = innings === 2 && isInningsOver(score);
  // 100% would be wrong as long as anything can still happen.
  return isDecided ? chance : Math.min(99, Math.max(1, Math.round(chance * 100))) / 100;
}
