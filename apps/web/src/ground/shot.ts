import { completedRuns } from '@krikbuzz/shared/scoring';
import type { Ball } from '@krikbuzz/shared/types';

// Turns a ball into a picture of it: where the ball is at any moment. Nothing here draws.
// Times are seconds since the message arrived. Distances are metres from the middle of the pitch:
// the batter is at z = -9, the bowler comes from the other side, and y is the height.

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** The ball moves from one point to the next. A shot is a list of such pieces. */
interface Piece {
  from: Point;
  to: Point;
  start: number;
  end: number;
  /** How far the ball rises above the straight line. */
  height: number;
  /** The grass slows it down. */
  slows: boolean;
}

export interface Shot {
  pieces: Piece[];
  kind: ReturnType<typeof kindOf>;
  /** Where the nearest fielder has to run, or null if nobody can get the ball. */
  chaseTo: Point | null;
  /** How often the batters change ends. */
  runs: number;
  /** When the stumps fly. */
  breaksAt: number | null;
  outAt: number | null;
}

export const RELEASE_AT = 0.16;
export const HIT_AT = 0.62;
const BOUNCE_AT = 0.46;
const RUNS_DONE_AT = 1.9;

export const ROPE = 68;
export const STUMPS = { x: 0, y: 0.7, z: -10 };
const HAND = { x: 0.7, y: 2.25, z: 8.6 };
export const BAT = { x: 0, y: 0.85, z: -8.9 };
const KEEPER_Z = -14.6;

/** 0 before `start`, 1 after `end`, and in between the part of the time that has passed. */
export const part = (t: number, start: number, end: number) =>
  Math.min(1, Math.max(0, (t - start) / (end - start)));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Like `part`, but it starts and stops gently. */
export const smooth = (t: number, start: number, end: number) => {
  const k = part(t, start, end);
  return k * k * (3 - 2 * k);
};

export function ballAt({ pieces }: Shot, t: number): Point {
  const { from, to, start, end, height, slows } =
    pieces.filter((piece) => t >= piece.start).at(-1) ?? pieces[0]!;
  const time = part(t, start, end);
  const way = slows ? 1 - (1 - time) ** 1.7 : time;
  return {
    x: mix(from.x, to.x, way),
    y: mix(from.y, to.y, way) + height * 4 * time * (1 - time),
    z: mix(from.z, to.z, way),
  };
}

/** How far the batters are between the two ends: 0 is where they started, 1 is the other end. */
export function runAt({ runs }: Shot, t: number): number {
  const run = part(t, HIT_AT + 0.05, RUNS_DONE_AT) * runs;
  const thisRun = run % 2;
  return thisRun <= 1 ? thisRun : 2 - thisRun;
}

/** What can be seen of a ball. */
function kindOf({ wicket, extraType, runsBat }: Ball, ran: number) {
  if (wicket) return wicket.kind;
  if (extraType === 'wide') return 'wide';
  if (extraType === 'noball' && ran === 0) return 'missed';
  if (runsBat === 6) return 'six';
  if (runsBat === 4) return 'four';
  return runsBat === 0 && ran > 0 ? 'byes' : 'played';
}

/**
 * The server only knows the result of a ball, not its direction. The direction is made up from
 * `seq`, so everybody sees the same shot.
 */
export function planShot(ball: Ball): Shot {
  const { seq } = ball;
  const ran = completedRuns(ball);
  const kind = kindOf(ball, ran);
  const side = dice(seq, 1) < 0.5 ? -1 : 1;
  // 0 is straight back past the bowler, and half a turn is behind the batter.
  const angle = side * (1 + dice(seq, 2) * 1.75);

  const reaches = ball.extraType === 'wide' ? { x: side * 1.7, y: 0.9, z: BAT.z } : BAT;
  const bounce = { x: mix(HAND.x, reaches.x, 0.65), y: 0.1, z: mix(HAND.z, BAT.z, 0.65) };
  const pieces: Piece[] = [
    { from: HAND, to: bounce, start: RELEASE_AT, end: BOUNCE_AT, height: 0.2, slows: false },
    { from: bounce, to: reaches, start: BOUNCE_AT, end: HIT_AT, height: 0.1, slows: false },
  ];
  /** Adds the next piece, and returns the time when it ends. */
  const go = (to: Point, seconds: number, { height = 0, slows = false } = {}): number => {
    const { to: from, end: start } = pieces.at(-1)!;
    pieces.push({ from, to, start, end: start + seconds, height, slows });
    return start + seconds;
  };

  const shot: Shot = { pieces, kind, chaseTo: null, runs: 0, breaksAt: null, outAt: null };
  switch (kind) {
    case 'bowled':
      shot.outAt = shot.breaksAt = go(STUMPS, 0.06);
      go({ x: 1.4, y: 0.2, z: -13 }, 0.6, { slows: true });
      break;
    case 'lbw':
      go({ x: 1.5, y: 0.2, z: -7.8 }, 0.5, { slows: true });
      shot.outAt = HIT_AT + 0.25;
      break;
    case 'caught':
      shot.chaseTo = { ...fromBat(angle, 42), y: 1.9 };
      shot.outAt = go(shot.chaseTo, 0.85, { height: 15 });
      break;
    case 'stumped':
      go({ ...reaches, z: KEEPER_Z }, 0.22);
      shot.outAt = shot.breaksAt = go(STUMPS, 0.2);
      break;
    case 'runout':
      shot.chaseTo = fromBat(angle, 24);
      go(shot.chaseTo, 0.55, { slows: true });
      shot.outAt = shot.breaksAt = go(STUMPS, 0.35, { height: 1 });
      shot.runs = ran + 1; // they do not finish the last one
      break;
    case 'wide':
    case 'missed':
      go({ ...reaches, z: KEEPER_Z }, 0.22);
      if (ran < 4) shot.runs = ran;
      break;
    case 'six':
      // To the side or behind the batter, where the camera can see it land.
      go(fromMiddle(side * (1.35 + dice(seq, 2) * 1.45), 84 + dice(seq, 3) * 12), 1.15, {
        height: 26,
      });
      break;
    case 'four': {
      const height = dice(seq, 3) < 0.4 ? 7 : 0.4;
      shot.chaseTo = fromMiddle(angle, 73);
      go(shot.chaseTo, 0.95, { height, slows: height < 1 });
      break;
    }
    case 'byes': {
      const behind = Math.PI - side * 0.5;
      shot.chaseTo = ran < 4 ? fromBat(behind, 34) : fromMiddle(behind, 73);
      go(shot.chaseTo, 0.95, { slows: true });
      if (ran < 4) shot.runs = ran;
      break;
    }
    case 'played':
      shot.chaseTo = fromBat(angle, ran > 0 ? 22 + ran * 10 : 6 + dice(seq, 3) * 7);
      go(shot.chaseTo, 0.85, { height: 0.3, slows: true });
      shot.runs = ran;
  }
  return shot;
}

const fromBat = (angle: number, distance: number): Point => ({
  x: BAT.x + Math.sin(angle) * distance,
  y: 0.2,
  z: BAT.z + Math.cos(angle) * distance,
});

/** Behind the rope the stands begin, 80 metres from the middle, and every row is higher. */
const fromMiddle = (angle: number, distance: number): Point => ({
  x: Math.sin(angle) * distance,
  y: distance < 80 ? 0.2 : 4 + (distance - 80) * 0.39,
  z: Math.cos(angle) * distance,
});

/** A number from 0 to 1 that looks random, but is always the same for the same `seq` and `n`. */
export function dice(seq: number, n: number): number {
  let mixed = Math.imul(seq ^ Math.imul(n, 0x9e3779b9), 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 2 ** 32;
}
