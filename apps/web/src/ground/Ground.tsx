import { useEffect, useRef, useState } from 'react';
import { sides } from '../live/api';
import { shoutFor } from '../live/describe';
import { setDrawDelay, useLive } from '../live/store';
import type { Ground as Ground3D } from './scene';
import { HIT_AT } from './shot';

/** Shortly after the bat meets the ball. */
const SCORE_CHANGES_AT = (HIT_AT + 0.08) * 1000;

/** The 3D ground. Without it, the flat field behind it stays, and everything else is the same. */
export function Ground() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ground, setGround] = useState<Ground3D | null>(null);
  const ball = useLive((state) => state.liveBall);
  const hasScore = useLive((state) => state.balls.length > 0);
  const colorA = useLive((state) => state.match?.teams[0]?.color);
  const colorB = useLive((state) => state.match?.teams[1]?.color);
  const batting = useLive((state) => sides(state.match)?.batting.color);

  // The score comes first. Only then the page loads three.js, in a file of its own.
  useEffect(() => {
    if (!hasScore || !colorA || !colorB) return;
    let isGone = false;
    let made: Ground3D | undefined;
    const remove = () => {
      made?.remove();
      setDrawDelay(() => 0);
      setGround(null);
    };
    async function load(teamColors: [string, string]) {
      const { createGround } = await import('./scene');
      await document.fonts.load('700 31px "Barlow Condensed"'); // for the boards at the rope
      if (isGone) return;
      const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const created = createGround(canvas.current!, { teamColors, isStill, onGiveUp: remove });
      made = created;
      setDrawDelay(() => (created.isPlaying() ? SCORE_CHANGES_AT : 0));
      setGround(created);
    }
    load([colorA, colorB]).catch((err: unknown) => console.warn('No 3D ground:', err));
    return () => {
      isGone = true;
      remove();
    };
  }, [hasScore, colorA, colorB]);

  useEffect(() => {
    if (batting && colorA && colorB) ground?.setKits(batting, batting === colorA ? colorB : colorA);
  }, [ground, batting, colorA, colorB]);

  useEffect(() => {
    if (ball) ground?.play(ball);
  }, [ground, ball]);

  return (
    <>
      <canvas ref={canvas} className={ground ? 'ground ready' : 'ground'} aria-hidden="true" />
      <Shout />
    </>
  );
}

/** "Four!" sweeps across the ground. The scoreboard says it for screen readers. */
function Shout() {
  const ball = useLive((state) => state.liveBall);
  const teams = sides(useLive((state) => state.match));
  const word = ball && shoutFor(ball);
  if (!word || !teams) return null;
  const { color } = word === 'Out!' ? teams.bowling : teams.batting;
  return (
    <p key={ball.seq} className="shout" style={{ background: color }} aria-hidden="true">
      {word}
    </p>
  );
}
