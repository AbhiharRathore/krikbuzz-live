import type { Facts } from './facts';

/** Words that do not change what a question asks for, in English and Hinglish. */
const FILLER = new Set(
  (
    'a an the in of on to they this match game is are was were has have had been be did do does there it ' +
    'so far now right currently current please tell me what whats s how many much hit came come ' +
    'scored made taken got happened kya hai hain ka ki ke kitna kitne kitni batao abhi tak'
  ).split(' '),
);

const QUESTIONS: [asks: RegExp, answer: (facts: Facts, innings: string) => string][] = [
  [/^(total )?(score|runs|total)$|^who (winning|ahead)$/, score],
  [/^(who )?most runs$/, (facts) => topScorer(facts)],
  [
    /^(who )?(top|highest|leading|best) (run )?(scorer|batter|batsman)$/,
    (facts) => topScorer(facts),
  ],
  [/^wickets?( (fallen|lost|down|fell))?$/, (_, i) => `{{${i}.name}} have lost {{${i}.wickets}}.`],
  [/^(run ?rate|crr|rr)$/, (_, i) => `{{${i}.name}} are scoring {{${i}.run_rate}}.`],
  [/^(required|needed|asking) (run )?rate$|^(run )?rate (required|needed)$|^rrr$/, requiredRate],
  [/^(runs )?(need|needs|needed|required)( win)?$|^target$/, needed],
  [/^(who )?(best|top|leading) bowler$|^(who )?most wickets$/, (facts) => bestBowler(facts)],
  [/^extras?$/, (_, i) => `{{${i}.name}} have {{${i}.extras}}.`],
  [/^(runs )?(last|previous) over$/, lastOver],
  [/^who bowled (last|previous) over$/, lastBowler],
  [/^(who )?most sixes$/, (facts) => mostHits(facts, 'sixes')],
  [/^(who )?most fours$/, (facts) => mostHits(facts, 'fours')],
  [/^sixes$/, () => '{{match.name}} has had {{match.sixes}}.'],
  [/^fours$/, () => '{{match.name}} has had {{match.fours}}.'],
];

/**
 * The answer to one of the usual questions, with placeholders like those of the AI. Null for any
 * other question: if a single word is left that we do not know, the AI must read it.
 */
export function directAnswer(question: string, facts: Facts): string | null {
  const words = question.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u);
  const asked = words.filter((word) => word && !FILLER.has(word)).join(' ');
  const innings = facts.entries['i2.total.name'] ? 'i2.total' : 'i1.total';
  return QUESTIONS.find(([asks]) => asks.test(asked))?.[1](facts, innings) ?? null;
}

const has = (facts: Facts, key: string) => key in facts.entries;

function score(facts: Facts, innings: string): string {
  const now = `{{${innings}.name}} are {{${innings}.score}} after {{${innings}.overs}}.`;
  if (!has(facts, 'now.runs_needed')) return now;
  return `${now} They need {{now.runs_needed}} from {{now.balls_left}}.`;
}

/** Of the match, or of one innings with `i1.` or `i2.`. */
export function topScorer(facts: Facts, innings = ''): string {
  const lead = `${innings}lead.bat`;
  if (!has(facts, `${lead}.name`)) return 'No runs yet.';
  const where = innings ? 'innings' : 'match';
  const best = `Most runs in this ${where}: {{${lead}.name}} with {{${lead}.runs}}`;
  return has(facts, `${lead}.balls`) ? `${best} from {{${lead}.balls}}.` : `${best}.`;
}

function mostHits(facts: Facts, what: 'sixes' | 'fours'): string {
  if (!has(facts, `lead.${what}.name`)) return `No ${what} yet.`;
  return `Most ${what} in this match: {{lead.${what}.name}} with {{lead.${what}.${what}}}.`;
}

export function bestBowler(facts: Facts, innings = ''): string {
  const lead = `${innings}lead.bowl`;
  if (!has(facts, `${lead}.name`)) return 'No wickets yet.';
  const where = innings ? 'innings' : 'match';
  const best = `Best bowling in this ${where}: {{${lead}.name}} with {{${lead}.wickets}}`;
  return has(facts, `${lead}.runs`) ? `${best} and {{${lead}.runs}}.` : `${best}.`;
}

function requiredRate(facts: Facts, innings: string): string {
  return inChase(facts, innings, '{{now.name}} need {{now.required_rate}}.');
}

function needed(facts: Facts, innings: string): string {
  const need = '{{now.name}} need {{now.runs_needed}} from {{now.balls_left}}.';
  return inChase(facts, innings, `${need} The target is {{now.target}}.`);
}

function inChase(facts: Facts, innings: string, answer: string): string {
  if (has(facts, 'now.target')) return answer;
  if (innings === 'i2.total') return score(facts, innings); // the match is over
  return 'There is no target before the second innings.';
}

const NO_OVER = 'No over is finished yet.';

function lastBowler(facts: Facts): string {
  if (!has(facts, 'last_over.name')) return NO_OVER;
  return '{{last_over.name}} was bowled by {{last_over.bowler}}.';
}

function lastOver(facts: Facts): string {
  if (!has(facts, 'last_over.name')) return NO_OVER;
  return '{{last_over.bowler}} bowled {{last_over.name}}: {{last_over.runs}} and {{last_over.wickets}}.';
}
