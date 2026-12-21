import { applyBall, deriveScoreboard, startInnings } from '@krikbuzz/shared/scoring';
import type { Ball, InningsState } from '@krikbuzz/shared/types';
import { randomDelivery } from './outcomes';
import { createRng, pick, type Rng } from './rng';
import { bowlersOf, type Side, type Team, TEAMS } from './roster';

const BALLS_PER_OVER = 6;
const MAX_OVERS_PER_BOWLER = 4;

/** Everything needed to continue the match. Stored as JSON in matches.state. */
export interface MatchState {
  cycle: number;
  battingFirst: Side;
  innings: InningsState;
  /** Who bowls the next ball. */
  bowler: string;
  /** True from the first delivery of an over until its sixth legal ball. */
  overInProgress: boolean;
  /** Saved random generator, so a restart continues the very same match. */
  rng: number;
}

/** A ball before it is stored: it gets its seq and time from the database. */
export type SimulatedBall = Omit<Ball, 'type' | 'seq' | 'matchId' | 'serverTs'>;

export function newMatch(cycle: number, seed: number): MatchState {
  const rng = createRng(seed);
  const battingFirst = pick<Side>(rng, ['a', 'b']);
  const innings = startInnings(TEAMS[battingFirst].players);
  const bowler = chooseBowler(rng, innings, TEAMS[otherSide(battingFirst)]);
  return { cycle, battingFirst, innings, bowler, overInProgress: false, rng: rng.state() };
}

/** Bowls one ball. A pure function: the same state always gives the same ball. */
export function nextDelivery(state: MatchState): { ball: SimulatedBall; state: MatchState } {
  // There is no break: a finished innings makes this ball the first of the next one.
  const match = state.innings.complete ? startNextInnings(state) : state;
  const rng = createRng(match.rng);
  const before = match.innings;
  const fielding = fieldingTeam(match);

  const delivery = randomDelivery(rng, before, match.bowler, fielding);
  const after = applyBall(before, delivery);

  const isLegal = after.legalBalls > before.legalBalls;
  const overEnded = isLegal && after.legalBalls % BALLS_PER_OVER === 0;
  const bowler =
    overEnded && !after.complete ? chooseBowler(rng, after, fielding, match.bowler) : match.bowler;

  return {
    ball: {
      ...delivery,
      cycle: match.cycle,
      innings: before.innings,
      over: Math.floor(before.legalBalls / BALLS_PER_OVER),
      ballInOver: (before.legalBalls % BALLS_PER_OVER) + (isLegal ? 1 : 0),
      batter: before.striker,
      nonStriker: before.nonStriker,
      isLegal,
      freeHit: before.freeHit,
      score: deriveScoreboard(after),
    },
    state: { ...match, innings: after, bowler, overInProgress: !overEnded, rng: rng.state() },
  };
}

function startNextInnings(state: MatchState): MatchState {
  if (state.innings.innings === 2) return newMatch(state.cycle + 1, state.rng);
  const rng = createRng(state.rng);
  const batting = TEAMS[otherSide(state.battingFirst)];
  const innings = startInnings(batting.players, state.innings.runs);
  const bowler = chooseBowler(rng, innings, TEAMS[state.battingFirst]);
  return { ...state, innings, bowler, overInProgress: false, rng: rng.state() };
}

/**
 * Never the same bowler twice in a row, and at most 4 overs each. Somebody is always free:
 * 6 bowlers have 24 overs between them, so before any over at least 5 are left, and one
 * bowler can hold no more than 4 of those.
 */
function chooseBowler(rng: Rng, innings: InningsState, team: Team, previous?: string): string {
  const oversBowled = (name: string) => (innings.bowling[name]?.legalBalls ?? 0) / BALLS_PER_OVER;
  const available = bowlersOf(team).filter(
    (name) => name !== previous && oversBowled(name) < MAX_OVERS_PER_BOWLER,
  );
  return pick(rng, available);
}

function fieldingTeam({ innings, battingFirst }: MatchState): Team {
  return TEAMS[innings.innings === 1 ? otherSide(battingFirst) : battingFirst];
}

function otherSide(side: Side): Side {
  return side === 'a' ? 'b' : 'a';
}
