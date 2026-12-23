import type { Ball } from '@krikbuzz/shared/types';
import { expect, it } from 'vitest';
import { fakeBall, range } from '../../server/test/balls';
import { BATTER, GROUND, landing } from '../src/live/landing';

/** 1 is exactly on the boundary, more is outside. */
const reach = ({ x, y }: { x: number; y: number }) =>
  Math.hypot((x - GROUND.x) / GROUND.rx, (y - GROUND.y) / GROUND.ry);
/** The same result in 100 directions. */
const many = (change: Partial<Ball>) => range(1, 100).map((seq) => landing(fakeBall(seq, change)));

it('sends a four to the boundary and a six over it, in any direction', () => {
  for (const spot of many({ runsBat: 4 })) expect(reach(spot)).toBeCloseTo(1, 1);
  for (const spot of many({ runsBat: 6 })) {
    expect(reach(spot)).toBeGreaterThan(1.02);
    expect(spot.x).toBeGreaterThan(0); // still in the picture
    expect(spot.x).toBeLessThan(320);
    expect(spot.y).toBeGreaterThan(0);
    expect(spot.y).toBeLessThan(180);
  }
});

it('keeps everything else inside', () => {
  const caught = { wicket: { kind: 'caught', playerOut: 'A' } } as const;
  for (const change of [{}, { runsBat: 1 }, { runsBat: 3 }, caught]) {
    for (const spot of many(change)) expect(reach(spot)).toBeLessThan(0.99);
  }
});

it('lets a wide pass the batter', () => {
  for (const { x } of many({ extraType: 'wide', extraRuns: 1 })) {
    expect(x).toBeGreaterThan(BATTER.x);
  }
});
