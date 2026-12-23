export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketKind = 'bowled' | 'caught' | 'lbw' | 'stumped' | 'runout';
export type Bucket = '0-5' | '6-10' | '11+';

export interface Wicket {
  kind: WicketKind;
  playerOut: string;
  fielder?: string;
}

/** What happened on one delivery. The engine works out everything else. */
export interface Delivery {
  bowler: string;
  runsBat: number;
  extraType: ExtraType | null;
  /** Includes the 1-run penalty on a wide or no-ball: a wide plus 4 byes is 5. */
  extraRuns: number;
  wicket: Wicket | null;
}

export interface BatterFigures {
  runs: number;
  balls: number;
}

export interface BowlerFigures {
  runs: number;
  legalBalls: number;
  wickets: number;
}

/** One innings. Plain JSON, so it can be stored as a snapshot and resumed. */
export interface InningsState {
  innings: 1 | 2;
  target: number | null;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: number;
  striker: string;
  nonStriker: string;
  yetToBat: string[];
  batting: Record<string, BatterFigures>;
  bowling: Record<string, BowlerFigures>;
  /** True when the NEXT delivery is a free hit. */
  freeHit: boolean;
  complete: boolean;
}

export interface Scoreboard {
  runs: number;
  wickets: number;
  overs: string;
  legalBalls: number;
  runRate: number;
  target: number | null;
  requiredRate: number | null;
}

/** Wire format of a ball, the same over REST and WebSocket (docs/API.md). */
export interface Ball extends Omit<Delivery, 'bowler'> {
  type: 'ball';
  seq: number;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  /** 0-based over index. */
  over: number;
  /** Legal balls in this over after this delivery (0..6). */
  ballInOver: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  isLegal: boolean;
  freeHit: boolean;
  score: Scoreboard;
  /** Null on a new ball: the text follows later, so that it never delays the ball. */
  commentary: string | null;
  commentarySource: 'ai' | 'template' | null;
  serverTs: number;
}

/** The first WebSocket message on every connection. */
export interface Hello {
  type: 'hello';
  matchId: string;
  latestSeq: number;
  /** The oldest ball that can still be replayed. Both are 0 before the first ball. */
  oldestSeq: number;
  scoreboard: Scoreboard;
  predictionWindow: { innings: 1 | 2; over: number };
}

/** Sent after the replayed balls. Every ball after it is live. */
export interface ReplayDone {
  type: 'replay_done';
  /** The last ball sent before this message, or the client's own `since` if there was none. */
  lastSeq: number;
  /** True if balls between `since` and the first replayed ball are gone. */
  truncated: boolean;
}
