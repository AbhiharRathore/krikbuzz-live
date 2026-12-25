import type { Ball, InningsCard, InningsSummary } from '@krikbuzz/shared/types';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Llm } from '../src/ai/llm';
import { createSummarizer, latestSummary, summaryOf } from '../src/ai/summary';
import { migrate } from '../src/db/migrate';
import { buildScorecard } from '../src/matches/scorecard';
import type { Bus, BusMessage } from '../src/realtime/bus';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { fakeBall, range } from './balls';
import { playMatch } from './simulate';
import { createTestDb, noBus } from './testDb';

/** A whole match. The numbers are as long as after half a year. */
const numbered = (cycle: number): Ball[] =>
  playMatch(cycle).balls.map((ball, i) => fakeBall(8_000_001 + i, ball));
const inningsOf = (balls: Ball[], innings: 1 | 2) => balls.filter((b) => b.innings === innings);
const MATCHES = range(1, 60).map(numbered);
/** What there is to look at when an innings ends: the first one alone, and then both. */
const ENDS = MATCHES.flatMap((balls) => [inningsOf(balls, 1), balls]);
const [firstInnings, wholeMatch] = ENDS as [Ball[], Ball[]];

let log: string[];
beforeEach(() => {
  log = [];
  const write = (...parts: unknown[]) => void log.push(parts.join(' '));
  vi.spyOn(console, 'error').mockImplementation(write);
  vi.spyOn(console, 'log').mockImplementation(write);
});
afterEach(() => void vi.restoreAllMocks());

const total = (ball: Ball) => ball.runsBat + ball.extraRuns;
const sum = (balls: Ball[], value: (ball: Ball) => number) =>
  balls.reduce((all, ball) => all + value(ball), 0);

describe('without AI, the summary', () => {
  it('has the score and three different highlights, in 60 matches', async () => {
    for (const balls of ENDS) {
      const { innings, cycle } = balls.at(-1)!;
      const summary = await summaryOf(balls);
      expect(summary).toMatchObject({
        type: 'innings_summary',
        cycle,
        innings,
        source: 'template',
      });
      const card = buildScorecard(balls).innings[innings - 1]!;
      const { runs, wickets, overs } = card.score;
      expect(summary.text).toContain(
        `${card.battingTeam} made ${runs} for ${wickets} in ${overs} overs.`,
      );
      expect(new Set(summary.highlights.map(({ text }) => text)).size).toBe(3);
    }
  });

  it('names the best batter, the best bowler and the biggest over, with the right numbers', async () => {
    for (const balls of ENDS) {
      const { innings } = balls.at(-1)!;
      const card = buildScorecard(balls).innings[innings - 1]!;
      const own = inningsOf(balls, innings);
      const { highlights } = await summaryOf(balls);
      const about = (start: string) =>
        highlights.find(({ text }) => text.startsWith(`${start}: `))?.text;
      const most = Math.max(...card.batting.map(({ runs }) => runs));
      expect(about('Most runs in this innings')).toMatch(new RegExp(` with ${most} runs? `));
      const best = Math.max(...card.bowling.map(({ wickets }) => wickets));
      if (best === 0) expect(about('Best bowling in this innings')).toBeUndefined();
      else expect(about('Best bowling in this innings')).toMatch(` with ${best} wicket`);
      const overs = range(0, 19).map((n) => {
        const ofOver = own.filter((ball) => ball.over === n);
        return sum(ofOver, total);
      });
      const end = `with ${Math.max(...overs)} runs( each|, bowled by [A-Z]\\. [A-Z][a-z]+)\\.$`;
      expect(about('Most runs in an over')).toMatch(new RegExp(end));
    }
  });

  it('has the balls behind every highlight, all of them from this innings', async () => {
    for (const balls of ENDS) {
      const seqs = inningsOf(balls, balls.at(-1)!.innings).map(({ seq }) => seq);
      for (const { sources } of (await summaryOf(balls)).highlights) {
        expect(sources.length).toBeGreaterThan(0);
        expect(sources.filter((seq) => !seqs.includes(seq))).toEqual([]);
      }
    }
    const { highlights } = await summaryOf(firstInnings);
    const proof = firstInnings.filter(({ seq }) => highlights[2]!.sources.includes(seq));
    expect(highlights[2]!.text).toContain(` with ${sum(proof, total)} runs`);
  });

  it('says who won, and by how much', async () => {
    const results = new Set<string>();
    for (const balls of MATCHES) {
      const [a, b] = buildScorecard(balls).innings as [InningsCard, InningsCard];
      const by = (n: number, what: string) => `won by ${n} ${n === 1 ? what : `${what}s`}.`;
      const lead = a.score.runs - b.score.runs;
      let expected = `${a.battingTeam} ${by(lead, 'run')}`;
      if (lead === 0) expected = `${a.battingTeam} and ${b.battingTeam} tied the match.`;
      if (lead < 0) expected = `${b.battingTeam} ${by(10 - b.score.wickets, 'wicket')}`;
      const { text } = await summaryOf(balls);
      expect(text.endsWith(` overs. ${expected}`), `${text} | ${expected}`).toBe(true);
      results.add(/wicket|run|tied/.exec(expected)![0]);
      expect((await summaryOf(inningsOf(balls, 1))).text).not.toMatch(/won|tied/);
    }
    expect([...results]).toEqual(expect.arrayContaining(['wicket', 'run']));
  });

  it('says so if the match is tied', async () => {
    const score = { ...fakeBall(1).score, runs: 1, legalBalls: 120, overs: '20.0' };
    const one = { runsBat: 1, batter: 'R. Kale' };
    const { text } = await summaryOf([
      ...range(1, 120).map((seq) => fakeBall(seq, { ...(seq === 1 && one) })),
      ...range(121, 240).map((seq) =>
        fakeBall(seq, { innings: 2, score: { ...score, target: 2 }, ...(seq === 121 && one) }),
      ),
    ]);
    expect(text).toMatch(/ and .+ tied the match\.$/);
  });

  it('has three highlights even if nobody scored a run or took a wicket', async () => {
    const { highlights } = await summaryOf([fakeBall(1, { batter: 'R. Kale' })]);
    expect(highlights).toHaveLength(3);
    for (const { text } of highlights) expect(text).toMatch(/^\S+ .*\b0\b/);
  });

  it('fits in one message between the servers, even if every highlight needs every ball', async () => {
    const all = '{{i1.total.name}} made {{i1.total.score}} here'; // and 250 characters more
    const lines = range(1, 3).map((i) => `${all}, ${'so '.repeat(65)}${'they waited, '.repeat(i)}`);
    for (const balls of MATCHES.map((match) => inningsOf(match, 1))) {
      const summary = await summaryOf(balls, async () => reply(all, lines));
      expect(summary.source).toBe('ai');
      expect(JSON.stringify(summary).length).toBeLessThan(8000); // the limit of NOTIFY
    }
  });
});

const reply = (text: string, highlights: unknown) => JSON.stringify({ text, highlights });
const BAT = '{{i1.lead.bat.name}} was the best batter with {{i1.lead.bat.runs}}.';
const BOWL = '{{i1.lead.bowl.name}} took {{i1.lead.bowl.wickets}}.';
const OVER = '{{i1.lead.over.name}} went for {{i1.lead.over.runs}}.';
const TOTAL = '{{i1.total.name}} hit {{i1.total.sixes}}.';
const TEXT = '{{i1.total.name}} finished on {{i1.total.score}}.';

describe('with AI, the summary', () => {
  let asked: string[][];
  const answers =
    (text: string | null): Llm =>
    async (...question) => {
      asked.push(question);
      return text;
    };
  const says = (text: string, highlights: unknown) => answers(reply(text, highlights));
  beforeEach(() => void (asked = []));

  it('is made of its sentences, with the facts filled in', async () => {
    const summary = await summaryOf(firstInnings, says(TEXT, [BAT, BOWL, OVER]));
    const [card] = buildScorecard(firstInnings).innings;
    const { runs, wickets } = card!.score;
    expect(summary.source).toBe('ai');
    expect(summary.text).toBe(`${card!.battingTeam} finished on ${runs} for ${wickets}.`);
    expect(summary.highlights).toHaveLength(3);
    const top = [...card!.batting].sort((a, b) => b.runs - a.runs)[0]!;
    expect(summary.highlights[0]!.text).toBe(
      `${top.name} was the best batter with ${top.runs} runs.`,
    );
    const seqs = firstInnings.filter(({ batter }) => batter === top.name).map(({ seq }) => seq);
    expect(summary.highlights[0]!.sources).toEqual(seqs);
  });

  it('takes the first three highlights that are right, each only once', async () => {
    const wrong = ['{{i1.lead.bat.name}} made 99 runs.', 'Kohli was great.', 'A great innings.'];
    const lines = [wrong[0], BAT, BAT, wrong[1], OVER, wrong[2], TOTAL, BOWL];
    const { source, highlights } = await summaryOf(firstInnings, says(TEXT, lines));
    expect(source).toBe('ai');
    expect(highlights.map(({ text }) => text)).toEqual([
      expect.stringContaining('was the best batter with'),
      expect.stringMatching(/^Over \d+ of innings 1 went for \d+ runs\.$/),
      expect.stringMatching(/ hit \d+ six(es)?\.$/),
    ]);
  });

  it('may call somebody the best only if the facts do', async () => {
    const { name } = buildScorecard(firstInnings).innings[0]!.batting.at(-1)!;
    const key = `i1.bat.${name.toLowerCase().replace('. ', '_')}`;
    for (const word of ['the best batter', 'the top scorer', 'the hero with the most runs']) {
      const lie = `{{${key}.name}} was ${word} with {{${key}.runs}}.`;
      expect((await summaryOf(firstInnings, says(TEXT, [lie, BOWL, OVER]))).source).toBe(
        'template',
      );
      expect((await summaryOf(firstInnings, says(lie, [BAT, BOWL, OVER]))).source).toBe('template');
      const { source } = await summaryOf(firstInnings, says(TEXT, [lie, BAT, BOWL, OVER]));
      expect(source).toBe('ai');
    }
  });

  it.each([
    ['does not come', answers(null), ''],
    ['is not JSON', answers('A fine innings.'), 'not the JSON'],
    ['has other JSON', answers('{"text": "x"}'), 'not the JSON'],
    ['has a wrong text', says('They made 99.', [BAT, BOWL, OVER]), 'text was rejected: a digit'],
    ['has too few highlights', says(TEXT, [BAT, BOWL]), 'only 2 good highlights'],
    ['repeats itself', says(TEXT, [BAT, BOWL, BOWL]), 'only 2 good highlights'],
    ['has a wrong highlight', says(TEXT, [BAT, 'Six fours.', OVER]), 'only 2 good highlights'],
  ])('comes from the templates if the answer %s', async (_what, llm, reason) => {
    expect(await summaryOf(firstInnings, llm)).toEqual(await summaryOf(firstInnings));
    expect(log).toHaveLength(reason ? 1 : 0);
    if (reason) expect(log[0]).toMatch(/^LLM summary: /);
    expect(log.join()).toContain(reason);
    expect(log.join()).not.toMatch(/99|fours/i); // never what the AI has said
  });

  it('is about this innings: the AI hears only its facts, and the result', async () => {
    await summaryOf(firstInnings, answers(null));
    await summaryOf(wholeMatch, answers(null));
    const keys = asked.map(([, , facts]) => facts!.trim().split('\n'));
    const kinds = keys.map((lines) => [...new Set(lines.map((line) => line.split('.')[0]))]);
    expect(kinds).toEqual([['i1'], ['i2', 'result']]);
    expect(keys[0]).toContainEqual(expect.stringMatching(/^i1\.lead\.over\.runs = \d+ runs/));
    expect(asked[0]![0]).toBe('summary');
    expect(asked[0]![1]).toContain('JSON');
    // The first innings has its own summary.
    const { source } = await summaryOf(wholeMatch, says(TEXT, [BAT, BOWL, OVER]));
    expect(source).toBe('template');
  });
});

describe('when an innings ends', () => {
  let pool: pg.Pool;
  let drop: () => Promise<void>;
  let sent: BusMessage[];
  let ring: RingBuffer;
  let asked: number;
  let watchers: number;
  let bus: Bus;
  const publish: Bus['publish'] = async (_client, message) => void sent.push(message);
  const llm: Llm = async () => {
    asked++;
    return reply(TEXT, [BAT, BOWL, OVER]);
  };

  beforeAll(async () => {
    ({ pool, drop } = await createTestDb());
    await migrate(pool);
  });
  afterAll(() => drop());
  beforeEach(async () => {
    await pool.query('TRUNCATE innings_summaries');
    sent = [];
    asked = 0;
    watchers = 1;
    ring = new RingBuffer();
    bus = { ...noBus, publish };
  });
  afterEach(() => void vi.useRealTimers());

  const create = (change = {}) => {
    const deps = { pool, bus, ring, matchId: 'demo', llm, hourly: Infinity };
    return createSummarizer({ ...deps, watchers: () => watchers, ...change });
  };
  const fill = (balls: Ball[]) => balls.forEach((ball) => ring.add(ball));
  const last = firstInnings.at(-1)!;

  it('everybody hears the summary, and it is stored', async () => {
    fill(firstInnings);
    await create()(last);
    expect(sent).toEqual([await summaryOf(firstInnings, llm)]);
    expect(await latestSummary(pool, 'demo')).toEqual(sent[0]);
  });

  it('nothing happens after any other ball', async () => {
    const summarize = create();
    for (const ball of firstInnings.slice(0, -1)) {
      ring.add(ball);
      await summarize(ball);
    }
    expect(sent).toEqual([]);
    expect([asked, log]).toEqual([0, []]);
  });

  it('it does not matter if the ball has not come back from the bus yet', async () => {
    fill(firstInnings.slice(0, -1));
    await create({ llm: undefined })(last);
    expect(sent).toEqual([await summaryOf(firstInnings)]); // its text also counts the balls
  });

  it('there is no summary with wrong numbers if balls are missing', async () => {
    // After a gap, the ring starts again. Here only the last ball is left, and it was a dot.
    const score = { ...fakeBall(1).score, runs: 150, legalBalls: 120, overs: '20.0' };
    await create()(fakeBall(120, { score }));
    expect(sent).toEqual([]);
    expect(await latestSummary(pool, 'demo')).toBeNull();
    expect(log).toEqual(['Innings summary failed: some balls are missing']);
  });

  it('the newest summary is the one of the latest innings', async () => {
    expect(await latestSummary(pool, 'demo')).toBeNull();
    const summarize = create();
    const next = MATCHES[1]!;
    for (const ball of [
      ...wholeMatch,
      ...inningsOf(next, 1).map((b) => ({ ...b, seq: b.seq + 999 })),
    ]) {
      ring.add(ball);
      await summarize(ball);
      if (sent.length > 0) expect(await latestSummary(pool, 'demo')).toEqual(sent.at(-1));
    }
    const ends = sent.map((message) => message as InningsSummary);
    expect(ends.map(({ cycle, innings }) => [cycle, innings])).toEqual([
      [last.cycle, 1],
      [last.cycle, 2],
      [next[0]!.cycle, 1],
    ]);
    expect(await latestSummary(pool, 'another')).toBeNull();
  });

  it('the AI is not asked while nobody is watching', async () => {
    watchers = 0;
    fill(firstInnings);
    await create()(last);
    expect(asked).toBe(0);
    expect(sent).toMatchObject([{ source: 'template' }]);
  });

  it('works without AI', async () => {
    fill(firstInnings);
    await create({ llm: undefined })(last);
    expect(sent).toMatchObject([{ source: 'template' }]);
  });

  it('the calls to the AI are spread over the hour', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const summarize = create({ hourly: 6 });
    const sources: string[] = [];
    fill(firstInnings);
    for (let minute = 0; minute < 30; minute += 5) {
      sent = [];
      await pool.query('TRUNCATE innings_summaries');
      await summarize(last);
      sources.push((sent[0] as InningsSummary).source);
      vi.setSystemTime(Date.now() + 5 * 60_000);
    }
    expect(sources).toEqual(['ai', 'template', 'ai', 'template', 'ai', 'template']);
  });

  it('an error does not stop anything, and nobody hears of a summary that is not stored', async () => {
    fill(firstInnings);
    const broken = async () => Promise.reject(new Error('no connection'));
    await create({ bus: { ...noBus, publish: broken } })(last);
    expect(log).toEqual(['Innings summary failed: no connection']);
    expect(await latestSummary(pool, 'demo')).toBeNull();
  });
});
