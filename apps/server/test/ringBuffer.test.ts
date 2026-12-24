import { expect, it } from 'vitest';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { fakeBall, range } from './balls';

const filled = (first: number, last: number, size = 5) => {
  const ring = new RingBuffer(size);
  for (const seq of range(first, last)) ring.add(fakeBall(seq));
  return ring;
};
const seqsAfter = (ring: RingBuffer, since: number) => ring.after(since).balls.map((b) => b.seq);

it('is empty at first', () => {
  const ring = new RingBuffer();
  expect([ring.oldestSeq, ring.latestSeq, ring.latest]).toEqual([0, 0, undefined]);
  expect(ring.after(0)).toEqual({ balls: [], truncated: false });
});

it('keeps only the newest balls', () => {
  const ring = filled(1, 8);
  expect([ring.oldestSeq, ring.latestSeq]).toEqual([4, 8]);
  expect(ring.latest).toEqual(fakeBall(8));
});

it.each([
  [0, [4, 5, 6, 7, 8], true], // 1, 2 and 3 are gone
  [2, [4, 5, 6, 7, 8], true], // 3 is gone
  [3, [4, 5, 6, 7, 8], false],
  [6, [7, 8], false],
  [8, [], false],
  [99, [], false],
])('after(%i) gives %j, truncated: %s', (since, expected, truncated) => {
  const ring = filled(1, 8);
  expect(seqsAfter(ring, since)).toEqual(expected);
  expect(ring.after(since).truncated).toBe(truncated);
});

it('keeps each ball as the exact JSON that is sent', () => {
  const ball = fakeBall(1);
  expect(new RingBuffer().add(ball)).toEqual({ seq: 1, text: JSON.stringify(ball) });
});

it('starts again if balls are missing, so it never hides a gap', () => {
  const ring = filled(1, 3);
  ring.add(fakeBall(7));
  expect(ring.after(2)).toMatchObject({ balls: [{ seq: 7 }], truncated: true });
});

const said = (ballSeq: number) =>
  ({ type: 'commentary', ballSeq, text: 'Kale waits.', source: 'ai' }) as const;

it('adds the commentary to its ball, also for a client that is still catching up', () => {
  const ring = filled(1, 8);
  const waiting = ring.after(4).balls; // as in `replay`, while the first page is on its way
  ring.comment(said(6));
  const expected = fakeBall(6, { commentary: 'Kale waits.', commentarySource: 'ai' });
  expect(waiting[1]).toEqual({ seq: 6, text: JSON.stringify(expected) });
  expect(ring.after(5).balls[0]).toEqual(waiting[1]);
  expect(ring.after(6).balls.map(({ text }) => text)).toEqual(
    [7, 8].map((seq) => JSON.stringify(fakeBall(seq))),
  );
});

it('ignores the commentary of a ball that it does not have', () => {
  const ring = filled(1, 8);
  const before = structuredClone(ring.after(0));
  for (const seq of [1, 3, 9]) ring.comment(said(seq));
  expect(ring.after(0)).toEqual(before);
  new RingBuffer().comment(said(1));
});
