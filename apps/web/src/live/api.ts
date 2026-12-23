import type { ChatMessage, LeaderboardEntry, Scoreboard } from '@krikbuzz/shared/types';
import type { Guess } from './guess';
import type { ConnectionEvents } from './socket';

const MATCH_ID = 'demo';

export interface Team {
  name: string;
  shortName: string;
  color: string;
}

/** One match from GET /api/matches. */
export interface MatchInfo {
  id: string;
  title: string;
  cycle: number;
  innings: 1 | 2;
  latestSeq: number;
  teams: Team[];
  battingTeam: string | null;
  scoreboard: Scoreboard;
  /** Null until the second innings. */
  firstInnings: Scoreboard | null;
}

/** Which team is batting. Null before the first ball. */
export function sides(match: MatchInfo | null): { batting: Team; bowling: Team } | null {
  const batting = match?.teams.find(({ name }) => name === match.battingTeam);
  const bowling = match?.teams.find(({ name }) => name !== match.battingTeam);
  return batting && bowling ? { batting, bowling } : null;
}

/** A login. The token proves it to the server for 7 days. */
export interface Session {
  token: string;
  user: { id: number; name: string };
}

/** What a fan types to sign up, or without a name to log in. */
export interface LoginForm {
  name?: string;
  email: string;
  password: string;
}

/** The server said no. `message` is the code, such as "over_locked". */
export class ApiError extends Error {
  constructor(
    code: string,
    /** After "rate_limited": how long to wait. */
    readonly retryAfterMs = 0,
  ) {
    super(code);
  }
}

const SENTENCES: Record<string, string> = {
  already_predicted: 'You have already guessed this over.',
  unauthorized: 'Please log in again.',
  bad_credentials: 'Wrong email or password.',
  name_blocked: 'Please choose another name. Everyone sees it.',
  email_taken: 'This email already has an account. Log in instead.',
  invalid_request: 'Please check what you typed. The password needs 6 to 72 characters.',
};

export const codeOf = (err: unknown) => (err instanceof ApiError ? err.message : 'failed');
export const sentenceFor = (code: string) =>
  SENTENCES[code] ?? "That didn't work. Please try again.";

/** Sends a GET, or a POST if there is something to send. */
async function ask<T>(path: string, token?: string, body?: object): Promise<T> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const init = body && { method: 'POST', body: JSON.stringify(body) };
  const res = await fetch(`/api/${path}`, { ...init, headers });
  const answer = await res.json();
  if (!res.ok) throw new ApiError(answer.error, answer.retryAfterMs);
  return answer as T;
}

export const signUp = (form: LoginForm) => ask<Session>('auth/signup', undefined, form);
export const logIn = (form: LoginForm) => ask<Session>('auth/login', undefined, form);

const MATCH = `matches/${MATCH_ID}`;

export async function fetchGuesses(token: string): Promise<Guess[]> {
  return (await ask<{ predictions: Guess[] }>(`${MATCH}/predictions`, token)).predictions;
}

export async function sendGuess(token: string, guess: Guess): Promise<Guess> {
  const { innings, over, bucket } = guess;
  const body = { innings, over, bucket };
  return (await ask<{ prediction: Guess }>(`${MATCH}/predictions`, token, body)).prediction;
}

export async function fetchRanking(): Promise<LeaderboardEntry[]> {
  return (await ask<{ leaderboard: LeaderboardEntry[] }>(`${MATCH}/leaderboard`)).leaderboard;
}

export async function fetchMessages(): Promise<ChatMessage[]> {
  return (await ask<{ messages: ChatMessage[] }>(`${MATCH}/chat`)).messages;
}

export async function sendMessage(token: string, text: string): Promise<ChatMessage> {
  return (await ask<{ message: ChatMessage }>(`${MATCH}/chat`, token, { text })).message;
}

export async function fetchMatch(): Promise<MatchInfo> {
  const { matches } = await ask<{ matches: MatchInfo[] }>('matches');
  const match = matches.find(({ id }) => id === MATCH_ID);
  if (!match) throw new Error(`there is no match "${MATCH_ID}"`);
  return match;
}

export function openSocket(since: number, on: ConnectionEvents): { close(): void } {
  const server = location.origin.replace(/^http/, 'ws');
  const socket = new WebSocket(`${server}/ws?matchId=${MATCH_ID}&since=${since}`);
  socket.onmessage = (event) => on.message(String(event.data));
  socket.onclose = () => on.closed();
  return { close: () => socket.close() };
}
