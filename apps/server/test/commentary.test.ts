import type { Ball, Commentary } from '@krikbuzz/shared/types';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Commentator, createCommentator, lineFor } from '../src/ai/commentary';
import { createLlm } from '../src/ai/llm';
import { migrate } from '../src/db/migrate';
import { seed } from '../src/db/seed';
import type { Bus, BusMessage } from '../src/realtime/bus';
import { startNewMatch } from '../src/simulator/controls';
import { type MatchState, newMatch, type SimulatedBall } from '../src/simulator/engine';
import { TEAMS } from '../src/simulator/roster';
import { step } from '../src/simulator/step';
import { tick } from '../src/simulator/ticker';
import { fakeBall } from './balls';
import { hangs, refuses, says, startFakeLlm } from './fakeLlm';
import { bowlFrom } from './simulate';
import { createTestDb, noBus } from './testDb';

let log: string[];
beforeEach(() => {
  log = [];
  const write = (...parts: unknown[]) => void log.push(parts.join(' '));
  vi.spyOn(console, 'error').mockImplementation(write);
  vi.spyOn(console, 'log').mockImplementation(write);
});
afterEach(() => void vi.restoreAllMocks());

/** Fits every ball that is not a wicket, a run or an extra. The number tells the lines apart. */
const line = (i: number) => `{{batter}} waits${'!'.repeat(i + 1)}`;
const reply = (lines: unknown) => JSON.stringify({ lines });

describe('the AI', () => {
  /** The first ball of the first two overs, and the balls that follow it. */
  const overs: { first: SimulatedBall; after: MatchState; rest: SimulatedBall[] }[] = [];
  for (const { ball, state } of bowlFrom(newMatch(1))) {
    const over = overs.at(-1);
    if (over && over.first.over === ball.over) over.rest.push(ball);
    else if (overs.length === 2) break;
    else overs.push({ first: ball, after: state, rest: [] });
  }
  const [over, nextOver] = overs as [(typeof overs)[0], (typeof overs)[0]];

  let asked: string[][];
  let answer: (text: string | null) => void;
  let watchers: number;
  let commentator: Commentator;
  beforeEach(() => {
    asked = [];
    watchers = 1;
    const llm = (...question: string[]) => {
      asked.push(question);
      return new Promise<string | null>((resolve) => (answer = resolve));
    };
    commentator = createCommentator({ llm, hourly: 10, watchers: () => watchers, said: [] });
  });
  afterEach(() => void vi.useRealTimers());

  const settle = () => new Promise((resolve) => setImmediate(resolve));
  /** What the AI has said about these balls. Null where a template was used. */
  const linesFor = (balls: SimulatedBall[], firstSeq: number) =>
    balls.map((ball, i) => {
      const said = commentator.lineFor(firstSeq + i, ball);
      return said?.source === 'ai' ? said.text : null;
    });
  const plain: SimulatedBall = { ...over.first, runsBat: 0, extraType: null, wicket: null };

  it('is asked once per over, for the balls that are still to come', () => {
    commentator.startOver(1, over.after);
    expect(asked).toHaveLength(1);
    const [purpose, instructions, balls] = asked[0]!;
    expect(purpose).toBe('commentary');
    expect(instructions).toContain('JSON');
    expect(balls!.split('\n')).toHaveLength(over.rest.length);
  });

  it('hears what happens, but not who plays', () => {
    for (const { state } of bowlFrom(newMatch(1))) {
      if (state.innings.wickets === 3) break;
      commentator = createCommentator({
        llm: async (...question) => (asked.push(question), null),
        ...{ hourly: 10, watchers: () => 1, said: [] },
      });
      commentator.startOver(1, state);
    }
    const said = asked.map(([, , balls]) => balls).join('\n');
    expect(said).toMatch(/^\d\. no run$/m);
    expect(said).toMatch(/^\d\. a four$/m);
    expect(said).toContain('{{batter}} is caught by {{fielder}}');
    for (const name of [...TEAMS.a.players, ...TEAMS.b.players]) {
      expect(said).not.toContain(name.split(' ')[1]);
    }
  });

  it('writes the lines of the balls in their order', async () => {
    commentator.startOver(1, over.after);
    answer(`Here you are:\n${reply(['a', 'b', 'c'].map((_, i) => line(i)))}`);
    await settle();
    const name = plain.batter.split(' ')[1];
    expect(linesFor([plain, plain, plain, plain, plain], 1)).toEqual([
      null, // the first ball was bowled before the AI was asked
      ...[`${name} waits!`, `${name} waits!!`, `${name} waits!!!`],
      null, // the AI wrote too few
    ]);
  });

  it('is not waited for, and a line that comes too late is not used', async () => {
    commentator.startOver(1, over.after);
    expect(linesFor([plain], 2)).toEqual([null]);
    const late = answer;
    commentator.startOver(7, nextOver.after);
    late(reply([line(0), line(1), line(2), line(3), line(4), line(5), line(6)]));
    await settle();
    expect(linesFor([plain, plain], 7)).toEqual([null, null]);
  });

  it('loses a line that does not fit the ball, and only that one', async () => {
    commentator.startOver(1, over.after);
    answer(reply(['{{batter}} hits a six!', line(1)]));
    await settle();
    expect(linesFor([{ ...plain, runsBat: 4 }, plain], 2)).toEqual([null, expect.any(String)]);
    expect(log).toEqual(['LLM commentary: a line was rejected: a word for another kind of ball']);
  });

  it.each([
    ['no JSON', 'A fine over.'],
    ['another JSON', '{"line": "x"}'],
    ['lines that are no text', reply([1, 2])],
  ])('may answer with %s', async (_what, text) => {
    commentator.startOver(1, over.after);
    answer(text);
    await settle();
    expect(linesFor(over.rest, 2).every((said) => said === null)).toBe(true);
    // The over is still a secret, so the log must not have the answer.
    expect(log).toEqual(['LLM commentary: the answer is not the JSON we asked for']);
  });

  it('is not asked while nobody is watching', () => {
    watchers = 0;
    commentator.startOver(1, over.after);
    expect(asked).toEqual([]);
    watchers = 1;
    commentator.startOver(7, nextOver.after);
    expect(asked).toHaveLength(1);
  });

  it('is not asked if the over ends with its first ball', () => {
    commentator.startOver(1, { ...over.after, planned: [] });
    expect(asked).toEqual([]);
  });

  it('gets its calls spread over the hour, not all in the first minutes', () => {
    vi.useFakeTimers();
    const times: number[] = [];
    for (let second = 0; second < 3600; second += 12) {
      const before = asked.length;
      commentator.startOver(1, over.after);
      if (asked.length > before) times.push(second);
      vi.advanceTimersByTime(12_000);
    }
    expect(times).toEqual([0, 360, 720, 1080, 1440, 1800, 2160, 2520, 2880, 3240]);
  });

  it('has a template as its stand-in, and every line says which it is', async () => {
    commentator.startOver(1, over.after);
    answer(reply([line(0)]));
    await settle();
    expect(lineFor(2, plain, commentator)).toMatchObject({ source: 'ai' });
    expect(lineFor(3, plain, commentator)).toMatchObject({ source: 'template' });
    expect(lineFor(2, plain)).toMatchObject({ source: 'template' });
  });
});

describe('a good line of the AI', () => {
  const plain = fakeBall(1, { batter: 'R. Kale', bowler: 'H. Nagar' });
  const single: Ball = { ...plain, runsBat: 1 };
  const caught = (bowler: string): Ball => ({
    ...{ ...plain, bowler },
    wicket: { kind: 'caught', playerOut: 'R. Kale', fielder: 'O. Parmar' },
  });
  const { state } = bowlFrom(newMatch(1)).next().value!;
  let answer: string[];
  let seq: number;
  let commentator: Commentator;
  const start = (said: Ball[] = []) => {
    const llm = async () => reply(answer);
    commentator = createCommentator({ llm, hourly: Infinity, watchers: () => 1, said });
  };
  beforeEach(() => {
    seq = 1;
    start();
  });

  const say = (ball: Ball) => commentator.lineFor(++seq, ball)!;
  const sayTimes = (times: number, ball: Ball) => Array.from({ length: times }, () => say(ball));
  /** The AI writes about the balls that follow. */
  async function write(...lines: string[]): Promise<void> {
    answer = lines;
    commentator.startOver(seq, state);
    await new Promise((resolve) => setImmediate(resolve));
  }

  it('is said again, about other players, after everything else for that kind of ball', async () => {
    await write('{{batter}} waits!', '{{batter}} waits!!');
    expect(sayTimes(2, plain).map(({ text }) => text)).toEqual(['Kale waits!', 'Kale waits!!']);
    const others = sayTimes(8, plain);
    expect(new Set(others.map(({ text }) => text)).size).toBe(8);
    expect(others.every(({ source }) => source === 'template')).toBe(true);
    const desai = { ...plain, batter: 'A. Desai' };
    expect([say(desai), say(desai)]).toEqual([
      { text: 'Desai waits!', source: 'ai' },
      { text: 'Desai waits!!', source: 'ai' },
    ]);
    expect(sayTimes(8, plain)).toEqual(others); // and so on, always in turns
  });

  it('is not said about another kind of ball', async () => {
    await write('{{batter}} waits!');
    say(plain);
    expect(sayTimes(20, single).some(({ source }) => source === 'ai')).toBe(false);
  });

  it('stays a secret until its own ball is bowled', async () => {
    await write('{{batter}} waits!', '{{batter}} waits!!', '{{batter}} waits!!!');
    say(plain);
    seq = 100; // these balls have no lines of their own
    const said = new Set(sayTimes(30, plain).map(({ text }) => text));
    expect(said).toContain('Kale waits!');
    expect(said).not.toContain('Kale waits!!');
  });

  it('is kept only if it was right', async () => {
    await write('{{batter}} hits a six!');
    const said = sayTimes(20, plain);
    expect(said.every(({ source }) => source === 'template')).toBe(true);
    expect(log).toHaveLength(1); // and nobody tries it again
  });

  it('has to wait if it does not fit the players', async () => {
    await write('{{fielder}} holds it off {{bowler}}, and {{batter}} has to go');
    expect(say(caught('H. Nagar')).source).toBe('ai');
    // Here the bowler took the catch, so there are not three people to talk about.
    expect(sayTimes(20, caught('O. Parmar')).some(({ source }) => source === 'ai')).toBe(false);
    expect(say(caught('T. Rane')).text).toBe('Parmar holds it off Rane, and Kale has to go.');
  });

  it('has to make room if there are too many', async () => {
    const wait = (i: number) =>
      `{{batter}} ${'waits '.repeat(1 + (i % 9))}${'!'.repeat(1 + i / 9)}`;
    const all = Array.from({ length: 150 }, (_, i) => wait(i));
    await write(...all);
    const texts = sayTimes(150, plain).map(({ text }) => text);
    const again = sayTimes(200, plain).map(({ text }) => text);
    expect(new Set(again)).toEqual(new Set(texts.slice(-100)));
  });

  it('is still known after a restart, from the balls in the database', () => {
    const stored = (text: string, commentarySource: 'ai' | 'template') => {
      return { ...plain, commentary: text, commentarySource };
    };
    start([
      stored('Kale waits for Nagar!', 'ai'),
      stored('Kale waits and waits.', 'template'), // an old template, which may be gone by now
      stored('Kale hits a six.', 'ai'), // an older server let this one through
      stored('Kale waits for Nagar!', 'ai'),
      plain,
    ]);
    const others = sayTimes(20, { ...plain, batter: 'A. Desai' });
    const byAi = others.filter(({ source }) => source === 'ai').map(({ text }) => text);
    expect(byAi).toEqual(['Desai waits for Nagar!', 'Desai waits for Nagar!']);
  });
});

describe('every ball', () => {
  let pool: pg.Pool;
  let drop: () => Promise<void>;
  let fake: Awaited<ReturnType<typeof startFakeLlm>>;
  let sent: BusMessage[];
  let commentator: Commentator;
  const bus: Bus = { ...noBus, publish: async (_client, message) => void sent.push(message) };

  beforeAll(async () => {
    ({ pool, drop } = await createTestDb());
    await migrate(pool);
    fake = await startFakeLlm();
  });
  afterAll(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}); // calls that still hang now fail
    await fake.stop();
    await drop();
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE matches, users, over_rolls, llm_usage CASCADE');
    const admin = { adminEmail: 'admin@example.com', adminPassword: 'admin-pass' };
    await seed(pool, { ...admin, demoFan: null });
    await pool.query('UPDATE matches SET interval_ms = -1000'); // the next ball is always due
    sent = [];
    fake.requests.length = 0;
    fake.reply = says(reply(Array.from({ length: 12 }, (_, i) => line(i))));
    const llm = createLlm(pool, fake.config());
    commentator = createCommentator({ llm, hourly: Infinity, watchers: () => 1, said: [] });
  });

  const stored = async (): Promise<{ seq: number; text: string; source: string }[]> =>
    (
      await pool.query(
        'SELECT seq, commentary AS text, commentary_source AS source FROM balls ORDER BY seq',
      )
    ).rows;
  const news = () => sent.filter((message): message is Commentary => message.type === 'commentary');

  it('gets a line without AI, and the line follows the ball', async () => {
    for (let i = 0; i < 40; i++) await tick(pool, bus, 'demo');
    const lines = await stored();
    expect(lines).toHaveLength(40);
    for (const { text, source } of lines) expect([source, text]).toEqual(['template', text || 'x']);
    expect(news()).toEqual(
      lines.map(({ seq, ...said }) => ({ type: 'commentary', ballSeq: seq, ...said })),
    );
    for (const [i, message] of sent.entries()) {
      if (message.type !== 'commentary') continue;
      expect(sent[i - 1]).toMatchObject({ type: 'ball', seq: message.ballSeq, commentary: null });
    }
  });

  /** What an AI that understands its task would write about a ball. */
  function goodLine(said: string): string {
    const [, word] =
      /(no run|a run|four|six|wide|no-ball|leg bye|bye)/.exec(said) ??
      /(run out|bowled|caught|leg before wicket|stumped)/.exec(said) ??
      [];
    return `{{batter}}, says the robot: ${word ?? 'they run'}`;
  }

  it('gets the line of the AI, except the first ball of an over, which does not wait', async () => {
    fake.reply = (res) => {
      const asked = fake.requests.at(-1)!.body.messages[1]!.content.split('\n');
      says(reply(asked.map(goodLine)))(res);
    };
    const firstOfOver: number[] = [];
    let over = -1;
    for (let i = 0; i < 40; i++) {
      const ball = (await tick(pool, bus, 'demo', commentator))!;
      if (ball.over === over) continue;
      over = ball.over;
      firstOfOver.push(ball.seq);
      await vi.waitFor(() => expect(fake.requests).toHaveLength(firstOfOver.length));
      await new Promise((resolve) => setTimeout(resolve, 50)); // the answer is on its way
    }
    expect(firstOfOver.length).toBeGreaterThan(4);
    expect(log).toEqual([]); // no line was rejected, so each was about the right ball
    const byTemplate = (await stored()).filter(({ source }) => source === 'template');
    expect(byTemplate.map(({ seq }) => seq)).toEqual(firstOfOver);
  });

  it('says that a line is from the AI if, and only if, it is', async () => {
    const waits = / waits!+$/;
    for (let i = 0; i < 40; i++) {
      await tick(pool, bus, 'demo', commentator);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const lines = await stored();
    expect(lines).toHaveLength(40);
    const byAi = lines.filter(({ source }) => source === 'ai');
    expect(byAi.length).toBeGreaterThan(10);
    for (const { text, source } of lines)
      expect([text, waits.test(text)]).toEqual([text, source === 'ai']);
  });

  it.each([
    ['does not answer', hangs],
    ['refuses', refuses(429)],
  ])('comes just as fast when the AI %s', async (_what, reply) => {
    fake.reply = reply;
    const start = Date.now();
    for (let i = 0; i < 14; i++) await tick(pool, bus, 'demo', commentator);
    expect(Date.now() - start).toBeLessThan(2000);
    expect((await stored()).filter(({ source }) => source === 'template')).toHaveLength(14);
  });

  it('also gets one when an admin asks for the ball', async () => {
    const stepped = await step(pool, bus, 'demo', commentator);
    const first = await startNewMatch(pool, bus, 'demo', commentator);
    expect([stepped, first]).toMatchObject([{ commentary: null }, { commentary: null }]);
    const lines = await stored();
    expect(lines.map(({ seq }) => seq)).toEqual([1, 2]);
    for (const { text } of lines) expect(text).toMatch(/^[A-Z].+[.!]$/);
    await vi.waitFor(() => expect(fake.requests).toHaveLength(2)); // both have started an over
  });

  it('is a secret until it is bowled: nobody hears about the lines before', async () => {
    const ball = (await tick(pool, bus, 'demo', commentator)) as Ball;
    await vi.waitFor(() => expect(fake.requests).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(news().map(({ ballSeq }) => ballSeq)).toEqual([ball.seq]);
    expect(JSON.stringify([sent, log])).not.toContain('waits');
    expect(JSON.stringify([sent, log])).not.toContain('planned');
  });
});
