import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  RepeatWrapping,
  type Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  type Texture,
  TorusGeometry,
  Vector2,
} from 'three';
import { dice, ROPE } from './shot';
import { paintGlow, paintTexture } from './texture';

/** The two rings of seats. The crowd sits on the same rows. Sizes in metres. */
export const TIERS = [
  { inside: 80, bottom: 2.4, rows: 12, depth: 1.6, rise: 0.62, color: '#1c2447' },
  { inside: 101, bottom: 12.6, rows: 9, depth: 1.6, rise: 0.85, color: '#171e3f' },
];

/** Everything that never moves. It is built once. */
export function buildStadium(scene: Scene, teamColors: [string, string]): void {
  scene.fog = new Fog('#4a4a80', 170, 520);
  scene.add(new HemisphereLight('#b9c4ff', '#33502c', 1.25));
  const floodlight = new DirectionalLight('#fff1d6', 2.5);
  floodlight.position.set(60, 90, 70);
  const sunset = new DirectionalLight('#ffb27a', 1.1);
  sunset.position.set(-80, 30, -120);
  scene.add(floodlight, sunset);

  addSky(scene);
  addField(scene);
  addBoards(scene, teamColors);
  addStands(scene);
  const glow = paintGlow();
  for (const angle of [-2.2, -1.82, -1.3, -0.93, 0.62, 2.52]) addFloodlight(scene, angle, glow);
}

function addSky(scene: Scene): void {
  const dusk = paintTexture(4, 512, (brush, width, height) => {
    const fade = brush.createLinearGradient(0, height / 2, 0, 0); // from the horizon up
    fade.addColorStop(0, '#ff8c4d');
    fade.addColorStop(0.07, '#cc5c73');
    fade.addColorStop(0.18, '#4a3b85');
    fade.addColorStop(0.42, '#0e1442');
    brush.fillStyle = fade;
    brush.fillRect(0, 0, width, height);
  });
  const material = new MeshBasicMaterial({
    map: dusk,
    side: BackSide,
    fog: false,
    toneMapped: false,
  });
  material.depthWrite = false;
  scene.add(new Mesh(new SphereGeometry(600, 32, 24), material));
}

function addField(scene: Scene): void {
  const size = 1024;
  const metre = size / 156;
  const grass = paintTexture(size, size, (brush) => {
    const stripe = size / 24;
    for (let i = 0; i < 24; i++) {
      brush.fillStyle = i % 2 ? '#1f7a31' : '#2f9440';
      brush.fillRect(0, i * stripe, size, stripe + 1);
      brush.fillStyle = i % 2 ? 'rgb(255 255 255 / 0%)' : 'rgb(255 255 255 / 7%)';
      brush.fillRect(i * stripe, 0, stripe, size);
    }
    // The dashed line around the inner field: two half circles.
    brush.strokeStyle = 'rgb(234 246 228 / 75%)';
    brush.lineWidth = 2.2;
    brush.setLineDash([9, 9]);
    brush.beginPath();
    brush.arc(size / 2, size / 2 - 10 * metre, 27 * metre, Math.PI, 0);
    brush.arc(size / 2, size / 2 + 10 * metre, 27 * metre, 0, Math.PI);
    brush.closePath();
    brush.stroke();
    // The floodlights make the middle brighter than the edge.
    const light = brush.createRadialGradient(size / 2, size / 2, 50, size / 2, size / 2, size / 2);
    light.addColorStop(0, 'rgb(255 250 205 / 30%)');
    light.addColorStop(0.35, 'rgb(255 250 205 / 8%)');
    light.addColorStop(0.62, 'rgb(4 28 26 / 12%)');
    light.addColorStop(1, 'rgb(3 16 30 / 62%)');
    brush.fillStyle = light;
    brush.fillRect(0, 0, size, size);
  });
  const pitch = paintTexture(128, 768, (brush, width, height) => {
    brush.fillStyle = '#d9bd85';
    brush.fillRect(0, 0, width, height);
    for (let i = 0; i < 1500; i++) {
      brush.fillStyle = dice(i, 1) < 0.5 ? 'rgb(125 92 44 / 12%)' : 'rgb(255 242 207 / 12%)';
      brush.fillRect(dice(i, 2) * width, dice(i, 3) * height, 3, 8);
    }
    brush.strokeStyle = '#fff';
    brush.lineWidth = 4;
    for (const [box, line] of [
      [0, 90],
      [height - 48, height - 90],
    ] as const) {
      brush.strokeRect(26, box, width - 52, 48);
      brush.strokeRect(4, line, width - 8, 0);
    }
  });
  const flat = (geometry: CircleGeometry | PlaneGeometry, map: typeof grass, y: number) => {
    const mesh = new Mesh(geometry, new MeshLambertMaterial({ map }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y;
    scene.add(mesh);
  };
  flat(new CircleGeometry(78, 96), grass, 0);
  flat(new PlaneGeometry(3.4, 23), pitch, 0.03);
  addRing(scene, ROPE, 0.28, 0.2, '#ffffff');
}

function addRing(scene: Scene, radius: number, thickness: number, y: number, color: string): void {
  const ring = new Mesh(
    new TorusGeometry(radius, thickness, 8, 120),
    new MeshBasicMaterial({ color }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = y;
  scene.add(ring);
}

function addBoards(scene: Scene, [colorA, colorB]: [string, string]): void {
  const map = paintTexture(2048, 64, (brush, width, height) => {
    const colors = [colorA, '#ffffff', colorB, '#10162e'];
    brush.font = '700 31px "Barlow Condensed", sans-serif';
    brush.textAlign = 'center';
    brush.textBaseline = 'middle';
    for (let i = 0; i < 8; i++) {
      brush.setTransform(1, 0, 0, 1, (i * width) / 8, 0);
      brush.fillStyle = colors[i % 4]!;
      brush.fillRect(0, 0, width / 8, height);
      // Mirrored, because we look at the inside of the ring.
      brush.setTransform(-1, 0, 0, 1, ((i + 0.5) * width) / 8, height / 2 + 2);
      brush.fillStyle = i % 4 === 1 ? '#10162e' : '#ffffff';
      brush.fillText(i % 2 ? 'KRIKBUZZ LIVE' : 'EVERY BALL', 0, 0);
    }
  });
  map.wrapS = RepeatWrapping;
  map.repeat.x = 3;
  const boards = new Mesh(
    new CylinderGeometry(76, 76, 2.1, 96, 1, true),
    new MeshBasicMaterial({ map, side: BackSide }),
  );
  boards.position.y = 1.05;
  scene.add(boards);
}

function addStands(scene: Scene): void {
  /** Turns a line of [distance from the middle, height] once around the ground. */
  const around = (line: number[][], material: MeshBasicMaterial | MeshLambertMaterial) => {
    material.side = DoubleSide;
    const points = line.map(([distance, height]) => new Vector2(distance, height));
    scene.add(new Mesh(new LatheGeometry(points, 72), material));
  };
  for (const { inside, bottom, rows, depth, rise, color } of TIERS) {
    const steps = [[inside, 0]];
    for (let row = 0; row < rows; row++) {
      const height = bottom + row * rise;
      steps.push([inside + row * depth, height], [inside + (row + 1) * depth, height]);
    }
    around(steps, new MeshLambertMaterial({ color }));
  }
  const wall = [
    [99.6, 10.6],
    [99.6, 12.5],
    [101, 12.5],
  ];
  const roof = [
    [103, 27.4],
    [117, 25.5],
    [119, 20],
    [119, 0],
  ];
  around(wall, new MeshBasicMaterial({ color: '#cfd6ff' }));
  around(roof, new MeshBasicMaterial({ color: '#0e1430' }));
  addRing(scene, 103, 0.32, 27.4, '#fff6df');
}

function addFloodlight(scene: Scene, angle: number, glow: Texture): void {
  const x = Math.cos(angle) * 124;
  const z = Math.sin(angle) * 124;
  const mast = new Mesh(
    new CylinderGeometry(0.55, 1.1, 40, 8),
    new MeshLambertMaterial({ color: '#565f86' }),
  );
  mast.position.set(x, 20, z);

  const head = new Group();
  head.position.set(x, 42, z);
  head.lookAt(0, 0, 0);
  head.add(new Mesh(new BoxGeometry(15, 9, 1), new MeshLambertMaterial({ color: '#555c78' })));
  const lamps = new InstancedMesh(
    new CircleGeometry(0.95, 12),
    new MeshBasicMaterial({ color: '#fffbe9', fog: false }),
    24,
  );
  for (let i = 0; i < 24; i++) {
    const column = (i % 6) - 2.5;
    const row = Math.floor(i / 6) - 1.5;
    lamps.setMatrixAt(i, new Matrix4().makeTranslation(column * 2.4, row * 2.15, 1.4));
  }
  head.add(lamps);

  const shine = new Sprite(
    new SpriteMaterial({ map: glow, blending: AdditiveBlending, fog: false, opacity: 0.8 }),
  );
  shine.material.depthTest = false;
  shine.scale.setScalar(66);
  shine.position.set(x * 0.985, 42, z * 0.985);
  scene.add(mast, head, shine);
}
