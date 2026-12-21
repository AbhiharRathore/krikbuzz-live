import { applyBall, startInnings } from '../src/scoring';
import type { Delivery, InningsState, WicketKind } from '../src/types';

/** P1 opens on strike, P2 is the non-striker, P3 is next in. */
export const PLAYERS = Array.from({ length: 11 }, (_, i) => `P${i + 1}`);

export const newInnings = () => startInnings(PLAYERS);
export const chase = (firstInningsRuns: number) => startInnings(PLAYERS, firstInningsRuns);

export const bat = (runsBat: number): Delivery => ({
  bowler: 'Bowler',
  runsBat,
  extraType: null,
  extraRuns: 0,
  wicket: null,
});
export const dot = bat(0);

/** `ran` is the runs completed on top of the 1-run penalty. */
export const wide = (ran = 0): Delivery => ({ ...dot, extraType: 'wide', extraRuns: 1 + ran });
export const noBall = (runsBat = 0, byes = 0): Delivery => ({
  ...bat(runsBat),
  extraType: 'noball',
  extraRuns: 1 + byes,
});
export const bye = (runs: number): Delivery => ({ ...dot, extraType: 'bye', extraRuns: runs });
export const legBye = (runs: number): Delivery => ({ ...bye(runs), extraType: 'legbye' });

export const out = (kind: WicketKind, playerOut: string, delivery = dot): Delivery => ({
  ...delivery,
  wicket: { kind, playerOut },
});

export const play = (state: InningsState, ...deliveries: Delivery[]) =>
  deliveries.reduce(applyBall, state);
/** Who is at each end: [striker, nonStriker]. */
export const ends = (s: InningsState) => [s.striker, s.nonStriker];
export const repeat = (n: number, delivery: Delivery) => Array.from({ length: n }, () => delivery);

/** Bowls whoever is on strike, `n` times. */
export const loseWickets = (state: InningsState, n: number) => {
  for (let i = 0; i < n; i++) state = applyBall(state, out('bowled', state.striker));
  return state;
};
