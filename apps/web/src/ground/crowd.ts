import {
  BoxGeometry,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  type Scene,
  ShaderMaterial,
} from 'three';
import { dice } from './shot';
import { TIERS } from './stadium';

const SEAT_WIDTH = 1.02;

export interface Crowd {
  /** `joy` goes from 0 (sitting) to 1 (jumping). */
  draw(now: number, joy: number): void;
  sendHalfHome(): void;
}

/**
 * Thousands of people, but only one instruction for the graphics card: draw this box so many times.
 * The card itself turns each box to the pitch and makes it jump.
 */
export function createCrowd(scene: Scene, [colorA, colorB]: [string, string]): Crowd {
  const shirts = [colorA, colorB, colorA, colorB, '#f4f4f4', '#ffd23f', '#e9e4da', '#26304f'];
  const colors = [...shirts, '#c98b5e', '#ef8354'].map((color) => new Color(color));

  const seats: number[] = [];
  const tints: number[] = [];
  const phases: number[] = [];
  // Every second person comes first in the list, so that half of them can go home from everywhere.
  for (const half of [0, 1]) {
    for (const { inside, bottom, rows, depth, rise } of TIERS) {
      for (let row = 0; row < rows; row++) {
        const distance = inside + (row + 0.5) * depth;
        const places = Math.floor((2 * Math.PI * distance) / SEAT_WIDTH);
        for (let place = half; place < places; place += 2) {
          const id = Math.round(distance * 1000) + place;
          const isStairs = place % Math.floor(places / 14) < 2;
          if (isStairs || dice(id, 1) < 0.12) continue;
          const angle = ((place + dice(id, 2) * 0.35) / places) * 2 * Math.PI;
          const height = bottom + row * rise + 0.6;
          seats.push(Math.cos(angle) * distance, height, Math.sin(angle) * distance);
          const { r, g, b } = colors[Math.floor(dice(id, 3) * colors.length)]!;
          const light = 0.22 + dice(id, 4) * 0.42; // it is dark in the stands
          tints.push(r * light, g * light, b * light);
          phases.push(dice(id, 5) * 2 * Math.PI);
        }
      }
    }
  }

  const box = new BoxGeometry(0.62, 1, 0.5);
  const geometry = new InstancedBufferGeometry();
  geometry.index = box.index;
  geometry.setAttribute('position', box.getAttribute('position'));
  geometry.setAttribute('normal', box.getAttribute('normal'));
  const perPerson = (values: number[], size: number) =>
    new InstancedBufferAttribute(new Float32Array(values), size);
  geometry.setAttribute('seat', perPerson(seats, 3));
  geometry.setAttribute('tint', perPerson(tints, 3));
  geometry.setAttribute('phase', perPerson(phases, 1));
  geometry.instanceCount = phases.length;

  const uniforms = { time: { value: 0 }, joy: { value: 0 } };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute vec3 seat, tint;
      attribute float phase;
      uniform float time, joy;
      varying vec3 color;
      void main() {
        float angle = atan(seat.z, seat.x);
        float s = sin(angle), c = cos(angle);
        vec3 at = seat + vec3(position.x * s + position.z * c, position.y, position.z * s - position.x * c);
        at.y += abs(sin(time * 8. + phase)) * joy * 1.15 + sin(time * 1.3 + phase) * .05;
        // Now and then somebody takes a photo.
        float flash = step(.988, fract(sin(phase * 91.7 + floor(time * 9.) * 12.9) * 43758.5)) * joy;
        color = tint * (.72 + .4 * max(normal.y, 0.) + .25 * step(0., normal.z)) + flash * 2.2;
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
      }`,
    fragmentShader: `
      varying vec3 color;
      void main() {
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false; // three only knows the size of one box
  scene.add(mesh);

  return {
    draw(now, joy) {
      uniforms.time.value = now % 1000;
      uniforms.joy.value = joy;
    },
    sendHalfHome() {
      geometry.instanceCount = Math.floor(phases.length / 2);
    },
  };
}
