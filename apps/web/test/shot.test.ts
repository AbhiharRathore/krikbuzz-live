import type { Ball, WicketKind } from '@krikbuzz/shared/types';
import { describe, expect, it } from 'vitest';
import { fakeBall, range } from '../../server/test/balls';
import {
  BAT,
  ballAt,
  HIT_AT,
  planShot,
  type Point,
  ROPE,
  runAt,
  type Shot,
  STUMPS,
} from '../src/ground/shot';

const NEXT_BALL_AT = 2;

const kinds: Record<string, Partial<Ball>> = {
  dot: {},
  single: { runsBat: 1 },
  two: { runsBat: 2 },
  three: { runsBat: 3 },
  four: { runsBat: 4 },
  six: { runsBat: 6 },
  wide: { extraType: 'wide', extraRuns: 1 },
  noball: { extraType: 'noball', extraRuns: 1 },
  bye: { extraType: 'bye', extraRuns: 1 },
  fourByes: { extraType: 'legbye', extraRuns: 4 },
  ...Object.fromEntries(
    (['bowled', 'caught', 'lbw', 'stumped', 'runout'] satisfies WicketKind[]).map((kind) => [
      kind,
      { wicket: { kind, playerOut: 'A' } },
    ]),
  ),
};

/** The same kind of ball 200 times, each with its own direction. */
const shots = (kind: string): Shot[] =>
  range(1, 200).map((seq) => planShot(fakeBall(seq, kinds[kind])));
/** Every hundredth of a second, from the arrival of the message to the next ball. */
const moments = range(0, NEXT_BALL_AT * 100).map((hundredths) => hundredths / 100);
const fromMiddle = ({ x, z }: Point) => Math.hypot(x, z);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const last = (shot: Shot) => ballAt(shot, NEXT_BALL_AT - 0.1);

const smallest = (numbers: number[]) => Math.min(...numbers);
const largest = (numbers: number[]) => Math.max(...numbers);
/** One number for every shot of a kind, for example how high it goes. */
const each = (kind: string, measure: (shot: Shot) => number) => shots(kind).map(measure);
const overTime = (shot: Shot, measure: (at: Point) => number) =>
  moments.map((t) => measure(ballAt(shot, t)));

describe('where the ball goes', () => {
  it('ends a four past the rope, but not in the stands', () => {
    const ends = each('four', (shot) => fromMiddle(last(shot)));
    expect(smallest(ends)).toBeGreaterThan(ROPE);
    expect(largest(ends)).toBeLessThan(76);
  });

  it('ends a six in the stands, and flies over the rope', () => {
    const ends = each('six', (shot) => fromMiddle(last(shot)));
    expect(smallest(ends)).toBeGreaterThan(80);
    expect(largest(ends)).toBeLessThan(99);
    expect(smallest(each('six', (shot) => last(shot).y))).toBeGreaterThan(3);
    const overRope = (shot: Shot) =>
      moments.map((t) => ballAt(shot, t)).find((at) => fromMiddle(at) > ROPE)!.y;
    expect(smallest(each('six', overRope))).toBeGreaterThan(8);
  });

  it('never lets a wide touch the bat', () => {
    const toBat = each('wide', (shot) => smallest(overTime(shot, (at) => distance(at, BAT))));
    expect(smallest(toBat)).toBeGreaterThan(1);
  });

  it.each(['dot', 'single', 'two', 'three', 'caught', 'runout', 'bye'])(
    'stays inside the rope: %s',
    (kind) => {
      expect(largest(each(kind, (shot) => largest(overTime(shot, fromMiddle))))).toBeLessThan(
        ROPE - 4,
      );
    },
  );

  it('goes farther for more runs', () => {
    const average = (kind: string) =>
      each(kind, (shot) => distance(last(shot), BAT)).reduce((a, b) => a + b) / 200;
    const averages = ['dot', 'single', 'two', 'three', 'four'].map(average);
    const steps = averages.slice(1).map((average, i) => average - averages[i]!);
    expect(smallest(steps)).toBeGreaterThan(5);
    expect(averages[0]).toBeLessThan(15);
  });

  it('goes past the rope for four byes, too', () => {
    expect(smallest(each('fourByes', (shot) => fromMiddle(last(shot))))).toBeGreaterThan(ROPE);
  });
});

describe('a wicket', () => {
  it.each(['bowled', 'runout', 'stumped'])(
    'has the ball at the stumps when they fly: %s',
    (kind) => {
      const toStumps = each(kind, (shot) => distance(ballAt(shot, shot.breaksAt!), STUMPS));
      expect(largest(toStumps)).toBeLessThan(0.3);
    },
  );

  it.each(['dot', 'four', 'wide', 'caught', 'lbw'])('leaves the stumps alone: %s', (kind) => {
    expect(shots(kind).every(({ breaksAt }) => breaksAt === null)).toBe(true);
  });

  it('is a catch when the ball falls from high up into the hands of a fielder', () => {
    expect(
      smallest(each('caught', (shot) => largest(overTime(shot, (at) => at.y)))),
    ).toBeGreaterThan(10);
    for (const shot of shots('caught').slice(0, 5)) {
      expect(ballAt(shot, shot.outAt!)).toEqual(shot.chaseTo);
      expect(shot.chaseTo!.y).toBe(1.9);
      expect(last(shot)).toEqual(shot.chaseTo); // and stays there
    }
  });

  it('is a run out when the stumps fly while the batters are still running', () => {
    const way = each('runout', (shot) => runAt(shot, shot.breaksAt!));
    expect(smallest(way)).toBeGreaterThan(0.2);
    expect(largest(way)).toBeLessThan(0.8);
  });

  it('is decided well before the next ball', () => {
    const kinds = ['bowled', 'caught', 'lbw', 'stumped', 'runout'];
    const times = kinds.flatMap((kind) => each(kind, (shot) => shot.outAt!));
    expect(smallest(times)).toBeGreaterThan(HIT_AT);
    expect(largest(times)).toBeLessThan(1.6);
    expect(shots('dot')[0]!.outAt).toBeNull();
  });
});

describe('every ball', () => {
  it('is the same shot for everybody, and another one for another seq', () => {
    const ball = fakeBall(1042, { runsBat: 4 });
    expect(planShot({ ...ball })).toEqual(planShot(ball));
    const left = shots('four').filter((shot) => last(shot).x < 0).length;
    expect(left).toBeGreaterThan(60);
    expect(left).toBeLessThan(140);
  });

  it.each(Object.keys(kinds))('moves without a jump, and never below the grass: %s', (kind) => {
    const longestStep = (shot: Shot) => {
      const points = moments.map((t) => ballAt(shot, t));
      return largest(points.slice(1).map((at, i) => distance(at, points[i]!)));
    };
    expect(largest(each(kind, longestStep))).toBeLessThan(2.5); // 250 metres a second
    expect(smallest(each(kind, (shot) => smallest(overTime(shot, (at) => at.y))))).toBeGreaterThan(
      0.05,
    );
  });

  it.each(Object.keys(kinds))('is over before the next one comes: %s', (kind) => {
    const all = shots(kind);
    expect(all.map((shot) => ballAt(shot, 1.85))).toEqual(all.map((shot) => ballAt(shot, 60)));
    expect(all.map((shot) => runAt(shot, 1.95))).toEqual(all.map((shot) => runAt(shot, 60)));
  });
});

describe('running', () => {
  it('lets the batters change ends after 1 or 3 runs, but not after 2', () => {
    const ends = ['dot', 'single', 'two', 'three', 'four', 'bye', 'wide'].map((kind) =>
      runAt(shots(kind)[0]!, 1.95),
    );
    expect(ends).toEqual([0, 1, 0, 1, 0, 1, 0]);
  });

  it('turns around at the end, without a jump', () => {
    const way = moments.map((t) => runAt(shots('three')[0]!, t));
    expect(largest(way)).toBeLessThanOrEqual(1);
    expect(largest(way.slice(1).map((now, i) => Math.abs(now - way[i]!)))).toBeLessThan(0.05);
  });

  it('starts only after the ball has been hit', () => {
    expect(largest(each('three', (shot) => runAt(shot, HIT_AT)))).toBe(0);
  });
});
