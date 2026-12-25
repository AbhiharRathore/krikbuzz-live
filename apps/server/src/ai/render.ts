import { TEAMS } from '../simulator/roster';
import type { Facts } from './facts';

export type Rendered =
  { ok: true; answer: string; sources: number[] } | { ok: false; reason: string };

/** The only words that may have a capital letter. Everything else could be a name. */
export const CAPITALS =
  'The They Their This That These Those There It Its In On At After Before With From For So But ' +
  'And Also Both No Not Yes Only Nobody Most Best Right Now A An Good Great Big Huge Quick Well ' +
  'What Up Too Just';

/** What the AI hears about these checks. */
export const RULES = `- Every number needs its name: the key with the same beginning that ends in ".name". Write the name first, then its numbers, then the next name. An over and a team have a name, too.
- A value already has its unit. Write {{i1.bat.x_example.runs}}, and not {{i1.bat.x_example.runs}} runs.
- No digits, and no words for numbers or ranks, such as "one", "first" or "fifty". Only "first innings" and "second innings" are allowed.
- Only these words may have a capital letter: ${CAPITALS}.`;

const LONGEST = 300;
const PLACEHOLDER = /\{\{\s*([\w.]+)\s*\}\}/;
const PLAIN_TEXT = /^[A-Za-z\s.,;:!?'’"()–—-]*$/;
const NUMBER_WORD = new RegExp(
  `\\b(?:${[
    'zero|nil|one|once|single|two|twice|double|couple|pair|brace|three|thrice|triple|four|five|six',
    'seven|eight|nine|ten|eleven|twelve|[a-z]+teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty\\w*',
    'hundreds?|thousands?|millions?|dozens?|half|halves|quarter|century|centuries|ton|duck|maiden',
    '(?:first|second)(?! innings)|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|hat-?trick',
    'ek|do|teen|cha+r|pa+nch|chhe|chhah|sa+t|aath|nau|das|gya+rah|ba+rah|bees|tees|chalis',
    'pacha+s|saath|sattar|assi|nabbe|sau|haza+r|lakh|crore|aadha|dedh|dhai',
  ].join('|')})\\b`,
  'i',
);
const UNIT_FIRST = /^\s+(runs?|balls?|wickets?|fours?|sixes|overs?|extras?)\b/;
const NAMES = new Set(
  [TEAMS.a, TEAMS.b]
    .flatMap(({ name, players }) => [name, ...players])
    .flatMap((name) => name.toLowerCase().split(' '))
    .filter((word) => !word.endsWith('.')), // the "R." of "R. Kale"
);
const ALLOWED_CAPITALS = new Set(CAPITALS.split(' '));

/**
 * Fills the facts into a text like "{{i1.bat.r_kale.name}} has {{i1.bat.r_kale.runs}}". Whoever
 * wrote the text cannot put a wrong number or name into the answer: it is rejected if it has one
 * of its own, or if a number stands next to the wrong name.
 */
export function renderAnswer(text: string, facts: Facts): Rendered {
  const reject = (reason: string): Rendered => ({ ok: false, reason });
  const sources = new Set<number>();
  let answer = '';
  let about: string | null = null;
  let isNamed = false;
  let number = '';

  // The parts take turns: plain text, the key of a fact, plain text, …
  for (const [i, part] of text.split(PLACEHOLDER).entries()) {
    if (i % 2 === 0) {
      const rest = withoutUnit(part, number);
      const problem = problemWith(rest);
      if (problem) return reject(problem);
      if (number && UNIT_FIRST.test(rest)) return reject('a number with another unit');
      answer += rest;
      continue;
    }
    const fact = Object.hasOwn(facts.entries, part) ? facts.entries[part] : undefined;
    if (!fact) return reject('an unknown fact');
    // A number belongs to the last name before it. If there is none yet, it waits for the first one.
    const startsAnew = about === null || (fact.isName && isNamed);
    if (!startsAnew && fact.about !== about) return reject('a number away from its name');
    about = fact.about;
    isNamed ||= fact.isName === true;
    number = /^\d/.test(fact.value) ? fact.value : '';
    // "conceding only {{…}}" is "conceding only 15 runs", and not "15 runs conceded".
    const said = /\b(los|conced)\w+\s+(?:(?:only|just)\s+)?$/i.exec(answer)?.[1];
    answer += said ? fact.value.replace(new RegExp(` ${said}\\w+$`, 'i'), '') : fact.value;
    for (const seq of fact.seqs) sources.add(seq);
  }

  if (about !== null && !isNamed) return reject('a number without its name');
  if (sources.size === 0) return reject('no ball stands behind it');
  answer = tidy(answer);
  if (answer.length > LONGEST) return reject('too long');
  return { ok: true, answer, sources: [...sources].sort((a, b) => a - b) };
}

/** Every sentence starts with a capital letter, and there are no spaces too many. */
export function tidy(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^|[.!?] )([a-z])/g, (_all, before, letter) => before + letter.toUpperCase());
}

/** Why these words, which the AI wrote itself, must not be shown. */
export function problemWith(text: string): string | null {
  if (!PLAIN_TEXT.test(text)) return 'a digit or another character that is not allowed';
  if (NUMBER_WORD.test(text)) return 'a number word';
  const words = text.match(/[A-Za-z]+/g) ?? [];
  if (words.some((word) => NAMES.has(word.toLowerCase()))) return 'a typed name';
  if (words.some((word) => /[A-Z]/.test(word) && !ALLOWED_CAPITALS.has(word))) {
    return 'a word with a capital letter';
  }
  return null;
}

/** " runs in all" after the number "45 runs" becomes " in all". */
function withoutUnit(text: string, number: string): string {
  const stem = (word: string) => word.replace(/s$/, '');
  const said = number.split(' ').slice(1).map(stem);
  for (;;) {
    const [all, word] = /^\s+([a-z]+)\b/.exec(text) ?? [];
    if (!all || !word || word === 'for' || !said.includes(stem(word))) return text;
    text = text.slice(all.length);
  }
}
