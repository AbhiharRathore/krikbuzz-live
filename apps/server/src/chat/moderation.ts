import { BLOCKLIST, INNOCENT } from './blocklist';

/** Signs that are used instead of letters. */
const LOOKS_LIKE: Record<string, string> = {
  ...{ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' },
  ...{ '@': 'a', $: 's', '!': 'i' },
};

/** Different ways to write the same thing become the same text. */
function unify(text: string): string {
  return text
    .normalize('NFKD') // "ü" becomes "u" and a separate accent, and wide letters normal ones
    .toLowerCase()
    .replace(/[\u0300-\u036f\u093c]/g, '') // accents, and a dot in Hindi that many leave out
    .replaceAll('\u0901', '\u0902'); // two signs for the same sound in Hindi
}

/** "Sh1t!!" becomes "shit". `gap` replaces punctuation in the middle of a word. */
function toWords(text: string, gap: string): string {
  return unify(text)
    .split(/\s+/)
    .map((word) => (/[a-z]/.test(word) ? withLetters(word) : word)) // "455" is a number
    .map((word) => word.replace(/[^\p{L}\p{M}\p{N}*]+/gu, gap))
    .join(' ')
    .replace(/ +/g, ' ')
    .replace(/(?<![^ ])(?:[a-z] ){2,}[a-z](?![^ ])/g, (word) => word.replaceAll(' ', '')); // f u c k
}

/** An exclamation mark is an "i" only in the middle of a word. */
const withLetters = (word: string) =>
  word.replace(/[013457@$]|!(?=[a-z0-9])/g, (sign) => LOOKS_LIKE[sign]!);

const ENTRIES = BLOCKLIST.map(unify);

/** Every letter may be repeated, but a double letter must stay double: "as" is not "ass". */
const toPattern = (entry: string) =>
  entry.replace(/(\p{L})\1*/gu, (run, letter) => `${letter}{${run.length},}`);
const ANY_ENTRY = new RegExp(` (?:${ENTRIES.map(toPattern).join('|')})(?= )`, 'u');

/** For "f***ing": does a word from the list fit, if every star is a letter? */
function hidesEntry(word: string): boolean {
  if (!/^\p{L}.*\*/u.test(word)) return false;
  const pattern = new RegExp(`^${word.replaceAll('*', '.')}$`, 'u');
  return ENTRIES.some((entry) => pattern.test(entry));
}

/** True if the message contains anything from the blocklist, also if it is disguised. */
export function isAbusive(text: string): boolean {
  return [' ', ''].some((gap) => {
    const words = toWords(text, gap)
      .split(' ')
      .filter((word) => !INNOCENT.includes(word));
    return ANY_ENTRY.test(` ${words.join(' ')} `) || words.some(hidesEntry);
  });
}
