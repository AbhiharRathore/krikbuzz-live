import { commitOf, rollOver } from '@krikbuzz/shared/roll';
import type { Ball, Bucket, OverId, Roll } from '@krikbuzz/shared/types';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  continueMatch,
  newMatch,
  nextDelivery,
  overOf,
  toDeliveries,
} from '../../server/src/simulator/engine';
import { fakeBall } from '../../server/test/balls';
import { createFairness } from '../src/live/fairness';
import type { News } from '../src/live/socket';

const COUNTS = '12-30-7';
let match: { rolls: Roll[]; balls: Ball[] };
beforeAll(async () => void (match = await playMatch()));

/** One whole match, bowled the way the server does it. */
async function playMatch() {
  const rolls: Roll[] = [];
  const balls: Ball[] = [];
  let state = newMatch(5);
  while (!(state.innings.complete && state.innings.innings === 2)) {
    state = continueMatch(state);
    const id = { cycle: 5, innings: state.innings.innings, over: overOf(state.innings) };
    const seed = `seed of ${id.innings}.${id.over}`;
    const outcomes = await rollOver(seed, { ...id, counts: COUNTS });
    rolls.push({ ...id, status: 'finished', commit: await commitOf(seed), counts: COUNTS, seed });
    state = { ...state, planned: toDeliveries(state, outcomes) };
    while (state.planned.length > 0) {
      const next = nextDelivery(state);
      balls.push(fakeBall(1000 + balls.length, next.ball));
      state = next.state;
    }
  }
  return { rolls, balls };
}

const api = {
  fetchRolls: vi.fn<() => Promise<Roll[]>>(),
  fetchBalls: vi.fn<(since: number) => Promise<Ball[]>>(),
};
beforeEach(() => {
  vi.clearAllMocks();
  api.fetchRolls.mockResolvedValue(match.rolls);
  api.fetchBalls.mockResolvedValue(match.balls);
});
const isOver = (id: OverId) => (ball: OverId) =>
  ball.innings === id.innings && ball.over === id.over;
const over = (n: number) => ({ cycle: 5, innings: 1 as const, over: n, bucket: '6-10' as Bucket });
const NEWEST = 1240;

describe('checking an over', () => {
  it('finds that every finished over of a match was fair', async () => {
    const { check } = createFairness({ api });
    expect(match.rolls.length).toBeGreaterThan(20);
    for (const roll of match.rolls) {
      const proof = await check({ ...roll, bucket: '6-10' }, NEWEST);
      expect(proof).toMatchObject({
        isFair: true,
        votes: 49,
        seal: roll.commit,
        secret: roll.seed,
      });
      expect(proof.bowled).toEqual(match.balls.filter(isOver(roll)));
      expect(proof.rolled).toHaveLength(proof.bowled.length);
    }
    // All balls that this over could be in, and not one ball more.
    expect(api.fetchBalls).toHaveBeenLastCalledWith(NEWEST - 300);
    await check(over(0), 40);
    expect(api.fetchBalls).toHaveBeenLastCalledWith(0);
  });

  it.each([
    ['a ball', (balls: Ball[]) => balls.map((b, i) => (i === 2 ? { ...b, runsBat: 5 } : b))],
    ['the number of balls', (balls: Ball[]) => balls.slice(0, -1)],
  ])('notices if somebody has changed %s', async (_what, change) => {
    api.fetchBalls.mockResolvedValue(change(match.balls.filter(isOver(over(3)))));
    const proof = await createFairness({ api }).check(over(3), NEWEST);
    expect(proof.isFair).toBe(false);
  });

  it.each([
    ['the votes', { counts: '12-31-7' }],
    ['the secret', { seed: 'another one' }],
    ['the seal', { commit: 'f'.repeat(64) }],
  ])('notices if somebody has changed %s', async (_what, change) => {
    api.fetchRolls.mockResolvedValue(match.rolls.map((roll) => ({ ...roll, ...change })));
    const proof = await createFairness({ api }).check(over(3), NEWEST);
    expect(proof.isFair).toBe(false);
  });

  it('uses the seal that this device got before the over, not one from afterwards', async () => {
    const { check, onNews } = createFairness({ api });
    const seal = match.rolls[4]!.commit;
    const hear = (id: OverId, commit: string) =>
      onNews({ type: 'prediction_window', ...id, commit } as News);
    hear(over(3), 'e'.repeat(64)); // so the server must have changed over and secret later
    hear(over(4), seal);
    expect(await check(over(3), NEWEST)).toMatchObject({ isFair: false, isSealOwn: true });
    expect(await check(over(4), NEWEST)).toMatchObject({ isFair: true, isSealOwn: true });
    expect(await check(over(5), NEWEST)).toMatchObject({ isFair: true, isSealOwn: false });
  });

  it('says so if the over cannot be checked', async () => {
    const { check } = createFairness({ api });
    await expect(check({ ...over(3), cycle: 4 }, NEWEST)).rejects.toThrow('gone');
    api.fetchRolls.mockResolvedValue(match.rolls.map((roll) => ({ ...roll, seed: null })));
    await expect(check(over(3), NEWEST)).rejects.toThrow('gone');
    api.fetchRolls.mockResolvedValue(match.rolls);
    api.fetchBalls.mockResolvedValue([]);
    await expect(check(over(3), NEWEST)).rejects.toThrow('gone');
  });
});

describe('the over without the vote of this fan', () => {
  it.each([
    ['0-5', '11-30-7'],
    ['6-10', '12-29-7'],
    ['11+', '12-30-6'],
  ] as [Bucket, string][])('takes one vote away from %s', async (bucket, counts) => {
    const { withoutYou } = await createFairness({ api }).check({ ...over(3), bucket }, NEWEST);
    const id = { cycle: 5, innings: 1, over: 3 };
    expect(withoutYou).toEqual(await rollOver('seed of 1.3', { ...id, counts }));
    expect(withoutYou).not.toEqual(await rollOver('seed of 1.3', { ...id, counts: COUNTS }));
  });

  it('ends early if the innings would have ended', async () => {
    const all = await rollOver('seed of 1.3', { ...over(3), counts: '12-29-7' });
    const upTo = all.findIndex(({ runsBat, extraRuns }) => runsBat + extraRuns > 0);
    expect(upTo).toBeGreaterThanOrEqual(0);
    // They need one run to win when this over begins.
    const first = match.balls.find(isOver(over(3)))!;
    const target = first.score.runs - first.runsBat - first.extraRuns + 1;
    api.fetchBalls.mockResolvedValue(
      match.balls.map((ball) => ({ ...ball, score: { ...ball.score, target } })),
    );
    const { withoutYou } = await createFairness({ api }).check(over(3), NEWEST);
    expect(withoutYou).toEqual(all.slice(0, upTo + 1));
  });
});
