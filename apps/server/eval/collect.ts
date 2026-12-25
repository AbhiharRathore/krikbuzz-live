import type { Ball } from '@krikbuzz/shared/types';
import type { ZodType } from 'zod';
import { answerQuestion, DONT_KNOW, REPLY } from '../src/ai/ask';
import { createCommentator, REPLY as LINES } from '../src/ai/commentary';
import { buildFacts, type Facts } from '../src/ai/facts';
import { type BallKind, finishLine, kindOf } from '../src/ai/lineCheck';
import { type Llm, readJson } from '../src/ai/llm';
import { renderAnswer } from '../src/ai/render';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { bowlOvers } from './match';
import type { Question } from './questions';

/** An AI that has a reply to everything. Otherwise a lost connection would look like modesty. */
export type AlwaysReplies = (...call: Parameters<Llm>) => Promise<string>;

export interface Asked {
  question: Question;
  /** What the AI wrote. Null if the question was answered without it. */
  said: string | null;
  /** Why the server did not show that. Null if it did, or if the AI itself did not know. */
  rejected: string | null;
  /** What the fan gets to read. */
  answer: string;
  mark: 'right' | 'refused' | 'wrong';
}

export interface Line {
  kind: BallKind;
  /** What the AI wrote. */
  line: string;
  /** What the fans get to read. Null if the line was rejected. */
  text: string | null;
  rejected: string | null;
}

const NOT_JSON = 'not the JSON we asked for';

/** Asks every question after the last of these balls, in the same way as the server does. */
export async function askAll(
  questions: Question[],
  balls: Ball[],
  llm: AlwaysReplies,
): Promise<Asked[]> {
  const ring = new RingBuffer();
  for (const ball of balls) ring.add(ball);
  const facts = buildFacts(balls);
  const asked: Asked[] = [];
  for (const question of questions) {
    const replies: string[] = [];
    const { answer } = await answerQuestion(question.text, ring, async (...call) => {
      replies.push(await llm(...call));
      return replies[0]!;
    });
    const said = replies[0] ?? null;
    const rejected = said === null ? null : whyRejected(said, facts);
    asked.push({ question, said, rejected, answer, mark: judge(question, answer) });
  }
  return asked;
}

export function judge({ group, truth }: Question, answer: string): Asked['mark'] {
  if (answer === DONT_KNOW) return group === 'answerable' ? 'refused' : 'right';
  const has = (part: string) => answer.toLowerCase().includes(part.toLowerCase());
  return truth?.every(has) ? 'right' : 'wrong';
}

function whyRejected(said: string, facts: Facts): string | null {
  const reply = read(said, REPLY);
  if (!reply) return NOT_JSON;
  if (!reply.answerable) return null;
  const result = renderAnswer(reply.text, facts);
  return result.ok ? null : result.reason;
}

/**
 * Lets the AI write this many lines, over after over, as in a real match. But here every over gets
 * its call, and every line is checked against its own ball only.
 */
export async function writeLines(count: number, llm: AlwaysReplies): Promise<Line[]> {
  const lines: Line[] = [];
  for await (const { balls, afterFirst } of bowlOvers()) {
    const toCome = balls.slice(1);
    if (toCome.length === 0) continue; // the match was won with the first ball of an over
    const said = await new Promise<string>((resolve) => {
      const listen: AlwaysReplies = async (...call) => {
        const reply = await llm(...call);
        resolve(reply);
        return reply;
      };
      const commentator = createCommentator({
        ...{ llm: listen, hourly: 1, watchers: () => 1, said: [] },
      });
      commentator.startOver(1, afterFirst);
    });

    const written = read(said, LINES)?.lines;
    for (const [i, ball] of toCome.entries()) {
      const line = written?.[i] ?? '';
      const checked = finishLine(line, ball);
      const reason = checked.ok ? null : checked.reason;
      lines.push({
        kind: kindOf(ball),
        line,
        text: checked.ok ? checked.text : null,
        rejected: !written ? NOT_JSON : line === '' ? 'no line for this ball' : reason,
      });
      if (lines.length === count) return lines;
    }
  }
  return lines;
}

function read<T>(said: string, shape: ZodType<T>): T | null {
  try {
    return readJson(said, shape);
  } catch {
    return null;
  }
}
