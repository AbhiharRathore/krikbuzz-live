import type { Ball, Commentary } from '@krikbuzz/shared/types';
import { z } from 'zod';
import { type MatchState, nextDelivery, type SimulatedBall } from '../simulator/engine';
import { type BallKind, type Bowled, finishLine, kindOf, withoutNames } from './lineCheck';
import { type Llm, readJson } from './llm';
import { CAPITALS } from './render';
import { TEMPLATES, templateFor } from './templates';

export type Line = Pick<Commentary, 'text' | 'source'>;

export interface Commentator {
  /**
   * Call this after the first ball of an over, with its `seq` and the match after it. The AI then
   * writes about the balls that are still to come. Nobody waits for it.
   */
  startOver(seq: number, state: MatchState): void;
  /** What to say about this ball. Null if nothing fits it. */
  lineFor(seq: number, ball: SimulatedBall): Line | null;
}

interface CommentatorDeps {
  llm: Llm;
  /** The most calls in an hour. */
  hourly: number;
  /** How many people are following the match on this server. */
  watchers: () => number;
  /** The balls before this server started. Good lines of the AI are taken from them. */
  said: Ball[];
}

const HOUR_MS = 3_600_000;
/** How many different lines are kept for each kind of ball. */
const MOST_SAYINGS = 100;
export const REPLY = z.object({ lines: z.array(z.string()) });

/** Each ball as the AI gets it. It never hears who plays. */
const SAID: Record<BallKind, string> = {
  dot: 'no run',
  single: 'a run',
  runs: 'they run more than once',
  four: 'a four',
  six: 'a six',
  wide: 'a wide, too far away to be hit',
  noball: 'a no-ball, because {{bowler}} stepped too far. {{batter}} does not hit it',
  bye: 'a bye: {{batter}} misses the ball, and they run',
  legbye: 'a leg bye: the ball hits the leg of {{batter}}, and they run',
  bowled: '{{batter}} is bowled by {{bowler}}',
  caught: '{{batter}} is caught by {{fielder}}',
  lbw: '{{batter}} is out leg before wicket to {{bowler}}',
  stumped: '{{batter}} is stumped by {{fielder}}',
  runout: '{{batter}} is run out by {{fielder}}',
};

const INSTRUCTIONS = `You write live commentary for a made-up cricket match. Many readers are new to cricket. You get the next balls, one on each line. Answer with JSON and nothing else: {"lines": ["...", "..."]}, with one line for every ball, in the same order.

A line is one short, lively sentence in plain English about that ball: at most 10 words, and every line different. The page already shows the result, such as "Four!", in front of it.
- Never write a name. Write {{batter}}, {{bowler}} or {{fielder}} in double braces, and the name takes its place. Every line has {{batter}}. Use {{fielder}} only where the ball has it, and {{bowler}} not on a catch or a run out.
- No digits and no words for numbers, not even "one", "once" or "first".
- Say only what the ball tells you. Nobody knows where the ball went, the score, or what happened before. So no fielding positions, no left or right, no dropped catches, and nothing about the match.
- Your line is used later for other balls with the same result, too. So it says nothing about the over or the balls around it: no "again", "another", "next", "last" or "finally".
- "four" and "boundary" only on a four, "six" only on a six, "rope" only on those two. "out", "gone", "wicket" and "stumps" only when somebody is out. "extra" only on a wide, a no-ball or byes. "run" never when there is no run, and then {{batter}} always hits or blocks the ball and never misses it, leaves it or watches it go by.
- Never "he" or "she".
- Only these words may have a capital letter: ${CAPITALS}. Start with one of them or with a name.

Examples: "{{batter}} waits for it and blocks it with care." "What a hit from {{batter}}, high into the evening sky!"`;

/** Gets lines from the AI for a few overs an hour, and says the good ones again later. */
export function createCommentator(deps: CommentatorDeps): Commentator {
  const { llm, hourly, watchers, said } = deps;
  /** SECRET until its ball is bowled, because a line tells what is going to happen. */
  let lines = new Map<number, string>();
  let nextCallAt = 0;
  /**
   * For every kind of ball, the templates and the lines of the AI that were right. They take
   * turns: whatever was said longest ago is the first.
   */
  const sayings = { ...TEMPLATES };

  /** The finished text, or why this line does not fit the ball. */
  function say(line: string, ball: Bowled) {
    const kind = kindOf(ball);
    const checked = finishLine(line, ball);
    if (checked.ok) {
      const others = sayings[kind].filter((other) => other !== line);
      sayings[kind] = [...others, line].slice(-MOST_SAYINGS);
    }
    return checked;
  }
  for (const ball of said) {
    if (ball.commentarySource === 'ai') say(withoutNames(ball.commentary!, ball), ball);
  }

  async function askAi(balls: SimulatedBall[], firstSeq: number): Promise<void> {
    const mine = lines; // an answer that comes in a later over ends up nowhere
    const asked = balls.map((ball, i) => `${i + 1}. ${SAID[kindOf(ball)]}`);
    const answer = await llm('commentary', INSTRUCTIONS, asked.join('\n'));
    if (answer === null) return;
    readJson(answer, REPLY).lines.forEach((line, i) => mine.set(firstSeq + i, line));
  }

  return {
    startOver(seq, state) {
      lines = new Map();
      const balls = ballsToCome(state);
      if (balls.length === 0 || watchers() === 0 || Date.now() < nextCallAt) return;
      // Spread over the hour. Otherwise the first minutes would use up all the calls.
      nextCallAt = Date.now() + HOUR_MS / hourly;
      askAi(balls, seq + 1).catch((err: Error) => console.error('LLM commentary:', err.message));
    },

    lineFor(seq, ball) {
      const own = lines.get(seq);
      if (own !== undefined) {
        // Checked only now, against the ball that was really bowled.
        const checked = say(own, ball);
        if (checked.ok) return { text: checked.text, source: 'ai' };
        console.log(`LLM commentary: a line was rejected: ${checked.reason}`);
      }
      const kind = kindOf(ball);
      for (const line of sayings[kind]) {
        const checked = say(line, ball);
        if (!checked.ok) continue;
        return { text: checked.text, source: TEMPLATES[kind].includes(line) ? 'template' : 'ai' };
      }
      return null;
    },
  };
}

/** The line for a ball, at once. Without AI it is always a template. */
export function lineFor(seq: number, ball: SimulatedBall, commentator?: Commentator): Line {
  const line = commentator?.lineFor(seq, ball);
  return line ?? { text: templateFor(seq, ball), source: 'template' };
}

/** The rest of the over, which is already rolled. */
function ballsToCome(state: MatchState): SimulatedBall[] {
  const balls: SimulatedBall[] = [];
  while (state.planned.length > 0) {
    const next = nextDelivery(state);
    balls.push(next.ball);
    state = next.state;
  }
  return balls;
}
