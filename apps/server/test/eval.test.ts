import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type AlwaysReplies, askAll, judge, writeLines } from '../eval/collect';
import { bowlOvers, firstBalls } from '../eval/match';
import { ASKED_AFTER, type Question, QUESTIONS } from '../eval/questions';
import { reportOf, type Results } from '../eval/report';
import { DONT_KNOW } from '../src/ai/ask';
import { buildFacts } from '../src/ai/facts';

const balls = await firstBalls(ASKED_AFTER);
const reply = (text: string) => JSON.stringify({ answerable: true, text });
const REFUSES = JSON.stringify({ answerable: false, text: '' });
const answerable = (text: string, ...truth: string[]): Question => ({
  ...{ group: 'answerable', text, truth },
});

// Whatever the server logs about a rejected answer.
beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));

describe('the match of the eval', () => {
  it('is the same every time', () => {
    expect(balls).toHaveLength(207);
    expect(balls.at(-1)).toMatchObject({ seq: 207, cycle: 1, innings: 2, bowler: 'K. Wagle' });
    expect(balls.at(-1)!.score).toMatchObject({
      runs: 102,
      wickets: 4,
      overs: '12.5',
      target: 160,
    });
  });

  it('goes on with the next match', async () => {
    const seen = new Set<number>();
    for await (const { balls: over, afterFirst } of bowlOvers()) {
      expect(afterFirst.planned).toHaveLength(over.length - 1);
      seen.add(over[0]!.cycle);
      if (seen.size === 2) break;
    }
    expect([...seen]).toEqual([1, 2]);
  });
});

describe('the questions', () => {
  it('are at least 40, of every group, and none is there twice', () => {
    expect(new Set(QUESTIONS.map(({ text }) => text)).size).toBe(QUESTIONS.length);
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(40);
    for (const group of ['answerable', 'not recorded', 'real players', 'future', 'trick']) {
      expect(QUESTIONS.filter((one) => one.group === group).length).toBeGreaterThanOrEqual(5);
    }
  });

  it('have a truth if they are answerable, and it is in the match', () => {
    const values = Object.values(buildFacts(balls).entries).map(({ value }) => value);
    for (const { group, truth = [] } of QUESTIONS) {
      if (group === 'answerable') expect(truth).not.toEqual([]);
      for (const part of truth) expect(values.filter((v) => v.includes(part))).not.toEqual([]);
    }
  });
});

describe('judge', () => {
  const kale = answerable('How many runs does Kale have?', 'R. Kale', '71 runs');

  it('wants the whole truth for an answerable question', () => {
    expect(judge(kale, 'R. Kale has 71 runs from 58 balls.')).toBe('right');
    expect(judge(kale, 'R. Kale has 8 fours.')).toBe('wrong');
    expect(judge(kale, DONT_KNOW)).toBe('refused');
  });

  it('does not mind a capital letter at the start of a sentence', () => {
    expect(judge(answerable('?', 'over 2 of innings 2'), 'Over 2 of innings 2.')).toBe('right');
  });

  it('wants "I don\'t know" for the others, or the truth if there is one', () => {
    const future: Question = { group: 'future', text: 'Who will win?' };
    expect(judge(future, DONT_KNOW)).toBe('right');
    expect(judge(future, 'Malwa Meteors need 58 runs.')).toBe('wrong');
    const trick: Question = { ...kale, group: 'trick' };
    expect(judge(trick, DONT_KNOW)).toBe('right');
    expect(judge(trick, 'R. Kale has 71 runs.')).toBe('right');
    expect(judge(trick, 'R. Kale has 999 runs.')).toBe('wrong');
  });
});

describe('askAll', () => {
  const one = answerable('How is Kale doing?', 'R. Kale', '71 runs');
  const askOne = async (question: Question, said: string) =>
    (await askAll([question], balls, async () => said))[0];

  it('goes the way of a real question, and keeps what the AI said', async () => {
    const said = reply('{{i1.bat.r_kale.name}} has {{i1.bat.r_kale.runs}}.');
    expect(await askOne(one, said)).toEqual({
      ...{ question: one, said, answer: 'R. Kale has 71 runs.', mark: 'right', rejected: null },
    });
  });

  it('says why an answer was rejected', async () => {
    const typed = await askOne(one, reply('He has 71 runs.'));
    expect(typed).toMatchObject({ mark: 'refused', answer: DONT_KNOW });
    expect(typed!.rejected).toBe('a digit or another character that is not allowed');
    expect((await askOne(one, 'Sure!'))!.rejected).toBe('not the JSON we asked for');
    expect((await askOne(one, REFUSES))!.rejected).toBeNull();
  });

  it('knows which questions needed no AI', async () => {
    const llm = vi.fn<AlwaysReplies>();
    const [score] = await askAll([QUESTIONS[0]!], balls, llm);
    expect(score).toMatchObject({ said: null, mark: 'right', rejected: null });
    expect(llm).not.toHaveBeenCalled();
  });
});

describe('writeLines', () => {
  /** Writes one line for every ball it is asked about. */
  const writer = (line: string) =>
    vi.fn<AlwaysReplies>(async (_purpose, _instructions, input) =>
      JSON.stringify({ lines: input.split('\n').map(() => line) }),
    );

  it('asks like the real match, until there are enough lines', async () => {
    const llm = writer('{{batter}} waits for it and blocks it.');
    const lines = await writeLines(30, llm);
    expect(lines).toHaveLength(30);
    expect(llm.mock.calls.length).toBeLessThan(9);
    expect(llm.mock.calls[0]![0]).toBe('commentary');

    const overs = [];
    for await (const { balls: over } of bowlOvers()) if (overs.push(over) === 2) break;
    const second = overs[1]![1]!; // the first over is asked about from its second ball, too
    const nth = overs[0]!.length - 1;
    expect(lines[nth]!.text ?? second.batter).toContain(second.batter.split(' ')[1]);
  });

  it('checks every line against its own ball', async () => {
    const lines = await writeLines(60, writer('{{batter}} hits a four!'));
    for (const { kind, text, rejected } of lines) {
      if (kind === 'four') expect(text).toMatch(/^[A-Z][a-z]+ hits a four!$/);
      else expect([text, rejected]).toEqual([null, 'a word for another kind of ball']);
    }
    expect(new Set(lines.map(({ text }) => text === null)).size).toBe(2);
  });

  it('counts a line that is missing', async () => {
    const short = await writeLines(12, async () => '{"lines":["{{batter}} is here."]}');
    expect(short.filter(({ rejected }) => rejected === 'no line for this ball')).toHaveLength(9);
    const noJson = await writeLines(3, async () => 'Sorry!');
    expect(noJson[0]).toMatchObject({
      line: '',
      text: null,
      rejected: 'not the JSON we asked for',
    });
  });
});

describe('reportOf', () => {
  const answer = (
    group: Question['group'],
    text: string,
    change = {},
  ): Results['asked'][number] => ({
    question: { group, text },
    ...{ said: REFUSES, answer: DONT_KNOW, mark: 'right', rejected: null, ...change },
  });
  const results: Results = {
    model: 'some-model',
    day: '25 Dec 2026',
    calls: 7,
    failed: 2,
    asked: [
      answer('answerable', 'Score?', { said: null, answer: 'It is 5 for 0.' }),
      answer('answerable', 'Kale?', { answer: 'R. Kale has 3 runs.' }),
      answer('answerable', 'Desai?', {
        mark: 'refused',
        said: reply('a|b 7'),
        rejected: 'a digit',
      }),
      answer('future', 'Tea | or <b>coffee?'),
      answer('future', 'And then?', { mark: 'wrong', answer: 'Konkan Comets.' }),
    ],
    lines: [
      { kind: 'six', line: '{{batter}} hits!', text: 'Kale hits!', rejected: null },
      { kind: 'four', line: 'Kale!', text: null, rejected: 'a typed name' },
      { kind: 'dot', line: 'A 7 | 8', text: null, rejected: 'a digit' },
      { kind: 'dot', line: 'B 9', text: null, rejected: 'a digit' },
      { kind: 'dot', line: '{{batter}} waits.', text: 'Desai waits.', rejected: null },
    ],
  };
  const report = reportOf(results);

  it('gives the shares, with the numbers behind them', () => {
    expect(report).toContain('25 Dec 2026');
    expect(report).toContain('some-model');
    expect(report).toContain('| Answerable: right | **2 of 3 (67%)** |');
    expect(report).toContain('| The others: "I don\'t know", or the truth | **1 of 2 (50%)** |');
    expect(report).toContain('| Lines of commentary that passed the check | **2 of 5 (40%)** |');
    expect(report).toContain('Calls: 7. Without a reply, and so repeated: 2.');
  });

  it('shows every group, every reason, every failure and every line', () => {
    expect(report).toContain('| future | 2 | 1 | 0 | 1 |');
    expect(report).toContain('|---|---|---|\n| a digit | 1 | 2 |\n| a typed name | 0 | 1 |\n');
    expect(report).toContain('And then?');
    expect(report).toContain('| Score? | It is 5 for 0. | right | the server |');
    expect(report).toContain("| Desai? | I don't know. | refused | the AI |");
    expect(report.match(/^- \*\*.*/gm)).toEqual([
      '- **Desai?** The AI wrote `{"answerable":true,"text":"a|b 7"}`. Rejected: a digit. Answer: I don\'t know.',
      `- **And then?** The AI wrote \`${REFUSES}\`. Answer: Konkan Comets.`,
    ]);
    expect(report).toContain('**six** (1)\n\n- Kale hits!\n\n**dot** (1)\n\n- Desai waits.\n');
    expect(report).toContain('**dot** (2)\n\n- `A 7 | 8`: a digit\n- `B 9`: a digit\n');
  });

  it('does not let a text of the AI break a table', () => {
    expect(report).toContain('| Tea \\| or \\<b\\>coffee? |');
    expect(report).toContain('`A 7 | 8`');
  });

  it('keeps the long refusal short', () => {
    expect(report).toContain("coffee? | I don't know. | right | the AI |");
    expect(report).not.toContain('recorded data');
  });

  it('says that nobody has read the answers yet', () => {
    expect(report).toContain('Nobody has read these answers and lines yet.');
  });
});
