import type { Ball } from '@krikbuzz/shared/types';
import { ACESFilmicToneMapping, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { createBall, createStumps } from './ball';
import { createCrowd } from './crowd';
import { createFireworks } from './fireworks';
import { createPlayers } from './players';
import { ballAt, HIT_AT, part, planShot, type Shot, smooth } from './shot';
import { buildStadium } from './stadium';

const MOST_PIXELS = 1.75;
/** Some phones ask for 120 pictures a second. About 60 look the same, and keep the phone cool. */
const FASTEST = 1 / 75;
/** Slower than 25 pictures a second is slow, and slower than 8 is useless. */
const SLOW = 1 / 25;
const USELESS = 1 / 8;
const SLOW_PICTURES = 50;

/** How far the camera turns to the ball: 0 not at all, 1 until the ball is in the middle. */
const TURNS: Record<Shot['kind'], number> = {
  six: 0.86,
  four: 0.86,
  caught: 0.74,
  byes: 0.5,
  played: 0.45,
  runout: 0.4,
  bowled: 0,
  lbw: 0,
  stumped: 0,
  wide: 0,
  missed: 0,
};

interface Options {
  teamColors: [string, string];
  /** For visitors who ask for less motion: one picture that does not move. */
  isStill: boolean;
}

export interface Ground {
  play(ball: Ball): void;
  setKits(batting: string, fielding: string): void;
  isPlaying(): boolean;
  remove(): void;
}

/** A shot, and when its message arrived. */
interface Playing {
  shot: Shot;
  at: number;
}

/** Throws if the browser cannot draw in 3D. */
export function createGround(canvas: HTMLCanvasElement, options: Options): Ground {
  const { teamColors } = options;
  let isStill = options.isStill;
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  const scene = new Scene();
  const camera = new PerspectiveCamera(40, 1, 0.5, 900);
  buildStadium(scene, teamColors);
  const crowd = createCrowd(scene, teamColors);
  const players = createPlayers(scene);
  const ball = createBall(scene);
  const stumps = createStumps(scene);
  const fireworks = createFireworks(scene);

  /** The ball on the screen, and the one before it, whose cheering is not over yet. */
  let current: Playing | null = null;
  let previous: Playing | null = null;
  let isTall = true;

  /** Draws one moment. Everything follows from the last two balls and the time. */
  function draw(now: number): void {
    const shot = current?.shot ?? null;
    const t = current ? now - current.at : 0;
    const sinceBefore = previous ? now - previous.at : 0;
    aimCamera(shot, t, now);
    players.draw(shot, previous?.shot ?? null, t, now);
    ball.draw(shot, t, camera);
    stumps.draw(shot, t);
    crowd.draw(now, Math.max(joyAt(shot, t), joyAt(previous?.shot ?? null, sinceBefore)));
    fireworks.draw(shot?.kind === 'six' ? t : previous?.shot.kind === 'six' ? sinceBefore : 0);
    renderer.render(scene, camera);
  }

  /** The camera stands behind the bowler, as on television. It turns to the ball and back. */
  const target = new Vector3();
  const ballPlace = new Vector3();
  function aimCamera(shot: Shot | null, t: number, now: number): void {
    const sway = isStill ? 0 : Math.sin(now * 0.22) * 2.2;
    camera.position.set((isTall ? 4 : 8) + sway, isTall ? 15.5 : 13, isTall ? 47 : 42);
    const height = isTall ? 14.5 : 8.5; // looks above the pitch: the scoreboard covers the sky
    target.set(0, height, -9);
    camera.zoom = 1;
    if (shot) {
      const { x, y, z } = ballAt(shot, t);
      const turn = TURNS[shot.kind] * smooth(t, HIT_AT + 0.05, 1.3) * (1 - smooth(t, 1.65, 2));
      target.lerp(ballPlace.set(x, Math.min(y, 20) + height - 1, z), turn);
      // What happens at the stumps is too small to see from here, so the camera goes closer. After
      // a wide it is back early, for the umpire's signal.
      const closeAt = shot.breaksAt ?? (shot.chaseTo || shot.kind === 'six' ? 9 : HIT_AT);
      const until = shot.kind === 'wide' ? 0.95 : 1.65;
      const close = smooth(t, closeAt - 0.3, closeAt + 0.1) * (1 - smooth(t, until, until + 0.35));
      target.lerp(ballPlace.set(0, 2.5, -10), close);
      camera.zoom += close * 1.6;
    }
    camera.updateProjectionMatrix();
    camera.lookAt(target);
  }

  let pixels = Math.min(devicePixelRatio, MOST_PIXELS);
  function fit(): void {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (width === 0 || height === 0) return;
    isTall = width < height * 1.25;
    camera.fov = isTall ? 50 : 40;
    camera.aspect = width / height;
    renderer.setPixelRatio(pixels);
    renderer.setSize(width, height, false);
    draw(clock());
  }

  let slowPictures = 0;
  let isSimple = false;
  /** If the device is too slow, first draw less, and then only one picture that does not move. */
  function checkSpeed(seconds: number): void {
    if (seconds > 0.5) return; // the page was in the background
    const isSlow = seconds > (isSimple ? USELESS : SLOW);
    slowPictures = Math.max(0, slowPictures + (isSlow ? 1 : -1));
    if (slowPictures < SLOW_PICTURES) return;
    if (isSimple) return standStill();
    isSimple = true;
    slowPictures = 0;
    pixels = 1;
    crowd.sendHalfHome();
    fit();
  }

  function standStill(): void {
    isStill = true;
    stop();
    current = previous = null;
    pixels = Math.min(devicePixelRatio, MOST_PIXELS); // one sharp picture is not too much
    fit();
  }

  // The browser itself stops this loop while the page is in the background.
  let next = 0;
  let last = 0;
  let isRemoved = false;
  function loop(): void {
    next = requestAnimationFrame(loop);
    const now = clock();
    if (now - last < FASTEST) return;
    checkSpeed(now - last);
    if (isStill || isRemoved) return;
    last = now;
    draw(now);
  }
  function start(): void {
    if (next !== 0 || isStill) return;
    last = clock();
    loop();
  }
  function stop(): void {
    cancelAnimationFrame(next);
    next = 0;
  }

  // On a phone the ground is hidden behind the other tabs. Then its size is 0, and nothing is drawn.
  const watcher = new ResizeObserver(() => {
    fit();
    if (canvas.clientHeight > 0) start();
    else stop();
  });
  watcher.observe(canvas);

  return {
    play(ball) {
      if (isStill) return;
      previous = current;
      current = { shot: planShot(ball), at: clock() };
    },
    setKits(batting, fielding) {
      players.setKits(batting, fielding);
      if (isStill) draw(clock());
    },
    isPlaying: () => next !== 0 && !document.hidden,
    remove() {
      isRemoved = true;
      stop();
      watcher.disconnect();
      renderer.dispose();
    },
  };
}

const clock = () => performance.now() / 1000;

/** How loud the crowd is, `t` seconds after a ball. */
function joyAt(shot: Shot | null, t: number): number {
  if (!shot) return 0;
  if (shot.kind === 'six' || shot.kind === 'four')
    return smooth(t, 0.8, 1.2) * (1 - smooth(t, 2.2, 3));
  if (shot.outAt === null) return 0;
  return 0.65 * part(t, shot.outAt, shot.outAt + 0.3) * (1 - smooth(t, 2, 2.8));
}
