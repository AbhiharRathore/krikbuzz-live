import type { Ball, Scoreboard } from '@krikbuzz/shared/types';

const BALLS_PER_INNINGS = 120;
const MAX_WICKETS = 10;

/** For the small circles: "4", "W", "wd", "2lb". */
export function shortLabel({ runsBat, extraType, extraRuns, wicket }: Ball): string {
  if (wicket) return 'W';
  const runs = runsBat + extraRuns;
  switch (extraType) {
    case 'wide':
      return runs === 1 ? 'wd' : `${runs}wd`;
    case 'noball':
      return runs === 1 ? 'nb' : `${runs}nb`;
    case 'bye':
      return `${runs}b`;
    case 'legbye':
      return `${runs}lb`;
    default:
      return String(runs);
  }
}

export function describeBall(ball: Ball): string {
  const text = describeResult(ball);
  return ball.freeHit ? `Free hit. ${text}` : text;
}

function describeResult({ batter, runsBat, extraType, extraRuns, wicket }: Ball): string {
  if (wicket) {
    const by = wicket.fielder ? ` by ${wicket.fielder}` : '';
    switch (wicket.kind) {
      case 'runout':
        return wicket.playerOut === batter ? `Run out${by}` : `${wicket.playerOut} run out${by}`;
      case 'lbw':
        return 'Out, leg before wicket';
      default:
        return `Out, ${wicket.kind}${by}`;
    }
  }
  const runs = runsBat + extraRuns;
  switch (extraType) {
    case 'wide':
      return runs === 1 ? 'Wide' : `Wide, ${runs} runs`;
    case 'noball':
      return runs === 1 ? 'No-ball' : `No-ball, ${runs} runs`;
    case 'bye':
      return count(runs, 'bye');
    case 'legbye':
      return count(runs, 'leg bye');
  }
  if (runs === 0) return 'No run';
  if (runs === 4) return 'Four';
  if (runs === 6) return 'Six';
  return count(runs, 'run');
}

/** "14.5" is ball 5 of over 15. A wide has the number of the ball that is bowled again. */
export function ballLabel({ over, ballInOver, isLegal }: Ball): string {
  return `${over}.${isLegal ? ballInOver : ballInOver + 1}`;
}

/** What the team batting second still needs, or how the match ended. Null in the first innings. */
export function chaseText({ target, runs, wickets, legalBalls }: Scoreboard): string | null {
  if (target === null) return null;
  const needed = target - runs;
  const ballsLeft = BALLS_PER_INNINGS - legalBalls;
  if (needed <= 0) return `Won by ${count(MAX_WICKETS - wickets, 'wicket')}`;
  if (ballsLeft > 0 && wickets < MAX_WICKETS) {
    return `${count(needed, 'run')} needed from ${count(ballsLeft, 'ball')}`;
  }
  return needed === 1 ? 'Match tied' : `Lost by ${count(needed - 1, 'run')}`;
}

export interface Over {
  key: string;
  title: string;
  bowler: string;
  /** The newest ball first. */
  balls: Ball[];
}

/** Groups balls by over, the newest over first. */
export function byOver(balls: Ball[]): Over[] {
  const newest = balls.at(-1);
  const overs: Over[] = [];
  for (const ball of [...balls].reverse()) {
    const key = `${ball.cycle}.${ball.innings}.${ball.over}`;
    if (overs.at(-1)?.key !== key) {
      overs.push({ key, title: titleOf(ball, newest!), bowler: ball.bowler, balls: [] });
    }
    overs.at(-1)!.balls.push(ball);
  }
  return overs;
}

function titleOf(ball: Ball, newest: Ball): string {
  const parts = [`over ${ball.over + 1}`];
  const sameMatch = ball.cycle === newest.cycle;
  if (!sameMatch || ball.innings !== newest.innings) {
    parts.unshift(ball.innings === 1 ? 'first innings' : 'second innings');
  }
  if (!sameMatch) parts.unshift('previous match');
  const title = parts.join(', ');
  return title[0]!.toUpperCase() + title.slice(1);
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
