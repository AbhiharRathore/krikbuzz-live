import { describe, expect, it } from 'vitest';
import type { FanLog } from './fan';
import { summarise } from './report';

/** A fan who gets the given balls. Ball n is bowled at n * 2000 ms on the server's clock. */
function fan(seqs: number[], { late = 100, started = 0, catchUp = [] as number[] } = {}): FanLog {
  const arrivals = seqs.map((seq) => ({
    seq,
    serverTs: seq * 2000,
    at: seq * 2000 + late,
    live: !catchUp.includes(seq),
  }));
  return { startSeq: started, arrivals, events: [], droppedByTest: false };
}

describe('summarise', () => {
  it('finds nothing wrong with a perfect run', () => {
    const report = summarise([fan([1, 2, 3, 4]), fan([1, 2, 3, 4], { late: 130 })], 0);
    expect(report).toMatchObject({ fans: 2, balls: 4, missing: 0, repeated: 0, outOfOrder: 0 });
    expect(report.delay).toEqual({ median: 100, p95: 130, max: 130 });
    expect(report.spread).toEqual({ median: 30, p95: 30, max: 30 });
    expect(report.longestPause).toBe(2000);
    expect(report.longestWait.ms).toBe(2000);
  });

  it('counts missing, repeated and disordered balls', () => {
    const good = fan([1, 2, 3, 4]);
    expect(summarise([good, fan([1, 3, 4])], 0)).toMatchObject({ missing: 1, repeated: 0 });
    expect(summarise([good, fan([1, 2, 2, 3, 4])], 0)).toMatchObject({ missing: 0, repeated: 1 });
    expect(summarise([good, fan([1, 3, 2, 4])], 0)).toMatchObject({ missing: 0, outOfOrder: 1 });
    // Somebody who never got the last ball, or nothing at all, has missed something, too.
    expect(summarise([good, fan([1, 2, 3])], 0)).toMatchObject({ missing: 1 });
    expect(summarise([good, fan([])], 0)).toMatchObject({ missing: 4 });
    // But not the balls from before they came.
    expect(summarise([good, fan([3, 4], { started: 2 })], 0)).toMatchObject({ missing: 0 });
  });

  it('corrects the delay when the two clocks do not agree', () => {
    // The server's clock is 1.3 s ahead, so without a correction the delay would be negative.
    const early = fan([1, 2, 3], { late: -1200 });
    expect(summarise([early], 1300).delay).toEqual({ median: 100, p95: 100, max: 100 });
  });

  it('measures the longest wait of any fan, also when the balls come later by catching up', () => {
    const cutOff = fan([1, 2, 3, 4, 5, 6], { catchUp: [3, 4] });
    cutOff.arrivals[2]!.at = cutOff.arrivals[3]!.at = 9_500; // balls 3 and 4 together, late
    const { longestWait, delay, longestPause } = summarise([fan([1, 2, 3, 4, 5, 6]), cutOff], 0);
    expect(longestWait).toEqual({ ms: 9_500 - 4_100, fan: 1, from: 4_100, to: 9_500 });
    expect(longestPause).toBe(2000); // the server never stopped bowling
    expect(delay.max).toBe(100); // only live balls count here
  });

  it('keeps the fans the test dropped on purpose apart', () => {
    const dropped = { ...fan([1, 2, 3]), droppedByTest: true };
    dropped.arrivals[2]!.at += 700;
    const { longestWait, longestWaitWhenDropped } = summarise([fan([1, 2, 3]), dropped], 0);
    expect(longestWait).toMatchObject({ ms: 2000, fan: 0 });
    expect(longestWaitWhenDropped).toMatchObject({ ms: 2700, fan: 1 });
  });
});
