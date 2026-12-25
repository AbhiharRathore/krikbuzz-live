import { expect, it } from 'vitest';
import { howOut, wicketText } from '../src/howOut';

const finished = { runs: 150, wickets: 6, legalBalls: 120, target: null };
const batting = { ...finished, legalBalls: 119 };

it('says how a batter was out, or that they were not', () => {
  const caught = { kind: 'caught', fielder: 'O. Parmar', bowler: 'H. Nagar' } as const;
  expect(howOut(caught, batting)).toBe('caught by Parmar, off Nagar');
  expect(howOut({ kind: 'runout', bowler: 'H. Nagar' }, batting)).toBe('run out');
  expect(howOut(null, batting)).toBe('batting');
  expect(howOut(null, finished)).toBe('not out');
});

it('says a wicket in a sentence', () => {
  const wicket = { kind: 'runout', playerOut: 'R. Kale', fielder: 'O. Parmar' } as const;
  expect(wicketText({ wicket, bowler: 'H. Nagar' })).toBe('Kale is run out by Parmar.');
  expect(wicketText({ wicket: null, bowler: 'H. Nagar' })).toBeNull();
});
