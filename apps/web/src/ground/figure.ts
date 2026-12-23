import {
  BoxGeometry,
  type BufferGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  SphereGeometry,
} from 'three';
import { paintShadow } from './texture';

/** What a figure is doing at one moment. */
export interface Pose {
  x: number;
  z: number;
  /** 0 looks towards the camera, half a turn (PI) away from it. */
  facing: number;
  /** For how many seconds they have been running. Undefined: they stand still. */
  running?: number;
  /** 0 hangs down, 1.5 points forward, 3 straight up. */
  leftArm?: number;
  rightArm?: number;
  /** 1.5 stretches both arms out to the sides. */
  armsOut?: number;
  /** Metres above the grass. */
  jump?: number;
  /** For a batter: 1.5 is lifted back, 0 straight down, -2.2 swung through. */
  bat?: number;
}

export interface Figure {
  pose(pose: Pose): void;
}

// The parts of a player who is about 1.8 metres high. All figures share them.
// Arms and legs hang down from their own zero point, so that they turn around the shoulder or hip.
const LEG = new CapsuleGeometry(0.13, 0.62, 3, 8).translate(0, -0.42, 0);
const ARM = new CapsuleGeometry(0.09, 0.5, 3, 8).translate(0, -0.3, 0);
const BODY = new CapsuleGeometry(0.27, 0.42, 4, 12);
const HEAD = new SphereGeometry(0.2, 14, 10);
const CAP = new SphereGeometry(0.22, 14, 8, 0, 2 * Math.PI, 0, 1.45);
const PAD = new BoxGeometry(0.24, 0.72, 0.2).translate(0, -0.46, 0.08);
const BLADE = new BoxGeometry(0.13, 0.78, 0.06).translate(0, -0.62, 0);
const HANDLE = new CylinderGeometry(0.025, 0.025, 0.36, 6).translate(0, -0.1, 0);
const PATCH = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

const SKIN = new MeshLambertMaterial({ color: '#9a6a48' });
const WHITE = new MeshLambertMaterial({ color: '#f7f7f2' });
const WOOD = new MeshLambertMaterial({ color: '#e2bd7c' });
const DARK = new MeshLambertMaterial({ color: '#1c2136' });

/** A dark patch on the grass. Real shadows would be too slow on a phone. */
export function createShadow(): Mesh {
  const map = paintShadow();
  return new Mesh(PATCH, new MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
}

export function createFigure(parent: Group, kit: Material, isBatter = false): Figure {
  const figure = new Group();
  figure.scale.setScalar(1.6); // larger than life, so that they can be seen on a phone
  parent.add(figure);
  const person = new Group();
  figure.add(person);
  const add = (shape: BufferGeometry, material: Material, x: number, y: number, z = 0) => {
    const mesh = new Mesh(shape, material);
    mesh.position.set(x, y, z);
    person.add(mesh);
    return mesh;
  };
  add(BODY, kit, 0, 1.22);
  add(HEAD, SKIN, 0, 1.78);
  add(CAP, kit, 0, 1.8);
  const leftLeg = add(LEG, kit, -0.14, 0.95);
  const rightLeg = add(LEG, kit, 0.14, 0.95);
  const left = add(ARM, kit, -0.34, 1.46);
  const right = add(ARM, kit, 0.34, 1.46);
  const bat = add(HANDLE, DARK, 0.1, 1.12, 0.32);
  bat.add(new Mesh(BLADE, WOOD));
  bat.visible = isBatter;
  if (isBatter) for (const leg of [leftLeg, rightLeg]) leg.add(new Mesh(PAD, WHITE));

  const shadow = createShadow();
  shadow.position.set(0.3, 0.035, 0.1);
  shadow.scale.set(1.9, 1, 1.1);
  figure.add(shadow);

  return {
    pose({ x, z, facing, running, leftArm = 0, rightArm = 0, armsOut = 0, jump = 0, bat: lift }) {
      figure.position.set(x, 0, z);
      figure.rotation.y = facing;
      const stride = running === undefined ? 0 : Math.sin(running * 11) * 0.85;
      person.position.y = jump + Math.abs(stride) * 0.09;
      leftLeg.rotation.x = stride;
      rightLeg.rotation.x = -stride;
      left.rotation.set(-leftArm - stride, 0, -0.12 - armsOut);
      right.rotation.set(-rightArm + stride, 0, 0.12 + armsOut);
      if (lift !== undefined) {
        left.rotation.set(-0.7, 0, 0.35); // both hands on the bat
        right.rotation.set(-0.7, 0, -0.2);
        bat.rotation.x = lift;
      }
    },
  };
}
