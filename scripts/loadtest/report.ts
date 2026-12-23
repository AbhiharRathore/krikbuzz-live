import type { FanLog } from './fan';

interface Spread {
  median: number;
  p95: number;
  max: number;
}

/** The longest time between two balls for one fan, and when it was. */
export interface Wait {
  ms: number;
  fan: number;
  from: number;
  to: number;
}

/** `serverAheadMs`: how far the server's clock is ahead of the one that measured the arrivals. */
export function summarise(fans: FanLog[], serverAheadMs: number) {
  const everything = fans.flatMap((fan) => fan.arrivals);
  const live = everything.filter((ball) => ball.live);
  const serverTs = new Map(everything.map((ball) => [ball.seq, ball.serverTs]));
  const newest = Math.max(...serverTs.keys());
  const waits = fans.map(longestWaitOf);
  const byTest = (wait: Wait) => fans[wait.fan]!.droppedByTest;

  return {
    fans: fans.length,
    balls: serverTs.size,
    missing: sum(fans.map((fan) => newest - fan.startSeq - seqsOf(fan).size)),
    repeated: sum(fans.map((fan) => fan.arrivals.length - seqsOf(fan).size)),
    outOfOrder: sum(
      fans.map((fan) => pairs(fan.arrivals).filter(([a, b]) => b.seq < a.seq).length),
    ),
    /** From the moment a ball is bowled until a fan has it. */
    delay: spreadOf(live.map((ball) => ball.at + serverAheadMs - ball.serverTs)),
    /** From the first fan who has a ball until the last one has it. */
    spread: spreadOf(
      [...serverTs.keys()].flatMap((seq) => {
        const times = live.filter((ball) => ball.seq === seq).map((ball) => ball.at);
        return times.length > 1 ? [Math.max(...times) - Math.min(...times)] : [];
      }),
    ),
    /** The longest time between two balls on the server. */
    longestPause: Math.max(
      ...pairs([...serverTs].sort(([a], [b]) => a - b)).map(([[, a], [, b]]) => b - a),
    ),
    longestWait: longest(waits.filter((wait) => !byTest(wait))),
    longestWaitWhenDropped: longest(waits.filter(byTest)),
  };
}

function longestWaitOf({ arrivals }: FanLog, fan: number): Wait {
  return longest(
    pairs(arrivals).map(([a, b]) => ({ ms: b.at - a.at, fan, from: a.at, to: b.at })),
    fan,
  );
}

function longest(waits: Wait[], fan = -1): Wait {
  return waits.reduce((a, b) => (b.ms > a.ms ? b : a), { ms: 0, fan, from: 0, to: 0 });
}

function seqsOf(fan: FanLog): Set<number> {
  return new Set(fan.arrivals.map((ball) => ball.seq));
}

function pairs<T>(list: T[]): [T, T][] {
  return list.slice(1).map((next, i) => [list[i]!, next]);
}

function sum(numbers: number[]): number {
  return numbers.reduce((a, b) => a + b, 0);
}

function spreadOf(numbers: number[]): Spread {
  const sorted = [...numbers].sort((a, b) => a - b);
  // The smallest value that at least this share of all values does not exceed.
  const at = (share: number) => sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] ?? 0;
  return { median: at(0.5), p95: at(0.95), max: at(1) };
}
