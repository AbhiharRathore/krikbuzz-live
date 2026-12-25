import { describe, expect, it } from 'vitest';
import type { Fact, Facts } from '../src/ai/facts';
import { renderAnswer } from '../src/ai/render';

const name = (about: string, seqs: number[] = []): Fact => ({
  ...{ value: about, about, seqs, isName: true },
});
const facts: Facts = {
  asOfSeq: 9,
  entries: {
    'i1.total.name': name('Konkan Comets'),
    'i1.total.score': { value: '145 for 3', about: 'Konkan Comets', seqs: [1, 2, 3] },
    'i1.total.wickets': { value: '3 wickets lost', about: 'Konkan Comets', seqs: [3] },
    'i1.bat.r_kale.name': name('R. Kale'),
    'i1.bat.r_kale.runs': { value: '45 runs', about: 'R. Kale', seqs: [2, 4] },
    'i1.bat.r_kale.balls': { value: '30 balls', about: 'R. Kale', seqs: [2, 4, 5] },
    'i1.bat.r_kale.sixes': { value: '1 six', about: 'R. Kale', seqs: [4] },
    'i1.bat.a_desai.name': name('A. Desai'),
    'i1.bat.a_desai.runs': { value: '12 runs', about: 'A. Desai', seqs: [1] },
    'i1.bowl.x.name': name('H. Nagar'),
    'i1.bowl.x.runs': { value: '15 runs conceded', about: 'H. Nagar', seqs: [6, 7] },
    'last_over.name': { ...name('over 7 of innings 1'), value: 'over 7 of innings 1' },
    'last_over.runs': { value: '9 runs', about: 'over 7 of innings 1', seqs: [8, 9] },
  },
};
const K = 'i1.bat.r_kale';
const D = 'i1.bat.a_desai';
const render = (text: string) => renderAnswer(text, facts);
const answer = (text: string) => {
  const result = render(text);
  return result.ok ? result.answer : `REJECTED: ${result.reason}`;
};

describe('a good answer', () => {
  it('gets its names and numbers from the facts, and its balls too', () => {
    expect(render(`{{${K}.name}} leads with {{${K}.runs}} from {{${K}.balls}}.`)).toEqual({
      ok: true,
      answer: 'R. Kale leads with 45 runs from 30 balls.',
      sources: [2, 4, 5],
    });
  });

  it('can have its first number before the name', () => {
    expect(answer(`With {{${K}.runs}} from {{${K}.balls}}, {{${K}.name}} leads.`)).toBe(
      'With 45 runs from 30 balls, R. Kale leads.',
    );
    expect(answer('{{last_over.runs}} came in {{last_over.name}}.')).toBe(
      '9 runs came in over 7 of innings 1.',
    );
  });

  it('can be about two players, each with their own numbers', () => {
    const text = `{{${K}.name}} has {{${K}.runs}}, but {{${D}.name}} only {{${D}.runs}}.`;
    expect(render(text)).toMatchObject({
      answer: 'R. Kale has 45 runs, but A. Desai only 12 runs.',
      sources: [1, 2, 4],
    });
  });

  it.each([
    [`{{${K}.name}} has {{${K}.runs}} runs.`, 'R. Kale has 45 runs.'],
    [`{{${K}.name}} hit {{${K}.sixes}} six.`, 'R. Kale hit 1 six.'],
    ['{{i1.total.name}} have lost {{i1.total.wickets}}.', 'Konkan Comets have lost 3 wickets.'],
    [
      '{{i1.total.name}} have {{i1.total.wickets}} wickets lost.',
      'Konkan Comets have 3 wickets lost.',
    ],
    [
      '{{i1.total.name}} ended up losing just {{i1.total.wickets}}.',
      'Konkan Comets ended up losing just 3 wickets.',
    ],
    // The AI wrote this on the live website.
    [
      '{{i1.bowl.x.name}} bowled tightly, conceding only {{i1.bowl.x.runs}}.',
      'H. Nagar bowled tightly, conceding only 15 runs.',
    ],
    ['{{i1.bowl.x.name}} concedes {{i1.bowl.x.runs}}.', 'H. Nagar concedes 15 runs.'],
    ['{{i1.bowl.x.name}} has {{i1.bowl.x.runs}}.', 'H. Nagar has 15 runs conceded.'],
  ])('says a unit only once: %s', (text, expected) => {
    expect(answer(text)).toBe(expected);
  });

  it('starts with a capital letter, and has no spaces too many', () => {
    expect(answer('  {{last_over.name}}  gave {{ last_over.runs }}. ')).toBe(
      'Over 7 of innings 1 gave 9 runs.',
    );
  });

  it('keeps the words after a number that are no unit', () => {
    const text = '{{i1.total.name}} are {{i1.total.score}} for now.';
    expect(answer(text)).toBe('Konkan Comets are 145 for 3 for now.');
  });

  it('may talk about the first and the second innings', () => {
    const text = '{{i1.total.name}} made {{i1.total.score}} in the first innings.';
    expect(answer(text)).toBe('Konkan Comets made 145 for 3 in the first innings.');
  });
});

describe('an answer is rejected', () => {
  const has = `{{${K}.name}} has {{${K}.runs}}`;
  it('is fine without the mistakes below', () => expect(render(has).ok).toBe(true));

  it.each([
    ['an unknown fact', 'unknown fact', `{{${K}.name}} has {{${K}.catches}}`],
    ['a key that every object has', 'unknown fact', `${has} {{constructor}}`],
    ['a fact without its braces', 'character', `{{${K}.name}} has ${K}.runs`],
    ['half a placeholder', 'character', `${has} and {{${K}.balls`],
    ['a digit', 'character', `${has} at 150`],
    ['a digit of another alphabet', 'character', `${has} और ४५`],
    ['a small raised digit', 'character', `${has}²`],
    ['Hindi letters, which nobody checks', 'character', `${has} बहुत बढ़िया`],
    ['a number word', 'number word', `${has} and a fifty`],
    ['a longer number word', 'number word', `${has} and forty-five more`],
    ['a dozen', 'number word', `${has} and a dozen fours`],
    ['a Hindi number word', 'number word', `${has}, pachaas banaye`],
    ['a number of cricket', 'number word', `${has} and a half-century`],
    ['a number in capitals', 'number word', `${has}. FIFTY`],
    ['a rank', 'number word', `${has} in the third over`],
    ['a name as plain text', 'typed name', `Kale has {{${K}.runs}}`],
    ['a name in small letters', 'typed name', `${has}, unlike desai`],
    ["a name with 's", 'typed name', `${has}, thanks to sawant's help`],
    ['a team as plain text', 'typed name', `${has} for the comets`],
    ['a name nobody here has', 'capital letter', `${has}, like Tendulkar`],
    ['such a name at the start', 'capital letter', `Kohli did well. ${has}`],
    ['no fact at all', 'no ball', 'It is a very good match.'],
    ['only a name', 'no ball', `{{${K}.name}} is the best.`],
    ['more than 300 characters', 'too long', `${has} ${'and so on '.repeat(30)}`],
    ['nothing', 'no ball', ''],
  ])('for %s', (_name, reason, text) => {
    expect(render(text)).toEqual({ ok: false, reason: expect.stringContaining(reason) });
  });

  it.each([
    ["Kale has Desai's runs", `{{${K}.name}} has {{${D}.runs}}`],
    ['the first name after a number is another one', `{{${K}.runs}} came from {{${D}.name}}`],
    [
      'two numbers before the name belong to two players',
      `{{${K}.runs}} and {{${D}.runs}} for {{${D}.name}}`,
    ],
    [
      'another name is in between',
      `{{${K}.name}} and {{${D}.name}} have {{${K}.runs}} and {{${D}.runs}}`,
    ],
    ['nobody is named', `The best has {{${K}.runs}}`],
    ['a player gets the score of the team', `{{${K}.name}} has {{i1.total.score}}`],
    ['a team gets the runs of a player', `{{i1.total.name}} have {{${K}.runs}}`],
    ['an over gets the runs of a player', `{{last_over.name}} had {{${K}.runs}}`],
  ])('because %s', (_name, text) => {
    expect(render(text)).toEqual({ ok: false, reason: expect.stringContaining('its name') });
  });

  it('if it calls the balls runs', () => {
    expect(render(`{{${K}.name}} has {{${K}.balls}} runs`)).toEqual({
      ok: false,
      reason: expect.stringContaining('unit'),
    });
  });
});
