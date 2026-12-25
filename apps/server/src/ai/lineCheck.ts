import type { Ball, WicketKind } from '@krikbuzz/shared/types';
import { problemWith, tidy } from './render';

export type BallKind =
  | WicketKind
  | ('dot' | 'single' | 'runs' | 'four' | 'six')
  | ('wide' | 'noball' | 'bye' | 'legbye');

/** All that a line of commentary may be about. */
export type Bowled = Pick<Ball, 'batter' | 'bowler' | 'runsBat' | 'extraType' | 'wicket'>;
export type Checked = { ok: true; text: string } | { ok: false; reason: string };

/** Two lines on a small phone, together with the word in front of it, such as "No ball." */
const LONGEST = 75;
const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;
const WICKETS: BallKind[] = ['bowled', 'caught', 'lbw', 'stumped', 'runout'];
const NOT_A_DOT: BallKind[] = [
  ...(['single', 'runs', 'four', 'six', 'wide', 'noball', 'bye', 'legbye'] as const),
  ...WICKETS, // "runs in and takes the catch", "misses it and hears the stumps fall"
];

/** Words that say what happened, and the only balls on which they are true. The order matters. */
const CLAIMS: [words: RegExp, kinds: BallKind[]][] = [
  [/\b(?:fours?|boundary|boundaries|chau+ka|chowka)\b/gi, ['four']],
  [/\b(?:six(?:es|ers?)?|chh?akk?a|maximums?)\b/gi, ['six']],
  [/\b(?:ropes?|stands)\b/gi, ['four', 'six']],
  [/\brun[ -]?out\b/gi, ['runout']],
  [/\b(?:lbw|leg[ -]before(?: wicket)?)\b/gi, ['lbw']],
  [/\bbowled\b/gi, ['bowled']],
  [/\b(?:caught|catch(?:es)?)\b/gi, ['caught']],
  [/\bstump(?:ed|ing)\b/gi, ['stumped']],
  [/\b(?:out|gone|wickets?|dismiss\w*|stumps?|bails?)\b/gi, WICKETS],
  [/\b(?:no[ -]?balls?|free[ -]hits?|overstep\w*)\b/gi, ['noball']],
  [/\bwides?\b/gi, ['wide']],
  [/\bleg[ -]?byes?\b/gi, ['legbye']],
  [/\bbyes?\b/gi, ['bye']],
  [/\b(?:no runs?|dots?)\b/gi, ['dot']],
  [/\bsingles?\b/gi, ['single']],
  [/\b(?:again|another)\b/gi, ['runs']],
  [/\bnext\b/gi, ['noball']],
  // In cricket, extras are runs that do not come from the bat.
  [/\bextras?\b/gi, ['wide', 'noball', 'bye', 'legbye']],
  // The 3D ground shows a dot ball being hit to a fielder nearby.
  [/\b(?:runs?|running|ran|miss(?:es|ed)?|beat(?:s|en)?)\b/gi, NOT_A_DOT],
  [/\b(?:leaves?|lets?|past|through|go(?:es)? by)\b/gi, NOT_A_DOT],
];
/**
 * The match has no such data, and the 3D ground makes up its own direction for every shot. The
 * place in the over is known, but the line is said again later, about another ball.
 */
const UNKNOWN =
  /\b(?:covers?|point|(?:mid|long)[ -]?(?:on|off|wicket)|(?:off|leg|on)[ -]?side|square|fine leg|third man|gully|slips?|straight|left|right|drop(?:s|ped)?|wins?|winning|won|match|game|innings|target|scores?|(?:the|this|that) over|last|final(?:ly)?|previous|partners)\b/i;

export function kindOf({ wicket, extraType, runsBat }: Bowled): BallKind {
  if (wicket) return wicket.kind;
  if (extraType) return extraType;
  if (runsBat === 0) return 'dot';
  if (runsBat === 1) return 'single';
  if (runsBat === 4) return 'four';
  return runsBat === 6 ? 'six' : 'runs';
}

/** "R. Kale" is "Kale" in a sentence. No two players have the same last name. */
export const lastName = (name: string) => name.split(' ').at(-1)!;

/**
 * Puts the names into a line like "{{batter}} blocks it", or says why the line must not be used.
 * It has to be true for every ball of this kind, whoever wrote it.
 */
export function finishLine(line: string, ball: Bowled): Checked {
  const reject = (reason: string): Checked => ({ ok: false, reason });
  const people = peopleOf(ball);
  if (!/\{\{\s*batter\s*\}\}/.test(line)) return reject('a line without the batter');

  // What is left without the names, and then without the words that are true for this ball.
  let rest = line.replace(PLACEHOLDER, (all, who: string) => (people.has(who) ? ' ' : all));
  if (UNKNOWN.test(rest)) return reject('something that nobody can know from the ball');
  for (const [words, kinds] of CLAIMS) {
    const without = rest.replace(words, ' ');
    if (without !== rest && !kinds.includes(kindOf(ball))) {
      return reject('a word for another kind of ball');
    }
    rest = without;
  }
  const problem = problemWith(rest);
  if (problem) return reject(problem);

  const text = tidy(line.replace(PLACEHOLDER, (_all, who: string) => people.get(who)!));
  if (text.length > LONGEST) return reject('too long');
  return { ok: true, text: /[.!?]$/.test(text) ? text : `${text}.` };
}

/** The way back: "Kale blocks it" becomes "{{batter}} blocks it". */
export function withoutNames(text: string, ball: Bowled): string {
  for (const [who, name] of peopleOf(ball)) text = text.replaceAll(name, `{{${who}}}`);
  return text;
}

/** On a wicket, the batter is the one who is out. */
function peopleOf({ batter, bowler, wicket }: Bowled): Map<string, string> {
  const people = new Map([['batter', lastName(wicket?.playerOut ?? batter)]]);
  if (wicket?.fielder) people.set('fielder', lastName(wicket.fielder));
  // The bowler has no part in a run out. And if the bowler took the catch, the line would
  // have the same name twice, as if they were two people.
  if (wicket?.kind !== 'runout' && wicket?.fielder !== bowler) {
    people.set('bowler', lastName(bowler));
  }
  return people;
}
