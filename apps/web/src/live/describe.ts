import { isInningsOver } from '@krikbuzz/shared/scoring';
import type { Ball, HowOut, Scoreboard } from '@krikbuzz/shared/types';
import type { State } from './store';

// Everything the page says about the cricket, in words that somebody new to it understands.

const BALLS_PER_INNINGS = 120;
const BALLS_PER_OVER = 6;
const MAX_WICKETS = 10;

export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
/** "R. Kale" is "Kale" in a sentence. */
const last = (name: string) => name.split(' ').at(-1)!;

const EXTRAS = { wide: 'Wide', noball: 'No ball', bye: 'Bye', legbye: 'Leg bye' };

/** What happened on a ball, or on one that this device has rolled: there, nobody has a name. */
export type Happened = Pick<Ball, 'runsBat' | 'extraType' | 'extraRuns'> & {
  wicket: Ball['wicket'] | boolean;
};

/** For the small circles: "4", "Out", "Wide", "No ball 5". */
export function chipLabel({ runsBat, extraType, extraRuns, wicket }: Happened): string {
  if (wicket) return 'Out';
  const runs = runsBat + extraRuns;
  if (!extraType) return String(runs);
  return runs === 1 ? EXTRAS[extraType] : `${EXTRAS[extraType]} ${runs}`;
}

/** The big word that sweeps across the ground. */
export function shoutFor({ runsBat, wicket }: Ball): 'Four!' | 'Six!' | 'Out!' | null {
  if (wicket) return 'Out!';
  return runsBat === 4 ? 'Four!' : runsBat === 6 ? 'Six!' : null;
}

/** One ball in a sentence. The first words are shown in bold. */
export function commentary(ball: Ball): { head: string; rest: string } {
  return { head: headOf(ball), rest: ball.commentary ?? restOf(ball) };
}

function headOf({ runsBat, extraType, extraRuns, wicket }: Ball): string {
  if (wicket) return 'Out!';
  const runs = runsBat + extraRuns;
  switch (extraType) {
    case 'wide':
    case 'noball':
      return runs === 1 ? `${EXTRAS[extraType]}.` : `${EXTRAS[extraType]}, ${runs} runs.`;
    case 'bye':
      return `${count(runs, 'bye')}.`;
    case 'legbye':
      return `${count(runs, 'leg bye')}.`;
  }
  if (runs === 0) return 'No run.';
  if (runs === 4) return 'Four!';
  if (runs === 6) return 'Six!';
  return `${count(runs, 'run')}.`;
}

function restOf(ball: Ball): string {
  const { batter, bowler, extraType, extraRuns, freeHit, wicket, score } = ball;
  if (wicket) return `${last(wicket.playerOut)} is ${howOut({ ...wicket, bowler }, score)}.`;
  const who = `${last(bowler)} to ${last(batter)}`;
  if (extraType === 'wide') {
    const more = extraRuns === 1 ? 'An extra run and' : 'They also get';
    return `${who}. ${more} an extra ball.`;
  }
  if (extraType === 'noball') return `${who}. The next one is a free hit.`;
  return freeHit ? `${who}, off a free hit.` : `${who}.`;
}

/** "caught by Parmar, off Nagar", or "batting" for somebody who is still in. */
export function howOut(out: HowOut | null, score: Parameters<typeof isInningsOver>[0]): string {
  if (!out) return isInningsOver(score) ? 'not out' : 'batting';
  const { kind, fielder } = out;
  const bowler = last(out.bowler);
  if (kind === 'bowled') return `bowled by ${bowler}`;
  if (kind === 'lbw') return `out leg before wicket to ${bowler}`;
  if (kind === 'runout') return fielder ? `run out by ${last(fielder)}` : 'run out';
  if (!fielder) return `${kind}, off ${bowler}`;
  if (fielder === out.bowler) return `${kind} by the bowler, ${bowler}`;
  return `${kind} by ${last(fielder)}, off ${bowler}`;
}

/** "14.5" is ball 5 of over 15. A wide has the number of the ball that is bowled again. */
export function ballLabel({ over, ballInOver, isLegal }: Ball): string {
  return `${over}.${isLegal ? ballInOver : ballInOver + 1}`;
}

/** What the batting team has to do now, or how the match ended. */
export function goalText(score: Scoreboard, batting: string, bowling: string): string {
  const { runs, wickets, legalBalls, target } = score;
  const ballsLeft = count(BALLS_PER_INNINGS - legalBalls, 'ball');
  const isOver = isInningsOver(score);
  if (target === null) {
    if (isOver) return `${batting} have finished, ${bowling} bat next`;
    return `${batting} are batting first, ${ballsLeft} left`;
  }
  const needed = target - runs;
  if (needed <= 0) return `${batting} won by ${count(MAX_WICKETS - wickets, 'wicket')}`;
  if (!isOver) return `${batting} need ${count(needed, 'run')} from ${ballsLeft}`;
  return needed === 1 ? 'The match is tied' : `${bowling} won by ${count(needed - 1, 'run')}`;
}

const STATUS = {
  connecting: 'Connecting…',
  live: 'Live',
  reconnecting: 'Reconnecting…',
  unreachable: "Can't reach the match. Retrying.",
};

/** The line at the top, about the connection. An old score says from when it is. */
export function statusText(
  { status, isOffline }: Pick<State, 'status' | 'isOffline'>,
  latest?: Ball,
  now = new Date(),
): string {
  if (isOffline) return latest ? `Offline: score as of ${timeOf(latest, now)}` : "You're offline";
  if (status !== 'unreachable' || !latest) return STATUS[status];
  return `Retrying. Score as of ${timeOf(latest, now)}`;
}

/** "14:32", or "24 Dec, 14:32" if that was not today. */
function timeOf({ serverTs }: Ball, now: Date): string {
  const time = new Date(serverTs);
  const isToday = time.toDateString() === now.toDateString();
  return time.toLocaleString('en-GB', {
    ...(!isToday && { day: 'numeric', month: 'short' }),
    ...{ hour: '2-digit', minute: '2-digit' },
  });
}

const isLastOfOver = ({ ballInOver, score }: Ball) =>
  ballInOver === BALLS_PER_OVER || isInningsOver(score);

/** Screen readers read only these balls out. All of them would be too much to listen to. */
export const isBigNews = (ball: Ball) => ball.wicket !== null || isLastOfOver(ball);

export function announcement(ball: Ball, batting: string, bowling: string): string {
  const { over, wicket, score } = ball;
  const out = wicket ? `Out! ${restOf(ball)} ` : ''; // always says how
  const total = `${score.runs} for ${score.wickets}.`;
  if (!isLastOfOver(ball)) return out + total;
  return `${out}Over ${over + 1} finished. ${total} ${goalText(score, batting, bowling)}.`;
}

/** The newest over. `toCome` is the number of balls that are left in it. */
export function thisOver(balls: Ball[]): { title: string; balls: Ball[]; toCome: number } {
  const newest = balls.at(-1);
  if (!newest) return { title: 'This over', balls, toCome: BALLS_PER_OVER };
  const { cycle, innings, over, ballInOver } = newest;
  const inOver = balls.filter(
    (ball) => ball.cycle === cycle && ball.innings === innings && ball.over === over,
  );
  const isFinished = isLastOfOver(newest);
  return {
    title: isFinished ? `Over ${over + 1} finished` : 'This over',
    balls: inOver,
    toCome: isFinished ? 0 : BALLS_PER_OVER - ballInOver,
  };
}

/** For a visitor whose connection was lost. */
export function missedText(balls: Ball[]): string {
  const runs = balls.reduce((sum, ball) => sum + ball.runsBat + ball.extraRuns, 0);
  const wickets = balls.filter((ball) => ball.wicket).length;
  const what = `${count(runs, 'run')}, ${count(wickets, 'wicket')}`;
  return `You're back. You missed ${count(balls.length, 'ball')}: ${what}.`;
}
