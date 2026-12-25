import { isInningsOver } from '@krikbuzz/shared/scoring';
import type { Ball, InningsSummary } from '@krikbuzz/shared/types';
import type pg from 'pg';
import { z } from 'zod';
import { withTransaction } from '../db/pool';
import { ballsOfThisMatch } from '../matches/scorecard';
import type { Bus } from '../realtime/bus';
import type { RingBuffer } from '../realtime/ringBuffer';
import { expectSameScore } from './ask';
import { bestBowler, topScorer } from './direct';
import { buildFacts, type Facts, listFacts } from './facts';
import { type Llm, readJson } from './llm';
import { type Rendered, renderAnswer, RULES } from './render';

interface SummarizerDeps {
  pool: pg.Pool;
  bus: Bus;
  ring: RingBuffer;
  matchId: string;
  llm?: Llm;
  /** The most calls to the AI in an hour. */
  hourly: number;
  /** How many people are following the match on this server. */
  watchers: () => number;
}

/** Call this with every ball that this server has bowled. It never throws. */
export type Summarize = (ball: Ball) => Promise<void>;

const HOUR_MS = 3_600_000;
const HIGHLIGHTS = 3;
const REPLY = z.object({ text: z.string(), highlights: z.array(z.string()) });
/** Sentences with placeholders, like the answers in `ask.ts`. */
type Written = z.infer<typeof REPLY>;
const BEST = /\b(?:most|best|top|highest|biggest|leading|fastest)\b/i;

const INSTRUCTIONS = `You write a summary of an innings of a cricket match, right after its last ball. Many readers are new to cricket. You get the facts, one on each line: a key, " = ", and its value.

Answer with JSON and nothing else: {"text": "...", "highlights": ["...", "...", "...", "...", "..."]}.

"text" is one or two short sentences: how the batting team did, and who won if there is a result. "highlights" are five short sentences, each about something else, such as a batter, a bowler or an over. The most exciting comes first.

You never write a number or a name. You write the key of a fact in double braces, and its value takes that place. Examples, with keys that are not real:
{{i1.bat.x_example.name}} hit {{i1.bat.x_example.sixes}} on the way to {{i1.bat.x_example.runs}}.
{{i1.over_x.name}} was expensive: {{i1.over_x.runs}}, bowled by {{i1.over_x.bowler}}.
{{result.name}} {{result.how}}.
${RULES}
- Every sentence has at least one number.
- Never calculate or compare. "Most", "best" and "top" are only for the keys with "lead".

What the keys mean: i1 and i2 are the innings, "total" is the batting team, "bat" a batter, "bowl" a bowler, "over_" an over, "lead" the best in this innings, and "result" how the match ended.`;

/** Writes, stores and announces the summary when an innings ends. The match never waits for it. */
export function createSummarizer(deps: SummarizerDeps): Summarize {
  const { pool, bus, ring, matchId, llm, hourly, watchers } = deps;
  let nextCallAt = 0;

  return async (ball) => {
    if (!isInningsOver(ball.score)) return;
    try {
      const mayAsk = watchers() > 0 && Date.now() >= nextCallAt;
      if (mayAsk) nextCallAt = Date.now() + HOUR_MS / hourly; // spread, like the commentary
      // The ring gets the last ball from the bus, and that may take a moment longer.
      const before = ballsOfThisMatch(ring).filter(({ seq }) => seq < ball.seq);
      const summary = await summaryOf([...before, ball], mayAsk ? llm : undefined);
      await withTransaction(pool, async (client) => {
        await client.query(
          `INSERT INTO innings_summaries (match_id, cycle, innings, summary)
           VALUES ($1, $2, $3, $4)`,
          [matchId, summary.cycle, summary.innings, summary],
        );
        await bus.publish(client, summary);
      });
    } catch (err) {
      console.error('Innings summary failed:', err instanceof Error ? err.message : err);
    }
  };
}

/** For those who come later. Null before the end of the very first innings. */
export async function latestSummary(
  pool: pg.Pool,
  matchId: string,
): Promise<InningsSummary | null> {
  const { rows } = await pool.query<{ summary: InningsSummary }>(
    `SELECT summary FROM innings_summaries WHERE match_id = $1
     ORDER BY cycle DESC, innings DESC LIMIT 1`,
    [matchId],
  );
  return rows[0]?.summary ?? null;
}

/** The summary of the latest innings. Takes all balls of the match, the oldest first. */
export async function summaryOf(balls: Ball[], llm?: Llm): Promise<InningsSummary> {
  const latest = balls.at(-1)!;
  const { cycle, innings } = latest;
  const all = buildFacts(balls);
  expectSameScore(all, latest);
  const own = Object.entries(all.entries).filter(
    ([key]) => key.startsWith(`i${innings}.`) || key.startsWith('result.'),
  );
  const facts = { ...all, entries: Object.fromEntries(own) };
  const summary = (await askAi(facts, llm)) ?? {
    ...finish(fromTemplates(facts, `i${innings}.`), facts),
    source: 'template' as const,
  };
  return { type: 'innings_summary', cycle, innings, ...summary };
}

/** Null if there is no answer, or if it is not good enough. */
async function askAi(facts: Facts, llm?: Llm) {
  try {
    const said = await llm?.('summary', INSTRUCTIONS, listFacts(facts));
    return said ? { ...finish(readJson(said, REPLY), facts), source: 'ai' as const } : null;
  } catch (err) {
    console.error('LLM summary:', err instanceof Error ? err.message : err);
    return null;
  }
}

/** Fills in the facts, and takes the first three highlights that are right. */
function finish({ text, highlights }: Written, facts: Facts) {
  const said = check(text, facts);
  if (!said.ok) throw new Error(`the text was rejected: ${said.reason}`);
  const good = [...new Set(highlights)]
    .map((line) => check(line, facts))
    .filter((line) => line.ok)
    .slice(0, HIGHLIGHTS)
    .map(({ answer, sources }) => ({ text: answer, sources }));
  if (good.length < HIGHLIGHTS) throw new Error(`only ${good.length} good highlights`);
  return { text: said.answer, highlights: good };
}

/** The same check as for an answer. And only the facts may say who was the best. */
function check(line: string, facts: Facts): Rendered {
  if (BEST.test(line) && !line.includes('.lead.')) {
    return { ok: false, reason: 'a "best" that is not a fact' };
  }
  return renderAnswer(line, facts);
}

/** `key` is "i1." or "i2.". Without runs or wickets, the first ones say nothing and are left out. */
function fromTemplates(facts: Facts, key: string): Written {
  const total = `${key}total`;
  const over = `${key}lead.over`;
  const bowler = facts.entries[`${over}.bowler`] ? `, bowled by {{${over}.bowler}}` : '';
  const result = facts.entries['result.name'] ? ' {{result.name}} {{result.how}}.' : '';
  return {
    text: `{{${total}.name}} made {{${total}.score}} in {{${total}.overs}}.${result}`,
    highlights: [
      topScorer(facts, key),
      bestBowler(facts, key),
      `Most runs in an over: {{${over}.name}} with {{${over}.runs}}${bowler}.`,
      `{{${total}.name}} hit {{${total}.fours}} and {{${total}.sixes}}.`,
      `{{${total}.name}} got {{${total}.extras}}.`,
      `{{${total}.name}} scored {{${total}.run_rate}}.`,
    ],
  };
}
