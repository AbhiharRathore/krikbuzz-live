import { describe, expect, it } from 'vitest';
import { fakeBall } from '../../server/test/balls';
import { ballLabel, byOver, chaseText, describeBall, shortLabel } from '../src/live/describe';

const wicket = (kind: 'bowled' | 'caught' | 'lbw' | 'stumped' | 'runout', fielder?: string) =>
  fakeBall(1, { batter: 'R. Kale', wicket: { kind, playerOut: 'R. Kale', fielder } });

describe('what happened on a ball', () => {
  it.each([
    [fakeBall(1), '0', 'No run'],
    [fakeBall(1, { runsBat: 1 }), '1', '1 run'],
    [fakeBall(1, { runsBat: 3 }), '3', '3 runs'],
    [fakeBall(1, { runsBat: 4 }), '4', 'Four'],
    [fakeBall(1, { runsBat: 6 }), '6', 'Six'],
    [fakeBall(1, { extraType: 'wide', extraRuns: 1, isLegal: false }), 'wd', 'Wide'],
    [fakeBall(1, { extraType: 'wide', extraRuns: 5, isLegal: false }), '5wd', 'Wide, 5 runs'],
    [fakeBall(1, { extraType: 'noball', extraRuns: 1, isLegal: false }), 'nb', 'No-ball'],
    [
      fakeBall(1, { extraType: 'noball', extraRuns: 1, runsBat: 4, isLegal: false }),
      '5nb',
      'No-ball, 5 runs',
    ],
    [fakeBall(1, { extraType: 'bye', extraRuns: 1 }), '1b', '1 bye'],
    [fakeBall(1, { extraType: 'legbye', extraRuns: 2 }), '2lb', '2 leg byes'],
    [wicket('bowled'), 'W', 'Out, bowled'],
    [wicket('caught', 'O. Parmar'), 'W', 'Out, caught by O. Parmar'],
    [wicket('lbw'), 'W', 'Out, leg before wicket'],
    [wicket('stumped', 'O. Parmar'), 'W', 'Out, stumped by O. Parmar'],
    [wicket('runout', 'O. Parmar'), 'W', 'Run out by O. Parmar'],
  ])('%#: %s is "%s", "%s"', (ball, short, text) => {
    expect(shortLabel(ball)).toBe(short);
    expect(describeBall(ball)).toBe(text);
  });

  it('says who is out when it is not the batter who faced the ball', () => {
    const ball = fakeBall(1, {
      batter: 'R. Kale',
      wicket: { kind: 'runout', playerOut: 'A. Desai', fielder: 'T. Rane' },
    });
    expect(describeBall(ball)).toBe('A. Desai run out by T. Rane');
  });

  it('mentions a free hit', () => {
    expect(describeBall(fakeBall(1, { freeHit: true, runsBat: 6 }))).toBe('Free hit. Six');
    expect(describeBall(fakeBall(1, { freeHit: true }))).toBe('Free hit. No run');
  });
});

it('numbers a wide like the ball that has to be bowled again', () => {
  expect(ballLabel(fakeBall(1, { over: 14, ballInOver: 5 }))).toBe('14.5');
  expect(ballLabel(fakeBall(1, { over: 14, ballInOver: 4, isLegal: false }))).toBe('14.5');
  expect(ballLabel(fakeBall(1, { over: 14, ballInOver: 0, isLegal: false }))).toBe('14.1');
});

describe('the chase', () => {
  const score = (runs: number, legalBalls: number, wickets = 4) => ({
    ...fakeBall(1).score,
    runs,
    legalBalls,
    wickets,
    target: 159,
  });

  it.each([
    [score(112, 89), '47 runs needed from 31 balls'],
    [score(158, 119), '1 run needed from 1 ball'],
    [score(159, 110), 'Won by 6 wickets'],
    [score(160, 120, 9), 'Won by 1 wicket'],
    [score(158, 120), 'Match tied'],
    [score(157, 120), 'Lost by 1 run'],
    [score(100, 80, 10), 'Lost by 58 runs'],
  ])('%#: says "%s"', (board, text) => expect(chaseText(board)).toBe(text));

  it('says nothing in the first innings', () => {
    expect(chaseText({ ...score(112, 89), target: null })).toBeNull();
  });
});

describe('the feed by over', () => {
  it('puts the newest over and the newest ball first', () => {
    const balls = [
      fakeBall(1, { over: 3, ballInOver: 5 }),
      fakeBall(2, { over: 3, ballInOver: 6 }),
      fakeBall(3, { over: 4, ballInOver: 1 }),
    ];
    expect(byOver(balls).map(({ title, balls }) => [title, balls.map(({ seq }) => seq)])).toEqual([
      ['Over 5', [3]],
      ['Over 4', [2, 1]],
    ]);
  });

  it('says when an over belongs to an earlier innings or match', () => {
    const balls = [
      fakeBall(1, { cycle: 1, innings: 2, over: 19 }),
      fakeBall(2, { cycle: 2, innings: 1, over: 0 }),
      fakeBall(3, { cycle: 2, innings: 2, over: 0 }),
    ];
    expect(byOver(balls).map((over) => over.title)).toEqual([
      'Over 1',
      'First innings, over 1',
      'Previous match, second innings, over 20',
    ]);
  });
});
