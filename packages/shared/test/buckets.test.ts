import { describe, expect, it } from 'vitest';
import { pointsFor, runsToBucket } from '../src/buckets';

describe('runsToBucket', () => {
  it.each([
    [0, '0-5'],
    [5, '0-5'],
    [6, '6-10'],
    [10, '6-10'],
    [11, '11+'],
    [36, '11+'],
  ])('%i runs is in %s', (runs, bucket) => {
    expect(runsToBucket(runs)).toBe(bucket);
  });
});

describe('pointsFor', () => {
  it.each([
    ['0-5', '0-5', 10],
    ['6-10', '6-10', 10],
    ['11+', '11+', 10],
    ['0-5', '6-10', 3],
    ['6-10', '0-5', 3],
    ['6-10', '11+', 3],
    ['11+', '6-10', 3],
    ['0-5', '11+', 0],
    ['11+', '0-5', 0],
  ] as const)('predicted %s, actual %s: %i points', (predicted, actual, points) => {
    expect(pointsFor(predicted, actual)).toBe(points);
  });
});
