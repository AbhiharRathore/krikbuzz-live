import type { Ball, LeaderboardEntry, OverId, Prediction } from '@krikbuzz/shared/types';
import { sentenceFor } from './api';
import { count, thisOver } from './describe';

// What the page says about guesses and points. "Guess" is our word for a prediction.

export type Guess = OverId & Pick<Prediction, 'bucket' | 'status' | 'actualRuns' | 'points'>;

/** What the page says about a guess: why the server did not take it, or that it has moved. */
export interface Remark {
  over: OverId;
  code: string;
}

const OVERS = 20;
const VALUE_OF_RIGHT_RANGE = 10;

const inningsNumber = ({ cycle, innings }: OverId) => cycle * 2 + innings;
/** Counts all overs of all matches, so that they can be compared. */
const overNumber = (id: OverId) => inningsNumber(id) * OVERS + id.over;
export const isSameOver = (a: OverId, b: OverId) => overNumber(a) === overNumber(b);

/**
 * Adds what the server says to what the page knows, the newest over first. A guess that already
 * has its points keeps them: the server's answer may have been on its way for a while.
 */
export function mergeGuesses(known: Guess[], loaded: Guess[]): Guess[] {
  const finished = known.filter(({ status }) => status !== 'pending');
  const useful = loaded.filter((guess) => !finished.some((other) => isSameOver(guess, other)));
  const rest = known.filter((guess) => !useful.some((other) => isSameOver(guess, other)));
  return [...useful, ...rest].sort((a, b) => overNumber(b) - overNumber(a));
}

/** "over 16", or "over 1 of the chase" for somebody who watches the first innings. */
function overName(id: OverId, now: OverId): string {
  const name = `over ${id.over + 1}`;
  if (id.cycle !== now.cycle) return `${name} of the next match`;
  return id.innings === now.innings ? name : `${name} of the chase`;
}

export const question = (open: OverId, now: OverId) => `How many runs in ${overName(open, now)}?`;

/** Until when the open over can be guessed. After the last over, that is one of the next match. */
export function deadline(open: OverId, latest: Ball): string {
  const { toCome } = thisOver([latest]);
  if (open.cycle === latest.cycle)
    return toCome ? `Closes in ${count(toCome, 'ball')}` : 'Closes now';
  return toCome ? 'Last over. No more guesses in this match' : 'This match is over';
}

/** "0-5" with a proper dash. */
export const rangeLabel = (bucket: string) => bucket.replace('-', '–');

/** The votes "12-30-8" as percentages. Null as long as there are none. */
export function sharesOf(counts: string | undefined): number[] | null {
  const votes = (counts ?? '0').split('-').map(Number);
  const all = votes.reduce((sum, n) => sum + n, 0);
  return all === 0 ? null : votes.map((n) => Math.round((100 * n) / all));
}

/**
 * The newest guess with points. If a newer one came to nothing, because its over was not finished,
 * that one comes first. In the first over of an innings, these are still the ones from before.
 */
export function latestResults(guesses: Guess[], now: OverId): Guess[] {
  const oldest = inningsNumber(now) - (now.over === 0 ? 1 : 0);
  const results = guesses.filter(
    (guess) => guess.status !== 'pending' && inningsNumber(guess) >= oldest,
  );
  const withPoints = results.find(({ status }) => status === 'scored');
  return results.filter((guess, i) => i === 0 || guess === withPoints);
}

export function resultText({ over, bucket, status, actualRuns, points }: Guess) {
  const name = `Over ${over + 1}`;
  if (status === 'void') {
    return { text: `${name} was not finished, so your guess doesn't count.`, points: '' };
  }
  return {
    text: `${name}: ${count(actualRuns ?? 0, 'run')}. You picked ${rangeLabel(bucket)},`,
    points: points ? `+${points} points` : 'no points',
  };
}

/** Null once it no longer matters. */
export function remarkText(remark: Remark | null, open: OverId): string | null {
  if (!remark) return null;
  const { over, code } = remark;
  const isStillOpen = isSameOver(over, open);
  if (code === 'moved') {
    const counts = `Your guess counts for ${overName(over, open)}.`;
    return isStillOpen ? `That over has started. ${counts}` : null;
  }
  if (code !== 'over_locked') return isStillOpen ? sentenceFor(code) : null;
  const locked = `Over ${over.over + 1} just locked.`;
  if (isStillOpen) return locked; // the news about the next one is on its way
  const isNext = open.over === over.over + 1 || open.over === 0;
  return isNext ? `${locked} O${overName(open, over).slice(1)} is open.` : null;
}

/** The place of this fan, and how far it is to the next one. Null without a guess. */
export function standing(ranking: LeaderboardEntry[], userId: number | undefined) {
  const me = ranking.findIndex((entry) => entry.userId === userId);
  if (me === -1) return null;
  const { rank, points } = ranking[me]!;
  const next = ranking[me - 1];
  if (!next) return { rank, points, text: 'Nobody is ahead of you.' };
  const gap = next.points - points;
  const lead = gap === 0 ? 'has as many points as you' : `is ${count(gap, 'point')} ahead`;
  const text = `${next.name} ${lead}. The right range wins ${VALUE_OF_RIGHT_RANGE}.`;
  return { rank, points, text };
}
