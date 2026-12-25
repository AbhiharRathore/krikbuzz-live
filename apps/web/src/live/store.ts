import type { Ball, Commentary, InningsSummary } from '@krikbuzz/shared/types';
import { fetchBalls, fetchMatch, type MatchInfo, openSocket, sides } from './api';
import { chat } from './chat';
import { missedText } from './describe';
import { fairness } from './fairness';
import { fan } from './fan';
import { followMatch, type Following, type FollowOptions, type News, type Status } from './socket';
import { createState, useStore } from './state';

/** More than a match has. */
const KEEP = 300;
const NOTICE_MS = 6000;

/** Everything the page shows. */
export interface State {
  status: Status;
  /** The browser has no network at all. */
  isOffline: boolean;
  /** The newest balls, oldest first. A new one joins them when the bat has met it on the ground. */
  balls: Ball[];
  /** The ball for the ground to play, at once. Null after catching up: old balls are not played. */
  liveBall: Ball | null;
  /** The teams, and the score before the first ball arrives. */
  match: MatchInfo | null;
  /** Of the innings that ended last. */
  summary: InningsSummary | null;
  /** A message that goes away by itself. */
  notice: string | null;
}

interface StoreOptions {
  follow(events: Omit<FollowOptions, 'connect'>): Following;
  fetchMatch(): Promise<MatchInfo>;
  fetchBalls(since: number): Promise<Ball[]>;
  /** How long the ground needs until the bat meets the ball, in ms. 0 if it is not playing. */
  drawDelay(): number;
  /** Everything about guesses, the ranking and the chat. */
  onNews(news: News): void;
}

/** Collects what the server sends. Balls that are caught up appear together, not one by one. */
export function createStore(options: StoreOptions) {
  const { follow, fetchMatch, fetchBalls, drawDelay, onNews } = options;
  const { getState, update, subscribe } = createState<State>({
    ...{ status: 'connecting', isOffline: false },
    ...{ balls: [], liveBall: null, match: null, summary: null, notice: null },
  });

  /** All balls so far. During a reconnect this runs ahead of the page. */
  let balls: Ball[] = [];
  /** What arrived since the page was last live. Null on the first visit: nothing was missed. */
  let missed: Ball[] | null = null;
  let wasReset = false;

  async function loadMatch(): Promise<MatchInfo> {
    const match = await fetchMatch();
    update({ match });
    return match;
  }

  /** A ball does not name the teams, so ask again whenever another team comes in to bat. */
  function checkTeams(): void {
    const ball = balls.at(-1);
    const { match } = getState();
    if (!ball || !match || sides(match, ball)) return;
    loadMatch().catch(() => {}); // the next ball asks again
  }

  let hiding: ReturnType<typeof setTimeout> | undefined;
  function noticeOnReturn(): string | null {
    if (missed === null || balls.length === 0) return null;
    if (wasReset) return "You were away a while. Here's the match now.";
    return missed.length > 0 ? missedText(missed) : null;
  }

  function onStatus(status: Status): void {
    // Until everything is caught up, the page keeps the last complete score.
    if (status !== 'live')
      return update(getState().status === 'live' ? { status, balls } : { status });
    showNotice(noticeOnReturn(), { status, balls, liveBall: null });
    missed = [];
    wasReset = false;
    checkTeams();
  }

  function showNotice(notice: string | null, change: Partial<State> = {}): void {
    update({ ...change, notice });
    clearTimeout(hiding);
    if (notice) hiding = setTimeout(() => update({ notice: null }), NOTICE_MS);
  }

  function showSummary(summary: InningsSummary): void {
    update({ summary });
    // The latest one also comes on every new connection, before the balls. That is no news.
    if (getState().status === 'live') showNotice('The innings in short: see Scorecard.');
  }

  function onReset(): void {
    balls = [];
    wasReset = true;
  }

  function onBall(ball: Ball, live: boolean): void {
    balls = [...balls, ball].slice(-KEEP);
    if (!live) return void missed?.push(ball);
    update({ liveBall: ball, isOffline: false });
    whenHit(show);
  }

  /** Waits until the bat has met the ball on the ground. */
  function whenHit(action: () => void): void {
    const delay = drawDelay();
    if (delay > 0) setTimeout(action, delay);
    else action();
  }

  function show(): void {
    if (getState().status !== 'live') return;
    update({ balls });
    checkTeams();
  }

  /** Adds the line to its ball. If the ball is not on the page yet, the line waits with it. */
  function addLine({ ballSeq, text, source }: Commentary): void {
    const add = (list: Ball[]) =>
      list.map((ball) =>
        ball.seq === ballSeq ? { ...ball, commentary: text, commentarySource: source } : ball,
      );
    balls = add(balls);
    update({ balls: add(getState().balls) });
  }

  /** Gets the balls from this one up to those that the page has already. */
  async function loadFrom(seq: number): Promise<void> {
    const older = await fetchBalls(seq - 1).catch(() => []);
    const complete = (list: Ball[]) => {
      const first = list[0]?.seq ?? 0;
      const before = older.filter((ball) => ball.seq < first);
      const isGapless = before.at(-1)?.seq === first - 1;
      return isGapless ? [...before, ...list] : list;
    };
    balls = complete(balls);
    update({ balls: complete(getState().balls) });
  }

  return {
    getState,
    subscribe,
    loadFrom,
    setOnline: (isOnline: boolean) => update({ isOffline: !isOnline }),
    start: () =>
      follow({
        newestSeq: async () => (await loadMatch()).latestSeq,
        onStatus,
        onReset,
        onBall,
        onNews(news) {
          if (news.type === 'commentary') addLine(news);
          else if (news.type === 'innings_summary') showSummary(news);
          // The result of an over must not be on the page before its last ball.
          else whenHit(() => onNews(news));
        },
      }),
  };
}

let drawDelay = () => 0;
const store = createStore({
  follow: (events) => followMatch({ connect: openSocket, ...events }),
  fetchMatch,
  fetchBalls,
  drawDelay: () => drawDelay(),
  onNews(news) {
    fan.onNews(news);
    chat.onNews(news);
    fairness.onNews(news);
  },
});

/** The ground says how long the score has to wait for it. */
export function setDrawDelay(ask: () => number): void {
  drawDelay = ask;
}

export const loadBallsFrom = store.loadFrom;

/** Reads one part of the store, and draws the component again when that part changes. */
export function useLive<T>(pick: (state: State) => T): T {
  return useStore(store, pick);
}

/** Connects the page to the server. Called once, for as long as the page is open. */
export function startLive(): void {
  const following = store.start();
  const wake = () => {
    if (document.visibilityState === 'visible') following.wake();
  };
  const checkNetwork = () => {
    store.setOnline(navigator.onLine);
    wake();
  };
  checkNetwork();
  window.addEventListener('online', checkNetwork);
  window.addEventListener('offline', checkNetwork);
  document.addEventListener('visibilitychange', wake);
}
