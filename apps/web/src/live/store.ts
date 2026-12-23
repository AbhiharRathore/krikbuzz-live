import type { Ball } from '@krikbuzz/shared/types';
import { useSyncExternalStore } from 'react';
import { fetchMatch, type MatchInfo, openSocket } from './api';
import { missedText } from './describe';
import { followMatch, type Following, type FollowOptions, type Status } from './socket';

const KEEP = 30;
const NOTICE_MS = 6000;

/** Everything the page shows. */
export interface State {
  status: Status;
  /** The newest balls, oldest first. A new one joins them when the bat has met it on the ground. */
  balls: Ball[];
  /** The ball for the ground to play, at once. Null after catching up: old balls are not played. */
  liveBall: Ball | null;
  /** The teams, and the score before the first ball arrives. */
  match: MatchInfo | null;
  /** A message that goes away by itself. */
  notice: string | null;
}

interface StoreOptions {
  follow(events: Omit<FollowOptions, 'connect'>): Following;
  fetchMatch(): Promise<MatchInfo>;
  /** How long the ground needs until the bat meets the ball, in ms. 0 if it is not playing. */
  drawDelay(): number;
}

/** Collects what the server sends. Balls that are caught up appear together, not one by one. */
export function createStore({ follow, fetchMatch, drawDelay }: StoreOptions) {
  let state: State = { status: 'connecting', balls: [], liveBall: null, match: null, notice: null };
  const listeners = new Set<() => void>();
  function update(change: Partial<State>): void {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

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
    const { match } = state;
    if (!ball || !match || (match.cycle === ball.cycle && match.innings === ball.innings)) return;
    loadMatch().catch(() => {}); // the next ball asks again
  }

  let hiding: ReturnType<typeof setTimeout> | undefined;
  function noticeOnReturn(): string | null {
    if (missed === null) return null;
    if (wasReset) return "You were away a while. Here's the match now.";
    return missed.length > 0 ? missedText(missed) : null;
  }

  function onStatus(status: Status): void {
    // Until everything is caught up, the page keeps the last complete score.
    if (status !== 'live') return update(state.status === 'live' ? { status, balls } : { status });
    const notice = noticeOnReturn();
    update({ status, balls, liveBall: null, notice });
    missed = [];
    wasReset = false;
    checkTeams();
    clearTimeout(hiding);
    if (notice) hiding = setTimeout(() => update({ notice: null }), NOTICE_MS);
  }

  function onReset(): void {
    balls = [];
    wasReset = true;
  }

  function onBall(ball: Ball, live: boolean): void {
    balls = [...balls, ball].slice(-KEEP);
    if (!live) return void missed?.push(ball);
    update({ liveBall: ball });
    const delay = drawDelay();
    if (delay > 0) setTimeout(show, delay);
    else show();
  }

  function show(): void {
    if (state.status !== 'live') return;
    update({ balls });
    checkTeams();
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    start: () =>
      follow({
        newestSeq: async () => (await loadMatch()).latestSeq,
        onStatus,
        onReset,
        onBall,
      }),
  };
}

let drawDelay = () => 0;
const store = createStore({
  follow: (events) => followMatch({ connect: openSocket, ...events }),
  fetchMatch,
  drawDelay: () => drawDelay(),
});

/** The ground says how long the score has to wait for it. */
export function setDrawDelay(ask: () => number): void {
  drawDelay = ask;
}

/** Reads one part of the store, and draws the component again when that part changes. */
export function useLive<T>(pick: (state: State) => T): T {
  return useSyncExternalStore(store.subscribe, () => pick(store.getState()));
}

/** Connects the page to the server. Called once, for as long as the page is open. */
export function startLive(): void {
  const following = store.start();
  const wake = () => {
    if (document.visibilityState === 'visible') following.wake();
  };
  window.addEventListener('online', wake);
  document.addEventListener('visibilitychange', wake);
}
