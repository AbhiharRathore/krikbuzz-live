import type { Ball, Commentary, InningsSummary, Scorecard } from '@krikbuzz/shared/types';
import { fetchBalls, fetchMatch, fetchScorecard } from './api';
import { type MatchInfo, openSocket, sides } from './api';
import { chat } from './chat';
import { missedText } from './describe';
import { fairness } from './fairness';
import { fan } from './fan';
import { createMemory, type Memory } from './memory';
import { followMatch, type Following, type FollowOptions, type News, type Status } from './socket';
import { createState, useStore } from './state';

/** More than a match has. */
const KEEP = 300;
/** For a visit without a network. More than an over has, together with its extras. */
const SAVED = 20;
/** The scorecard is asked for after so many balls. A page that shows it asks after every ball. */
const CARD_EVERY = 6;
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
  card: Scorecard | null;
  /** Of the innings that ended last. */
  summary: InningsSummary | null;
  /** A message that goes away by itself. */
  notice: string | null;
}

/** What the page saves for a visit without a network. */
export type Visit = Pick<State, 'match' | 'balls' | 'card'>;

interface StoreOptions {
  follow(events: Omit<FollowOptions, 'connect'>): Following;
  fetchMatch(): Promise<MatchInfo>;
  fetchBalls(since: number): Promise<Ball[]>;
  fetchScorecard(): Promise<Scorecard>;
  /** How long the ground needs until the bat meets the ball, in ms. 0 if it is not playing. */
  drawDelay(): number;
  /** Everything about guesses, the ranking and the chat. */
  onNews(news: News): void;
  memory: Memory<Visit>;
}

/** Collects what the server sends. Balls that are caught up appear together, not one by one. */
export function createStore(options: StoreOptions) {
  const { follow, fetchMatch, fetchBalls, fetchScorecard, drawDelay, onNews, memory } = options;
  const { getState, update, subscribe } = createState<State>({
    ...{ status: 'connecting', isOffline: false },
    ...{ balls: [], liveBall: null, match: null, card: null, summary: null, notice: null },
  });

  /** All balls so far. During a reconnect this runs ahead of the page. */
  let balls: Ball[] = [];
  /** What arrived since the page was last live. Null on the first visit: nothing was missed. */
  let missed: Ball[] | null = null;
  let wasReset = false;
  let cardAskedAt = -CARD_EVERY;

  async function loadMatch(): Promise<MatchInfo> {
    const match = await fetchMatch();
    update({ match });
    return match;
  }

  async function loadCard(): Promise<void> {
    cardAskedAt = balls.at(-1)?.seq ?? 0;
    const card = await fetchScorecard().catch(() => null);
    // On a slow network, an older answer can come after a newer one.
    if (card && card.asOfSeq >= (getState().card?.asOfSeq ?? 0)) update({ card });
  }

  /** Asks for what does not come with a ball. If that fails, one of the next balls asks again. */
  function refresh(): void {
    const ball = balls.at(-1);
    const { match } = getState();
    if (!ball) return;
    // Another team has come in to bat.
    if (match && !sides(match, ball)) loadMatch().catch(() => {});
    if (ball.seq >= cardAskedAt + CARD_EVERY) void loadCard();
  }

  /** Without a connection, an empty page shows what the last visit has seen. */
  function lastVisit(): Partial<State> {
    return (getState().balls.length === 0 && memory.load()) || {};
  }

  function save(): void {
    const { match, balls, card } = getState();
    if (sides(match, balls.at(-1))) memory.save({ match, balls: balls.slice(-SAVED), card });
  }

  let hiding: ReturnType<typeof setTimeout> | undefined;
  function noticeOnReturn(): string | null {
    if (missed === null || balls.length === 0) return null;
    if (wasReset) return "You were away a while. Here's the match now.";
    return missed.length > 0 ? missedText(missed) : null;
  }

  function onStatus(status: Status): void {
    // Until everything is caught up, the page keeps the last complete score.
    if (status !== 'live') {
      if (getState().status === 'live') update({ balls });
      return update({ status, ...(status === 'unreachable' && lastVisit()) });
    }
    showNotice(noticeOnReturn(), { status, balls, liveBall: null });
    missed = [];
    wasReset = false;
    refresh();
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
    refresh();
    save();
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
    loadCard,
    setOnline: (isOnline: boolean) =>
      update({ isOffline: !isOnline, ...(!isOnline && lastVisit()) }),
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
  fetchScorecard,
  drawDelay: () => drawDelay(),
  memory: createMemory('krikbuzz-visit'),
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

export const { loadFrom: loadBallsFrom, loadCard } = store;
/** There is no connection, so what the page shows can be old. */
export const isCutOff = ({ isOffline, status }: State) => isOffline || status === 'unreachable';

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
