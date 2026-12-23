import type { Ball } from '@krikbuzz/shared/types';

/** The ground in the drawing: an ellipse, with the batter to the right of its centre. */
export const GROUND = { x: 160, y: 90, rx: 142, ry: 78 };
export const BATTER = { x: 198, y: 90 };

/** How far the ball rolls, as a part of the way to the boundary. */
const DISTANCE = [0.08, 0.4, 0.6, 0.85, 1];
const OVER_THE_ROPE = 1.07;

/**
 * Where the ball ends up in the drawing. How far fits the result; the direction is made up,
 * because the match does not know it. It depends only on `seq`, so everybody sees the same.
 */
export function landing(ball: Ball): { x: number; y: number; inTheAir: boolean } {
  const { seq, runsBat, extraType, extraRuns, wicket } = ball;
  const spin = (seq * 137.5) % 360; // the golden angle: balls after each other go different ways
  if (wicket?.kind === 'caught') return at(spin, 0.7, true);
  if (wicket && wicket.kind !== 'runout') return { x: 203, y: 90, inTheAir: false };
  if (runsBat === 6) return at(spin, OVER_THE_ROPE, true);
  if (extraType !== null && extraType !== 'noball') {
    return at(spin / 6 - 30, DISTANCE[Math.min(extraRuns, 4)]!, false); // past the batter
  }
  return at(spin, DISTANCE[Math.min(runsBat, 4)]!, false);
}

function at(degrees: number, part: number, inTheAir: boolean) {
  const [dx, dy] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  // The distance from the batter to the ellipse in this direction: a quadratic equation.
  const { rx, ry } = GROUND;
  const offset = BATTER.x - GROUND.x;
  const a = (dx / rx) ** 2 + (dy / ry) ** 2;
  const b = (offset * dx) / rx ** 2;
  const c = (offset / rx) ** 2 - 1;
  const boundary = (-b + Math.sqrt(b * b - a * c)) / a;
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    x: round(BATTER.x + dx * boundary * part),
    y: round(BATTER.y + dy * boundary * part),
    inTheAir,
  };
}
