import type { InningsState, Wicket, WicketKind } from '@krikbuzz/shared/types';
import { createRng, pick, pickWeighted } from './rng';
import { keeperOf, type Team } from './roster';

/** Rough T20 proportions, in percent. */
const KINDS: [WicketKind, number][] = [
  ['caught', 60],
  ['bowled', 18],
  ['lbw', 9],
  ['runout', 9],
  ['stumped', 4],
];

/** How a wicket falls. `detail` comes from the over's roll, so nothing here is left to chance. */
export function dismissal(detail: number, innings: InningsState, fielding: Team): Wicket {
  const random = createRng(detail);
  const kind = pickWeighted(random, KINDS);
  switch (kind) {
    case 'caught':
      return { kind, playerOut: innings.striker, fielder: pick(random, fielding.players) };
    case 'stumped':
      return { kind, playerOut: innings.striker, fielder: keeperOf(fielding) };
    case 'runout': {
      const playerOut = pick(random, [innings.striker, innings.nonStriker]);
      return { kind, playerOut, fielder: pick(random, fielding.players) };
    }
    default:
      return { kind, playerOut: innings.striker };
  }
}
