import type { Delivery, InningsState, Scoreboard, WicketKind } from './types';

const BALLS_PER_OVER = 6;
const BALLS_PER_INNINGS = 120;
const MAX_WICKETS = 10;
const TEAM_SIZE = 11;

/** Pass the first-innings total to start innings 2; leave it out for innings 1. */
export function startInnings(battingOrder: string[], firstInningsRuns?: number): InningsState {
  const [striker, nonStriker, ...yetToBat] = battingOrder;
  if (
    !striker ||
    !nonStriker ||
    new Set(battingOrder).size !== TEAM_SIZE ||
    yetToBat.length !== 9
  ) {
    throw new Error('a batting order needs 11 different players');
  }
  return {
    innings: firstInningsRuns === undefined ? 1 : 2,
    target: firstInningsRuns === undefined ? null : firstInningsRuns + 1,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: 0,
    striker,
    nonStriker,
    yetToBat,
    batting: { [striker]: { runs: 0, balls: 0 }, [nonStriker]: { runs: 0, balls: 0 } },
    bowling: {},
    freeHit: false,
    complete: false,
  };
}

/** Returns the innings after one delivery. Never changes the state passed in. */
export function applyBall(state: InningsState, delivery: Delivery): InningsState {
  if (state.complete) throw new Error('the innings is complete');
  assertValidRuns(delivery);
  assertValidWicket(state, delivery);

  const { bowler, runsBat, extraType, extraRuns, wicket } = delivery;
  const legal = isLegal(delivery);
  const next = structuredClone(state);

  next.runs += runsBat + extraRuns;
  next.extras += extraRuns;
  if (legal) next.legalBalls += 1;

  const batter = (next.batting[state.striker] ??= { runs: 0, balls: 0 });
  batter.runs += runsBat;
  if (extraType !== 'wide') batter.balls += 1;

  const figures = (next.bowling[bowler] ??= { runs: 0, legalBalls: 0, wickets: 0 });
  figures.runs += runsChargedToBowler(delivery);
  if (legal) figures.legalBalls += 1;
  if (wicket && wicket.kind !== 'runout') figures.wickets += 1;

  // A free hit lasts until a legal ball is bowled: a wide does not use it up.
  next.freeHit = extraType === 'noball' || (state.freeHit && !legal);

  if (wicket) {
    next.wickets += 1;
    bringInNewBatter(next, wicket.playerOut);
  } else if (completedRuns(delivery) % 2 === 1) {
    swapStrike(next);
  }
  if (legal && next.legalBalls % BALLS_PER_OVER === 0) swapStrike(next);

  next.complete = isInningsOver(next);
  return next;
}

/** 10 wickets, 20 overs, or the target reached. */
export function isInningsOver(
  score: Pick<Scoreboard, 'runs' | 'wickets' | 'legalBalls' | 'target'>,
): boolean {
  const { runs, wickets, legalBalls, target } = score;
  return (
    wickets === MAX_WICKETS ||
    legalBalls === BALLS_PER_INNINGS ||
    (target !== null && runs >= target)
  );
}

/** Who won, seen from innings 2. Null until innings 2 has ended. */
export function matchResult(innings2: InningsState): 'chasing' | 'defending' | 'tie' | null {
  const { target, runs, complete } = innings2;
  if (target === null || !complete) return null;
  if (runs >= target) return 'chasing';
  return runs === target - 1 ? 'tie' : 'defending'; // the target is one more than innings 1 made
}

export function deriveScoreboard(state: InningsState): Scoreboard {
  const { runs, wickets, legalBalls, target } = state;
  return {
    runs,
    wickets,
    overs: formatOvers(legalBalls),
    legalBalls,
    runRate: runRate(runs, legalBalls),
    target,
    requiredRate:
      target === null ? null : requiredRate(target - runs, BALLS_PER_INNINGS - legalBalls),
  };
}

/** Before the first ball of a match. */
export const EMPTY_SCOREBOARD: Scoreboard = {
  runs: 0,
  wickets: 0,
  overs: '0.0',
  legalBalls: 0,
  runRate: 0,
  target: null,
  requiredRate: null,
};

/** 75 legal balls is "12.3": 12 overs and 3 balls. */
export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;
}

export function runRate(runs: number, legalBalls: number): number {
  return legalBalls === 0 ? 0 : perOver(runs, legalBalls);
}

/** 0 when nothing more is needed, null when runs are needed but no balls are left. */
export function requiredRate(runsNeeded: number, ballsLeft: number): number | null {
  if (runsNeeded <= 0) return 0;
  return ballsLeft === 0 ? null : perOver(runsNeeded, ballsLeft);
}

/** Total used to score predictions: every delivery of the over counts, legal or not. */
export function runsInOver(deliveries: Pick<Delivery, 'runsBat' | 'extraRuns'>[]): number {
  return deliveries.reduce((sum, d) => sum + d.runsBat + d.extraRuns, 0);
}

/** Runs per 6 balls, rounded to 2 decimals. */
function perOver(runs: number, balls: number): number {
  return Math.round((runs * BALLS_PER_OVER * 100) / balls) / 100;
}

function isLegal({ extraType }: Delivery): boolean {
  return extraType !== 'wide' && extraType !== 'noball';
}

/** Runs the batters ran (or hit), without the 1-run penalty for a wide or no-ball. */
export function completedRuns(delivery: Delivery): number {
  return delivery.runsBat + delivery.extraRuns - (isLegal(delivery) ? 0 : 1);
}

function runsChargedToBowler({ extraType, extraRuns, runsBat }: Delivery): number {
  if (extraType === 'wide') return extraRuns;
  if (extraType === 'noball') return runsBat + 1; // byes run off a no-ball are not the bowler's
  return runsBat;
}

function swapStrike(state: InningsState): void {
  [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
}

/** The next batter always takes the striker's end. After the 10th wicket nobody is left. */
function bringInNewBatter(state: InningsState, playerOut: string): void {
  const incoming = state.yetToBat.shift();
  if (!incoming) return;
  state.batting[incoming] = { runs: 0, balls: 0 };
  state.nonStriker = state.striker === playerOut ? state.nonStriker : state.striker;
  state.striker = incoming;
}

function assertValidRuns({ runsBat, extraType, extraRuns }: Delivery): void {
  const batRunsAllowed = extraType === null || extraType === 'noball';
  const valid =
    Number.isInteger(runsBat) &&
    Number.isInteger(extraRuns) &&
    runsBat >= 0 &&
    (runsBat === 0 || batRunsAllowed) &&
    (extraType === null ? extraRuns === 0 : extraRuns >= 1);
  if (!valid) {
    throw new Error(`invalid delivery: ${runsBat} off the bat, ${extraRuns} extras (${extraType})`);
  }
}

function assertValidWicket(state: InningsState, { extraType, wicket }: Delivery): void {
  if (!wicket) return;
  const { kind, playerOut } = wicket;
  if (playerOut !== state.striker && playerOut !== state.nonStriker) {
    throw new Error(`${playerOut} is not at the crease`);
  }
  if (kind !== 'runout' && playerOut !== state.striker) {
    throw new Error(`only the striker can be out ${kind}`);
  }
  let allowed: WicketKind[] = ['bowled', 'caught', 'lbw', 'stumped', 'runout'];
  if (extraType === 'wide') allowed = ['stumped', 'runout'];
  if (extraType === 'noball' || state.freeHit) allowed = ['runout'];
  if (!allowed.includes(kind)) {
    throw new Error(`a batter cannot be out ${kind} on this delivery`);
  }
}
