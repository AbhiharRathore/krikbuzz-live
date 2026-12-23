import type { Scoreboard } from '@krikbuzz/shared/types';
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

export async function fetchMatch(): Promise<MatchInfo> {
  const res = await fetch('/api/matches');
  if (!res.ok) throw new Error(`GET /api/matches: ${res.status}`);
  const { matches } = (await res.json()) as { matches: MatchInfo[] };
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
