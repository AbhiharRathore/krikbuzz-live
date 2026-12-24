import type { Ball, WicketKind } from '@krikbuzz/shared/types';
import { expect, it } from 'vitest';
import { type BallKind, finishLine, kindOf } from '../src/ai/lineCheck';
import { TEMPLATES, templateFor } from '../src/ai/templates';
import type { SimulatedBall } from '../src/simulator/engine';
import { fakeBall } from './balls';
import { playMatch } from './simulate';

const matches = Array.from({ length: 60 }, (_, i) => playMatch(i + 1).balls);
const all = matches.flat();
const KINDS: BallKind[] = [
  ...(['dot', 'single', 'runs', 'four', 'six', 'wide', 'noball', 'bye', 'legbye'] as const),
  ...(['bowled', 'caught', 'lbw', 'stumped', 'runout'] as const),
];

it('has 8 different lines for every kind of ball', () => {
  expect(Object.keys(TEMPLATES).sort()).toEqual([...KINDS].sort());
  for (const kind of KINDS) expect([kind, new Set(TEMPLATES[kind]).size]).toEqual([kind, 8]);
});

it('passes the same check as the lines of the AI, on every such ball', () => {
  const seen = new Map<BallKind, SimulatedBall[]>();
  for (const ball of all) seen.set(kindOf(ball), [...(seen.get(kindOf(ball)) ?? []), ball]);
  for (const kind of KINDS) {
    const balls = seen.get(kind) ?? [];
    expect([kind, balls.length > 0]).toEqual([kind, true]);
    for (const template of TEMPLATES[kind]) {
      const failed = balls.map((ball) => finishLine(template, ball)).find(({ ok }) => !ok);
      expect([template, failed]).toEqual([template, undefined]);
    }
  }
});

it('gives every ball of a match a finished line', () => {
  for (const [i, ball] of all.entries()) {
    expect(templateFor(i + 1, ball)).toMatch(/^[A-Z][A-Za-z ,.!']+[.!]$/);
  }
});

it('does not say the same twice in a row, and the same ball always gets the same line', () => {
  const lines = matches[0]!.map((ball, i) => templateFor(i + 1, ball));
  expect(lines).toEqual(matches[0]!.map((ball, i) => templateFor(i + 1, ball)));
  for (let i = 1; i < lines.length; i++)
    expect(lines.slice(Math.max(0, i - 7), i)).not.toContain(lines[i]);
});

it('has something to say about a ball that nobody expected, because an error would stop the match', () => {
  const strange = (change: Partial<Ball>) =>
    templateFor(3, fakeBall(3, { batter: 'R. Kale', bowler: 'H. Nagar', ...change }));
  const wicket = (kind: WicketKind) => strange({ wicket: { kind, playerOut: 'R. Kale' } });
  expect([wicket('caught'), wicket('stumped'), wicket('runout')]).toEqual(
    Array(3).fill('Nagar to Kale.'),
  );
  expect(strange({ runsBat: 5 })).toContain('Kale');
});
