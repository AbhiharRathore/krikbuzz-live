import { isInningsOver } from './scoring';
import type { Ball, ExtraType } from './types';

/**
 * "The crowd rolls the dice". Before an over, the server publishes commitOf(seed) and keeps the
 * seed secret. The seed and the fans' votes together decide the over. Afterwards the seed is
 * published, and anyone can run verifyOver. This file runs in Node and in the browser.
 */
export interface RollContext {
  cycle: number;
  innings: number;
  over: number;
  /** Votes per bucket when the over started, such as "12-30-7". */
  counts: string;
}

export interface Outcome {
  runsBat: number;
  extraType: ExtraType | null;
  extraRuns: number;
  wicket: boolean;
  /** A second random number. It decides how a wicket falls. */
  detail: number;
}

type Result = Omit<Outcome, 'detail'>;

const DOT: Result = { runsBat: 0, extraType: null, extraRuns: 0, wicket: false };
const extra = (extraType: ExtraType): Result => ({ ...DOT, extraType, extraRuns: 1 });

/** Typical T20 odds, doubled to keep them whole numbers. Only their proportions matter. */
export const RESULTS: [weight: number, Result][] = [
  [68, DOT],
  [72, { ...DOT, runsBat: 1 }],
  [16, { ...DOT, runsBat: 2 }],
  [2, { ...DOT, runsBat: 3 }],
  [22, { ...DOT, runsBat: 4 }],
  [10, { ...DOT, runsBat: 6 }],
  [9, { ...DOT, wicket: true }],
  [6, extra('wide')],
  [2, extra('noball')],
  [2, extra('bye')],
  [2, extra('legbye')],
];
const TOTAL_WEIGHT = RESULTS.reduce((sum, [weight]) => sum + weight, 0);

/** The public promise: the SHA-256 of the seed, as hexadecimal text. */
export async function commitOf(seed: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', toBytes(seed));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Rolls until there are 6 legal balls. Ball n uses HMAC(seed, "cycle.innings.over.counts.n"). */
export async function rollOver(seed: string, ctx: RollContext): Promise<Outcome[]> {
  const algorithm = { name: 'HMAC', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('raw', toBytes(seed), algorithm, false, ['sign']);
  const outcomes: Outcome[] = [];
  let legalBalls = 0;
  let freeHit = false; // an over never starts with one: the legal ball that ended the last used it
  while (legalBalls < 6) {
    const label = [ctx.cycle, ctx.innings, ctx.over, ctx.counts, outcomes.length + 1].join('.');
    const random = new DataView(await crypto.subtle.sign('HMAC', key, toBytes(label)));
    let result = pickResult(random.getUint32(0));
    if (result.wicket && freeHit) result = DOT;
    outcomes.push({ ...result, detail: random.getUint32(4) });

    const legal = result.extraType !== 'wide' && result.extraType !== 'noball';
    if (legal) legalBalls += 1;
    freeHit = result.extraType === 'noball' || (freeHit && !legal);
  }
  return outcomes;
}

/** True if the seed is the promised one, and it gives exactly these balls with these votes. */
export async function verifyOver(
  seed: string,
  commit: string,
  ctx: RollContext,
  balls: Pick<Ball, 'runsBat' | 'extraType' | 'extraRuns' | 'wicket' | 'score'>[],
): Promise<boolean> {
  if ((await commitOf(seed)) !== commit) return false;
  const rolled = await rollOver(seed, ctx);
  const sameBalls = balls.every((ball, i) => {
    const expected = rolled[i];
    return (
      ball.runsBat === expected?.runsBat &&
      ball.extraType === expected.extraType &&
      ball.extraRuns === expected.extraRuns &&
      (ball.wicket !== null) === expected.wicket
    );
  });
  // The last over of an innings can stop early.
  const last = balls.at(-1);
  const finished = balls.length === rolled.length || (!!last && isInningsOver(last.score));
  return sameBalls && finished;
}

/** `random` is a whole number from 0 up to, but not including, 2^32. */
function pickResult(random: number): Result {
  let rest = (random / 2 ** 32) * TOTAL_WEIGHT;
  for (const [weight, result] of RESULTS) {
    if (rest < weight) return result;
    rest -= weight;
  }
  throw new Error('unreachable: rest is always below the total weight');
}

function toBytes(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text);
}
