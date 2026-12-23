import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Points,
  PointsMaterial,
  type Scene,
} from 'three';
import { dice, part } from './shot';

const SPARKS = 420;
const BURSTS = [
  { x: -58, y: 40, color: '#ffd23f' },
  { x: -20, y: 50, color: '#ffffff' },
  { x: 24, y: 46, color: '#ff7ab8' },
  { x: 60, y: 38, color: '#7cc4ff' },
];

/** Four bursts above the stands, 1.2 seconds after the message of a six. */
export function createFireworks(scene: Scene): { draw(sinceSix: number): void } {
  const sparks = Array.from({ length: SPARKS }, (_, i) => {
    const around = dice(i, 1) * 2 * Math.PI;
    const up = dice(i, 2) * 2 - 1;
    const out = Math.sqrt(1 - up * up) * (10 + dice(i, 3) * 5);
    const burst = BURSTS[i % BURSTS.length]!;
    return { burst, x: Math.cos(around) * out, y: up * 14, z: Math.sin(around) * out };
  });
  const places = new BufferAttribute(new Float32Array(SPARKS * 3), 3);
  const colors = sparks.flatMap(({ burst }) => new Color(burst.color).toArray());
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', places);
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  const material = new PointsMaterial({
    size: 1.4,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
    toneMapped: false,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  return {
    draw(sinceSix) {
      const time = part(sinceSix, 1.2, 2.5);
      points.visible = time > 0 && time < 1;
      if (!points.visible) return;
      const spread = 1 - (1 - time) ** 3;
      sparks.forEach(({ burst, x, y, z }, i) => {
        const fall = time * time * 9;
        places.setXYZ(i, burst.x + x * spread, burst.y + y * spread - fall, -112 + z * spread);
      });
      places.needsUpdate = true;
      material.opacity = 1 - time * time;
    },
  };
}
