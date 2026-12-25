import type { ExtraType, WicketKind } from '@krikbuzz/shared/types';
import { describe, expect, it } from 'vitest';
import { type BallKind, finishLine, kindOf, withoutNames } from '../src/ai/lineCheck';
import { fakeBall } from './balls';

const names = { batter: 'R. Kale', nonStriker: 'A. Desai', bowler: 'H. Nagar' };
const hit = (runsBat: number) => fakeBall(1, { ...names, runsBat });
const extra = (extraType: ExtraType) => fakeBall(1, { ...names, extraType, extraRuns: 1 });
const out = (kind: WicketKind, fielder?: string, playerOut = 'R. Kale') =>
  fakeBall(1, { ...names, wicket: { kind, playerOut, fielder } });

const BALLS = {
  dot: hit(0),
  single: hit(1),
  runs: hit(2),
  four: hit(4),
  six: hit(6),
  wide: extra('wide'),
  noball: extra('noball'),
  bye: extra('bye'),
  legbye: extra('legbye'),
  bowled: out('bowled'),
  caught: out('caught', 'O. Parmar'),
  lbw: out('lbw'),
  stumped: out('stumped', 'O. Parmar'),
  runout: out('runout', 'O. Parmar'),
};
const KINDS = Object.keys(BALLS) as BallKind[];
const WICKETS = ['bowled', 'caught', 'lbw', 'stumped', 'runout'];

const check = (line: string, ball = BALLS.dot) => {
  const result = finishLine(line, ball);
  return result.ok ? result.text : `rejected: ${result.reason}`;
};

it('knows what kind of ball it was', () => {
  for (const kind of KINDS) expect(kindOf(BALLS[kind])).toBe(kind);
  expect(kindOf(hit(3))).toBe('runs');
  // A no-ball that is hit for four is still a no-ball, and a run out after a run is a wicket.
  expect(kindOf({ ...hit(4), extraType: 'noball' })).toBe('noball');
  expect(kindOf({ ...BALLS.runout, runsBat: 1 })).toBe('runout');
  expect(kindOf({ ...BALLS.runout, extraType: 'wide' })).toBe('runout');
});

describe('a line that fits', () => {
  it('gets the names of the players', () => {
    expect(check('{{batter}} blocks it. Good ball from {{ bowler }}!')).toBe(
      'Kale blocks it. Good ball from Nagar!',
    );
    expect(check('{{fielder}} catches {{batter}}.', BALLS.caught)).toBe('Parmar catches Kale.');
  });

  it('names the one who is out, also if somebody else faced the ball', () => {
    const ball = out('runout', 'T. Rane', 'A. Desai');
    expect(check('{{batter}} is run out by {{fielder}}.', ball)).toBe('Desai is run out by Rane.');
  });

  it('is tidy', () => {
    expect(check('  what a  ball,\n{{batter}} just blocks it ')).toBe(
      'What a ball, Kale just blocks it.',
    );
  });
});

/** Words that say what happened, and the only balls on which they are true. */
const TRUE_ON: [word: string, kinds: string[]][] = [
  ['four', ['four']],
  ['boundary', ['four']],
  ['chauka', ['four']],
  ['six', ['six']],
  ['SIX', ['six']],
  ['sixer', ['six']],
  ['chhakka', ['six']],
  ['chakka', ['six']],
  ['maximum', ['six']],
  ['rope', ['four', 'six']],
  ['stands', ['four', 'six']],
  ['out', WICKETS],
  ['gone', WICKETS],
  ['wicket', WICKETS],
  ['dismissed', WICKETS],
  ['stumps', WICKETS],
  ['bowled', ['bowled']],
  ['caught', ['caught']],
  ['catch', ['caught']],
  ['leg before', ['lbw']],
  ['lbw', ['lbw']],
  ['stumped', ['stumped']],
  ['run out', ['runout']],
  ['run-out', ['runout']],
  ['wide', ['wide']],
  ['no-ball', ['noball']],
  ['no ball', ['noball']],
  ['free hit', ['noball']],
  ['bye', ['bye']],
  ['leg bye', ['legbye']],
  ['single', ['single']],
  ['no run', ['dot']],
  ['dot', ['dot']],
  ['run', KINDS.filter((kind) => kind !== 'dot')],
  ['ropes', ['four', 'six']],
  ['misses it', KINDS.filter((kind) => kind !== 'dot')],
  ['beaten', KINDS.filter((kind) => kind !== 'dot')],
  ['leaves it', KINDS.filter((kind) => kind !== 'dot')],
  ['lets it go', KINDS.filter((kind) => kind !== 'dot')],
  ['past', KINDS.filter((kind) => kind !== 'dot')],
  ['through to the keeper', KINDS.filter((kind) => kind !== 'dot')],
  ['watches it go by', KINDS.filter((kind) => kind !== 'dot')],
  ['extra', ['wide', 'noball', 'bye', 'legbye']],
  ['again', ['runs']],
  ['another', ['runs']],
  ['next', ['noball']],
];

describe('words that say what happened', () => {
  it.each(TRUE_ON)('"%s" is allowed only on %j', (word, kinds) => {
    const allowed = KINDS.filter((kind) => finishLine(`{{batter}}, ${word}.`, BALLS[kind]).ok);
    expect(allowed).toEqual(kinds);
  });

  it('rejects "six" on a four, wherever it is', () => {
    const reason = 'rejected: a word for another kind of ball';
    expect(check('{{batter}} hits a six.', BALLS.four)).toBe(reason);
    expect(check('Six! {{batter}} hits it high.', BALLS.four)).toBe(reason);
    expect(check('Not a four, a six for {{batter}}.', BALLS.four)).toBe(reason);
  });
});

describe('a line is rejected for', () => {
  it.each([
    ['a digit', 'not allowed', '{{batter}} has 45'],
    ['a digit of another script', 'not allowed', '{{batter}} has ४५'],
    ['a tag', 'not allowed', '<b>{{batter}}</b> blocks it'],
    ['an unknown placeholder', 'not allowed', '{{batter}} looks at {{umpire}}'],
    ['a fielder when there is none', 'not allowed', '{{fielder}} stops {{batter}}'],
    ['a number word', 'number word', '{{batter}} blocks all five'],
    ['a milestone', 'number word', '{{batter}} is close to a century'],
    ['a typed name', 'typed name', '{{batter}} blocks it, says Desai'],
    ['a typed name in small letters', 'typed name', '{{batter}}, or kale, blocks it'],
    ['a name nobody here has', 'capital letter', '{{batter}} blocks it like Dravid'],
    ['such a name at the start', 'capital letter', 'Kohli and {{batter}} wait'],
    ['a line without the batter', 'without the batter', '{{bowler}} keeps it tight'],
    ['nothing at all', 'without the batter', ''],
    ['too many words', 'too long', `{{batter}} ${'waits and '.repeat(8)}waits`],
    ['a direction', 'nobody can know', '{{batter}} pushes it to mid-off'],
    ['another direction', 'nobody can know', '{{batter}} drives through the covers'],
    ['the side', 'nobody can know', '{{batter}} pushes it to the leg side'],
    ['a dropped chance', 'nobody can know', '{{batter}} is dropped'],
    ['the result of the match', 'nobody can know', '{{batter}} wins the match'],
    ['its place in the over', 'nobody can know', '{{batter}} blocks it to end the over'],
    ['what came before', 'nobody can know', '{{batter}} finally hits it'],
    ['more than two batters', 'nobody can know', '{{batter}} and partners run hard'],
  ])('%s', (_what, reason, line) => {
    expect(check(line)).toMatch(/^rejected: /);
    expect(check(line)).toContain(reason);
  });

  it('naming the bowler twice when the bowler took the catch', () => {
    const line = '{{fielder}} holds it off {{bowler}}, and {{batter}} has to go';
    expect(check(line, BALLS.caught)).toContain('Parmar holds it off Nagar');
    expect(check(line, out('caught', 'H. Nagar'))).toMatch(/^rejected/);
  });

  it('giving the bowler a run out', () => {
    expect(check('{{bowler}} gets {{batter}}', BALLS.runout)).toMatch(/^rejected/);
  });
});

it('can take the names out of a line, so that it can be said about other players', () => {
  const said = 'Parmar holds it off Nagar, and Kale has to go. Well held, Parmar.';
  expect(withoutNames(said, BALLS.caught)).toBe(
    '{{fielder}} holds it off {{bowler}}, and {{batter}} has to go. Well held, {{fielder}}.',
  );
  const runOut = out('runout', 'T. Rane', 'A. Desai');
  expect(withoutNames('Desai is run out by Rane.', runOut)).toBe(
    '{{batter}} is run out by {{fielder}}.',
  );
});
