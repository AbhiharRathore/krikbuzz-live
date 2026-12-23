import { pointsFor } from '@krikbuzz/shared/buckets';
import type { Bucket, CrowdSplit, LeaderboardEntry, OverId } from '@krikbuzz/shared/types';
import * as server from './api';
import type { LoginForm, Session } from './api';
import { type Guess, isSameOver, mergeGuesses, type Remark } from './guess';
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
  remark: Remark | null;
  ranking: LeaderboardEntry[] | null;
}

interface FanOptions {
  api: Pick<typeof server, 'signUp' | 'logIn' | 'fetchGuesses' | 'sendGuess' | 'fetchRanking'>;
  /** Keeps the login for the next visit. */
  memory: { load(): Session | null; save(session: Session | null): void };
}

export function createFan({ api, memory }: FanOptions) {
  const nothing = { guesses: [], remark: null };
  const { getState, update, subscribe } = createState<FanState>({
    ...{ session: memory.load(), isLoginOpen: false, ...nothing },
    ...{ open: null, split: null, ranking: null },
  });
  let isRankingWatched = false;
  /** Tells whoever waits for the login how it ended. */
  let loginEnds: (session: Session | null) => void = () => {};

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

  /** Guesses the open over. Without a login, that comes first, and then the guess goes on. */
  async function guess(bucket: Bucket): Promise<void> {
    const { open: tapped, session } = getState();
    if (!tapped) return;
    if (session && (await send(session, bucket)) !== 'unauthorized') return;

    // A login takes longer than most overs, so the guess is for the one that is open by then.
    const fresh = await login();
    if (!fresh) return;
    const over = getState().open!;
    let saved = await send(fresh, bucket);
    if (saved === 'over_locked') {
      await endOf(over); // it has begun at this very moment
      saved = await send(fresh, bucket);
    }
    if (typeof saved === 'string' || isSameOver(saved, tapped)) return;
    update({ remark: { over: saved, code: 'moved' } });
  }

  /**
   * Shows the guess at once, and takes it back if the server says no. Returns the guess, or the
   * reason why there is none.
   */
  async function send(session: Session, bucket: Bucket): Promise<Guess | string> {
    const open = getState().open!;
    const pick: Guess = { ...open, bucket, status: 'pending', actualRuns: null, points: null };
    update({ guesses: mergeGuesses(getState().guesses, [pick]), remark: null });
    const saved = await api.sendGuess(session.token, pick).catch(server.codeOf);
    if (getState().session !== session) return 'logged out';
    const others = getState().guesses.filter((other) => other !== pick);
    if (typeof saved !== 'string') {
      update({ guesses: mergeGuesses(others, [saved]) });
      return saved;
    }
    if (saved === 'unauthorized') logOut();
    else update({ guesses: others, remark: { over: open, code: saved } });
    if (saved === 'already_predicted') await loadGuesses();
    return saved;
  }

  /** Waits until this over can no longer be guessed, and the next one can. */
  function endOf(over: OverId): Promise<void> {
    return new Promise((resolve) => {
      const stop = subscribe(check);
      function check(): void {
        if (isSameOver(getState().open!, over)) return;
        stop();
        resolve();
      }
      check();
    });
  }

  /**
   * Opens the login and waits for it, so that whatever needed it can simply go on. Null if the
   * visitor closes it.
   */
  function login(): Promise<Session | null> {
    update({ isLoginOpen: true });
    return new Promise((resolve) => (loginEnds = resolve));
  }

  function closeLogin(): void {
    update({ isLoginOpen: false });
    loginEnds(null);
  }

  /** Signs up if the form has a name, and logs in otherwise. Throws if the server says no. */
  async function enter(form: LoginForm): Promise<void> {
    const session = await (form.name === undefined ? api.logIn(form) : api.signUp(form));
    memory.save(session);
    update({ session, isLoginOpen: false, ...nothing });
    void loadGuesses();
    loginEnds(session);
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
    ...{ getState, subscribe, onNews, guess, login, closeLogin, enter, logOut },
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

export type Fan = ReturnType<typeof createFan>;
export const fan = createFan({ api: server, memory });
export const useFan = <T>(pick: (state: FanState) => T): T => useStore(fan, pick);
