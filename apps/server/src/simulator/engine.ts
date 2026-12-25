import type { Outcome } from '@krikbuzz/shared/roll';
import { applyBall, deriveScoreboard, startInnings } from '@krikbuzz/shared/scoring';
import type { Ball, Delivery, InningsState } from '@krikbuzz/shared/types';
import { dismissal } from './dismissal';
import { bowlersOf, type Side, type Team, TEAMS } from './roster';

const BALLS_PER_OVER = 6;

/** Everything needed to continue the match. Stored as JSON in matches.state. */
export interface MatchState {
  cycle: number;
  battingFirst: Side;
  innings: InningsState;
  /**
   * The rest of the over being bowled, already rolled. SECRET: it must never leave the server.
   * Empty between overs.
   */
  planned: Delivery[];
}

/** A ball before it is stored, when it gets its seq and time. */
export type SimulatedBall = Omit<
  Ball,
  'type' | 'seq' | 'matchId' | 'winChance' | 'commentary' | 'commentarySource' | 'serverTs'
>;

/** The teams take turns to bat first. */
export function newMatch(cycle: number): MatchState {
  const battingFirst = cycle % 2 === 1 ? 'a' : 'b';
  return { cycle, battingFirst, innings: startInnings(TEAMS[battingFirst].players), planned: [] };
}

/** There are no breaks: a finished innings leads to the next one, or to a new match. */
export function continueMatch(state: MatchState): MatchState {
  const { cycle, battingFirst, innings } = state;
  if (!innings.complete) return state;
  if (innings.innings === 2) return newMatch(cycle + 1);
  return { ...state, innings: startInnings(TEAMS[otherSide(battingFirst)].players, innings.runs) };
}

/** Turns a rolled over into deliveries. It is cut short if the innings ends. */
export function toDeliveries(state: MatchState, outcomes: Outcome[]): Delivery[] {
  const fielding = fieldingTeam(state);
  // The 6 bowlers take turns, so nobody bowls two overs in a row, or more than 4 in all.
  const bowlers = bowlersOf(fielding);
  const bowler = bowlers[overOf(state.innings) % bowlers.length]!;

  const deliveries: Delivery[] = [];
  let innings = state.innings;
  for (const { runsBat, extraType, extraRuns, wicket: isOut, detail } of outcomes) {
    if (innings.complete) break;
    const wicket = isOut ? dismissal(detail, innings, fielding) : null;
    const delivery = { bowler, runsBat, extraType, extraRuns, wicket };
    deliveries.push(delivery);
    innings = applyBall(innings, delivery);
  }
  return deliveries;
}

/** Bowls the next planned ball. A pure function: the same state always gives the same ball. */
export function nextDelivery(state: MatchState): { ball: SimulatedBall; state: MatchState } {
  const [delivery, ...planned] = state.planned;
  if (!delivery) throw new Error('the next over has not been rolled yet');
  const before = state.innings;
  const after = applyBall(before, delivery);
  const isLegal = after.legalBalls > before.legalBalls;
  return {
    ball: {
      ...delivery,
      cycle: state.cycle,
      innings: before.innings,
      over: overOf(before),
      ballInOver: (before.legalBalls % BALLS_PER_OVER) + (isLegal ? 1 : 0),
      batter: before.striker,
      nonStriker: before.nonStriker,
      isLegal,
      freeHit: before.freeHit,
      score: deriveScoreboard(after),
    },
    state: { ...state, innings: after, planned },
  };
}

/** The over the next ball belongs to, counting from 0. */
export function overOf({ legalBalls }: InningsState): number {
  return Math.floor(legalBalls / BALLS_PER_OVER);
}

export function battingTeam({ innings, battingFirst }: MatchState): Team {
  return TEAMS[innings.innings === 1 ? battingFirst : otherSide(battingFirst)];
}

function fieldingTeam({ innings, battingFirst }: MatchState): Team {
  return TEAMS[innings.innings === 1 ? otherSide(battingFirst) : battingFirst];
}

function otherSide(side: Side): Side {
  return side === 'a' ? 'b' : 'a';
}
