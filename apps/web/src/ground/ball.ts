import {
  AdditiveBlending,
  type Camera,
  CylinderGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
} from 'three';
import { createShadow } from './figure';
import { ballAt, RELEASE_AT, type Shot } from './shot';
import { paintGlow } from './texture';

const TRAIL = 70;
const TRAIL_COLORS: Partial<Record<Shot['kind'], string>> = {
  six: '#ff9ad0',
  four: '#ffe04a',
  caught: '#ff5a4d',
  runout: '#ff5a4d',
};

export interface BallView {
  draw(shot: Shot | null, t: number, camera: Camera): void;
}

export function createBall(scene: Scene): BallView {
  const sphere = new SphereGeometry(0.2, 12, 8);
  const ball = new Mesh(sphere, new MeshBasicMaterial({ color: '#ffffff' }));
  const glow = new Sprite(
    new SpriteMaterial({ map: paintGlow(), blending: AdditiveBlending, depthWrite: false }),
  );
  const shadow = createShadow();
  // The trail is the ball itself, drawn again where it was a moment ago, smaller and smaller.
  const trailColor = new MeshBasicMaterial({ transparent: true, opacity: 0.5, depthWrite: false });
  const trail = new InstancedMesh(sphere, trailColor, TRAIL);
  trail.frustumCulled = false;
  scene.add(ball, glow, shadow, trail);
  const matrix = new Matrix4();

  return {
    draw(shot, t, camera) {
      const isVisible = shot !== null && t < 2.6;
      for (const part of [ball, glow, shadow, trail]) part.visible = isVisible;
      if (!isVisible) return;

      const { x, y, z } = ballAt(shot, t);
      ball.position.set(x, y, z);
      glow.position.copy(ball.position);
      shadow.position.set(x, 0.05, z);
      shadow.scale.setScalar(0.8 + y * 0.06);
      shadow.visible = Math.hypot(x, z) < 76;
      // Far away the real ball would be too small to see, so it grows with the distance.
      const distance = camera.position.distanceTo(ball.position);
      const size = Math.max(1, distance / 48);
      ball.scale.setScalar(size);
      glow.scale.setScalar(size * 3);

      trailColor.color.set(TRAIL_COLORS[shot.kind] ?? '#ffffff');
      const seconds = shot.kind === 'six' || shot.kind === 'four' ? 0.6 : 0.4;
      for (let i = 0; i < TRAIL; i++) {
        const age = i / TRAIL;
        const at = ballAt(shot, Math.max(RELEASE_AT, t - age * seconds));
        const small = size * 0.9 * (1 - age);
        matrix.makeScale(small, small, small).setPosition(at.x, at.y, at.z);
        trail.setMatrixAt(i, matrix);
      }
      trail.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Three stumps at each end. Those behind the batter light up and fly when they are hit. */
export function createStumps(scene: Scene): { draw(shot: Shot | null, t: number): void } {
  const shape = new CylinderGeometry(0.07, 0.07, 1.2, 8);
  const material = new MeshBasicMaterial();
  const stumps = [-10, 10].flatMap((z) =>
    [-0.22, 0, 0.22].map((x) => {
      const stump = new Mesh(shape, z < 0 ? material : new MeshBasicMaterial({ color: '#ffd23f' }));
      stump.position.set(x, 0.6, z);
      scene.add(stump);
      return { stump, x, z };
    }),
  );
  return {
    draw(shot, t) {
      const broken = shot?.breaksAt == null ? 0 : Math.max(0, t - shot.breaksAt);
      material.color.set(broken > 0 && t < 2.6 ? '#ff2a1a' : '#ffd23f');
      const flown = t < 2.6 ? Math.min(broken, 0.7) : 0;
      for (const { stump, x, z } of stumps.slice(0, 3)) {
        const height = flown > 0 ? Math.max(-0.35, 4.4 * flown - 7 * flown ** 2) : 0;
        stump.position.set(x * (1 + flown * 7), 0.6 + height, z - flown * (2.6 + x * 3));
        stump.rotation.set(-flown * 5, 0, x * flown * 14);
      }
    },
  };
}
