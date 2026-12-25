import type { Ball } from '@krikbuzz/shared/types';
import { describe, expect, it } from 'vitest';
import { fakeBall } from '../../server/test/balls';
import {
  announcement,
  ballLabel,
  chipLabel,
  commentary,
  goalText,
  howOut,
  isBigNews,
  statusText,
  thisOver,
} from '../src/live/describe';
import type { Status } from '../src/live/socket';

const names = { batter: 'R. Kale', nonStriker: 'A. Desai', bowler: 'H. Nagar' };
const ball = (change: Parameters<typeof fakeBall>[1]) => fakeBall(1, { ...names, ...change });
const wicket = (kind: 'bowled' | 'caught' | 'lbw' | 'stumped' | 'runout', fielder?: string) =>
  ball({ wicket: { kind, playerOut: 'R. Kale', fielder } });
const extra = (extraType: 'wide' | 'noball', extraRuns: number, runsBat = 0) =>
  ball({ extraType, extraRuns, runsBat, isLegal: false });

it('says on the scorecard how a batter was out, or that they were not', () => {
  const finished = { runs: 150, wickets: 6, legalBalls: 120, target: null };
  const batting = { ...finished, legalBalls: 119 };
  const caught = { kind: 'caught', fielder: 'O. Parmar', bowler: 'H. Nagar' } as const;
  expect(howOut(caught, batting)).toBe('caught by Parmar, off Nagar');
  expect(howOut({ kind: 'runout', bowler: 'H. Nagar' }, batting)).toBe('run out');
  expect(howOut(null, batting)).toBe('batting');
  expect(howOut(null, finished)).toBe('not out');
});

describe('a ball in words that need no cricket knowledge', () => {
  it.each([
    [ball({}), '0', 'No run.', 'Nagar to Kale.'],
    [ball({ runsBat: 1 }), '1', '1 run.', 'Nagar to Kale.'],
    [ball({ runsBat: 3 }), '3', '3 runs.', 'Nagar to Kale.'],
    [ball({ runsBat: 4 }), '4', 'Four!', 'Nagar to Kale.'],
    [ball({ runsBat: 6 }), '6', 'Six!', 'Nagar to Kale.'],
    [ball({ runsBat: 6, freeHit: true }), '6', 'Six!', 'Nagar to Kale, off a free hit.'],
    [extra('wide', 1), 'Wide', 'Wide.', 'Nagar to Kale. An extra run and an extra ball.'],
    [extra('wide', 5), 'Wide 5', 'Wide, 5 runs.', 'Nagar to Kale. They also get an extra ball.'],
    [extra('noball', 1), 'No ball', 'No ball.', 'Nagar to Kale. The next one is a free hit.'],
    [
      extra('noball', 1, 4),
      'No ball 5',
      'No ball, 5 runs.',
      'Nagar to Kale. The next one is a free hit.',
    ],
    [ball({ extraType: 'bye', extraRuns: 1 }), 'Bye', '1 bye.', 'Nagar to Kale.'],
    [ball({ extraType: 'bye', extraRuns: 4 }), 'Bye 4', '4 byes.', 'Nagar to Kale.'],
    [ball({ extraType: 'legbye', extraRuns: 1 }), 'Leg bye', '1 leg bye.', 'Nagar to Kale.'],
    [ball({ extraType: 'legbye', extraRuns: 2 }), 'Leg bye 2', '2 leg byes.', 'Nagar to Kale.'],
    [wicket('bowled'), 'Out', 'Out!', 'Kale is bowled by Nagar.'],
    [wicket('caught', 'O. Parmar'), 'Out', 'Out!', 'Kale is caught by Parmar, off Nagar.'],
    [wicket('caught', 'H. Nagar'), 'Out', 'Out!', 'Kale is caught by the bowler, Nagar.'],
    [wicket('lbw'), 'Out', 'Out!', 'Kale is out leg before wicket to Nagar.'],
    [wicket('stumped', 'O. Parmar'), 'Out', 'Out!', 'Kale is stumped by Parmar, off Nagar.'],
    [wicket('runout', 'O. Parmar'), 'Out', 'Out!', 'Kale is run out by Parmar.'],
  ])('%#: chip "%s"', (given, chip, head, rest) => {
    expect(chipLabel(given)).toBe(chip);
    expect(commentary(given)).toEqual({ head, rest });
  });

  it('says who is out when it is not the batter who faced the ball', () => {
    const given = ball({
      runsBat: 1,
      wicket: { kind: 'runout', playerOut: 'A. Desai', fielder: 'T. Rane' },
    });
    expect(chipLabel(given)).toBe('Out');
    expect(commentary(given)).toEqual({ head: 'Out!', rest: 'Desai is run out by Rane.' });
  });

  it("uses the server's commentary as soon as there is one", () => {
    const given = ball({ runsBat: 4, commentary: 'Kale drives it through the covers.' });
    expect(commentary(given)).toEqual({
      head: 'Four!',
      rest: 'Kale drives it through the covers.',
    });
  });
});

it('numbers a wide like the ball that has to be bowled again', () => {
  expect(ballLabel(fakeBall(1, { over: 14, ballInOver: 5 }))).toBe('14.5');
  expect(ballLabel(fakeBall(1, { over: 14, ballInOver: 4, isLegal: false }))).toBe('14.5');
  expect(ballLabel(fakeBall(1, { over: 14, ballInOver: 0, isLegal: false }))).toBe('14.1');
});

describe('the goal line', () => {
  const board = (change: object) => ({ ...fakeBall(1).score, wickets: 4, ...change });
  const say = (change: object) => goalText(board(change), 'Comets', 'Meteors');

  it.each([
    [{ legalBalls: 0 }, 'Comets are batting first, 120 balls left'],
    [{ legalBalls: 119 }, 'Comets are batting first, 1 ball left'],
    [{ legalBalls: 120 }, 'Comets have finished, Meteors bat next'],
    [{ legalBalls: 70, wickets: 10 }, 'Comets have finished, Meteors bat next'],
  ])('first innings %#: %s', (change, text) => expect(say(change)).toBe(text));

  it.each([
    [{ runs: 112, legalBalls: 87 }, 'Comets need 47 runs from 33 balls'],
    [{ runs: 158, legalBalls: 119 }, 'Comets need 1 run from 1 ball'],
    [{ runs: 159, legalBalls: 110 }, 'Comets won by 6 wickets'],
    [{ runs: 160, legalBalls: 120, wickets: 9 }, 'Comets won by 1 wicket'],
    [{ runs: 158, legalBalls: 120 }, 'The match is tied'],
    [{ runs: 157, legalBalls: 120 }, 'Meteors won by 1 run'],
    [{ runs: 100, legalBalls: 80, wickets: 10 }, 'Meteors won by 58 runs'],
  ])('second innings %#: %s', (change, text) => {
    expect(say({ ...change, target: 159 })).toBe(text);
  });
});

describe('the state of the connection', () => {
  const now = new Date(2026, 11, 25, 15, 0);
  const at = (...time: [day: number, hour: number, minute: number]) =>
    fakeBall(1, { serverTs: new Date(2026, 11, ...time).getTime() });
  const say = (status: Status, isOffline: boolean, ball?: Ball) =>
    statusText({ status, isOffline }, ball, now);

  it.each([
    ['connecting', 'Connecting…'],
    ['live', 'Live'],
    ['reconnecting', 'Reconnecting…'],
    ['unreachable', "Can't reach the match. Retrying."],
  ] as const)('%s: %s', (status, text) => {
    expect(say(status, false)).toBe(text);
  });

  it('says how old the score is when there is no network', () => {
    expect(say('unreachable', true, at(25, 14, 32))).toBe('Offline: score as of 14:32');
    expect(say('live', true, at(25, 9, 5))).toBe('Offline: score as of 09:05');
    expect(say('unreachable', true)).toBe("You're offline");
  });

  it('says so too when only the server is out of reach', () => {
    expect(say('unreachable', false, at(25, 14, 32))).toBe('Retrying. Score as of 14:32');
    expect(say('reconnecting', false, at(25, 14, 32))).toBe('Reconnecting…');
  });

  it('adds the day if that was not today', () => {
    expect(say('unreachable', true, at(24, 23, 59))).toBe('Offline: score as of 24 Dec, 23:59');
  });
});

describe('what a screen reader says', () => {
  const score = { ...fakeBall(1).score, runs: 112, wickets: 5, legalBalls: 90, target: 159 };
  const say = (change: object) => {
    const said = ball({ over: 14, ballInOver: 4, score, ...change });
    return isBigNews(said) ? announcement(said, 'Konkan Comets', 'Malwa Meteors') : null;
  };
  const out = { kind: 'caught', playerOut: 'R. Kale', fielder: 'O. Parmar' } as const;

  it('is nothing after an ordinary ball, not even after a six', () => {
    expect(say({ runsBat: 1 })).toBeNull();
    expect(say({ runsBat: 6 })).toBeNull();
  });

  it('is a wicket, and the score', () => {
    expect(say({ wicket: out })).toBe('Out! Kale is caught by Parmar, off Nagar. 112 for 5.');
  });

  it('says how somebody is out, also when the commentary is only about the drama', () => {
    const said = say({ wicket: out, commentary: 'What a moment for Parmar!' });
    expect(said).toBe('Out! Kale is caught by Parmar, off Nagar. 112 for 5.');
  });

  it('is the end of an over, and what is left to do', () => {
    const over = 'Over 15 finished. 112 for 5. Konkan Comets need 47 runs from 30 balls.';
    expect(say({ ballInOver: 6 })).toBe(over);
    const wicket = 'Out! Kale is caught by Parmar, off Nagar. ';
    expect(say({ ballInOver: 6, wicket: out })).toBe(wicket + over);
  });

  it('is the end of the match, also in the middle of an over', () => {
    expect(say({ runsBat: 4, score: { ...score, runs: 160 } })).toBe(
      'Over 15 finished. 160 for 5. Konkan Comets won by 5 wickets.',
    );
  });
});

describe('this over', () => {
  const at = (seq: number, over: number, ballInOver: number, change = {}) =>
    fakeBall(seq, { over, ballInOver, ...change });

  it('has the balls of the newest over, and how many are still to come', () => {
    const balls = [
      at(1, 3, 6),
      at(2, 4, 1),
      at(3, 4, 1, { isLegal: false, extraType: 'wide', extraRuns: 1 }),
      at(4, 4, 2),
    ];
    expect(thisOver(balls)).toEqual({ title: 'This over', balls: balls.slice(1), toCome: 4 });
  });

  it('is empty before the first ball', () => {
    expect(thisOver([])).toEqual({ title: 'This over', balls: [], toCome: 6 });
  });

  it('says when it is finished', () => {
    const balls = [at(1, 4, 5), at(2, 4, 6)];
    expect(thisOver(balls)).toEqual({ title: 'Over 5 finished', balls, toCome: 0 });
  });

  it('is also finished when the innings ends in the middle of it', () => {
    const score = { ...fakeBall(1).score, wickets: 10 };
    const balls = [at(1, 4, 1), at(2, 4, 2, { score })];
    expect(thisOver(balls)).toEqual({ title: 'Over 5 finished', balls, toCome: 0 });
  });

  it('does not mix in the same over of another innings or match', () => {
    const balls = [at(1, 0, 6), at(2, 0, 1, { innings: 2 }), at(3, 0, 1, { cycle: 2 })];
    expect(thisOver(balls.slice(0, 2)).balls).toEqual([balls[1]]);
    expect(thisOver(balls).balls).toEqual([balls[2]]);
  });
});
