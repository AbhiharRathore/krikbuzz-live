import type { Ball } from '@krikbuzz/shared/types';
import { describe, expect, it } from 'vitest';
import { buildFacts, type Facts } from '../src/ai/facts';
import { buildScorecard } from '../src/matches/scorecard';
import { fakeBall, range } from './balls';
import { playMatch } from './simulate';

const numbered = (cycle: number): Ball[] =>
  playMatch(cycle).balls.map((ball, i) => fakeBall(101 + i, ball));
/** All balls of a match up to some point, always another one. */
const upTo = (cycle: number) => {
  const balls = numbered(cycle);
  return balls.slice(0, 1 + ((cycle * 37) % balls.length));
};
const sum = (balls: Ball[], value: (ball: Ball) => number) =>
  balls.reduce((total, ball) => total + value(ball), 0);
const total = (ball: Ball) => ball.runsBat + ball.extraRuns;

/** Looks up a fact, and the balls it names. */
function reader(facts: Facts, balls: Ball[]) {
  const value = (key: string) => facts.entries[key]?.value;
  const proof = (key: string) =>
    facts.entries[key]!.seqs.map((seq) => balls.find((ball) => ball.seq === seq)!);
  return { value, proof, number: (key: string) => parseFloat(value(key)!) };
}

describe('facts', () => {
  it('have figures that the balls they name really add up to, in 60 matches', () => {
    for (const cycle of range(1, 60)) {
      const balls = upTo(cycle);
      const facts = buildFacts(balls);
      const { value, proof, number } = reader(facts, balls);
      expect(facts.asOfSeq).toBe(balls.at(-1)!.seq);
      for (const card of buildScorecard(balls).innings) {
        const i = `i${card.innings}`;
        expect(value(`${i}.total.name`)).toBe(card.battingTeam);
        expect(value(`${i}.total.score`)).toBe(`${card.score.runs} for ${card.score.wickets}`);
        expect(sum(proof(`${i}.total.score`), total)).toBe(card.score.runs);
        expect(sum(proof(`${i}.total.extras`), (b) => b.extraRuns)).toBe(card.extras);
        for (const { name } of card.batting) {
          const key = `${i}.bat.${name.toLowerCase().replace('. ', '_')}`;
          expect(value(`${key}.name`)).toBe(name);
          const own = proof(`${key}.runs`).filter(({ batter }) => batter === name);
          expect(number(`${key}.runs`)).toBe(sum(own, (b) => b.runsBat));
          expect(number(`${key}.balls`)).toBe(own.filter((b) => b.extraType !== 'wide').length);
          expect(number(`${key}.sixes`)).toBe(own.filter((b) => b.runsBat === 6).length);
        }
        for (const { name, wickets } of card.bowling) {
          const key = `${i}.bowl.${name.toLowerCase().replace('. ', '_')}`;
          expect(number(`${key}.wickets`)).toBe(wickets);
          expect(proof(`${key}.wickets`).every(({ bowler }) => bowler === name)).toBe(true);
          if (wickets) expect(proof(`${key}.wickets`)).toHaveLength(wickets);
        }
      }
      for (const over of [1, 7, 20].filter((n) => value(`i1.over_${n}.runs`))) {
        const own = balls.filter((b) => b.innings === 1 && b.over === over - 1);
        expect(proof(`i1.over_${over}.runs`)).toEqual(own);
        expect(number(`i1.over_${over}.runs`)).toBe(sum(own, total));
      }
    }
  });

  it('always name at least one ball behind a number, also behind a 0', () => {
    for (const cycle of range(1, 60)) {
      for (const [key, { seqs, isName }] of Object.entries(buildFacts(upTo(cycle)).entries)) {
        if (!isName) expect(seqs.length, key).toBeGreaterThan(0);
      }
    }
  });

  it('put the unit next to every number, and say what kind of runs and wickets it means', () => {
    const { value } = reader(buildFacts([fakeBall(1, { runsBat: 1, batter: 'R. Kale' })]), []);
    expect(value('i1.bat.r_kale.runs')).toBe('1 run');
    expect(value('i1.bat.r_kale.balls')).toBe('1 ball');
    expect(value('i1.bat.r_kale.sixes')).toBe('0 sixes');
    expect(value('i1.bat.r_kale.out')).toBe('not out');
    expect(value('i1.bowl.c.runs')).toBe('1 run conceded');
    expect(value('i1.bowl.c.overs')).toBe('0.1 overs');
    expect(value('i1.total.wickets')).toBe('0 wickets lost');
    expect(value('i1.total.run_rate')).toBe('6 runs per over');
    expect(value('i1.over_1.name')).toBe('over 1 of innings 1');
  });

  it('have the bowler of an over as something about the over, not about the player', () => {
    const { entries } = buildFacts([fakeBall(1, { batter: 'R. Kale' })]);
    expect(entries['i1.over_1.bowler']).toEqual({
      ...{ value: 'C', about: 'over 1 of innings 1', seqs: [1] },
    });
  });

  it('have a result, but only once the match is over', () => {
    for (const cycle of range(1, 20)) {
      const balls = numbered(cycle);
      expect(buildFacts(balls.slice(0, -1)).entries['result.how']).toBeUndefined();
      expect(buildFacts(balls).entries['result.how']!.value).toMatch(/^(won by \d+|tied)/);
    }
  });

  it('never have anything of the match before', () => {
    const old = numbered(1);
    const first = fakeBall(old.at(-1)!.seq + 1, { ...numbered(2)[0]!, seq: 999 });
    const { entries, asOfSeq } = buildFacts([first]);
    expect(asOfSeq).toBe(999);
    expect(new Set(Object.values(entries).flatMap(({ seqs }) => seqs))).toEqual(new Set([999]));
    expect(Object.keys(entries).filter((key) => key.startsWith('i2'))).toEqual([]);
  });
});

describe('who leads', () => {
  const kale = { batter: 'R. Kale', nonStriker: 'A. Desai' };
  const desai = { batter: 'A. Desai', nonStriker: 'R. Kale' };

  it('is nobody before the first run and the first wicket', () => {
    const { entries } = buildFacts([fakeBall(1, kale)]);
    expect(entries['lead.bat.name']).toBeUndefined();
    expect(entries['lead.bowl.name']).toBeUndefined();
  });

  it('is the one with the most runs, and the balls prove it', () => {
    const { entries } = buildFacts([
      fakeBall(1, { ...kale, runsBat: 3 }),
      fakeBall(2, { ...desai, runsBat: 4 }),
    ]);
    expect(entries['lead.bat.name']).toMatchObject({ value: 'A. Desai', seqs: [2] });
    expect(entries['lead.bat.runs']).toMatchObject({ value: '4 runs', about: 'A. Desai' });
    expect(entries['i1.lead.bat.name']!.value).toBe('A. Desai');
  });

  it('is both if they are level', () => {
    const { entries } = buildFacts([
      fakeBall(1, { ...kale, runsBat: 1 }),
      fakeBall(2, { ...desai, runsBat: 1 }),
    ]);
    expect(entries['lead.bat.name']!.value).toBe('R. Kale and A. Desai');
    expect(entries['lead.bat.runs']).toMatchObject({ value: '1 run each', seqs: [1, 2] });
    expect(entries['lead.bat.balls']).toBeUndefined();
  });

  it('is also known for sixes, fours and the biggest over', () => {
    const { entries } = buildFacts([
      fakeBall(1, { ...kale, runsBat: 6 }),
      fakeBall(2, { ...kale, runsBat: 1 }),
      fakeBall(3, { ...desai, runsBat: 4, over: 1 }),
      fakeBall(4, { ...desai, runsBat: 4, over: 1 }),
    ]);
    expect(entries['lead.sixes.name']).toMatchObject({ value: 'R. Kale', seqs: [1] });
    expect(entries['lead.sixes.sixes']!.value).toBe('1 six');
    expect(entries['lead.fours.name']).toMatchObject({ value: 'A. Desai', seqs: [3, 4] });
    expect(entries['lead.over.name']).toMatchObject({ value: 'over 2 of innings 1' });
    expect(entries['lead.over.runs']).toMatchObject({ value: '8 runs', seqs: [3, 4] });
  });

  it('is, among bowlers with as many wickets, the one who gave away fewer runs', () => {
    const out = (batter: string) => ({ wicket: { kind: 'bowled', playerOut: batter } }) as const;
    const { entries } = buildFacts([
      fakeBall(1, { ...kale, bowler: 'H. Nagar', runsBat: 2 }),
      fakeBall(2, { ...kale, bowler: 'H. Nagar', ...out('R. Kale') }),
      fakeBall(3, { ...desai, batter: 'V. Sawant', bowler: 'Z. Khatri', ...out('V. Sawant') }),
    ]);
    expect(entries['lead.bowl.name']!.value).toBe('Z. Khatri');
    expect(entries['last_wicket.name']).toMatchObject({ value: 'V. Sawant', seqs: [3] });
    expect(entries['last_wicket.how']!.value).toBe('bowled by Z. Khatri');
  });
});

describe('the situation now', () => {
  it('has the two batters, the bowler, and in a chase what is needed', () => {
    const balls = numbered(3);
    const second = balls.findIndex(({ innings }) => innings === 2);
    const before = reader(buildFacts(balls.slice(0, 30)), balls);
    expect(before.value('now.runs_needed')).toBeUndefined();
    const some = balls.slice(0, second + 20);
    const { value } = reader(buildFacts(some), balls);
    const { runs, target, legalBalls, requiredRate, wickets } = some.at(-1)!.score;
    expect(value('now.runs_needed')).toBe(`${target! - runs} runs`);
    expect(value('now.balls_left')).toBe(`${120 - legalBalls} balls`);
    expect(value('now.required_rate')).toBe(`${requiredRate} runs per over`);
    expect(value('now.wickets_left')).toBe(`${10 - wickets} wickets left`);
    expect(value('now.bowler')).toBe(some.at(-1)!.bowler);
    expect(value('now.batters')!.split(' and ')).toHaveLength(2);
  });

  it('needs nothing more once the match is over', () => {
    const { entries } = buildFacts(numbered(3));
    expect(entries['now.runs_needed']).toBeUndefined();
    expect(entries['i2.total.score']).toBeDefined();
  });

  it('knows which over was the last one that is finished', () => {
    const balls = numbered(5);
    const lastOver = (n: number) => buildFacts(balls.slice(0, n)).entries['last_over.name']?.value;
    const ends = balls.findIndex(({ over }) => over === 1); // the first ball of over 2
    expect(lastOver(ends - 1)).toBeUndefined();
    expect(lastOver(ends)).toBe('over 1 of innings 1');
    expect(lastOver(ends + 3)).toBe('over 1 of innings 1');
    const second = balls.findIndex(({ innings }) => innings === 2);
    expect(lastOver(second + 1)).toBe(`over ${balls[second - 1]!.over + 1} of innings 1`);
  });
});
