import { describe, expect, it } from 'vitest';
import { isAbusive } from '../src/chat/moderation';
import { TEAMS } from '../src/simulator/roster';

const abusive = (text: string) => expect(isAbusive(text), text).toBe(true);
const fine = (text: string) => expect(isAbusive(text), text).toBe(false);

describe('abuse', () => {
  it.each([
    'fuck you',
    'You are an ASSHOLE',
    'what an idiot, this umpire',
    'go and kill yourself',
    'You are a stupid man',
    "you're stupid",
    'teri maa ki',
    'Umpire madarchod hai',
    'chutiya bowling',
    'ye umpire चूतिया है',
    'भोसड़ीके',
  ])('is found in "%s"', abusive);

  it.each([
    ['capital letters', 'FuCk'],
    ['punctuation around it', 'well,fuck!!! that'],
    ['repeated letters', 'fuuuuuckkk'],
    ['repeated letters in a word that has a double one', 'assssholeeee'],
    ['digits instead of letters', 'fuck1ng 4sshole'],
    ['signs instead of letters', '@$$hole'],
    ['an exclamation mark instead of an i', 'sh!t'],
    ['stars instead of letters', 'f**k'],
    ['stars at the end', 'you f***ing b****'],
    ['spaces between the letters', 'f u c k'],
    ['dots between the letters', 'f.u.c.k'],
    ['a dot in the middle', 'fu.ck'],
    ['an accent', 'fück'],
    ['wide letters', 'ｆｕｃｋ'],
    ['an invisible character', 'fu\u200bck'],
    ['a Hindi letter without its dot', 'भोसडी'],
    ['another sign for the same sound in Hindi', 'तेरी माँ की'],
  ])('is found with %s', (_how, text) => abusive(text));
});

describe('innocent messages', () => {
  it.each([
    'What a shot!',
    'test message',
    'Scunthorpe',
    'class act, great assist',
    'Off to Wankhede next week, or Assam',
    'Gandhi, Dickwella, Cockburn, Buttler, Cummins and Duckett',
    'He has a niggle and bats like a Titan from Essex',
    'He is chucking! Out for a duck.',
    'pass the peanuts, analysis over a cocktail',
    'as good as it gets',
    'Assessment: a classic',
    'Rapped on the pads! They must assess the pitch',
    'It is the fag end of the innings',
  ])('pass, such as "%s"', fine);

  it('pass when they are about cricket in Hindi', () => {
    // "Chakka" is also an insult, but here it is a six.
    fine('Kya chakka maara! Chhakka! Chauka! छक्का!');
    fine('Maar diya! Bilkul saaf shot, sab log khade ho gaye. Kuta Beach party!');
    fine('Catch choot gaya! Catch chut gaya! Kaise chod diya!'); // a dropped catch
    fine('Pakki baat hai, yeh match hamara!'); // "for sure"
    fine('Enna kutti shot, Kutti!'); // "small" in Tamil, and a part of many names
    fine('क्या शॉट है, कमाल की गेंदबाज़ी');
  });

  it('pass when they are full of numbers and signs', () => {
    fine('455 runs, 4s and 6s, 3/21, 5-0, 45.5 overs'); // 455 is not "ass"
    fine('Kohli 82* (45), Das* and Rohit*, a **great** match, what a *hit*');
    fine('$$$ @ 100% !!!');
    fine('l b w a b c d');
    fine('👏👏👏');
    fine('');
  });

  it('pass with the names of all our players', () => {
    for (const { players } of Object.values(TEAMS)) fine(players.join(' '));
  });
});

it('takes no longer for messages made to slow it down', () => {
  const start = performance.now();
  for (const bit of ['f', '*', 'f*', 'a ', 'as', 'f.', 'ﷺ', 'u*c', '\u0301', 'you are ']) {
    fine(bit.repeat(280).slice(0, 280));
  }
  expect(performance.now() - start).toBeLessThan(500);
});
