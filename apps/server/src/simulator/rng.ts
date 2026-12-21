/** Seeded random numbers. The state is one integer, so it can be saved and continued later. */
export interface Rng {
  /** A number from 0 up to, but not including, 1. */
  next(): number;
  state(): number;
}

/** The mulberry32 generator: small, fast and good enough for a game (not for security). */
export function createRng(seedOrState: number): Rng {
  let state = seedOrState >>> 0;
  return {
    next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    },
    state: () => state,
  };
}

export function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.floor(rng.next() * items.length)]!;
}

/** Weights do not have to add up to 100. */
export function pickWeighted<T>(rng: Rng, options: readonly (readonly [T, number])[]): T {
  const total = options.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = rng.next() * total;
  for (const [value, weight] of options) {
    roll -= weight;
    if (roll < 0) return value;
  }
  return options.at(-1)![0];
}
