export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketKind = 'bowled' | 'caught' | 'lbw' | 'stumped' | 'runout';
export type Bucket = '0-5' | '6-10' | '11+';

export interface Wicket {
  kind: WicketKind;
  playerOut: string;
  fielder?: string;
}

/** One over of one match. Overs count from 0, and `cycle` is the number of the match. */
export interface OverId {
  cycle: number;
  innings: 1 | 2;
  over: number;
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
  /** The chance that `teamA` wins the match: 0.01 to 0.99, and 0, 0.5 or 1 once it is over. */
  winChance: number;
  /** Null on a new ball: the text follows later, so that it never delays the ball. */
  commentary: string | null;
  commentarySource: 'ai' | 'template' | null;
  serverTs: number;
}

/** How a batter was out. The bowler gets no wicket for a run out. */
export interface HowOut {
  kind: WicketKind;
  bowler: string;
  fielder?: string;
}

/** One team's batting, and the bowling of the other. */
export interface InningsCard {
  innings: 1 | 2;
  battingTeam: string;
  score: Scoreboard;
  extras: number;
  /** In the order in which they came in. `out` is null for those who are not out. */
  batting: (BatterFigures & { name: string; out: HowOut | null })[];
  bowling: { name: string; overs: string; runs: number; wickets: number }[];
}

/** The current match, from GET /api/matches/:id/scorecard. */
export interface Scorecard {
  /** The ball after which it was made. Like `firstSeq`, it is 0 before the first ball. */
  asOfSeq: number;
  /** The first ball of this match. */
  firstSeq: number;
  innings: InningsCard[];
}

/** The first WebSocket message on every connection. */
export interface Hello {
  type: 'hello';
  matchId: string;
  latestSeq: number;
  /** The oldest ball that can still be replayed. Both are 0 before the first ball. */
  oldestSeq: number;
  scoreboard: Scoreboard;
  /** The next over that has not started. */
  predictionWindow: OverId;
}

/** Sent after the replayed balls. Every ball after it is live. */
export interface ReplayDone {
  type: 'replay_done';
  /** The last ball sent before this message, or the client's own `since` if there was none. */
  lastSeq: number;
  /** True if balls between `since` and the first replayed ball are gone. */
  truncated: boolean;
}

/** The last message before the server closes a connection, with the same code as the close. */
export interface Closing {
  type: 'closing';
  code: number;
  message: string;
}

export interface Prediction extends OverId {
  id: number;
  matchId: string;
  userId: number;
  bucket: Bucket;
  /** `void`: the over never took place, or was cut off. It counts 0 points. */
  status: 'pending' | 'scored' | 'void';
  actualRuns: number | null;
  points: number | null;
  createdAt: number;
}

export interface LeaderboardEntry {
  rank: number;
  userId: number;
  name: string;
  points: number;
}

/** The dice of one over, from GET /api/matches/:id/rolls. */
export interface Roll extends OverId {
  /** `abandoned`: cut off by a new match, so it can never be checked. */
  status: 'upcoming' | 'live' | 'finished' | 'abandoned' | 'not_played';
  commit: string;
  /** The votes per bucket, such as "12-30-7". Null until the over starts. */
  counts: string | null;
  /** Null until the over is finished. */
  seed: string | null;
}

// The other WebSocket messages. Unlike balls they are not numbered and not repeated later: a
// client that was away asks the REST addresses again.

/** An over has started, so this next one is now the open one. */
export interface PredictionWindow extends OverId {
  type: 'prediction_window';
  commit: string;
}

/** The votes per bucket, such as "12-30-7". Once `locked`, these are the ones that were rolled. */
export interface CrowdSplit extends OverId {
  type: 'crowd_split';
  counts: string;
  locked: boolean;
}

/** An over is finished. With `seed`, anyone can now check it. */
export interface OverScored extends OverId {
  type: 'over_scored';
  actualRuns: number;
  bucket: Bucket;
  seed: string;
  commit: string;
  counts: string;
}

/** The line for a ball. It comes after the ball, which never waits for it. */
export interface Commentary {
  type: 'commentary';
  ballSeq: number;
  text: string;
  source: 'ai' | 'template';
}

/** What an innings was about. The latest one is also sent after `hello`, to those who come later. */
export interface InningsSummary {
  type: 'innings_summary';
  cycle: number;
  innings: 1 | 2;
  text: string;
  /** Always three. `sources` are the balls that the numbers come from. */
  highlights: { text: string; sources: number[] }[];
  source: 'ai' | 'template';
}

export interface ChatMessage {
  id: number;
  user: { id: number; name: string };
  text: string;
  createdAt: number;
}

export interface ChatNews {
  type: 'chat';
  message: ChatMessage;
}

/** The first 20 places, after an over with votes. */
export interface LeaderboardNews {
  type: 'leaderboard';
  leaderboard: LeaderboardEntry[];
}
