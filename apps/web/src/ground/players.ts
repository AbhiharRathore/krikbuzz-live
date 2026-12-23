import { Group, MeshLambertMaterial, type Scene } from 'three';
import { createFigure, type Pose } from './figure';
import { HIT_AT, mix, part, runAt, type Shot, smooth } from './shot';

const AWAY = Math.PI; // looks away from the camera, towards the batter
const CREASE = 9.1;
const BESIDE_STUMPS = -0.85;
const RUN_UP_AT = 1.15;

const FIELD = [
  [-22, -20],
  [24, -17],
  [-28, 6],
  [27, 8],
  [-14, 24],
  [15, 26],
  [-52, -30],
  [50, -34],
  [6, 60],
].map(([x, z]) => ({ x: x!, z: z! }));

export interface Players {
  setKits(batting: string, fielding: string): void;
  /** `shot` arrived `t` seconds ago. `before` is the one before it: its fielder has to walk back. */
  draw(shot: Shot | null, before: Shot | null, t: number, now: number): void;
}

/** The fielder who is closest to where the ball ends. */
function chaserOf(shot: Shot | null): number {
  const to = shot?.chaseTo;
  if (!to) return -1;
  const distances = FIELD.map(({ x, z }) => Math.hypot(x - to.x, z - to.z));
  return distances.indexOf(Math.min(...distances));
}

const isCelebrating = (shot: Shot | null, t: number) =>
  shot?.outAt != null && t > shot.outAt + 0.05 && t < 2.5;

/** The real signals: both arms up for a six, one waving for a four, both to the sides for a wide. */
function signalFor({ kind }: Shot, now: number): Partial<Pose> {
  if (kind === 'six') return { leftArm: 3.05, rightArm: 3.05 };
  if (kind === 'four') return { rightArm: 1.5 + Math.sin(now * 9) * 0.35 };
  return kind === 'wide' ? { armsOut: 1.45 } : {};
}

export function createPlayers(scene: Scene): Players {
  const team = new Group();
  scene.add(team);
  const batting = new MeshLambertMaterial();
  const fielding = new MeshLambertMaterial();
  const striker = createFigure(team, batting, true);
  const nonStriker = createFigure(team, batting, true);
  const bowler = createFigure(team, fielding);
  const keeper = createFigure(team, fielding);
  const umpire = createFigure(team, new MeshLambertMaterial({ color: '#f3efe6' }));
  const fielders = FIELD.map(() => createFigure(team, fielding));

  function drawBowler(shot: Shot | null, t: number, now: number): void {
    if (shot && t < RUN_UP_AT) {
      // After the ball: a few more steps, while the arm comes down.
      const followed = smooth(t, 0, 0.8);
      bowler.pose({
        x: 0.9 + followed * 0.9,
        z: 9.6 - followed * 3.4,
        facing: AWAY,
        rightArm: Math.max(0, 3.1 - t * 9),
        ...(t < 0.8 && { running: now }),
      });
      return;
    }
    // Then the run-up for the next ball, which is due after 2 seconds.
    const way = shot ? part(t, RUN_UP_AT, 1.95) : 0;
    const isRunning = way > 0 && way < 1;
    const isLate = t > 3;
    bowler.pose({
      x: 1.1,
      z: mix(27, 9.8, way),
      facing: AWAY,
      rightArm: way > 0.93 && !isLate ? 3 : 0,
      ...(isRunning && { running: now }),
    });
  }

  function drawBatters(shot: Shot | null, t: number, now: number): void {
    const way = shot ? runAt(shot, t) : 0;
    const isRunning = way > 0 && way < 1;
    const running = isRunning ? { running: now } : {};
    // They pass each other on different sides of the pitch.
    const aside = Math.sin(way * Math.PI) * 0.9;
    const isBack = shot !== null && way < runAt(shot, t - 0.02);
    const swing = 1.5 - 3.7 * smooth(t, HIT_AT - 0.13, HIT_AT + 0.1);
    const rest = smooth(t, 1, 1.5);
    striker.pose({
      x: mix(BESIDE_STUMPS, -1.5, way) - aside,
      z: mix(-CREASE, CREASE, way),
      facing: isRunning && isBack ? AWAY : isRunning ? 0 : 0.45,
      bat: shot && !isRunning ? mix(swing, 0.25, rest) : 0.25,
      ...running,
    });
    nonStriker.pose({
      x: mix(-1.5, BESIDE_STUMPS, way) + aside,
      z: mix(CREASE, -CREASE, way),
      facing: isRunning && isBack ? 0 : AWAY,
      bat: 0.25,
      ...running,
    });
  }

  function drawFielders(shot: Shot | null, before: Shot | null, t: number, now: number): void {
    const chaser = chaserOf(shot);
    const returning = chaserOf(before);
    const isOut = isCelebrating(shot, t);
    FIELD.forEach((home, i) => {
      const isChasing = i === chaser && t > HIT_AT;
      const isReturning = i === returning && !isChasing && t < 0.6;
      const there = isChasing ? shot!.chaseTo! : isReturning ? before!.chaseTo! : home;
      const way = isChasing ? smooth(t, HIT_AT, HIT_AT + 0.8) : 1 - smooth(t, 0, 0.6);
      const isMoving = there !== home && way > 0.02 && way < 0.98;
      const towards = Math.atan2(there.x - home.x, there.z - home.z);
      const isCatching = isChasing && shot!.kind === 'caught' && way > 0.6;
      const arms = isOut ? 2.8 : isCatching ? 2.4 : 0;
      fielders[i]!.pose({
        x: mix(home.x, there.x, way),
        z: mix(home.z, there.z, way),
        // Those who stand still look at the batter.
        facing: isMoving ? towards + (isReturning ? Math.PI : 0) : Math.atan2(-home.x, -9 - home.z),
        leftArm: arms,
        rightArm: arms,
        jump: isOut ? Math.abs(Math.sin(now * 8 + i)) * 0.5 : 0,
        ...(isMoving && { running: now }),
      });
    });
  }

  function drawOthers(shot: Shot | null, t: number, now: number): void {
    // The keeper stands where a ball that nobody hits arrives.
    const reached = shot?.pieces[1]!.to.x ?? 0.3;
    const isOut = isCelebrating(shot, t);
    const arms = isOut ? 2.8 : 1;
    const x = mix(0.3, reached, smooth(t, 0.4, 0.7) * (1 - smooth(t, 1.4, 1.9)));
    keeper.pose({ x, z: -15.4, facing: 0, leftArm: arms, rightArm: arms });

    const isSignalling = t > 1.05 && t < 1.95;
    const signal = isOut ? { rightArm: 2.9 } : isSignalling && shot ? signalFor(shot, now) : {};
    umpire.pose({ x: 2.2, z: 13.6, facing: AWAY, ...signal });
  }

  return {
    setKits(battingColor, fieldingColor) {
      batting.color.set(battingColor);
      fielding.color.set(fieldingColor);
    },
    draw(shot, before, t, now) {
      drawBowler(shot, t, now);
      drawBatters(shot, t, now);
      drawFielders(shot, before, t, now);
      drawOthers(shot, t, now);
    },
  };
}
