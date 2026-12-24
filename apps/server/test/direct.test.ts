import type { Ball } from '@krikbuzz/shared/types';
import { describe, expect, it } from 'vitest';
import { directAnswer } from '../src/ai/direct';
import { buildFacts } from '../src/ai/facts';
import { renderAnswer } from '../src/ai/render';
import { fakeBall, range } from './balls';
import { playMatch } from './simulate';

const bowled = { kind: 'bowled', playerOut: 'R. Kale' } as const;
/** One over by Nagar, and two balls by Khatri. */
const BALLS: Ball[] = [
  { runsBat: 6, batter: 'R. Kale' },
  { runsBat: 4, batter: 'R. Kale' },
  { extraType: 'wide', extraRuns: 1, isLegal: false, batter: 'R. Kale' } as const,
  { wicket: bowled, batter: 'R. Kale' },
  { runsBat: 1, batter: 'V. Sawant' },
  { batter: 'A. Desai' },
  { batter: 'A. Desai', ballInOver: 6 },
  { runsBat: 6, batter: 'V. Sawant', over: 1, bowler: 'Z. Khatri' },
  { batter: 'V. Sawant', over: 1, bowler: 'Z. Khatri' },
].map((ball, i) => fakeBall(1 + i, { bowler: 'H. Nagar', ...ball }));

function ask(question: string, balls = BALLS): string | null {
  const facts = buildFacts(balls);
  const text = directAnswer(question, facts);
  if (!text?.includes('{{')) return text;
  const result = renderAnswer(text, facts);
  return result.ok ? result.answer : `REJECTED: ${result.reason}`;
}

const SCORE = 'Konkan Comets are 18 for 1 after 1.2 overs.';
const TOP = 'Most runs in this match: R. Kale with 10 runs from 3 balls.';
const BEST = 'Best bowling in this match: H. Nagar with 1 wicket and 12 runs conceded.';
const LAST = 'H. Nagar bowled over 1 of innings 1: 12 runs and 1 wicket.';

it.each([
  ['What is the score?', SCORE],
  ["what's the score right now", SCORE],
  ['Score?', SCORE],
  ['score kya hai', SCORE],
  ['How many runs?', SCORE],
  ['Who is the top scorer?', TOP],
  ['Who has scored the most runs in this match?', TOP],
  ['highest run scorer', TOP],
  ['How many wickets have fallen?', 'Konkan Comets have lost 1 wicket.'],
  ['wickets', 'Konkan Comets have lost 1 wicket.'],
  ['What is the current run rate?', 'Konkan Comets are scoring 13.5 runs per over.'],
  ['Best bowler?', BEST],
  ['Who has taken the most wickets?', BEST],
  ['How many extras?', 'Konkan Comets have 1 extra.'],
  ['What happened in the last over?', LAST],
  ['How many runs came in the last over', LAST],
  ['How many sixes have been hit?', 'This match has had 2 sixes.'],
  ['how many fours', 'This match has had 1 four.'],
  [
    'Who has hit the most sixes?',
    'Most sixes in this match: R. Kale and V. Sawant with 1 six each.',
  ],
  ['most fours', 'Most fours in this match: R. Kale with 1 four.'],
  ['Who is winning?', SCORE],
  ['Who bowled the last over?', 'Over 1 of innings 1 was bowled by H. Nagar.'],
])('answers "%s" without AI', (question, answer) => expect(ask(question)).toBe(answer));

it.each([
  'What is the score of Kale?',
  'Who was the top scorer in the last match?',
  'What was the score after over 5?',
  'How many wickets has Nagar taken?',
  'How many sixes has Kale hit?',
  'Who is the best fielder?',
  'Who took the last wicket?',
  'Who will win?',
  'Who needs a rest?',
  'How many wickets do they need?',
  'Is Kale the top scorer?',
  'How many runs in the first over?',
  'How many wickets are left?',
  'What is it?',
  '???',
  'कितने रन बने?',
  'score कल',
])('leaves "%s" to the AI, because it asks for something else', (question) => {
  expect(ask(question)).toBeNull();
});

describe('when there is nothing to tell yet', () => {
  const first = [fakeBall(1, { batter: 'R. Kale' })];
  it.each([
    ['Who is the top scorer?', 'No runs yet.'],
    ['Who is the best bowler?', 'No wickets yet.'],
    ['Who has hit the most sixes?', 'No sixes yet.'],
    ['Who has hit the most fours?', 'No fours yet.'],
    ['What is the required run rate?', 'There is no target before the second innings.'],
    ['What happened in the last over?', 'No over is finished yet.'],
    ['Who bowled the last over?', 'No over is finished yet.'],
    ['How many runs do they need to win?', 'There is no target before the second innings.'],
    ['target?', 'There is no target before the second innings.'],
    ['How many wickets?', 'Konkan Comets have lost 0 wickets.'],
  ])('says so: %s', (question, answer) => expect(ask(question, first)).toBe(answer));
});

it('gives the final score if somebody asks what is needed after the last ball', () => {
  const balls = playMatch(3).balls.map((ball, i) => fakeBall(1 + i, ball));
  const { runs, wickets } = balls.at(-1)!.score;
  for (const question of ['How many runs do they need?', 'required rate', 'target']) {
    expect(ask(question, balls), question).toContain(`are ${runs} for ${wickets} after`);
  }
});

it('never fails and never needs the AI, at any moment of 60 matches', () => {
  const questions = ['score', 'top scorer', 'wickets', 'run rate', 'required rate'];
  questions.push('best bowler', 'extras', 'last over', 'sixes', 'fours');
  for (const cycle of range(1, 60)) {
    const balls = playMatch(cycle).balls.map((ball, i) => fakeBall(1 + i, ball));
    const some = balls.slice(0, 1 + ((cycle * 53) % balls.length));
    for (const question of questions) {
      expect(ask(question, some), question).toMatch(/^[A-Z][^{}]*\.$/);
    }
    const { score, innings } = some.at(-1)!;
    expect(ask('score', some)).toContain(`${score.runs} for ${score.wickets}`);
    if (innings === 2 && some.length < balls.length) {
      expect(ask('required rate', some)).toContain(`${score.requiredRate} runs per over`);
      const needed = `need ${score.target! - score.runs} run`;
      expect(ask('score', some)).toContain(needed);
      expect(ask('How many runs do they need to win?', some)).toContain(needed);
      expect(ask('What is the target?', some)).toContain(needed);
    }
  }
});
