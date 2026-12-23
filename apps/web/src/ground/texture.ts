import { CanvasTexture, SRGBColorSpace } from 'three';

type Paint = (brush: CanvasRenderingContext2D, width: number, height: number) => void;

/** All pictures are painted here in code. Nothing is downloaded. */
export function paintTexture(width: number, height: number, paint: Paint): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d')!, width, height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8; // stays sharp when seen from the side
  return texture;
}

/** A round spot that fades to nothing at its edge. `stops` go from the middle to the edge. */
export const paintSpot = (stops: [at: number, color: string][]): CanvasTexture =>
  paintTexture(128, 128, (brush, size) => {
    const half = size / 2;
    const fade = brush.createRadialGradient(half, half, 0, half, half, half);
    for (const [at, color] of stops) fade.addColorStop(at, color);
    brush.fillStyle = fade;
    brush.fillRect(0, 0, size, size);
  });

export const paintGlow = () =>
  paintSpot([
    [0, 'rgb(255 255 255 / 100%)'],
    [0.18, 'rgb(255 246 220 / 75%)'],
    [0.5, 'rgb(255 225 180 / 16%)'],
    [1, 'rgb(255 220 170 / 0%)'],
  ]);

export const paintShadow = () =>
  paintSpot([
    [0, 'rgb(6 30 10 / 62%)'],
    [1, 'rgb(6 30 10 / 0%)'],
  ]);
