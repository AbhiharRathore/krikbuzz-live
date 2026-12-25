import type { LeaderboardEntry, OverId } from '@krikbuzz/shared/types';
import { describe, expect, it } from 'vitest';
import { fakeBall } from '../../server/test/balls';
import {
  deadline,
  type Guess,
  latestResults,
  question,
  remarkText,
  resultText,
  sharesOf,
  standing,
} from '../src/live/guess';

const at = (over: number, innings: 1 | 2 = 1, cycle = 1): OverId => ({ cycle, innings, over });
const guess = (id: OverId, change: Partial<Guess> = {}): Guess => ({
  ...{ ...id, bucket: '0-5', status: 'scored', actualRuns: 5, points: 10 },
  ...change,
});
const dropped = { status: 'void', actualRuns: null, points: 0 } as const;

describe('the question', () => {
  it.each([
    [at(14), at(15), 'How many runs in over 16?'],
    [at(19), at(0, 2), 'How many runs in over 1 of the chase?'],
    [at(0, 2), at(1, 2), 'How many runs in over 2?'],
    [at(19, 2), at(0, 1, 2), 'How many runs in over 1 of the next match?'],
  ])('during %o asks about %o', (now, open, text) => {
    expect(question(open, now)).toBe(text);
  });
});

describe('how long there is to guess', () => {
  const after = (ballInOver: number, over: OverId, score = {}) => {
    const ball = fakeBall(1, { ...over, ballInOver });
    return { ...ball, score: { ...ball.score, ...score } };
  };

  it.each([
    [after(2, at(14)), at(15), 'Closes in 4 balls'],
    [after(5, at(14)), at(15), 'Closes in 1 ball'],
    [after(6, at(14)), at(15), 'Closes now'],
    [after(2, at(19)), at(0, 2), 'Closes in 4 balls'],
    [after(2, at(19, 2)), at(0, 1, 2), 'Last over. No more guesses in this match'],
    [after(6, at(19, 2)), at(0, 1, 2), 'This match is over'],
    [after(2, at(16, 2), { wickets: 10 }), at(0, 1, 2), 'This match is over'],
  ])('case %#: %s', (latest, open, text) => {
    expect(deadline(open, latest)).toBe(text);
  });
});

describe('what the other fans think', () => {
  it('is a percentage for each range', () => {
    expect(sharesOf('12-30-8')).toEqual([24, 60, 16]);
    expect(sharesOf('1-1-1')).toEqual([33, 33, 33]);
    expect(sharesOf('0-0-1')).toEqual([0, 0, 100]);
  });

  it('is not there before the first vote', () => {
    expect(sharesOf('0-0-0')).toBeNull();
    expect(sharesOf(undefined)).toBeNull();
  });
});

describe('the result of a guess', () => {
  it.each([
    [{}, 'Over 14: 5 runs. You picked 0–5,', '+10 points'],
    [{ bucket: '6-10', points: 3 }, 'Over 14: 5 runs. You picked 6–10,', '+3 points'],
    [{ bucket: '11+', points: 0, actualRuns: 1 }, 'Over 14: 1 run. You picked 11+,', 'no points'],
  ] as [Partial<Guess>, string, string][])('for %o', (change, text, points) => {
    expect(resultText(guess(at(13), change), [])).toEqual({
      ...{ text, points, isAbandoned: false },
    });
  });

  it('is "Abandoned" if a new match has cut the over off', () => {
    const balls = [fakeBall(1, at(12)), fakeBall(2, at(13)), fakeBall(3, at(0, 1, 2))];
    expect(resultText(guess(at(13), dropped), balls)).toEqual({
      text: "Over 14 was not finished, so your guess doesn't count.",
      ...{ points: '', isAbandoned: true },
    });
    // The innings was over before it began.
    expect(resultText(guess(at(14), dropped), balls)).toEqual({
      text: "Over 15 was never bowled, so your guess doesn't count.",
      ...{ points: '', isAbandoned: false },
    });
  });

  /** The page has the balls of these overs, one for each. */
  const seen = (...overs: OverId[]) => overs.map((id, i) => fakeBall(i + 1, id));

  it('is the newest one of this innings', () => {
    const guesses = [
      guess(at(16), { status: 'pending' }),
      guess(at(13)),
      guess(at(12)),
      guess(at(3)),
    ];
    expect(latestResults(guesses, seen(at(15)))).toEqual([guess(at(13))]);
    expect(latestResults([], seen(at(15)))).toEqual([]);
    expect(latestResults(guesses, [])).toEqual([]);
  });

  it('also mentions a newer guess that came to nothing', () => {
    // All out in over 13: over 14 is never bowled.
    const guesses = [guess(at(13), dropped), guess(at(12)), guess(at(11))];
    expect(latestResults(guesses, seen(at(12)))).toEqual([guess(at(13), dropped), guess(at(12))]);
    expect(latestResults([guess(at(13), dropped)], seen(at(12)))).toHaveLength(1);
  });

  it('stays for the first over of the next innings or match, and then goes', () => {
    const last = guess(at(19));
    expect(latestResults([last], seen(at(19), at(0, 2)))).toEqual([last]);
    expect(latestResults([last], seen(at(19), at(0, 2), at(1, 2)))).toEqual([]);
    // That is a whole innings ago.
    expect(latestResults([last], seen(at(19), at(19, 2), at(0, 1, 2)))).toEqual([]);
    const end = guess(at(19, 2));
    expect(latestResults([end], seen(at(19, 2), at(0, 1, 2)))).toEqual([end]);
    expect(latestResults([end], seen(at(19, 2), at(0, 1, 2), at(1, 1, 2)))).toEqual([]);
  });

  it('also stays if a new match has cut off the first innings', () => {
    // Somebody who guesses every over has lost two. The one that was cut off says it all.
    const guesses = [guess(at(8), dropped), guess(at(7), dropped), guess(at(6)), guess(at(5))];
    const balls = seen(at(7), at(0, 1, 2));
    expect(latestResults(guesses, balls)).toEqual(guesses.slice(1, 3));
    expect(latestResults(guesses.slice(0, 2), balls)).toEqual([guesses[1]]);
  });
});

describe('a guess that was refused', () => {
  it('says which over is open instead, as soon as the page knows', () => {
    const remark = { over: at(15), code: 'over_locked' };
    expect(remarkText(remark, at(15))).toBe('Over 16 just locked.');
    expect(remarkText(remark, at(16))).toBe('Over 16 just locked. Over 17 is open.');
    expect(remarkText(remark, at(17))).toBeNull(); // old news
    expect(remarkText({ ...remark, over: at(19) }, at(0, 2))).toBe(
      'Over 20 just locked. Over 1 of the chase is open.',
    );
  });

  it('says what else went wrong, but only while that over is open', () => {
    const again = { over: at(15), code: 'already_predicted' };
    expect(remarkText(again, at(15))).toBe('You have already guessed this over.');
    expect(remarkText(again, at(16))).toBeNull();
    const failed = { over: at(15), code: 'failed' };
    expect(remarkText(failed, at(15))).toBe("That didn't work. Please try again.");
    expect(remarkText(null, at(15))).toBeNull();
    const moved = { over: at(17), code: 'moved' };
    expect(remarkText(moved, at(17))).toBe('That over has started. Your guess counts for over 18.');
    expect(remarkText(moved, at(18))).toBeNull();
  });
});

describe('the place in the ranking', () => {
  const ranking: LeaderboardEntry[] = [
    { rank: 1, userId: 7, name: 'Riya', points: 23 },
    { rank: 2, userId: 3, name: 'Asha', points: 13 },
    { rank: 3, userId: 9, name: 'Dev', points: 13 },
    { rank: 4, userId: 5, name: 'Tanvi', points: 12 },
  ];
  it.each([
    [7, 1, 'Nobody is ahead of you.'],
    [3, 2, 'Riya is 10 points ahead. The right range wins 10.'],
    [9, 3, 'Asha has as many points as you. The right range wins 10.'],
    [5, 4, 'Dev is 1 point ahead. The right range wins 10.'],
  ])('of fan %i is %i', (userId, rank, text) => {
    expect(standing(ranking, userId)).toMatchObject({ rank, text });
  });

  it('is unknown without a guess or a login', () => {
    expect(standing(ranking, 99)).toBeNull();
    expect(standing(ranking, undefined)).toBeNull();
  });
});
