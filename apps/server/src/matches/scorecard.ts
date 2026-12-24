import { applyBall, deriveScoreboard, formatOvers } from '@krikbuzz/shared/scoring';
import type { Ball, HowOut, InningsCard, Scorecard } from '@krikbuzz/shared/types';
import type { RingBuffer } from '../realtime/ringBuffer';
import { battingTeam, continueMatch, type MatchState, newMatch } from '../simulator/engine';

/** Returns the scorecard as JSON. It is made once for every ball, and everybody gets the same. */
export function scorecardOf(ring: RingBuffer): () => string {
  let made = { seq: -1, text: '' };
  return () => {
    if (made.seq !== ring.latestSeq) {
      made = { seq: ring.latestSeq, text: JSON.stringify(buildScorecard(ballsOfThisMatch(ring))) };
    }
    return made.text;
  };
}

/** Reads backwards and stops at the match before, because the ring has about 8 matches. */
export function ballsOfThisMatch(ring: RingBuffer): Ball[] {
  const balls: Ball[] = [];
  for (const { text } of ring.after(0).balls.reverse()) {
    const ball = JSON.parse(text) as Ball;
    if (ball.cycle !== ring.latest?.cycle) break;
    balls.push(ball);
  }
  return balls.reverse();
}

/**
 * Bowls the match again with the engine that keeps the score, so that the two always agree.
 * Takes all balls of one match, the oldest first.
 */
export function buildScorecard(balls: Ball[]): Scorecard {
  const innings: InningsCard[] = [];
  let match = newMatch(balls[0]?.cycle ?? 1);
  for (const number of [1, 2]) {
    const own = balls.filter((ball) => ball.innings === number);
    if (own.length === 0) break;
    match = continueMatch(match);
    match = {
      ...match,
      innings: own.reduce((state, ball) => applyBall(state, ball), match.innings),
    };
    innings.push(cardOf(match, own));
  }
  return { asOfSeq: balls.at(-1)?.seq ?? 0, firstSeq: balls[0]?.seq ?? 0, innings };
}

function cardOf(match: MatchState, balls: Ball[]): InningsCard {
  const { innings, extras, batting, bowling } = match.innings;
  return {
    innings,
    battingTeam: battingTeam(match).name,
    score: deriveScoreboard(match.innings),
    extras,
    // The engine adds every batter when they come in, so they are in the right order.
    batting: Object.entries(batting).map(([name, figures]) => ({
      ...{ name, ...figures, out: howOut(name, balls) },
    })),
    bowling: Object.entries(bowling).map(([name, { legalBalls, runs, wickets }]) => ({
      ...{ name, overs: formatOvers(legalBalls), runs, wickets },
    })),
  };
}

function howOut(batter: string, balls: Ball[]): HowOut | null {
  const last = balls.find(({ wicket }) => wicket?.playerOut === batter);
  if (!last?.wicket) return null;
  const { kind, fielder } = last.wicket;
  return { kind, fielder, bowler: last.bowler };
}
