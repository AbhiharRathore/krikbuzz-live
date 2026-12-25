import { setTimeout as sleep } from 'node:timers/promises';
import type { CrowdSplit, LeaderboardNews } from '@krikbuzz/shared/types';
import type pg from 'pg';
import { openOver } from '../matches/openOver';
import type { Bus } from '../realtime/bus';
import type { Hub } from '../realtime/hub';
import type { RingBuffer } from '../realtime/ringBuffer';
import { countVotes, getLeaderboard } from './repo';

const TOP = 20;
const NO_VOTES = '0-0-0';

interface NewsDeps {
  pool: pg.Pool;
  bus: Bus;
  hub: Hub;
  ring: RingBuffer;
  matchId: string;
}

export interface News {
  stop(): Promise<void>;
}

/** Sends the fans of this server everything but the balls: commentary, summaries, chat, votes. */
export function startNews({ pool, bus, hub, ring, matchId }: NewsDeps, countEveryMs = 1000): News {
  bus.subscribe((message) => {
    if (message.type === 'ball') return; // the feed sends those
    const text = JSON.stringify(message);
    if (message.type === 'innings_summary') hub.latestSummary = text;
    hub.sendNews(text);
    if (message.type === 'over_scored' && message.counts !== NO_VOTES) {
      sendLeaderboard().catch(logFailure);
    }
  });

  async function sendLeaderboard(): Promise<void> {
    if (hub.size() === 0) return;
    const leaderboard = await getLeaderboard(pool, matchId, { limit: TOP });
    const news: LeaderboardNews = { type: 'leaderboard', leaderboard };
    hub.sendNews(JSON.stringify(news));
  }

  // Counting once a second is cheaper than a message for every vote, and it also finds the votes
  // that another server has stored.
  async function sendSplit(): Promise<void> {
    if (hub.size() === 0) return;
    const open = openOver(ring.latest);
    const counts = await countVotes(pool, matchId, open);
    const split: CrowdSplit = { type: 'crowd_split', ...open, counts, locked: false };
    const text = JSON.stringify(split);
    if (text === hub.latestSplit) return;
    hub.latestSplit = text;
    hub.sendNews(text);
  }

  const stopping = new AbortController();
  async function run(): Promise<void> {
    while (!stopping.signal.aborted) {
      await sleep(countEveryMs, undefined, { signal: stopping.signal }).catch(() => {});
      await sendSplit().catch(logFailure);
    }
  }
  const finished = run();

  return {
    stop() {
      stopping.abort();
      return finished;
    },
  };
}

function logFailure(err: unknown): void {
  console.error('Prediction news failed:', err instanceof Error ? err.message : err);
}
