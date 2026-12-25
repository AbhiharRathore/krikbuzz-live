import { isInningsOver } from './scoring';
import type { Ball, HowOut } from './types';

/** "R. Kale" is "Kale" in a sentence. */
export const lastName = (name: string) => name.split(' ').at(-1)!;

/** "caught by Parmar, off Nagar", or "batting" for somebody who is still in. */
export function howOut(out: HowOut | null, score: Parameters<typeof isInningsOver>[0]): string {
  if (out) return wayOut(out);
  return isInningsOver(score) ? 'not out' : 'batting';
}

/** "Kale is caught by Parmar, off Nagar.", or null if nobody is out. */
export function wicketText({ wicket, bowler }: Pick<Ball, 'wicket' | 'bowler'>): string | null {
  return wicket && `${lastName(wicket.playerOut)} is ${wayOut({ ...wicket, bowler })}.`;
}

function wayOut(out: HowOut): string {
  const { kind, fielder } = out;
  const bowler = lastName(out.bowler);
  if (kind === 'bowled') return `bowled by ${bowler}`;
  if (kind === 'lbw') return `out leg before wicket to ${bowler}`;
  if (kind === 'runout') return fielder ? `run out by ${lastName(fielder)}` : 'run out';
  if (!fielder) return `${kind}, off ${bowler}`;
  if (fielder === out.bowler) return `${kind} by the bowler, ${bowler}`;
  return `${kind} by ${lastName(fielder)}, off ${bowler}`;
}
