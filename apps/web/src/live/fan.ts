import { pointsFor } from '@krikbuzz/shared/buckets';
import type { Bucket, CrowdSplit, LeaderboardEntry, OverId } from '@krikbuzz/shared/types';
import * as server from './api';
import type { LoginForm, Session } from './api';
import { type Guess, isSameOver, mergeGuesses, type Refusal } from './guess';
import type { News } from './socket';
import { createState, useStore } from './state';

/** The live ranking has this many places. If it has fewer, that is everybody. */
const TOP = 20;

/** Everything about the person who watches: the login, the guesses and the ranking. */
export interface FanState {
  session: Session | null;
  isLoginOpen: boolean;
  /** The over that can be guessed now. */
  open: OverId | null;
  /** How all fans have voted for that over. */
  split: CrowdSplit | null;
  /** The newest over first. */
  guesses: Guess[];
  refusal: Refusal | null;
  ranking: LeaderboardEntry[] | null;
}

interface FanOptions {
  api: Pick<typeof server, 'signUp' | 'logIn' | 'fetchGuesses' | 'sendGuess' | 'fetchRanking'>;
  /** Keeps the login for the next visit. */
  memory: { load(): Session | null; save(session: Session | null): void };
}

export function createFan({ api, memory }: FanOptions) {
  const nothing = { guesses: [], refusal: null };
  const { getState, update, subscribe } = createState<FanState>({
    ...{ session: memory.load(), isLoginOpen: false, ...nothing },
    ...{ open: null, split: null, ranking: null },
  });
  let isRankingWatched = false;

  function onNews(news: News): void {
    const { open, guesses } = getState();
    switch (news.type) {
      case 'hello':
        // A new connection. What happened in the meantime is not sent again, so ask for it.
        update({ open: news.predictionWindow, split: null });
        void loadGuesses();
        void loadRanking();
        break;
      case 'prediction_window': {
        const { cycle, innings, over } = news;
        update({ open: { cycle, innings, over }, split: null });
        // Another innings: a guess for an over that is never bowled is void now.
        if (open?.cycle !== cycle || open.innings !== innings) void loadGuesses();
        break;
      }
      case 'crowd_split':
        if (open && isSameOver(news, open)) update({ split: news });
        break;
      case 'over_scored': {
        const { actualRuns, bucket } = news;
        const score = (guess: Guess): Guess => {
          const points = pointsFor(guess.bucket, bucket);
          return { ...guess, status: 'scored', actualRuns, points };
        };
        update({ guesses: guesses.map((g) => (isSameOver(g, news) ? score(g) : g)) });
        break;
      }
      case 'leaderboard':
        if (news.leaderboard.length < TOP) update({ ranking: news.leaderboard });
        else void loadRanking();
    }
  }

  async function loadGuesses(): Promise<void> {
    const { session } = getState();
    if (!session) return;
    const loaded = await api.fetchGuesses(session.token).catch(server.codeOf);
    if (getState().session !== session) return; // logged out in the meantime
    if (loaded === 'unauthorized') logOut();
    if (typeof loaded === 'string') return; // the next connection asks again
    update({ guesses: mergeGuesses(getState().guesses, loaded) });
  }

  /** Shows the guess at once, and takes it back if the server says no. */
  async function guess(bucket: Bucket): Promise<void> {
    const { open, session } = getState();
    if (!open) return;
    if (!session) return openLogin();
    const pick: Guess = { ...open, bucket, status: 'pending', actualRuns: null, points: null };
    update({ guesses: mergeGuesses(getState().guesses, [pick]), refusal: null });
    const saved = await api.sendGuess(session.token, pick).catch(server.codeOf);
    if (getState().session !== session) return;
    const others = getState().guesses.filter((other) => other !== pick);
    if (typeof saved !== 'string') return update({ guesses: mergeGuesses(others, [saved]) });
    if (saved === 'unauthorized') logOut();
    else update({ guesses: others });
    update({ refusal: { over: open, code: saved } });
    if (saved === 'unauthorized') openLogin();
    if (saved === 'already_predicted') await loadGuesses();
  }

  const openLogin = () => update({ isLoginOpen: true });

  /** Signs up if the form has a name, and logs in otherwise. Throws if the server says no. */
  async function enter(form: LoginForm): Promise<void> {
    const session = await (form.name === undefined ? api.logIn(form) : api.signUp(form));
    memory.save(session);
    update({ session, isLoginOpen: false, ...nothing });
    void loadGuesses();
  }

  function logOut(): void {
    memory.save(null);
    update({ session: null, ...nothing });
  }

  async function loadRanking(): Promise<void> {
    if (!isRankingWatched) return;
    const ranking = await api.fetchRanking().catch(() => null);
    if (ranking) update({ ranking });
  }

  return {
    ...{ getState, subscribe, onNews, guess, enter, logOut, openLogin },
    closeLogin: () => update({ isLoginOpen: false }),
    /** Keeps the ranking up to date until the function it returns is called. */
    watchRanking() {
      isRankingWatched = true;
      void loadRanking();
      return () => void (isRankingWatched = false);
    },
  };
}

const KEY = 'krikbuzz-login';
/** Some browsers block this memory. Then the login lasts until the page is closed. */
const memory: FanOptions['memory'] = {
  load() {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? 'null');
    } catch {
      return null;
    }
  },
  save(session) {
    try {
      localStorage.setItem(KEY, JSON.stringify(session));
    } catch {
      // see above
    }
  },
};

export const fan = createFan({ api: server, memory });
export const useFan = <T>(pick: (state: FanState) => T): T => useStore(fan, pick);
