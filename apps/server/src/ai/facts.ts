import { isInningsOver, runsInOver as runsIn } from '@krikbuzz/shared/scoring';
import type { Ball, HowOut, InningsCard } from '@krikbuzz/shared/types';
import { buildScorecard } from '../matches/scorecard';

export interface Fact {
  /** As it stands in an answer. A number has its unit: "45 runs". */
  value: string;
  /** The balls that prove it. */
  seqs: number[];
  /** The player, team or over that it belongs to. */
  about: string;
  /** The value says who it is about. Every number in an answer must stand next to such a name. */
  isName?: true;
}

export interface Facts {
  asOfSeq: number;
  entries: Record<string, Fact>;
}

type Stats = Record<string, [value: string, proof: Ball[]]>;
/** A player or an over that could lead a ranking. With rank 0 there is nothing to lead with. */
interface Candidate {
  name: string;
  rank: number;
  stats: Stats;
}

/** "1 run", "45 runs". */
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The balls that were counted. If there are none, all the balls that were looked at prove the 0. */
const orAll = (counted: Ball[], all: Ball[]) => (counted.length > 0 ? counted : all);
const keyOf = (player: string) => player.toLowerCase().replace(/[^a-z]+/g, '_');

/** Everything an answer may say about a match. Takes all its balls so far, the oldest first. */
export function buildFacts(balls: Ball[]): Facts {
  const { innings, asOfSeq } = buildScorecard(balls);
  const facts = collector();
  const batters: Candidate[] = [];
  const bowlers: Candidate[] = [];
  const overs: Candidate[] = [];
  for (const card of innings) {
    const own = balls.filter((ball) => ball.innings === card.innings);
    const key = `i${card.innings}`;
    facts.add(`${key}.total`, card.battingTeam, totals(card, own));
    const batting = card.batting.map((figures) => batter(figures, own));
    const bowling = card.bowling.map((figures) => bowler(figures, own));
    for (const { name, stats } of batting) facts.add(`${key}.bat.${keyOf(name)}`, name, stats);
    for (const { name, stats } of bowling) facts.add(`${key}.bowl.${keyOf(name)}`, name, stats);
    facts.addLeader(`${key}.lead.bat`, 'runs', batting);
    facts.addLeader(`${key}.lead.bowl`, 'wickets', bowling);
    batters.push(...batting);
    bowlers.push(...bowling);
    const ownOvers = addOvers(facts, card, own);
    facts.addLeader(`${key}.lead.over`, 'runs', ownOvers);
    overs.push(...ownOvers);
  }
  facts.addLeader('lead.bat', 'runs', batters);
  facts.addLeader('lead.bowl', 'wickets', bowlers);
  facts.addLeader('lead.over', 'runs', overs);
  for (const stat of ['sixes', 'fours']) {
    const ranked = batters.map((one) => ({ ...one, rank: parseInt(one.stats[stat]![0], 10) }));
    facts.addLeader(`lead.${stat}`, stat, ranked);
  }
  facts.add('match', 'this match', { ...hits(balls), wickets: wicketsIn(balls, balls) });
  if (innings.length > 0) addNow(facts, innings.at(-1)!, balls);
  if (innings.length === 2) addResult(facts, innings, balls);
  return { asOfSeq, entries: facts.entries };
}

/** As the AI gets them, one on each line. */
export const listFacts = ({ entries }: Facts): string =>
  Object.entries(entries)
    .map(([key, { value }]) => `${key} = ${value}\n`)
    .join('');

type Collector = ReturnType<typeof collector>;

function collector() {
  const entries: Record<string, Fact> = {};
  const numbers = (balls: Ball[]) => balls.map(({ seq }) => seq);

  /** A name, and the numbers that belong to it. */
  function add(key: string, about: string, stats: Stats, proof: Ball[] = []): void {
    addName(`${key}.name`, about, proof);
    for (const [stat, [value, balls]] of Object.entries(stats)) {
      entries[`${key}.${stat}`] = { value, seqs: numbers(balls), about };
    }
  }

  function addName(key: string, about: string, proof: Ball[]): void {
    entries[key] = { value: about, seqs: numbers(proof), about, isName: true };
  }

  /** Whoever is best in `stat`. If some are level, all of them, with nothing but that number. */
  function addLeader(key: string, stat: string, candidates: Candidate[]): void {
    const best = Math.max(0, ...candidates.map(({ rank }) => rank));
    const top = best === 0 ? [] : candidates.filter(({ rank }) => rank === best);
    if (top.length === 0) return;
    const proof = top.flatMap(({ stats }) => stats[stat]![1]);
    const [value] = top[0]!.stats[stat]!;
    const stats = top.length === 1 ? top[0]!.stats : { [stat]: [`${value} each`, proof] as const };
    add(key, top.map(({ name }) => name).join(' and '), stats as Stats, proof);
  }

  return { entries, add, addName, addLeader };
}

function totals({ score, extras }: InningsCard, balls: Ball[]): Stats {
  const withExtras = balls.filter(({ extraRuns }) => extraRuns > 0);
  return {
    score: [`${score.runs} for ${score.wickets}`, balls],
    ...hits(balls),
    runs: [count(score.runs, 'run'), balls],
    wickets: [`${count(score.wickets, 'wicket')} lost`, orAll(balls.filter(isWicket), balls)],
    overs: [`${score.overs} overs`, balls],
    extras: [count(extras, 'extra'), orAll(withExtras, balls)],
    run_rate: [`${score.runRate} runs per over`, balls],
  };
}

const isWicket = ({ wicket }: Ball) => wicket !== null;
const wicketsIn = (balls: Ball[], all: Ball[]): Stats[string] => [
  count(balls.filter(isWicket).length, 'wicket'),
  orAll(balls.filter(isWicket), all),
];

function hits(balls: Ball[]): Stats {
  const fours = balls.filter(({ runsBat }) => runsBat === 4);
  const sixes = balls.filter(({ runsBat }) => runsBat === 6);
  return {
    runs: [count(runsIn(balls), 'run'), balls],
    fours: [count(fours.length, 'four'), orAll(fours, balls)],
    sixes: [count(sixes.length, 'six', 'sixes'), orAll(sixes, balls)],
  };
}

function batter(figures: InningsCard['batting'][number], balls: Ball[]): Candidate {
  const { name, runs, out } = figures;
  const wicket = balls.filter((ball) => ball.wicket?.playerOut === name);
  // Whoever has not faced a ball yet has 0 runs, and the latest ball proves it.
  const own = orAll(
    balls.filter((ball) => ball.batter === name),
    balls.slice(-1),
  );
  const stats = {
    ...hits(own),
    runs: [count(runs, 'run'), own],
    balls: [count(figures.balls, 'ball'), own],
    out: [out ? describeOut(out) : 'not out', orAll(wicket, own)],
  } satisfies Stats;
  return { name, rank: runs, stats };
}

function bowler(figures: InningsCard['bowling'][number], balls: Ball[]): Candidate {
  const { name, runs, wickets, overs } = figures;
  const own = balls.filter((ball) => ball.bowler === name);
  const taken = own.filter(({ wicket }) => wicket && wicket.kind !== 'runout');
  const stats = {
    wickets: [count(wickets, 'wicket'), orAll(taken, own)],
    runs: [`${count(runs, 'run')} conceded`, own],
    overs: [`${overs} overs`, own],
  } satisfies Stats;
  // More wickets are better, and then fewer runs. Nobody concedes 1,000.
  return { name, rank: wickets && wickets * 1000 - runs, stats };
}

/** Fits after "R. Kale was". */
function describeOut({ kind, bowler, fielder }: HowOut): string {
  if (kind === 'caught') return `caught by ${fielder}, off ${bowler}`;
  if (kind === 'stumped') return `stumped by ${fielder}, off ${bowler}`;
  if (kind === 'runout') return `run out by ${fielder}`;
  return kind === 'lbw' ? `leg before wicket to ${bowler}` : `bowled by ${bowler}`;
}

/** Every over counts from 1 here, like on the page. */
function addOvers(facts: Collector, { innings, score }: InningsCard, balls: Ball[]): Candidate[] {
  const last = balls.at(-1)!;
  const overs: Candidate[] = [];
  for (let over = 0; over <= last.over; over++) {
    const own = balls.filter((ball) => ball.over === over);
    const name = `over ${over + 1} of innings ${innings}`;
    const stats: Stats = {
      runs: [count(runsIn(own), 'run'), own],
      wickets: wicketsIn(own, own),
      bowler: [own[0]!.bowler, own],
    };
    facts.add(`i${innings}.over_${over + 1}`, name, stats, own);
    const isFinished = over < last.over || last.ballInOver === 6 || isInningsOver(score);
    if (isFinished) facts.add('last_over', name, stats, own);
    overs.push({ name, rank: runsIn(own), stats });
  }
  return overs;
}

function addNow(facts: Collector, card: InningsCard, balls: Ball[]): void {
  const { score, battingTeam, batting } = card;
  const { target, runs, legalBalls, wickets, requiredRate } = score;
  const latest = balls.slice(-1);
  const stats: Stats = { wickets_left: [`${count(10 - wickets, 'wicket')} left`, latest] };
  if (target !== null && !isInningsOver(score)) {
    stats.target = [count(target, 'run'), balls.filter(({ innings }) => innings === 1)];
    stats.runs_needed = [count(target - runs, 'run'), latest];
    stats.balls_left = [count(120 - legalBalls, 'ball'), latest];
    stats.required_rate = [`${requiredRate} runs per over`, latest];
  }
  facts.add('now', battingTeam, stats, latest);
  const notOut = batting.filter(({ out }) => !out).map(({ name }) => name);
  facts.addName('now.batters', notOut.join(' and '), latest);
  facts.addName('now.bowler', latest[0]!.bowler, latest);

  const last = balls.filter(isWicket).at(-1);
  if (!last) return;
  const { kind, fielder, playerOut } = last.wicket!;
  const how = describeOut({ kind, fielder, bowler: last.bowler });
  facts.add('last_wicket', playerOut, { how: [how, [last]] }, [last]);
}

/** Who won, and by how much. Nothing while the match goes on. */
function addResult(facts: Collector, [first, second]: InningsCard[], balls: Ball[]): void {
  const { battingTeam: chasing, score } = second!;
  if (!isInningsOver(score)) return;
  const defending = first!.battingTeam;
  const short = score.target! - 1 - score.runs; // the target is one more than the first team made
  let [name, how] = [defending, `won by ${count(short, 'run')}`];
  if (short === 0) [name, how] = [`${defending} and ${chasing}`, 'tied the match'];
  if (short < 0) [name, how] = [chasing, `won by ${count(10 - score.wickets, 'wicket')}`];
  const latest = balls.slice(-1);
  facts.add('result', name, { how: [how, latest] }, latest);
}
