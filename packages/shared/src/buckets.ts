import type { Bucket } from './types';

/** In order, so the distance between two buckets is the difference of their indexes. */
const BUCKETS: Bucket[] = ['0-5', '6-10', '11+'];

export function runsToBucket(runs: number): Bucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/** Exact bucket 10 points, the one next to it 3, otherwise 0. */
export function pointsFor(predicted: Bucket, actual: Bucket): number {
  const distance = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(actual));
  if (distance === 0) return 10;
  return distance === 1 ? 3 : 0;
}
