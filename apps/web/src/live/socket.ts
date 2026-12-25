import type {
  Ball,
  ChatNews,
  Closing,
  Commentary,
  CrowdSplit,
  Hello,
  InningsSummary,
  LeaderboardNews,
  OverScored,
  PredictionWindow,
  ReplayDone,
} from '@krikbuzz/shared/types';

const FIRST_BALLS = 30;
const FIRST_RETRY_MS = 500;
const LONGEST_RETRY_MS = 10_000;
/** Balls come at least every 2.5 s. If none comes for this long, the connection is dead. */
const SILENT_MS = 4000;
/** Before the first message, be patient: on a slow network, opening alone can take seconds. */
const OPENING_MS = 10_000;
/** After this long, start fresh instead of catching up on a match nobody remembers. */
const TOO_OLD_MS = 30 * 60_000;

/** "unreachable" means that a try has failed. The next one comes by itself. */
export type Status = 'connecting' | 'live' | 'reconnecting' | 'unreachable';

/** Everything that is not a ball. None of it is repeated after a lost connection. */
export type News =
  | Hello
  | Commentary
  | InningsSummary
  | PredictionWindow
  | CrowdSplit
  | OverScored
  | LeaderboardNews
  | ChatNews;

export interface ConnectionEvents {
  message(text: string): void;
  /** Closed, or never opened. */
  closed(): void;
}

export interface FollowOptions {
  /** Opens /ws with this `since`. */
  connect(since: number, on: ConnectionEvents): { close(): void };
  /** Asks the server for the number of the newest ball. */
  newestSeq(): Promise<number>;
  onStatus(status: Status): void;
  /** Forget all balls so far: the next one does not follow them. */
  onReset(): void;
  /** Every ball, in order and exactly once. `live` is false for balls that are caught up. */
  onBall(ball: Ball, live: boolean): void;
  onNews?(news: News): void;
}

export interface Following {
  /** Call this when the page is visible or online again: it reconnects at once if needed. */
  wake(): void;
  stop(): void;
}

/** Follows the live match, and reconnects by itself without missing a ball. */
export function followMatch(options: FollowOptions): Following {
  const { connect, newestSeq, onStatus, onReset, onBall, onNews } = options;
  let lastSeq = 0;
  let lastBallAt = 0;
  let heardAt = 0;
  let patience = OPENING_MS;
  let failures = 0;
  /** True once this connection has sent everything that was missed. */
  let live = false;
  /** Goes up when a connection is given up. What an older one still sends is ignored. */
  let current = 0;
  let connection: { close(): void } | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;

  async function open(): Promise<void> {
    disconnect();
    const mine = current;
    live = false;
    heardAt = Date.now();
    patience = OPENING_MS;
    // Also true on the first visit, when there is no last ball yet.
    if (Date.now() - lastBallAt > TOO_OLD_MS) {
      const newest = await newestSeq().catch(() => null);
      if (mine !== current) return;
      if (newest === null) return tryAgain();
      startAfter(Math.max(0, newest - FIRST_BALLS));
    }
    connection = connect(lastSeq, {
      message(text) {
        if (mine !== current) return;
        const message = JSON.parse(text) as News | Ball | ReplayDone | Closing;
        if (message.type === 'hello') {
          heard();
          // The balls we missed are gone. Start again from the oldest one the server has.
          if (message.oldestSeq > lastSeq + 1) startAfter(message.oldestSeq - 1);
          onNews?.(message);
        } else if (message.type === 'replay_done') {
          heard();
          live = true;
          onStatus('live');
        } else if (message.type === 'ball') {
          receive(message);
        } else if (message.type === 'closing') {
          tryAgain(); // on Render, the end of the connection itself comes 10 seconds later
        } else {
          onNews?.(message);
        }
      },
      closed() {
        if (mine === current) tryAgain();
      },
    });
  }

  function receive(ball: Ball): void {
    if (ball.seq <= lastSeq) return; // we have it already
    if (ball.seq > lastSeq + 1) return tryAgain(); // one is missing: ask for it again
    heard();
    lastSeq = ball.seq;
    lastBallAt = Date.now();
    if (live) failures = 0;
    onBall(ball, live);
  }

  function heard(): void {
    heardAt = Date.now();
    patience = SILENT_MS;
  }

  function startAfter(seq: number): void {
    lastSeq = seq;
    onReset();
  }

  /** Waits longer after every failure. The random part keeps all fans from returning at once. */
  function tryAgain(): void {
    disconnect();
    onStatus(live ? 'reconnecting' : 'unreachable');
    const wait = Math.min(FIRST_RETRY_MS * 2 ** failures, LONGEST_RETRY_MS);
    failures += 1;
    retry = setTimeout(open, wait * (0.5 + Math.random()));
  }

  function disconnect(): void {
    current += 1;
    clearTimeout(retry);
    retry = undefined;
    connection?.close();
    connection = undefined;
  }

  const isSilent = () => Date.now() - heardAt > patience;
  const watch = setInterval(() => {
    if (retry === undefined && isSilent()) tryAgain();
  }, 500);
  void open();

  return {
    wake() {
      if (retry === undefined && !isSilent()) return;
      failures = 0; // things have changed: if this try fails, the next one comes soon
      onStatus('reconnecting');
      void open();
    },
    stop() {
      clearInterval(watch);
      disconnect();
    },
  };
}
